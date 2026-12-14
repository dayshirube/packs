"use strict";

let atlasPeriod = null;
let atlasGroup = "";
let atlasModel;

function rolesByFirstExperience(events) {
  const roles = new Map();
  for (const event of events) {
    if (!event.role) continue;
    if (!roles.has(event.role)) roles.set(event.role, []);
    roles.get(event.role).push(event);
  }
  return [...roles].sort(([,a], [,b]) => a.at(-1).month.localeCompare(b.at(-1).month));
}

function experiencePeriods(events, byRole) {
  const serial = key => Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1;
  const first = serial(events.at(-1).month);
  const last = serial(events[0].month);
  const byMonth = last - first < 12;
  const start = byMonth ? first : Math.floor(first / 12);
  const end = byMonth ? last : Math.floor(last / 12);
  // Use the same calendar axis for the bars and every skill, including empty periods.
  const steps = byMonth ? [1, 2] : [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
  const step = steps.find(size => end - start < 6 * size);
  const unitLabel = value => byMonth ? `${Math.floor(value / 12)}年${value % 12 + 1}月` : value + "年";
  const periods = [];
  for (let from = start; from <= end; from += step) {
    const to = Math.min(from + step - 1, end);
    const key = unitLabel(from);
    let top = byMonth ? Math.floor(from / 12) + "年" : String(from);
    let bottom = byMonth ? (from % 12 + 1) + "月" : "";
    if (to !== from) {
      if (!byMonth) bottom = "–" + to;
      else if (Math.floor(from / 12) === Math.floor(to / 12)) bottom = (from % 12 + 1) + "–" + (to % 12 + 1) + "月";
      else { top = key; bottom = "–" + unitLabel(to); }
    }
    periods.push({key, top, bottom, label: to === from ? key : key + "〜" + unitLabel(to), events: [], groups: new Map()});
  }
  for (const event of events) {
    const unit = serial(event.month);
    const bucket = periods[Math.floor(((byMonth ? unit : Math.floor(unit / 12)) - start) / step)];
    bucket.events.push(event);
    const names = byRole ? (event.role ? [event.role] : []) : new Set(event.skills || []);
    for (const name of names) {
      if (!bucket.groups.has(name)) bucket.groups.set(name, []);
      bucket.groups.get(name).push(event);
    }
  }
  return periods;
}

function atlasFilter(period, group) {
  return `data-atlas-period="${esc(period)}" data-atlas-group="${esc(group)}" aria-controls="atlas-evidence" aria-pressed="${period === atlasPeriod && group === atlasGroup}"`;
}

function experienceTrail(events) {
  return `<ol class="atlas-trail">${events.map(e => `<li><button data-evidence="${esc(e.id)}"><time datetime="${esc(e.month)}">${monthLabel(e.month)}</time>
    <b>${esc(e.title)}</b>${e.role ? `<small>${esc(e.role)}</small>` : ""}</button></li>`).join("")}</ol>`;
}

function atlasEvidence() {
  const {events, periods, groups} = atlasModel;
  const period = periods.find(item => item.key === atlasPeriod);
  const rows = atlasGroup ? (period ? period.groups : groups).get(atlasGroup) : (period?.events || events);
  const heading = [period?.label, atlasGroup].filter(Boolean).join(" · ") || "すべての経験";
  return `<div class="atlas-trail-head"><h3>${esc(heading)}</h3><span>${rows.length}件</span></div>
    ${experienceTrail(rows.slice(0, 3))}
    ${rows.length > 3 ? `<details class="atlas-extra"><summary>残り${rows.length - 3}件の経験</summary>${experienceTrail(rows.slice(3))}</details>` : ""}`;
}

function atlasRow([name, events], periods) {
  const cells = periods.map(p => {
    const count = p.groups.get(name)?.length || 0;
    if (!count) return '<td class="atlas-none"><span aria-label="記録なし">–</span></td>';
    return `<td><button class="atlas-cell" data-level="${Math.min(count, 3)}" ${atlasFilter(p.key, name)}
      aria-label="${esc(name)}、${esc(p.label)}、経験${count}件">${count}</button></td>`;
  }).join("");
  return `<tr><th scope="row"><button class="atlas-label" ${atlasFilter("", name)}
    aria-label="${esc(name)}、全期間の経験${events.length}件">${esc(name)}</button></th>${cells}</tr>`;
}

function careerAtlas() {
  const events = orderedEvents();
  if (!events.length) return "";
  const skills = skillGroups(events);
  // 現在地は所属・役割の変化だけを見せる。スキルは「スキル」タブの棚卸し（別の形）で見る。
  const rows = rolesByFirstExperience(events);
  const periods = experiencePeriods(events, true);
  if (atlasGroup && !rows.some(([name]) => name === atlasGroup)) atlasGroup = "";
  if (atlasPeriod !== "" && !periods.some(p => p.key === atlasPeriod && p.events.length && (!atlasGroup || p.groups.has(atlasGroup)))) {
    atlasPeriod = atlasGroup ? "" : periods.at(-1).key;
  }
  atlasModel = {events, periods, groups:new Map(rows)};
  const peak = Math.max(...periods.map(p => p.events.length));
  const headers = periods.map(p => `<th scope="col" aria-label="${esc(p.label)}"><span>${esc(p.top)}</span>${p.bottom ? `<small>${esc(p.bottom)}</small>` : ""}</th>`).join("");
  const bars = periods.map(p => {
    const count = p.events.length;
    if (!count) return '<td class="atlas-empty-bar"><span aria-label="経験0件">0</span></td>';
    return `<td><button class="atlas-bar" style="--bar-height:${count / peak * 100}%" ${atlasFilter(p.key, "")}
      aria-label="${esc(p.label)}の経験${count}件"><span class="atlas-column"><b>${count}</b></span></button></td>`;
  }).join("");
  return `<section class="sheet atlas" aria-labelledby="atlas-title">
    <div class="atlas-heading"><h2 id="atlas-title">キャリアの歩み</h2>
      <div class="atlas-totals"><span>経験 <b>${events.length}</b> 件</span><span>所属・役割 <b>${rows.length}</b></span></div></div>
    <div class="atlas-toolbar"><p class="muted">${rows.length ? "棒で時期を、マスで所属・役割ごとの経験を絞れます。" : "棒を選ぶと、その時期に記録した経験を読めます。"}</p></div>
    <div class="atlas-layout"><div class="atlas-graph">
      <div class="atlas-scroll${rows.length > 6 ? " atlas-full" : ""}"><table class="atlas-matrix">
        <caption class="ds-sr">時期別の経験件数と、所属・役割ごとの経験件数</caption>
        <colgroup><col class="atlas-name"><col span="${periods.length}"></colgroup>
        <thead><tr><th scope="col">所属・役割</th>${headers}</tr></thead>
        <tbody class="atlas-bars"><tr><th scope="row"><button class="atlas-label" ${atlasFilter("", "")} aria-label="全期間の経験${events.length}件">すべての経験</button></th>${bars}</tr></tbody>
        <tbody>${rows.map(row => atlasRow(row, periods)).join("")}</tbody></table></div>
      <div class="atlas-foot">${rows.length ? '<span>数字は経験の件数　– は記録なし</span>' : '<span>経歴に所属・役割を入れると、役割の変化が並びます。</span>'}
      ${skills.length ? `<button class="atlas-more" data-all-skills>スキルの棚卸し（${skills.length}種類） <span aria-hidden="true">→</span></button>` : ""}</div>
    </div><div id="atlas-evidence">${atlasEvidence()}</div><span id="atlas-announcement" class="ds-sr" role="status"></span></div></section>`;
}

function selectAtlas(button) {
  atlasPeriod = button.dataset.atlasPeriod;
  atlasGroup = button.dataset.atlasGroup;
  for (const el of $("page").querySelectorAll("[data-atlas-period]")) {
    el.setAttribute("aria-pressed", String(el === button));
  }
  $("atlas-evidence").innerHTML = atlasEvidence();
  $("atlas-announcement").textContent = button.getAttribute("aria-label");
  revealDetail($("atlas-evidence"), button);
}
