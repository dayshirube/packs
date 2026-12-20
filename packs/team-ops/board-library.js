"use strict";

// 既存の図は team.board に残す。追加した議論は1件ずつ別の JSON に保存する。
const originalDiscussion = "original";
const discussionTeams = new Map();

function discussionState(team) {
  if (!discussionTeams.has(team.id)) discussionTeams.set(team.id, {
    records: new Map(), saved: new Map(), writes: new Map(), load: "idle",
    active: null, query: "", filter: "all",
  });
  return discussionTeams.get(team.id);
}

function discussionBoards(team) {
  const boards = [...discussionState(team).records.values()];
  if (team.board) boards.unshift(team.board);
  return boards;
}

function discussionId(board) { return board.discussionId || originalDiscussion; }
function discussionTitle(board) {
  return board.title || board.cards.find(c => c.kind === "chat")?.title || board.cards[0]?.title || "これまでの議論";
}
function discussionDate(at) {
  return at ? new Date(at).toLocaleDateString("ja-JP", {year:"numeric", month:"numeric", day:"numeric"}) : "";
}
function boardData(team) {
  const state = discussionState(team);
  return state.records.get(state.active) || team.board || {cards:[], links:[]};
}

async function loadDiscussions(team) {
  const state = discussionState(team);
  if (state.load !== "idle") return;
  state.load = "loading";
  try {
    const records = await DayShirube.call("store.list", {group: team.id});
    for (const [key, board] of Object.entries(records)) {
      if (board?.discussionId === key && Array.isArray(board.cards) && Array.isArray(board.links)) {
        if (!state.saved.has(key)) state.records.set(key, board);
      }
    }
    state.load = "ready";
  } catch (e) { state.load = "error"; state.message = e.message; }
  if (T()?.id === team.id && ["board","cases"].includes(view)) render();
}

// 一覧では文章と関連先だけを読む。選んだ議論の画像・手描き線を開くときに取り込む。
function packDiscussion(board) {
  const {strokes, cards, ...rest} = board, artwork = {};
  const index = {...rest, cards:cards.map(card => {
    const {image, embed, ...text} = card;
    if (image || embed) artwork[card.id] = {...(image && {image}), ...(embed && {embed})};
    return text;
  })};
  return {index, artwork, ...(strokes && {strokes})};
}

function saveDiscussion(team, board) {
  board.updatedAt = new Date().toISOString();
  if (!board.discussionId) { team.board = board; return save(true); }
  const state = discussionState(team), key = board.discussionId, value = structuredClone(packDiscussion(board));
  const writing = (state.writes.get(key) || Promise.resolve()).then(async () => {
    try {
      await DayShirube.call("store.set", {group:team.id, key, value, expected:state.saved.get(key) ?? null});
      state.saved.set(key, value);
      return true;
    } catch (e) {
      DSUI.toast("議論を保存できませんでした。" + e.message);
      return false;
    }
  });
  state.writes.set(key, writing);
  return writing;
}

async function openDiscussion(team, board, cardId) {
  const state = discussionState(team), key = discussionId(board);
  const request = Symbol(); state.openRequest = request;
  if (board.discussionId && !state.saved.has(key)) {
    try {
      const value = await DayShirube.call("store.get", {group:team.id, key});
      if (T() !== team || state.openRequest !== request || !["board","cases"].includes(view)) return;
      if (!value?.index) throw Error("保存された議論が見つかりません");
      const index = value.index;
      board = {...index, cards:index.cards.map(c => ({...c,...value.artwork?.[c.id]})), ...(value.strokes && {strokes:value.strokes})};
      state.saved.set(key, value); state.records.set(key, board);
    } catch (e) { DSUI.toast("議論を開けませんでした。" + e.message); return; }
  }
  state.active = key;
  selectedCard = cardId || board.rootId || board.cards[0]?.id || null;
  drawingTeamId = null;
  go("board");
  const active = $("#boardStage")?.querySelector('[aria-pressed="true"]');
  if (cardId && active) { active.focus({preventScroll:true}); active.scrollIntoView({block:"nearest",inline:"nearest"}); }
  else $("#v-board [data-library-back]")?.focus({preventScroll:true});
}

function latestDiscussionValue(board, field) {
  const entries = board.entries || [];
  for (let i = entries.length-1; i >= 0; i--) if (entries[i][field]) return entries[i][field];
  if (field === "decision") return board.cards.findLast(c => c.kind === "decision")?.title || "";
  return "";
}

const discussionFold = text => String(text || "").normalize("NFKC").toLocaleLowerCase();
function discussionMatch(board, query) {
  if (!query) return {text:""};
  const contains = value => discussionFold(value).includes(query);
  if (contains(discussionTitle(board))) return {text:""};
  for (const entry of [...(board.entries || [])].reverse())
    for (const value of [entry.text,entry.decision,entry.next,entry.source])
      if (contains(value)) return {text:value, entry:entry.id};
  for (const card of board.cards)
    for (const value of [card.title,card.body,...(card.refs || []).flatMap(r => [r.label,r.target])])
      if (contains(value)) return {text:value, card:card.id};
  return null;
}

function renderDiscussionResults(team) {
  const state = discussionState(team), query = discussionFold(state.query.trim());
  const matches = discussionBoards(team).filter(b => state.filter === "all" || (b.closed ? "closed" : "open") === state.filter)
    .map(board => ({board, hit:discussionMatch(board, query)})).filter(x => x.hit)
    .sort((a,b) => (b.board.updatedAt || "").localeCompare(a.board.updatedAt || ""));
  const list = $("#discussionResults");
  list.innerHTML = matches.map(({board,hit}) => {
    const next = latestDiscussionValue(board, "next"), decision = latestDiscussionValue(board, "decision");
    const last = board.entries?.at(-1);
    let preview = hit.text || next || decision || last?.text || board.cards[0]?.body || "";
    if (hit.text && query) {
      const pos = discussionFold(preview).indexOf(query);
      if (pos > 35) preview = "…" + preview.slice(pos-30);
    }
    const label = hit.text ? "一致した記録" : next ? "次に話すこと" : decision ? "決定" : last ? "前回の記録" : "";
    return `<button type="button" class="discussion-tile" data-discussion="${esc(discussionId(board))}" data-hit-card="${esc(hit.card || "")}" data-hit-entry="${esc(hit.entry || "")}">
      <span class="discussion-meta"><span class="discussion-status" data-closed="${!!board.closed}">${board.closed ? "ひと区切り" : "検討中"}</span>
      ${board.updatedAt ? '<time>' + esc(discussionDate(board.updatedAt)) + ' 更新</time>' : ""}</span>
      <strong>${esc(discussionTitle(board))}</strong>
      ${preview ? '<span class="discussion-preview">' + (label ? '<b>' + label + '</b>　' : '') + esc(preview) + '</span>' : ""}
      <small>カード ${board.cards.length}枚 · 追記 ${board.entries?.length || 0}件</small></button>`;
  }).join("");
  if (!matches.length) list.textContent = query || state.filter !== "all" ? "条件に合う議論はありません。" : state.load === "ready" ? "最初の議論を作成できます。" : "";
  $("#discussionCount").textContent = matches.length + "件";
}

function renderDiscussionLibrary(team) {
  const state = discussionState(team), root = $("#v-board");
  root.innerHTML = `<div class="discussion-library">
    <div class="discussion-tools"><label class="discussion-search">議論を探す<input class="ds-input" type="search" placeholder="テーマ・本文・決定・資料名" value="${esc(state.query)}"></label>
    <div class="ds-seg" role="group" aria-label="議論の状態">${[["all","すべて"],["open","検討中"],["closed","ひと区切り"]].map(([id,name]) => `<button data-discussion-filter="${id}" aria-pressed="${state.filter===id}">${name}</button>`).join("")}</div>
    <button class="ds-btn primary" data-new-discussion ${state.load === "ready" ? "" : "disabled"}>＋ 新しい議論</button></div>
    <div class="discussion-result-heading"><h2>保存した議論</h2><span id="discussionCount" aria-live="polite"></span></div>
    ${state.load === "loading" ? (DSUI.loading?.("cards", "議論を読み込み中…") ?? "<p role=\"status\">議論を読み込み中…</p>") : state.load === "error" ? '<p role="alert">議論を読み込めませんでした。 ' + esc(state.message) + ' <button class="work-link" data-discussion-retry>再試行</button></p>' : ""}
    <div id="discussionResults"></div></div>`;
  renderDiscussionResults(team);
  root.querySelector("input").oninput = e => { state.query = e.target.value; renderDiscussionResults(team); };
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-new-discussion")) { state.openRequest = null; return discussionDialog(team); }
    if (b.hasAttribute("data-discussion-retry")) { state.load = "idle"; renderBoard(); return; }
    if (b.dataset.discussionFilter) {
      state.filter = b.dataset.discussionFilter; renderDiscussionLibrary(team);
      root.querySelector('[aria-pressed="true"]').focus(); return;
    }
    if (b.dataset.discussion) {
      const board = discussionBoards(team).find(item => discussionId(item) === b.dataset.discussion);
      if (board) {
        await openDiscussion(team,board,b.dataset.hitCard);
        if (state.active !== discussionId(board)) return;
        if (b.dataset.hitEntry) {
          const entry = root.querySelector('[data-entry-id="' + CSS.escape(b.dataset.hitEntry) + '"]');
          if (entry) { entry.closest("details").open = true; entry.focus(); }
        }
      }
    }
  };
}

function discussionHeader(board) {
  const next = latestDiscussionValue(board,"next"), decision = latestDiscussionValue(board,"decision");
  const entries = [...(board.entries || [])].reverse();
  return `<div class="discussion-header"><button class="work-link" data-library-back>← 議論一覧</button>
    <div class="discussion-heading"><h1>${esc(discussionTitle(board))}</h1><div class="board-actions">
    <button class="ds-btn primary" data-append-discussion>続きを記録</button>
    <button class="ds-btn sm" data-close-discussion>${board.closed ? "検討を再開" : "ひと区切りにする"}</button></div></div>
    ${entries[0]?.text ? '<p class="discussion-last"><b>前回の記録</b>　' + esc(entries[0].text) + '</p>' : ""}
    ${decision || next ? '<dl class="discussion-recap">' + (decision ? '<div><dt>決まったこと</dt><dd>' + esc(decision) + '</dd></div>' : '') +
      (next ? '<div><dt>次に話すこと</dt><dd>' + esc(next) + '</dd></div>' : '') + '</dl>' : ""}
    ${entries.length ? `<details class="discussion-history"><summary>議論の記録（${entries.length}）</summary>
      <ol>${entries.map(entry => `<li tabindex="-1" data-entry-id="${esc(entry.id)}"><time>${esc(discussionDate(entry.at))}</time>
        ${entry.text ? "<p>" + esc(entry.text) + "</p>" : ""}${entry.decision ? "<p><b>決定</b>　" + esc(entry.decision) + "</p>" : ""}
        ${entry.next ? "<p><b>次回</b>　" + esc(entry.next) + "</p>" : ""}
        ${entry.source ? '<button class="work-link" data-entry-source="' + esc(entry.id) + '">元の資料・会話を開く</button>' : ""}</li>`).join("")}</ol></details>` : ""}</div>`;
}

function discussionDialog(team, board) {
  const dlg = document.createElement("dialog");
  dlg.className = "team-dialog discussion-dialog"; dlg.setAttribute("aria-labelledby","discussionTitle");
  const field = (label,key,rows=0) => `<label class="ds-field">${label}${rows ? '<textarea rows="'+rows+'" class="ds-input" name="'+key+'"></textarea>' : '<input class="ds-input" name="'+key+'" maxlength="'+(key==="title" ? 140 : 4096)+'">'}</label>`;
  dlg.innerHTML = `<h2 id="discussionTitle">${board ? "続きを記録" : "新しい議論"}</h2>
    ${board ? "" : field("テーマ","title")}${field(board ? "話したこと" : "最初の問い・背景","text",3)}
    ${board ? field("決まったこと","decision",2) + field("次に話すこと","next",2) : ""}
    ${field("元の資料・会話（任意）","source")}<p class="hint">URL、資料の絶対パス、chat:会話ID、task:タスクID</p>
    <p role="alert"></p><div class="board-actions"><button class="ds-btn primary" data-record>保存</button>
    <button class="ds-btn" data-cancel>キャンセル</button></div>`;
  const value = key => dlg.querySelector('[name="'+key+'"]')?.value.trim() || "";
  document.body.append(dlg); dlg.showModal(); dlg.querySelector("input,textarea").focus();
  dlg.addEventListener("close", () => dlg.remove(), {once:true});
  const cancel = dlg.querySelector("[data-cancel]");
  dlg.addEventListener("cancel", e => { if (cancel.disabled) e.preventDefault(); });
  dlg.onclick = async e => {
    if (e.target.closest("[data-cancel]")) return dlg.close();
    const b = e.target.closest("[data-record]"); if (!b || b.disabled) return;
    const source = value("source"), text = value("text"), decision = value("decision"), next = value("next");
    const alert = dlg.querySelector('[role="alert"]');
    if ((!board && !value("title")) || (board && !(text || decision || next))) {
      alert.textContent = board ? "話したこと・決定・次回のいずれかを入力してください。" : "テーマを入力してください。"; return;
    }
    if (source && !boardRefValid(source)) { alert.textContent = "資料または会話のリンクを確認してください。"; return; }
    const at = new Date().toISOString();
    let draft;
    if (board) {
      draft = {...board, entries:[...(board.entries || []), {id:uid(),at,text,decision,next,source}],closed:false};
    } else {
      const id = uid(), root = {id:uid(), title:value("title"), body:text, kind:"topic", x:36,y:36};
      if (source) root.refs = [{label:"元の資料・会話",target:source}];
      draft = {discussionId:id,title:root.title,createdAt:at,rootId:root.id,cards:[root],links:[],entries:[]};
    }
    if (!boardFits(team,draft)) { alert.textContent = "この議論の保存容量を超えます。資料はリンクで残してください。"; return; }
    b.disabled = cancel.disabled = true;
    const previous = team.board;
    if (!await saveDiscussion(team,draft)) {
      if (!draft.discussionId) team.board = previous;
      alert.textContent = "保存できませんでした。入力内容はここに残っています。"; b.disabled = cancel.disabled = false; return;
    }
    if (draft.discussionId) discussionState(team).records.set(draft.discussionId, draft);
    if (dlg.open) dlg.close();
    openDiscussion(team,draft);
  };
}
