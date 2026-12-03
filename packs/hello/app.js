/* 見本の画面の組み立て: 段ごとに「動かす」と「コード」（lessons.js の関数そのもの）を並べる。 */
"use strict";
(() => {
  const { esc } = DSUI;
  const PACK_YAML = `id: my-pack                # フォルダ名と同じ。英小文字・数字・ハイフン
name: 自分のパック
description: 何が分かる・続くようになるかを一言で
version: "1.0.0"
author: あなたの名前
icon: "M4 6h16M4 12h16M4 18h10"   # 24×24 の線画（SVG の path）
screens:
  - {route: my-pack, title: 自分のパック, file: index.html, group: record}
permissions: [tasks]      # 使う窓口に合わせて（tasks・network）`;
  const HEAD = `<link rel="stylesheet" href="/pack-ui.css">
<script defer src="/pack-sdk.js"></script>
<script defer src="/pack-ui.js"></script>
<script defer src="main.js"></script>

// main.js
(async () => {
  await DSUI.theme();            // 本体の色・明暗を当てる（最初に1回）
  // ここから画面を作る
})();`;

  const STEPS = [
    { value: "start", label: "はじめに", lead: "パックは、画面（HTML）・保存先・AI の手順（スキル）のまとまりです。画面は枠の中で動き、本体とは窓口だけでやりとりします。" },
    { value: "parts", label: "① 部品", fn: demoParts, lead: "見た目と動きは本体の部品（DSUI）にそろえます。素の <input>・alert()・confirm()・<form> の送信は枠の中で使えないので、部品を使います。",
      points: ["入力は DSUI.dialog（欄の並び・必須・数の範囲・保存の失敗を枠の中で出す）", "消す前は DSUI.confirm、消したあとは DSUI.toast の「元に戻す」", "数は DSUI.stepper（ブラウザの小さな矢印は使わない）"] },
    { value: "tasks", label: "② タスクを読む", fn: demoTasks, lead: "pack.yaml の permissions に tasks を書くと、本体のタスクと大枠を読めます。書き換えはできません（変えるのは AI か本体の画面）。",
      points: ["読めないとき（権限なし・古い本体）の表示を用意する", "タスクを開くのは DSUI.openTask。画面の中で詳しく作り直さない", "HTML に入れる文字は必ず DSUI.esc を通す"] },
    { value: "store", label: "③ 保存する", fn: demoStore, lead: "パックごとの保存先に JSON を1つ置けます。AI（パックのスキル）も同じファイルを読み書きするので、形はスキルに例つきで書きます。",
      points: ["読んだ値を expected に渡し、先に書かれていたら読み直して同じ変更をかけ直す", "形を変えるときは v を上げ、古い形も読めるようにする", "件数が多いものは records の権限で1件ずつの記録にする"] },
    { value: "chat", label: "④ AI に頼む", fn: demoChat, lead: "入力は画面より AI に任せます。画面からは、まとまった依頼文を DSUI.chat で渡すだけ。右下の「AI と話す」は本体が出すので、汎用の「AI に聞く」ボタンは要りません。",
      points: ["依頼文は本人が確かめてから下書きに入る（勝手に送らない）", "AI がデータを書いたら、画面を開き直すと見える", "スキル（skills/<id>/SKILL.md）に、頼まれ方・データの形・書く前に見せる約束を書く"] },
  ];

  // コードの表示（コメントだけ薄くする）
  const code = (src) => esc(src).split("\n").map((line) => {
    const i = line.search(/(^|\s)(\/\/|#)\s/);
    return i < 0 ? line : `${line.slice(0, i)}<i>${line.slice(i)}</i>`;
  }).join("\n");
  const source = (fn) => String(fn);

  const built = new Set();
  function startPage() {
    return `<div class="hl-start">
      <div class="ds-card"><div class="ds-h">作る流れ</div>
        <ol class="hl-flow">
          <li><b>相談して決める</b><span>目的・データ・AI にしてほしいこと・画面で見ること。チャットで「〇〇のパックを作りたい」と頼むと、AI（/make-pack）が案を出します</span></li>
          <li><b>雛形を作る</b><code>python3 tools/tasks.py pack new my-pack "自分のパック"</code></li>
          <li><b>画面とスキルを書く</b><span>このあとの①〜④。画面は見る・1件を直すが中心、入力は AI に</span></li>
          <li><b>確かめて入れる</b><code>python3 tools/tasks.py pack check my-pack</code><code>python3 tools/tasks.py pack on my-pack --yes</code></li>
          <li><b>公開する（任意）</b><span>公式の置き場に PR を出す（CONTRIBUTING.md）。審査で権限・AI への指示・個人の情報を見ます</span></li>
        </ol></div>
      <div class="hl-two">
        <div class="ds-card"><div class="ds-h">フォルダ</div><pre class="hl-code">${code(`my-pack/
  pack.yaml              # 名前・画面・権限
  index.html             # 枠の中の画面
  main.js  style.css     # 大きくなったら分ける
  skills/my-pack/SKILL.md   # AI の手順とデータの形
  README.md  docs/       # カードを開いたときの説明と写真`)}</pre></div>
        <div class="ds-card"><div class="ds-h">pack.yaml</div><pre class="hl-code">${code(PACK_YAML)}</pre></div>
      </div>
      <div class="hl-two">
        <div class="ds-card"><div class="ds-h">index.html の頭</div><pre class="hl-code">${code(HEAD)}</pre></div>
        <div class="ds-card"><div class="ds-h">枠の中でできること・できないこと</div>
          <table class="ds-table"><tbody>
            <tr><td>窓口</td><td>タスク・大枠を読む、保存先、タスクを開く、チャットの下書き、知らせ、本体の色</td></tr>
            <tr><td>通信</td><td>network の権限と、書いた https の宛先だけ</td></tr>
            <tr><td>できない</td><td>本体の画面・API・秘密・ファイルに触れる、サーバーのコード、ダウンロード、外の画像の埋め込み</td></tr>
          </tbody></table></div>
      </div>
    </div>`;
  }

  async function show(step) {
    for (const s of STEPS) document.getElementById(`step-${s.value}`).hidden = s.value !== step;
    const s = STEPS.find((x) => x.value === step), box = document.getElementById(`step-${step}`);
    if (built.has(step) && step !== "chat") return;
    built.add(step);
    if (!s.fn) { box.innerHTML = `<p class="hl-lead">${esc(s.lead)}</p>${startPage()}`; return; }
    box.innerHTML = `<p class="hl-lead">${esc(s.lead)}</p>
      <ul class="hl-points">${s.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
      <div class="hl-lesson">
        <div class="ds-card hl-demo"><div class="ds-h">動かす</div><div data-demo></div></div>
        <div class="ds-card hl-src"><div class="ds-h">コード <small>左で動いている関数そのもの（lessons.js）</small><span class="ds-spacer"></span>
          <button type="button" class="ds-btn sm ghost" data-copy>コピー</button></div><pre class="hl-code">${code(source(s.fn))}</pre></div>
      </div>`;
    box.querySelector("[data-copy]").onclick = () => DSUI.copy(source(s.fn), "コードをコピーしました");
    try { await s.fn(box.querySelector("[data-demo]")); }
    catch (e) { box.querySelector("[data-demo]").innerHTML = DSUI.empty({ title: "動かせませんでした", body: e.message }); }
  }

  (async () => {
    await DSUI.theme();
    document.getElementById("steps").innerHTML = STEPS.map((s) => `<section id="step-${s.value}" hidden></section>`).join("");
    DSUI.tabs(document.getElementById("tabs"), { items: STEPS.map((s) => ({ value: s.value, label: s.label })), onChange: show });
    await show("start");
  })();
})();
