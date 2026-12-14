"use strict";

const swotFactors = {
  s: {name:"強み", prompt:"これまでの経験で、繰り返し力を発揮できたことは？"},
  w: {name:"弱み", prompt:"つまずきやすいことや、助けを借りたいことは？"},
  o: {name:"機会", prompt:"挑戦できる仕事や、周囲から得られる支援は？"},
  t: {name:"脅威", prompt:"外部の変化や制約で、気がかりなことは？"}
};
let swotTarget = "";

function swotMatrix(role) {
  const record = role || book.personalSwot || {};
  const cell = key => {
    const factor = swotFactors[key];
    const value = record[key] || "";
    return `<td><button class="swot-cell swot-${key}" data-swot-key="${key}" data-swot-owner="${esc(role?.id || "")}" aria-label="${factor.name}を編集" aria-describedby="swot-text-${key}">
      <span class="swot-name"><span aria-hidden="true">${key.toUpperCase()}</span><b>${factor.name}</b></span>
      <span id="swot-text-${key}" class="swot-text${value ? "" : " swot-prompt"}">${esc(value || factor.prompt)}</span></button></td>`;
  };
  return `<table class="swot-grid"><caption class="ds-sr">${esc(role ? roleName(role) : "自分のキャリア")}のSWOT。行は内部と外部、列はプラスとマイナス</caption>
    <colgroup><col class="swot-axis-col"><col><col></colgroup>
    <thead><tr><td></td><th scope="col">＋ プラス</th><th scope="col">− マイナス</th></tr></thead>
    <tbody><tr><th scope="row">内部<small>自分</small></th>${cell("s")}${cell("w")}</tr>
    <tr><th scope="row">外部<small>環境</small></th>${cell("o")}${cell("t")}</tr></tbody></table>`;
}

function swotView() {
  const role = book.targets.find(r => r.id === swotTarget);
  swotTarget = role?.id || "";
  return `<section class="sheet swot-card" aria-label="SWOT分析"><div class="bar">
    ${book.targets.length ? '<div id="swot-picker"></div>' : '<span class="muted">自分のキャリア</span>'}</div>
    <p class="muted">自分と周りの環境を、プラスとマイナスの両面から見ます。書きたいマスを選んでください。</p>
    ${swotMatrix(role)}</section>`;
}

function swotPicker() {
  if (!$("swot-picker")) return;
  DSUI.pick($("swot-picker"), {cap:"対象", value:swotTarget, right:true,
    items:[{value:"",name:"自分のキャリア"}, ...book.targets.map(r => ({value:r.id, name:roleName(r)}))],
    onChange: id => { swotTarget = id; render(); $("swot-picker").querySelector("button").focus(); }});
}

function editSwotCell(button) {
  const {swotKey:key, swotOwner:owner} = button.dataset;
  const role = book.targets.find(r => r.id === owner);
  const record = role || book.personalSwot || {};
  openEditor("quadrant", null, button, {owner, key, text:record[key] || "", subject:role ? roleName(role) : "自分のキャリア"});
}

function updateQuadrant(latest, item) {
  const {owner, key, text} = item;
  const record = owner ? latest.targets.find(r => r.id === owner) : latest.personalSwot || {};
  if (!record) throw Error("この役割は別の画面で削除されました。閉じて対象を選んでください。");
  const stored = record[key] || "";
  if (text === stored || text === initialValues.text) return latest;
  if (stored !== initialValues.text) throw Error("別の画面でこのマスが変わりました。入力を控え、開き直して確認してください。");
  const updated = {...record, [key]:text};
  return owner ? {...latest, targets:latest.targets.map(r => r.id === owner ? updated : r)} : {...latest, personalSwot:updated};
}
