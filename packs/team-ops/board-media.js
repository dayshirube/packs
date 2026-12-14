"use strict";

function boardRefValid(target) {
  if (/^(?:chat:[\w-]+|task:[\w-]+)$/i.test(target)) return true;
  if (/^(?:\/(?!\/)|[a-z]:[\\/])/i.test(target)) return true;
  if (!/^https?:\/\//i.test(target)) return false;
  try { const u = new URL(target); return !!u.hostname && !u.username && !u.password; } catch { return false; }
}

function boardPhoto(card) {
  const photo = card?.image;
  return /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(photo?.src) ? photo : null;
}

async function shrinkBoardImage(file) {
  const raw = await new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const pic = new Image(); pic.src = raw; await pic.decode();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  for (const size of [900, 680, 480, 320]) {
    const scale = Math.min(1, size / Math.max(pic.width, pic.height));
    canvas.width = Math.max(1, Math.round(pic.width * scale)); canvas.height = Math.max(1, Math.round(pic.height * scale));
    ctx.drawImage(pic, 0, 0, canvas.width, canvas.height);
    const src = canvas.toDataURL("image/webp", .82);
    if (src.length <= 32000) return src;
  }
  throw Error("画像を小さくしてから選び直してください。");
}

function editBoardMedia(dialog, card) {
  const photo = boardPhoto(card);
  let src = photo?.src || "", credit = photo?.credit, revision = 0;
  const box = dialog.querySelector(".board-media-fields");
  box.innerHTML = `<div class="board-format">
    <label class="ds-field">形<select class="ds-input" data-shape>${Object.entries(boardShapes).map(([id,name]) => `<option value="${id}" ${card?.shape === id ? "selected" : ""}>${name}</option>`).join("")}</select></label>
    <label class="ds-field">メディア<select class="ds-input" data-media-type><option value="image">写真・ロゴ</option><option value="svg">SVG の図</option><option value="html">HTML の図</option></select></label></div>
    <div class="board-image-edit"><label class="ds-field">画像<input type="file" accept="image/png,image/jpeg,image/webp" data-pick-image></label>
    <div class="ds-field"><label for="boardImageQuery">ウェブで画像を探す</label><span class="image-search-bar"><input id="boardImageQuery" type="search" class="ds-input" data-image-query placeholder="例：陸上競技、running track" maxlength="150"><button type="button" class="ds-btn sm" data-image-search>画像検索</button></span></div>
    <p class="hint" data-search-status aria-live="polite"></p><div class="image-results"></div>
    <img class="board-image-preview" alt="選んだ画像"><label class="ds-field" data-caption>画像の説明<input class="ds-input" value="${esc(photo?.alt || "")}" maxlength="160"></label>
    <button type="button" class="ds-btn sm" data-clear-image>画像を外す</button><small data-credit></small></div>
    <label class="ds-field" data-code-field hidden>図のコード<textarea class="ds-input" data-embed-code rows="5" maxlength="16000"></textarea>
    <span class="hint">SVG または、文字・表・インラインスタイルを使った静的な HTML を貼り付けられます。</span></label>
    <p role="status" class="hint"></p>
    <fieldset class="board-references"><legend>資料リンク</legend><div class="reference-rows"></div>
    <button type="button" class="ds-btn sm" data-add-ref>＋ 資料リンク</button></fieldset>`;
  const picker = box.querySelector("[data-pick-image]"), preview = box.querySelector("img"), caption = box.querySelector("[data-caption]"),
    clear = box.querySelector("[data-clear-image]"), commit = dialog.querySelector("[data-commit]"), status = box.querySelector('[role="status"]');
  const type = box.querySelector("[data-media-type]"), code = box.querySelector("[data-embed-code]");
  type.value = card?.embed?.type || "image"; code.value = card?.embed?.code || "";
  function refresh() {
    box.querySelector(".board-image-edit").hidden = type.value !== "image";
    box.querySelector("[data-code-field]").hidden = type.value === "image";
    box.querySelector("[data-credit]").textContent = src && credit ? [credit.author,credit.license].filter(Boolean).join(" · ") : "";
    preview.hidden = caption.hidden = clear.hidden = !src;
    if (src) preview.src = src; else preview.removeAttribute("src");
  }
  type.onchange = refresh;
  setupBoardSearch(box, (data, source) => {
    revision++; commit.disabled = false; src = data; credit = source; picker.value = ""; status.textContent = "";
    caption.querySelector("input").value = source.title; refresh();
  });
  picker.onchange = async () => {
    const file = picker.files[0]; if (!file) return;
    const version = ++revision;
    commit.disabled = true; status.textContent = "画像を読み込み中…";
    try {
      const data = await shrinkBoardImage(file);
      if (version !== revision) return;
      credit = null; src = data; caption.querySelector("input").value = file.name.replace(/\.[^.]+$/, "");
      status.textContent = ""; refresh();
    } catch { if (version === revision) status.textContent = "画像を読めませんでした。PNG・JPEG・WebPを選んでください。"; }
    finally { if (version === revision) commit.disabled = false; }
  };
  clear.onclick = () => { revision++; commit.disabled = false; src = ""; credit = null; picker.value = ""; status.textContent = ""; refresh(); };
  refresh();
  const rows = box.querySelector(".reference-rows");
  function addRef(ref = {}) {
    const row = document.createElement("div");
    row.className = "ref-edit";
    row.innerHTML = `<label class="ds-field">資料名<input class="ds-input" value="${esc(ref.label || "")}" maxlength="160"></label>
      <label class="ds-field">リンク先<input class="ds-input" value="${esc(ref.target || "")}" placeholder="URL・資料の絶対パス・chat:会話ID・task:タスクID"></label>
      <button type="button" class="ds-btn sm">外す</button>`;
    row.querySelector("button").onclick = () => row.remove(); rows.append(row);
    return row;
  }
  (card?.refs || []).forEach(addRef);
  box.querySelector("[data-add-ref]").onclick = () => addRef().querySelector("input").focus();
  return () => {
    const refs = [];
    for (const row of rows.children) {
      const [label, url] = row.querySelectorAll("input"), target = url.value.trim();
      if (!target && !label.value.trim()) continue;
      if (!boardRefValid(target)) {
        url.setCustomValidity("資料のURL、絶対パス、チャットまたはタスクIDを入力してください。"); url.reportValidity();
        url.oninput = () => url.setCustomValidity(""); return null;
      }
      refs.push({ label: label.value.trim() || target.split(/[\\/]/).filter(Boolean).at(-1), target });
    }
    const shape = box.querySelector("[data-shape]").value;
    const embed = type.value === "image" ? null : boardEmbed(type.value, code.value.trim());
    if (type.value !== "image" && !embed) {
      status.textContent = "表示できる図のコードを入力してください。"; code.focus(); return null;
    }
    const image = type.value === "image" && src ? {src, alt:caption.querySelector("input").value.trim() || "添付画像", ...(credit ? {credit} : {})} : null;
    if (shape === "visual" && !image && !embed) {
      status.textContent = "画像・図だけの形には、写真か図を追加してください。"; status.scrollIntoView({block:"nearest"}); return null;
    }
    return {image, embed, shape, refs};
  };
}

async function openBoardReference(ref) {
  if (!ref || !boardRefValid(ref.target)) return;
  try {
    if (ref.target.startsWith("task:")) await DayShirube.call("ui.openTask", { id: ref.target.slice(5) });
    else await DayShirube.call("ui.openReference", { target: ref.target });
  } catch (e) { DSUI.toast("資料を開けませんでした。" + e.message); }
}
