/* パックの作り方の見本: 画面で動かしている関数そのものを、右に「コード」として見せる。
 * どの関数も、ほかの関数に頼らない（DSUI と DayShirube だけで書いてある）ので、そのまま写して使える。 */
"use strict";

// ① 部品: 本体と同じ見た目の部品（DSUI）で、切り替え・札・数・入力・確かめる・知らせる
function demoParts(el) {
  el.innerHTML = `
    <div class="ds-h">表示の切り替え</div><div data-seg></div>
    <div class="ds-h">札で絞り込む</div><div data-chips></div>
    <div class="ds-h">数を増やす・減らす</div>${DSUI.stepper({ value: 25, min: 5, max: 90, step: 5, unit: "分" })}
    <div class="ds-bar">
      <button type="button" class="ds-btn primary" data-act="dialog">1件を足す</button>
      <button type="button" class="ds-btn danger" data-act="confirm">消す</button>
      <button type="button" class="ds-btn" data-act="toast">知らせる</button>
    </div>
    <p class="ds-muted" data-out>操作すると、ここに結果が出ます</p>`;
  const out = (text) => { el.querySelector("[data-out]").textContent = text; };

  DSUI.seg(el.querySelector("[data-seg]"), {
    items: [{ value: "day", label: "日" }, { value: "week", label: "週" }, { value: "month", label: "月" }],
    onChange: (v) => out(`切り替え: ${v}`),
  });
  DSUI.chips(el.querySelector("[data-chips]"), {
    multi: true, items: [{ value: "work", label: "仕事" }, { value: "study", label: "学び" }, { value: "home", label: "家" }],
    onChange: (vs) => out(`札: ${vs.join("・") || "なし"}`),
  });
  el.addEventListener("change", (e) => { if (e.target.closest(".ds-stepper")) out(`数: ${e.target.value} 分`); });

  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "dialog") {   // <form> と prompt() は枠の中で使えないので、入力は DSUI.dialog
      const v = await DSUI.dialog({ title: "本を足す", ok: "足す", fields: [
        { name: "title", label: "書名", required: true },
        { row: [{ name: "pages", label: "ページ", type: "number", min: 1 },
                { name: "kind", label: "種類", type: "select", options: [{ value: "paper", label: "紙" }, { value: "ebook", label: "電子" }] }] },
      ] });
      out(v ? `足した: ${v.title}（${v.pages ?? "?"}ページ・${v.kind}）` : "キャンセルした");
    }
    if (act === "confirm") {   // confirm() の代わり
      out(await DSUI.confirm("この記録を消しますか？", { ok: "消す", danger: true }) ? "消した" : "やめた");
    }
    if (act === "toast") DSUI.toast("保存しました", { undo: () => out("元に戻した") });
  });
}

// ② タスクを読む: pack.yaml の permissions に tasks を書くと、tasks.list で読める（書き換えはできない）
async function demoTasks(el) {
  let tasks;
  try {
    tasks = await DayShirube.call("tasks.list");
  } catch (e) {   // 権限が無い・古い本体などで読めないとき
    el.innerHTML = DSUI.empty({ title: "タスクを読めません", body: e.message });
    return;
  }
  const open = tasks.filter((t) => !["done", "dropped"].includes(t.status));
  const count = (status) => open.filter((t) => t.status === status).length;
  const order = { doing: 0, todo: 1, waiting: 2 };
  const top = open.sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3)
    || String(a.due || "9999").localeCompare(String(b.due || "9999"))).slice(0, 5);

  el.innerHTML = `
    <div class="ds-kpis">
      <div class="ds-kpi"><span>進行中</span><b>${count("doing")}</b></div>
      <div class="ds-kpi"><span>未着手</span><b>${count("todo")}</b></div>
      <div class="ds-kpi"><span>待ち</span><b>${count("waiting")}</b></div>
    </div>
    ${top.length ? `<div class="ds-h">次に見るタスク <small>押すと開く</small></div>
      <ul class="hl-tasks">${top.map((t) => `<li><button type="button" data-id="${DSUI.esc(t.id)}">
        <b>${DSUI.esc(t.id)}</b><span>${DSUI.esc(t.title)}</span>${t.due ? `<small>期限 ${DSUI.esc(DSUI.date.md(t.due))}</small>` : ""}</button></li>`).join("")}</ul>`
      : DSUI.empty({ title: "終わっていないタスクはありません" })}`;

  el.onclick = async (e) => {
    const id = e.target.closest("[data-id]")?.dataset.id;
    if (id && !(await DSUI.openTask(id))) DSUI.toast("タスクが見つかりません", { kind: "warn" });
  };
}

// ③ 保存する: パックごとの保存先（data/pack-store/<id>.json。256KB まで）。AI も同じファイルを読み書きする
async function demoStore(el) {
  let saved = await DayShirube.call("store.get");   // 初めては null
  const current = () => ({ v: 1, visits: 0, notes: [], ...(saved || {}) });

  // 読んだ値を expected に渡すと、別の画面・AI が先に書いていたら保存が止まる。そのときは読み直して、同じ変更をかけ直す
  async function save(change) {
    for (let i = 0; i < 2; i++) {
      const next = structuredClone(current());
      change(next);
      try {
        saved = await DayShirube.call("store.set", { value: next, expected: saved });
        return draw();
      } catch (e) {
        if (i) throw e;
        saved = await DayShirube.call("store.get");
        DSUI.toast("別の画面で変わっていたので、読み直してから保存しました", { kind: "warn" });
      }
    }
  }
  function draw() {
    const d = current();
    el.innerHTML = `
      <div class="ds-bar"><span>この画面を開いたのは <b>${d.visits}</b> 回目</span><span class="ds-spacer"></span>
        <button type="button" class="ds-btn sm primary" data-act="add">メモを足す</button></div>
      ${d.notes.length ? `<ul class="hl-notes">${d.notes.map((n) => `<li><span>${DSUI.esc(n.text)}</span>
        <button type="button" class="ds-btn icon ghost sm" data-del="${DSUI.esc(n.id)}" aria-label="消す">×</button></li>`).join("")}</ul>`
        : DSUI.empty({ title: "メモはまだありません", body: "足すと保存先に書かれ、開き直しても残ります" })}
      <div class="ds-bar"><button type="button" class="ds-btn sm" data-act="race">別の画面が先に書いたときを試す</button></div>
      <div class="ds-h">保存先の中身</div><pre class="hl-json">${DSUI.esc(JSON.stringify(d, null, 1))}</pre>`;
  }

  el.onclick = async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act, del = e.target.closest("[data-del]")?.dataset.del;
    if (act === "add") {
      const text = await DSUI.ask({ title: "メモを足す", label: "メモ", singleLine: true });
      if (text) await save((d) => d.notes.push({ id: Date.now().toString(36), text }));
    }
    if (del) {
      const gone = current().notes.find((n) => n.id === del);
      await save((d) => { d.notes = d.notes.filter((n) => n.id !== del); });
      DSUI.toast("消しました", { undo: () => save((d) => d.notes.push(gone)) });
    }
    if (act === "race") {   // 別の画面（スマホ・AI）が先に書いたふりをする
      const stale = saved;
      await DayShirube.call("store.set", { value: { ...current(), notes: [...current().notes, { id: "other", text: "別の画面で足したメモ" }] } });
      saved = stale;   // この画面は古い値のまま
      await save((d) => d.notes.push({ id: Date.now().toString(36), text: "この画面で足したメモ" }));
    }
  };
  await save((d) => { d.visits += 1; });   // 開いた回数を数える
}

// ④ AI に頼む: DSUI.chat で依頼文を渡す。枠の中では本人が確かめてからチャットの下書きに入る（勝手には送らない）
async function demoChat(el) {
  const saved = (await DayShirube.call("store.get")) || {};
  const notes = (saved.notes || []).map((n) => `- ${n.text}`);
  const text = notes.length
    ? `パックに保存したメモです。今週やる順番を考えて、理由を一言ずつ添えてください。\n${notes.join("\n")}`
    : "パックの作り方を教えてください。タスクを読んで、今日やることを1つ選ぶ画面を作りたいです。";
  el.innerHTML = `
    <div class="ds-h">送る依頼文 <small>${notes.length ? "③のメモから作った" : "③でメモを足すと、メモから作る"}</small></div>
    <pre class="hl-draft">${DSUI.esc(text)}</pre>
    <div class="ds-bar"><button type="button" class="ds-btn primary" data-act="chat">AI に頼む</button>
      <button type="button" class="ds-btn" data-act="copy">コピー</button></div>`;
  el.onclick = async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "chat" && await DSUI.chat(text, { title: "パックからの依頼" })) DSUI.toast("チャットの下書きに入れました");
    if (act === "copy") DSUI.copy(text, "依頼文をコピーしました");
  };
}
