"use strict";

const cardKinds = { chat: "チャット", topic: "論点", idea: "アイデア", ai: "AIとの壁打ち", decision: "決定" };
const cardWidth = 202, cardHeight = 106;
let selectedCard = null;

function boardPrompt(team, name) {
  if (!discussionState(team).active) return name + "の保存した議論を確認し、どのテーマを続けるか一緒に整理して。";
  const board = boardData(team), { cards, links } = board;
  const recap = [latestDiscussionValue(board, "decision"), latestDiscussionValue(board, "next"),
    ...(board.entries || []).slice(-2).map(entry => entry.text)].filter(Boolean).join(" ／ ").slice(0,1100);
  const selected = cards.find(c => c.id === selectedCard);
  if (!selected) return `${name}の議論ボードを一緒に整理して。まず中心に置く論点を決めたい。`;
  const near = links.filter(pair => pair.includes(selected.id)).map(pair => cards.find(c => c.id === pair.find(id => id !== selected.id))).filter(Boolean);
  const context = [selected, ...near].map(c => [`【${cardKinds[c.kind]}】${c.title}`, c.body, c.image?.alt, c.image?.credit?.source,
    ...(c.refs || []).map(ref => `${ref.label}　${ref.target}`)].filter(Boolean).join("\n")).join("\n\n");
  return `${name}の議論「${discussionTitle(board)}」で「${selected.title}」を壁打ちしたい（チームID：${team.id}、議論ID：${discussionId(board)}）。前回までの記録：${recap || "追記なし"}。次のカードは議論の資料です。考えられる別案、未確認の前提、次に確かめる問いを整理して。\n\n${context}`.slice(0, 4000);
}

function drawBoardLinks(stage, board, tree) {
  const positions = tree?.positions || new Map(board.cards.map(c => [c.id, c]));
  stage.querySelector("svg").innerHTML = board.links.map(([a, b]) => {
    const isBranch = tree && (tree.parent.get(a) === b || tree.parent.get(b) === a);
    let from = positions.get(a), to = positions.get(b);
    if (!from || !to) return "";
    if (from.x > to.x) [from, to] = [to, from];
    const y1 = Number(from.y) + cardHeight / 2, y2 = Number(to.y) + cardHeight / 2;
    if (!tree) return `<line x1="${Number(from.x) + cardWidth / 2}" y1="${y1}" x2="${Number(to.x) + cardWidth / 2}" y2="${y2}"/>`;
    const sameColumn = from.x === to.x;
    const x1 = from.x + cardWidth, x2 = to.x + (sameColumn ? cardWidth : 0);
    const mid = sameColumn ? x1 + 48 : (x1 + x2) / 2;
    return `<path class="${isBranch ? "branch" : "related"}" d="M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}"/>`;
  }).join("");
  const points = [...positions.values()];
  if (!tree) {
    const layer = stage.querySelector("svg");
    for (const stroke of board.strokes || []) {
      const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      line.setAttribute("points", strokePoints(stroke)); layer.append(line);
      if (stroke.length) points.push({x:Math.max(...stroke.map(p => p[0])) - cardWidth, y:Math.max(...stroke.map(p => p[1])) - cardHeight});
    }
  }
  stage.style.width = Math.max(0, ...points.map(c => Number(c.x) + cardWidth + 45)) + "px";
  stage.style.height = Math.max(0, ...points.map(c => Number(c.y) + cardHeight + 42)) + "px";
}

function showCard(board, id, focus = false) {
  const card = board.cards.find(c => c.id === id);
  selectedCard = card?.id || null;
  const buttons = $("#boardStage").querySelectorAll("[data-card]");
  for (const b of buttons) {
    const active = b.dataset.card === selectedCard;
    b.setAttribute("aria-pressed", String(active));
    if (active && focus) b.focus({ preventScroll: true });
  }
  const detail = $("#boardDetail");
  if (!card) {
    detail.innerHTML = '<h2>カードの内容</h2><p class="hint">カードを選ぶと、本文と関連する議論を読めます。</p>';
    return;
  }
  const neighbors = board.links.filter(pair => pair.includes(id)).map(pair => board.cards.find(c => c.id === pair.find(k => k !== id))).filter(Boolean);
  const photo = boardPhoto(card), art = boardArtwork(card), credit = photo?.credit;
  detail.innerHTML = `<small>${esc(cardKinds[card.kind])}</small><h2>${esc(card.title)}</h2>
    ${art ? `<button class="detail-photo" data-enlarge aria-label="${esc(photo?.alt || card.title)}を拡大">${art}</button>` : ""}
    ${credit ? `<div class="art-credit"><button class="work-link" data-credit-source>出典：${esc(credit.title)}</button>
      <small>${esc(credit.author || "")} ${credit.licenseUrl ? `<button class="work-link" data-license>${esc(credit.license)}</button>` : esc(credit.license)}</small></div>` : ""}
    <p class="card-body">${esc(card.body || "本文はまだありません。")}</p>
    ${card.refs?.length ? `<h3>資料</h3><ul class="board-ref-list">${card.refs.map((r,i) => `<li><button class="work-link" data-ref="${i}">${esc(r.label || r.target)}</button></li>`).join("")}</ul>` : ""}
    ${neighbors.length ? `<h3>つながっているカード</h3><ul>${neighbors.map(c => `<li><button class="work-link" data-neighbor="${esc(c.id)}">${esc(c.title)}</button></li>`).join("")}</ul>` : ""}
    <div class="board-actions">${DSUI.iconButton("edit", "編集", { data: { boardAction: "edit" } })}
      <button class="ds-btn sm" data-board-action="branch">ここから枝を伸ばす</button>
      <button class="ds-btn sm" data-ai="board">AIと壁打ち</button>
      ${board.layout !== "free" && id !== (board.rootId || board.cards.find(c => c.kind === "chat")?.id || board.cards[0]?.id)
        ? '<button class="ds-btn sm" data-set-root>このカードを起点にする</button>' : ""}</div>`;
}

function moveCard(stage, board, card, button, x, y) {
  card.x = Math.max(0, Math.round(x)); card.y = Math.max(0, Math.round(y));
  button.style.left = card.x + "px"; button.style.top = card.y + "px";
  drawBoardLinks(stage, board);
}

function renderBoard() {
  const team = T(), state = discussionState(team), root = $("#v-board");
  if (state.load === "idle") loadDiscussions(team);
  if (!state.active) { renderDiscussionLibrary(team); return; }
  const board = boardData(team);
  const tree = board.layout === "free" ? null : boardTree(board);
  const previous = root.querySelector(".board-viewport");
  const offset = previous && root.dataset.teamId === team.id && root.dataset.boardId === discussionId(board) ? [previous.scrollLeft, previous.scrollTop] : [0, 0];
  if (!board.cards.some(c => c.id === selectedCard)) selectedCard = null;
  root.dataset.teamId = team.id; root.dataset.boardId = discussionId(board);
  const drawing = !tree && drawingTeamId === T().id;
  root.innerHTML = discussionHeader(board) + `<div class="overview-heading"><h2>議論のつながり</h2><button class="ds-btn primary sm" data-board-action="new">＋ カードを追加</button>
    <div class="ds-seg" role="group" aria-label="ボードの配置"><button data-layout="tree" aria-pressed="${!!tree}">ツリー</button>
    <button data-layout="free" aria-pressed="${!tree}">自由配置</button></div>
    ${!tree ? `<button class="ds-btn sm" data-pen aria-pressed="${drawing}">線を引く</button>
    ${board.strokes?.length ? '<button class="ds-btn sm" data-undo-stroke>最後の手描き線を消す</button>' : ""}
    ${drawing ? '<span class="hint">カードからカードへドラッグして接続。余白には自由に描けます。</span>' : ""}` : ""}
    ${tree && board.links.length ? '<span class="hint">実線は枝、点線は別の枝とのつながり</span>' : ""}</div>
    <div class="board-layout"><div class="board-viewport" role="region" aria-label="議論のキャンバス" tabindex="0">
    <div id="boardStage" data-mode="${tree ? "tree" : "free"}"><svg aria-hidden="true"></svg>
    ${board.cards.map(c => {
      const pos = tree?.positions.get(c.id) || c, art = boardArtwork(c);
      const shape = Object.hasOwn(boardShapes, c.shape) && (c.shape !== "visual" || art) ? c.shape : "card";
      return `<button type="button" class="board-card kind-${esc(c.kind)}${art ? " has-photo" : ""} shape-${shape}${c.image && !c.embed ? " raster" : ""}" style="left:${Number(pos.x)}px;top:${Number(pos.y)}px"
        aria-pressed="false" ${shape === "visual" ? `aria-label="${esc(c.title)}"` : ""} data-card="${esc(c.id)}" ${tree ? "" : 'title="ドラッグ、または Alt と矢印キーで移動"'}>
        ${shape === "visual" ? "" : `<small>${tree?.first === c.id ? "起点 · " : ""}${esc(cardKinds[c.kind])}</small><b>${esc(c.title)}</b>`}
        ${art || `<span>${esc(c.body || "")}</span>`}</button>`;
    }).join("")}
    ${board.cards.length || (!tree && board.strokes?.length) ? "" : '<div class="empty-board"><b>最初の論点を置く</b><p>会議の問いやAIとの壁打ち結果をカードにして、関連する考えを線でつなげます。</p></div>'}</div></div>
    <aside class="ds-card" id="boardDetail"></aside></div>`;
  const stage = $("#boardStage"), viewport = stage.parentElement;
  drawBoardLinks(stage, board, tree); viewport.scrollTo(...offset);
  showCard(board, selectedCard || tree?.first || board.cards[0]?.id);
  root.onclick = event => {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-library-back")) {
      state.active = null; selectedCard = null; drawingTeamId = null; renderBoard(); root.querySelector("input")?.focus(); return;
    }
    if (b.hasAttribute("data-append-discussion")) return discussionDialog(team,board);
    if (b.hasAttribute("data-close-discussion")) {
      b.disabled = true;
      const before = board.closed;
      board.closed = !before;
      saveDiscussion(team,board).then(ok => {
        if (!ok) board.closed = before;
        b.disabled = false;
        if (state.active === discussionId(board) && T() === team && view === "board") renderBoard();
      });
      return;
    }
    if (b.dataset.entrySource) return openBoardReference({target:board.entries.find(entry => entry.id === b.dataset.entrySource)?.source});
    if (b.dataset.layout) {
      if (b.getAttribute("aria-pressed") === "true") return;
      drawingTeamId = null; board.layout = b.dataset.layout; saveDiscussion(team,board); renderBoard();
      $("#boardStage").querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    if (b.hasAttribute("data-pen")) { drawingTeamId = drawing ? null : T().id; renderBoard(); return; }
    if (b.hasAttribute("data-undo-stroke")) { board.strokes.pop(); saveDiscussion(team,board); renderBoard(); return; }
    const current = board.cards.find(c => c.id === selectedCard);
    if (b.hasAttribute("data-set-root") && current) {
      board.rootId = current.id; saveDiscussion(team,board); renderBoard();
      $("#boardStage").querySelector('[aria-pressed="true"]').scrollIntoView({ block: "nearest", inline: "nearest" }); return;
    }
    if (b.hasAttribute("data-ref")) return openBoardReference(current?.refs?.[Number(b.dataset.ref)]);
    if (b.hasAttribute("data-enlarge")) return enlargeBoardArtwork(current);
    if (b.hasAttribute("data-credit-source")) return openBoardReference({target:current?.image?.credit?.source});
    if (b.hasAttribute("data-license")) return openBoardReference({target:current?.image?.credit?.licenseUrl});
    if (b.dataset.card) showCard(board, b.dataset.card);
    if (b.dataset.neighbor) {
      showCard(board, b.dataset.neighbor, true);
      stage.querySelector('[aria-pressed="true"]').scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (b.dataset.boardAction) editBoardCard(b.dataset.boardAction);
  };
  if (tree) return;
  if (drawing) { installBoardPen(stage, T(), board); return; }
  stage.onkeydown = event => {
    const b = event.target.closest("[data-card]");
    const offset = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[event.key];
    if (!b || !event.altKey || !offset) return;
    event.preventDefault();
    const c = board.cards.find(c => c.id === b.dataset.card);
    moveCard(stage, board, c, b, c.x + offset[0], c.y + offset[1]);
    b.scrollIntoView({ block: "nearest", inline: "nearest" }); saveDiscussion(team,board);
  };
  stage.onpointerdown = event => {
    const b = event.target.closest("[data-card]");
    if (!b || event.button !== 0 || !event.isPrimary) return;
    const pointer = event.pointerId, c = board.cards.find(c => c.id === b.dataset.card);
    const x = c.x, y = c.y, sx = event.clientX, sy = event.clientY, left = viewport.scrollLeft, top = viewport.scrollTop;
    showCard(board, c.id); b.setPointerCapture(pointer);
    b.onpointermove = e => {
      if (e.pointerId !== pointer) return;
      moveCard(stage, board, c, b, x + e.clientX - sx + viewport.scrollLeft - left, y + e.clientY - sy + viewport.scrollTop - top);
    };
    b.onlostpointercapture = () => {
      b.onpointermove = b.onlostpointercapture = null;
      if (c.x !== x || c.y !== y) saveDiscussion(team,board);
    };
  };
}

function newCardPosition(cards, parent) {
  const view = $("#boardStage").parentElement;
  const x = parent ? parent.x + cardWidth + 62 : view.scrollLeft + 36;
  let y = parent ? parent.y : view.scrollTop + 36;
  while (cards.some(c => Math.abs(c.x - x) < cardWidth + 16 && Math.abs(c.y - y) < cardHeight + 16)) y += cardHeight + 38;
  return { x, y };
}

function editBoardCard(action) {
  const team = T(), board = boardData(team), selected = board.cards.find(c => c.id === selectedCard);
  const edited = action === "edit" ? selected : null;
  const related = edited ? board.links.filter(pair => pair.includes(edited.id)).flat() : action === "branch" && selected ? [selected.id] : [];
  const others = board.cards.filter(c => c !== edited);
  const dlg = document.createElement("dialog");
  dlg.className = "team-dialog board-editor"; dlg.setAttribute("aria-labelledby", "boardEditorTitle");
  dlg.innerHTML = `<h2 id="boardEditorTitle">${edited ? "カードを編集" : action === "branch" ? "枝を伸ばす" : "カードを追加"}</h2>
    <label class="ds-field">タイトル<input id="cardTitle" class="ds-input" maxlength="140" value="${esc(edited?.title || "")}"></label>
    <fieldset class="card-kinds"><legend>種類</legend>${Object.entries(cardKinds).map(([key, label]) =>
      `<label><input type="radio" name="kind" value="${key}" ${key === (edited?.kind || (action === "branch" ? "idea" : "topic")) ? "checked" : ""}>${label}</label>`).join("")}</fieldset>
    <label class="ds-field">本文<textarea class="ds-input" id="cardBody" rows="5" placeholder="壁打ちの要点や、会議で出た意見を貼り付ける">${esc(edited?.body || "")}</textarea></label>
    <div class="board-media-fields"></div>
    ${others.length ? `<fieldset class="card-links"><legend>つなぐカード</legend>${others.map(c =>
      `<label><input type="checkbox" value="${esc(c.id)}" ${related.includes(c.id) ? "checked" : ""}>${esc(c.title)}</label>`).join("")}</fieldset>` : ""}
    <div class="board-actions"><button class="ds-btn primary sm" data-commit>保存</button><button class="ds-btn sm" data-cancel>キャンセル</button>
      ${edited ? '<button class="ds-btn sm danger" data-remove>削除</button>' : ""}</div>`;
  const readMedia = editBoardMedia(dlg, edited);
  dlg.addEventListener("close", () => dlg.remove(), { once: true });
  document.body.append(dlg); dlg.showModal(); dlg.querySelector("#cardTitle").focus();
  dlg.onclick = event => {
    if (event.target.closest("[data-cancel]")) return dlg.close();
    if (event.target.closest("[data-remove]")) {
      const button = event.target.closest("[data-remove]");
      if (!button.dataset.confirmed) {
        button.dataset.confirmed = "1"; button.textContent = "このカードと線を削除する"; return;
      }
      board.cards = board.cards.filter(c => c !== edited);
      board.links = board.links.filter(pair => !pair.includes(edited.id));
      if (board.rootId === edited.id) delete board.rootId;
      selectedCard = null;
    } else if (event.target.closest("[data-commit]")) {
      const input = dlg.querySelector("#cardTitle"), media = readMedia(); if (!media) return;
      const title = input.value.trim() || (media.shape === "visual" ? media.image?.alt || (media.embed.type.toUpperCase() + " の図") : "");
      if (!title) { input.setCustomValidity("タイトルを入力してください"); input.reportValidity(); input.oninput = () => input.setCustomValidity(""); return; }
      const card = { ...(edited || { id: uid(), ...newCardPosition(board.cards, action === "branch" ? selected : null) }) };
      Object.assign(card, { title, body: dlg.querySelector("#cardBody").value.trim(), kind: dlg.querySelector("[name=kind]:checked").value });
      if (media.image) card.image = media.image; else delete card.image;
      if (media.embed) card.embed = media.embed; else delete card.embed;
      if (media.shape !== "card") card.shape = media.shape; else delete card.shape;
      if (media.refs.length) card.refs = media.refs; else delete card.refs;
      const cards = edited ? board.cards.map(c => c === edited ? card : c) : [...board.cards, card];
      const wanted = new Set([...dlg.querySelectorAll(".card-links input:checked")].map(box => box.value));
      const links = board.links.filter(pair => {
        if (!pair.includes(card.id)) return true;
        return wanted.delete(pair.find(id => id !== card.id));
      });
      for (const id of wanted) links.push([card.id, id]);
      const draft = { ...board, cards, links };
      if (!boardFits(team, draft)) {
        const message = dlg.querySelector('[role="status"]');
        message.textContent = "保存容量に収まりません。画像を外すか資料リンクを使ってください。";
        message.scrollIntoView({block:"nearest"}); return;
      }
      Object.assign(board, draft);
      selectedCard = card.id;
    } else return;
    dlg.close(); saveDiscussion(team,board); renderBoard();
    $("#boardStage").querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
}
