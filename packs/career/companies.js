"use strict";

const companyTracks = {"":"未定", graduate:"新卒", career:"中途", intern:"インターン"};
const companyStages = {
  research:{name:"企業研究", group:"before"}, contact:{name:"説明会・面談", group:"before"},
  preparing:{name:"応募準備", group:"before"}, applied:{name:"応募済み", group:"selection"},
  interview:{name:"面接・選考", group:"selection"}, offer:{name:"内定・条件確認", group:"offer"},
  closed:{name:"終了・見送り", group:"closed"}
};
const companyStageGroups = {before:"応募前", selection:"選考中", offer:"内定", closed:"終了"};
const trackOf = c => Object.hasOwn(companyTracks, c.track) ? c.track : "";
const stageOf = c => Object.hasOwn(companyStages, c.stage) ? companyStages[c.stage] : companyStages.research;

let companyView = "schedule";
let companyTrackFilter = "all";
let comparedCompanies = ["", ""];
let companyOpener;

function companiesInView() {
  return book.companies.filter(c => companyTrackFilter === "all" || trackOf(c) === companyTrackFilter).sort((a, b) => {
    const closed = Number(stageOf(a).group === "closed") - Number(stageOf(b).group === "closed");
    return closed || (a.due || "9999-99-99").localeCompare(b.due || "9999-99-99") || a.name.localeCompare(b.name, "ja");
  });
}

function companyStageSummary(rows) {
  const counts = {before:0, selection:0, offer:0, closed:0};
  for (const c of rows) counts[stageOf(c).group]++;
  const groups = Object.entries(companyStageGroups);
  const band = groups.filter(([key]) => counts[key]).map(([key]) =>
    `<span class="company-tone-${key}" style="flex:${counts[key]}"></span>`).join("");
  const legend = groups.map(([key, label]) =>
    `<span><i class="company-tone-${key}"></i>${label} <b>${counts[key]}</b>社</span>`).join("");
  return `<div class="company-summary" aria-label="表示中の会社の応募状況"><div class="company-band" aria-hidden="true">${band}</div>
    <div class="company-legend">${legend}</div></div>`;
}

function companyDate(c) {
  if (!c.due) return "未定";
  const today = DSUI.today();
  const note = stageOf(c).group === "closed" ? "" : c.due < today ? "期日超過" : c.due === today ? "今日" : "";
  return `<time datetime="${esc(c.due)}">${esc(c.due.replaceAll("-", "/"))}</time>${note ? `<small class="due-note">${note}</small>` : ""}`;
}

function companySchedule(rows) {
  const entries = rows.map(c => {
    const stage = stageOf(c);
    return `<tr><th scope="row"><button class="company-name" data-company-open="${esc(c.id)}">${esc(c.name)}</button>
        <span class="company-sub">${esc([companyTracks[trackOf(c)], c.position].filter(Boolean).join(" · "))}</span></th>
      <td><button class="company-stage company-tone-${stage.group}" data-company-progress="${esc(c.id)}"
        aria-label="${esc(c.name)}の選考・予定を編集">${stage.name}</button></td>
      <td class="company-action">${esc(c.nextAction || "未記入")}</td><td class="company-date">${companyDate(c)}</td></tr>`;
  }).join("");
  return `<div class="company-table-scroll" role="region" aria-label="会社別の選考と予定"><table class="company-schedule">
    <caption class="ds-sr">期日の近い順。終了した会社は最後に表示します。</caption>
    <thead><tr><th scope="col">会社・募集職種</th><th scope="col">選考状況</th><th scope="col">次にすること</th><th scope="col">期日 ↓</th></tr></thead>
    <tbody>${entries}</tbody></table></div>`;
}

function companyComparison(rows) {
  comparedCompanies = comparedCompanies.map(id => rows.some(c => c.id === id) ? id : "");
  for (let i = 0; i < 2; i++) {
    if (!comparedCompanies[i]) comparedCompanies[i] = rows.find(c => c.id !== comparedCompanies[1-i])?.id || "";
  }
  const pair = comparedCompanies.map(id => rows.find(c => c.id === id)).filter(Boolean);
  const head = pair.map((c, i) => `<th scope="col">${rows.length > 2 ? `<div id="compare-company-${i}"></div>` : esc(c.name)}</th>`).join("");
  const criteria = [
    ["採用区分", c => esc(companyTracks[trackOf(c)])],
    ["募集職種・コース", c => esc(c.position || "未記入")],
    ["惹かれるところ", c => esc(c.interest || "未記入")],
    ["配属・働き方・待遇", c => esc(c.conditions || "未記入")],
    ["面談での確認点", c => esc(c.question || "未記入")],
    ["選考・予定", c => [stageOf(c).name, c.nextAction && esc(c.nextAction), c.due && companyDate(c)].filter(Boolean).join("<br>")],
    ["企業メモ", c => `<button class="ds-btn sm" data-company-open="${esc(c.id)}" aria-label="${esc(c.name)}の会社メモを開く">メモを開く</button>`]
  ];
  return `<table class="company-compare"><caption class="ds-sr">候補を同じ項目で比較</caption>
    <colgroup><col class="criterion-col"><col span="${pair.length}"></colgroup>
    <thead><tr><th scope="col">比較項目</th>${head}</tr></thead>
    <tbody>${criteria.map(([label, read]) => `<tr><th scope="row">${label}</th>${pair.map(c => `<td>${read(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>
    ${pair.length === 1 ? '<p class="muted company-help">同じ一覧にもう1社あると、2社を横に並べて比較できます。</p>' : ""}`;
}

function companyList() {
  const addCompany = '<button class="ds-btn primary" data-add>会社を追加</button>';
  if (!book.companies.length) return `<section class="sheet company-board" aria-label="気になる会社"><div class="bar">${addCompany}</div>
    ${empty("会社名だけで追加できます。予定が決まったら、次にすることと期日を記録します。")}
    ${book.targets.length ? "" : '<div class="actions"><button class="ds-btn" data-go="current">先に現在地で役割を決める</button></div>'}</section>`;
  const rows = companiesInView();
  const body = !rows.length ? empty("この採用区分の会社はまだありません。") : companyView === "compare" ? companyComparison(rows) : companySchedule(rows);
  return `<section class="sheet company-board" aria-label="気になる会社"><div class="bar"><div class="company-controls"><div id="company-view"></div><div id="company-track-filter"></div></div>${addCompany}</div>
    ${rows.length && companyView === "schedule" ? companyStageSummary(rows) : ""}${body}</section>`;
}

function companyPickers() {
  if (!$("company-view")) return;
  function mount(id, cap, value, items, choose, right = false) {
    DSUI.pick($(id), {cap, value, items, right, onChange: next => {
      choose(next);
      render();
      $(id)?.querySelector("button")?.focus();
    }});
  }
  mount("company-view", "表示", companyView, [{value:"schedule", name:"選考・予定"}, {value:"compare", name:"2社を比較"}],
    next => { companyView = next; });
  mount("company-track-filter", "採用区分", companyTrackFilter,
    [{value:"all", name:"すべて"}, ...Object.entries(companyTracks).map(([value,name]) => ({value,name}))],
    next => { companyTrackFilter = next; });
  if (!$("compare-company-0")) return;
  const items = companiesInView().map(c => ({value:c.id, name:c.name, note:[companyTracks[trackOf(c)], c.position].filter(Boolean).join(" · ")}));
  comparedCompanies.forEach((id, i) => mount("compare-company-" + i, i === 0 ? "左" : "右", id, items, next => {
    if (comparedCompanies[1-i] === next) comparedCompanies[1-i] = id;
    comparedCompanies[i] = next;
  }, i === 1));
}

function showCompany(id, from) {
  const c = book.companies.find(item => item.id === id);
  if (!c) return;
  const dialog = $("company-dialog");
  companyOpener = from;
  dialog.dataset.id = id;
  $("company-title").textContent = c.name;
  $("company-subtitle").textContent = [companyTracks[trackOf(c)], c.position, stageOf(c).name].filter(Boolean).join(" · ");
  const roles = book.targets.filter(r => r.companyId === id);
  $("company-notes").innerHTML = `<dl class="comparison">${infoRow("惹かれるところ", c.interest)}${infoRow("配属・働き方・待遇", c.conditions)}
    ${infoRow("面談で確かめたいこと", c.question)}${infoRow("次にすること", c.nextAction)}<dt>期日</dt><dd>${companyDate(c)}</dd></dl>
    <div class="actions">${sourceUrl(c.url) ? '<button class="ds-btn sm" data-company-url>求人票・採用ページを開く</button>' : ""}
    ${roles.map(r => `<button class="ds-btn sm" data-company-role="${esc(r.id)}">${esc(r.title)}の現在地を見る</button>`).join("")}</div>`;
  dialog.showModal();
}

function bindCompanyDialog() {
  const dialog = $("company-dialog");
  dialog.addEventListener("click", e => {
    const button = e.target.closest("button");
    if (!button) return;
    const c = book.companies.find(item => item.id === dialog.dataset.id);
    dialog.close();
    if (!c) return;
    if (button.hasAttribute("data-company-edit")) return openEditor("companies", c, companyOpener);
    if (button.hasAttribute("data-company-ai")) return draft(button, c);
    if (button.hasAttribute("data-company-url")) return DayShirube.call("ui.openReference", {target:sourceUrl(c.url)}).catch(error => DSUI.toast(error.message));
    if (button.dataset.companyRole) openRoleReference(button.dataset.companyRole);
  });
}
