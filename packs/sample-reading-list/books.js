"use strict";

const books = document.querySelector("#books");
let snapshot = null;

function paint() {
  const items = snapshot?.items || [];
  books.innerHTML = items.map(book => `
    <section class="ds-card">
      <div class="ds-bar">
        <h2 class="ds-h">${DSUI.esc(book.title)}</h2>
        <button type="button" class="ds-btn" data-edit="${DSUI.esc(book.id)}">理由を直す</button>
      </div>
      <p class="ds-muted">${DSUI.esc(book.note || "理由なし")}</p>
    </section>`).join("");
  if (!items.length) books.innerHTML = DSUI.empty({ title: "読書候補はまだありません", body: "チャットで次に読みたい本を伝えてください。" });
}

books.addEventListener("click", async event => {
  const edit = event.target.closest("[data-edit]");
  if (!edit) return;
  const expected = snapshot;
  const book = expected.items.find(item => item.id === edit.dataset.edit);
  await DSUI.dialog({
    title: "読む理由を直す",
    ok: "保存",
    fields: [{ name: "note", label: "読む理由", value: book.note || "" }],
    async onSave({ note }) {
      const value = { ...expected, items: expected.items.map(item => item.id === book.id ? { ...item, note } : item) };
      snapshot = await DayShirube.call("store.set", { value, expected });
      paint();
    },
  });
});

async function boot() {
  await DSUI.theme();
  snapshot = await DayShirube.call("store.get");
  paint();
}
boot();
