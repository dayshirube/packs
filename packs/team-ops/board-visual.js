"use strict";

const boardShapes = { card: "四角", oval: "楕円", visual: "画像・図だけ" };

function boardEmbed(type, code) {
  if (!code || code.length > 16000) return null;
  if (type === "svg") {
    const doc = new DOMParser().parseFromString(code, "image/svg+xml");
    const root = doc.documentElement;
    if (root.localName === "svg" && !doc.querySelector("parsererror")) {
      if (!root.namespaceURI) root.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      return { type, code: new XMLSerializer().serializeToString(root) };
    }
  }
  if (type === "html") {
    const fragment = cleanBoardHtml(code);
    if (fragment.childElementCount || fragment.textContent.trim()) return { type, code };
  }
  return null;
}

// 再構成した静的な要素だけを Shadow DOM に置き、図とボードのスタイルを分ける。
function cleanBoardHtml(code) {
  const template = document.createElement("template");
  template.innerHTML = code;
  const result = document.createDocumentFragment();
  const tags = new Set("article section div p span h1 h2 h3 h4 b strong i em small ul ol li br hr table thead tbody tr td th".split(" "));
  const props = /^(color|background-color|border(?:-(?:width|radius|color|style|(?:top|right|bottom|left)-(?:width|color|style)|(?:top|bottom)-(?:right|left)-radius))?|padding(?:-(?:top|right|bottom|left))?|margin(?:-(?:top|right|bottom|left))?|(?:row-|column-)?gap|display|flex(?:-direction|-wrap)?|align-items|justify-content|font-size|font-weight|line-height|text-align|width|height)$/;
  function copy(parent, node) {
    if (node.nodeType === Node.TEXT_NODE) { parent.append(node.textContent); return; }
    if (!tags.has(node.localName) || node.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
    const el = document.createElement(node.localName);
    for (const key of node.style) {
      const value = node.style.getPropertyValue(key);
      if (props.test(key) && !/[\\@]|url\s*\(|var\s*\(/i.test(value)) el.style.setProperty(key, value);
    }
    for (const child of node.childNodes) copy(el, child);
    parent.append(el);
  }
  for (const child of template.content.childNodes) copy(result, child);
  return result;
}

customElements.define("board-html", class extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const shadow = this.attachShadow({mode: "open"});
    const style = document.createElement("style");
    style.textContent = ":host{display:block;overflow:hidden;contain:content;pointer-events:none}*{box-sizing:border-box}h1,h2,h3,h4,p,ul,ol{margin:0}table{border-collapse:collapse}";
    shadow.append(style, cleanBoardHtml(this.dataset.code || ""));
  }
});

function boardArtwork(card) {
  const embed = card?.embed, alt = esc(card?.title || "図");
  if (embed?.type === "svg") return `<img src="data:image/svg+xml;charset=utf-8,${esc(encodeURIComponent(embed.code))}" alt="${alt}">`;
  if (embed?.type === "html") return `<board-html role="img" aria-label="${alt}" data-code="${esc(embed.code)}"></board-html>`;
  const photo = boardPhoto(card);
  return photo ? `<img src="${esc(photo.src)}" alt="${esc(photo.alt)}">` : "";
}

function enlargeBoardArtwork(card) {
  const dlg = document.createElement("dialog"), caption = boardPhoto(card)?.alt || card.title;
  dlg.className = "team-dialog board-lightbox"; dlg.setAttribute("aria-label", caption);
  dlg.innerHTML = `${boardArtwork(card)}<p>${esc(caption)}</p><button class="ds-btn sm">閉じる</button>`;
  dlg.querySelector("button").onclick = () => dlg.close();
  dlg.addEventListener("close", () => dlg.remove(), { once: true });
  document.body.append(dlg); dlg.showModal();
}

