"use strict";
// モチベーショングラフ: 経験1件を1つの点にする。未入力は仮の位置（3）に置き、上下にドラッグして決める。
// 点数はほかの経験との比べで決まることが多いので、並べた点を動かして付けられるようにする。
const PROVISIONAL = 3;
let chartEvent = null;
let chartGeo = null;
let drag = null;
let scoreQueue = Promise.resolve();

function motivationCard() {
  const scored = book.events.filter(hasScore).length;
  return `<section class="sheet motivation" aria-labelledby="motivation-title">
    <div class="bar"><h2 id="motivation-title">モチベーショングラフ</h2>${book.events.length ? `<span class="muted">意欲を記入　<b><span id="chart-count">${scored}</span> / ${book.events.length}</b> 件</span>` : ""}</div>
    ${book.events.length ? `<p class="muted">ほかの経験と見比べながら、点を上下にドラッグして当時の意欲を0.5刻みで付けられます。</p>
      <div id="plot" class="motivation-scroll"></div>
      <div class="motivation-legend"><span><i class="solid-dot"></i>付けた意欲</span><span id="chart-provisional"><i class="hollow-dot"></i>仮の位置（未入力）</span>
      <small>経験を古い順に等間隔で表示</small></div>
      <div id="chart-experiences"></div>` : '<p class="muted">年月と出来事を年表に1件追加すると、ここから当時の意欲を記録できます。</p>'}</section>`;
}

function motivationCurve(points) {
  const slopes = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x));
  // A level tangent at each turn keeps the curve inside the recorded values.
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1] || 0;
    const after = slopes[i] || 0;
    return before * after > 0 ? Math.sign(before) * Math.min(Math.abs(before), Math.abs(after)) : 0;
  });
  const parts = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1], end = points[i];
    const dx = (end.x - start.x) / 3;
    parts.push(`C ${start.x + dx} ${start.y + dx * tangents[i - 1]} ${end.x - dx} ${end.y - dx * tangents[i]} ${end.x} ${end.y}`);
  }
  return parts.join(" ");
}

const scoreY = score => 171 - (score - 1) * 31;
const clampScore = score => Math.min(5, Math.max(1, score));
const scoreAt = y => clampScore(1 + Math.round((171 - y) / (31 * SCORE_STEP)) * SCORE_STEP);
const valueText = (event, value) => hasScore(event) ? `意欲 ${value}` : `意欲 ${value}（仮）`;

function curvePath() {
  const {xs, values} = chartGeo;
  return xs.length > 1 ? motivationCurve(xs.map((x, i) => ({x, y: scoreY(values[i])}))) : "";
}

function renderChart() {
  const plot = $("plot");
  if (!plot) return;
  const events = orderedEvents().reverse();
  if (!events.length) return;
  if (!events.some(e => e.id === chartEvent)) chartEvent = (events.find(e => !hasScore(e)) || events.at(-1)).id;
  const left = 54, right = 32, axisY = 216;
  const width = Math.max(plot.clientWidth, left + right + (events.length - 1) * 36, 200);
  const gap = (width - left - right) / Math.max(events.length - 1, 1);
  const xs = events.map((_, i) => events.length === 1 ? (left + width - right) / 2 : left + i * gap);
  const values = events.map(e => hasScore(e) ? e.score : PROVISIONAL);
  chartGeo = {events, xs, values};
  const rated = events.filter(hasScore);
  $("chart-count").textContent = rated.length;
  $("chart-provisional").hidden = rated.length === events.length;
  const high = rated.reduce((a, e) => !a || e.score > a.score ? e : a, null);
  const low = rated.reduce((a, e) => !a || e.score < a.score ? e : a, null);
  const hasRange = high && low && high.score > low.score;
  const rows = SCORE_VALUES.map(n => {
    const major = Number.isInteger(n);
    return `<line class="mot-grid${major ? "" : " mot-grid-minor"}" x1="${left-12}" x2="${width-14}" y1="${scoreY(n)}" y2="${scoreY(n)}"/>
      ${major ? `<text class="mot-axis" x="2" y="${scoreY(n)+4}">${n === 5 || n === 1 ? n + " " + scoreLabels[n] : n}</text>` : ""}`;
  }).join("");
  const tickEvery = Math.ceil(64 / gap);
  let lastTick = -Infinity;
  const points = events.map((e, i) => {
    const col = xs[i], cy = scoreY(values[i]);
    const mark = hasRange && (e === high ? "山" : e === low ? "谷" : "");
    const tagWidth = Math.min(190, width - left);
    const tagX = Math.max(left - 10, Math.min(col - tagWidth / 2, width - tagWidth - 2));
    // 同じ月が続くときは最初の点にだけ年月を書く。
    const drawTick = (i === 0 || e.month !== events[i - 1].month) && (i - lastTick >= tickEvery || i === events.length - 1);
    if (drawTick) lastTick = i;
    const hit = Math.min(44, gap);
    return `<g class="mot-point${hasScore(e) ? "" : " mot-provisional"}" role="slider" tabindex="0" data-chart-event="${esc(e.id)}" aria-controls="chart-experiences"
      aria-orientation="vertical" aria-valuemin="1" aria-valuemax="5" aria-valuenow="${values[i]}" aria-valuetext="${valueText(e, values[i])}" aria-label="${esc(monthLabel(e.month) + " " + e.title)}" data-selected="${chartEvent === e.id}">
      <title>${esc(monthLabel(e.month) + " " + e.title)}</title><rect class="mot-hit" x="${col-hit/2}" y="22" width="${hit}" height="${axisY-36}" rx="6"/>
      <circle class="mot-dot" cx="${col}" cy="${cy}" r="6"/>${hasScore(e) ? `<text class="mot-value" x="${col}" y="${cy-11}">${values[i]}</text>` : ""}
      ${mark ? `<foreignObject class="mot-annotation" aria-hidden="true" x="${tagX}" y="${e === high ? cy-45 : cy+10}" width="${tagWidth}" height="23"><div xmlns="http://www.w3.org/1999/xhtml"><span>${esc(mark + "　" + e.title)}</span></div></foreignObject>` : ""}
      ${drawTick ? `<text class="mot-tick" x="${col}" y="${axisY}">${esc(e.month.replace("-", "."))}</text>` : ""}</g>`;
  }).join("");
  const focused = plot.ownerDocument.activeElement?.dataset?.chartEvent;
  plot.innerHTML = `<svg class="mot-chart" width="${width}" height="${axisY+12}" viewBox="0 0 ${width} ${axisY+12}" role="group" aria-label="モチベーショングラフ。縦軸は意欲1〜5の0.5刻み、横軸は経験（古い順）">${rows}
    ${events.length > 1 ? `<path class="mot-curve${rated.length < events.length ? " mot-curve-provisional" : ""}" d="${curvePath()}"/>` : ""}${points}</svg>`;
  if (focused) plot.querySelector(`[data-chart-event="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
  drawChartExperiences();
}

function drawChartExperiences() {
  const events = orderedEvents().reverse();
  const index = events.findIndex(e => e.id === chartEvent);
  const e = events[index];
  if (!e) { $("chart-experiences").innerHTML = ""; return; }
  const pending = events.filter(item => !hasScore(item) && item.id !== e.id);
  const next = pending.find(item => events.indexOf(item) > index) || pending[0];
  $("chart-experiences").innerHTML = `<div class="mot-selection"><h3 aria-live="polite">${monthLabel(e.month)}の経験</h3>
    ${next ? `<button class="ds-btn sm" data-next-rating="${esc(next.id)}">未入力の経験へ →</button>` : ""}</div>
    <div class="mot-experience"><div>
    <button class="mot-title" data-evidence="${esc(e.id)}">${esc(e.title)}</button>
    ${e.reason ? `<p class="mot-reason">${esc(e.reason)}</p>` : ""}</div>
    <div class="mot-actions"><div class="mot-quick" role="group" aria-label="${esc(e.title)}の意欲">${SCORE_VALUES.map(n =>
      `<button data-quick-rate="${esc(e.id)}" data-score="${n}" aria-pressed="${e.score === n}" aria-label="意欲 ${n}${scoreLabels[n] ? " " + scoreLabels[n] : ""}">${n}</button>`).join("")}</div>
    <button class="ds-btn sm" data-rate-event="${esc(e.id)}">${e.reason ? "理由を編集" : "理由を書く"}</button></div></div>`;
}

function selectChartEvent(id) {
  chartEvent = id;
  for (const other of $("plot").querySelectorAll("[data-chart-event]")) other.dataset.selected = String(other.dataset.chartEvent === id);
  drawChartExperiences();
}

// 保存は1件ずつ順に行う（続けて動かしても、前の保存と食い違わないように）。
function saveScore(id, chooseScore) {
  scoreQueue = scoreQueue.then(async () => {
    const event = book.events.find(e => e.id === id);
    if (event) {
      const score = chooseScore(event);
      if (event.score !== score) {
        try {
          const raw = await DayShirube.call("store.get");
          book = checkedBook(raw);
          const next = updateRating(book, {...event, score}, event);
          if (next !== book) await DayShirube.call("store.set", {expected: raw, value: next});
          book = next;
        } catch (error) { DSUI.toast(error.message); }
        if ($("timeline-entries")) $("timeline-entries").innerHTML = timelineEntries();
      }
    }
    if (!drag) renderChart();
  });
  return scoreQueue;
}

// 1〜5のボタン。同じ数字をもう一度押すと未入力に戻す。
async function quickRate(button) {
  const event = book.events.find(e => e.id === button.dataset.quickRate);
  if (!event || button.disabled) return;
  const score = Number(button.dataset.score);
  for (const el of $("chart-experiences").querySelectorAll("[data-quick-rate]")) el.disabled = true;
  chartEvent = event.id;
  await saveScore(event.id, current => current.score === score ? null : score);
  $("chart-experiences")?.querySelector(`[data-quick-rate="${CSS.escape(event.id)}"][data-score="${score}"]`)?.focus();
}

function previewScore(point, value) {
  const i = chartGeo.events.findIndex(e => e.id === point.dataset.chartEvent);
  chartGeo.values[i] = value;
  const cy = scoreY(value);
  point.querySelector(".mot-dot").setAttribute("cy", cy);
  point.querySelector(".mot-value")?.remove();
  point.querySelector("foreignObject")?.remove();
  point.classList.remove("mot-provisional");
  point.setAttribute("aria-valuenow", value);
  point.setAttribute("aria-valuetext", "意欲 " + value);
  point.querySelector(".mot-dot").insertAdjacentHTML("afterend", `<text class="mot-value" x="${chartGeo.xs[i]}" y="${cy-11}">${value}</text>`);
  $("plot").querySelector(".mot-curve")?.setAttribute("d", curvePath());
}

function bindChartDrag() {
  const page = $("page");
  page.addEventListener("pointerdown", event => {
    const point = event.target.closest("[data-chart-event]");
    if (!point || event.button !== 0) return;
    const svg = point.ownerSVGElement;
    event.preventDefault(); // 文字の選択を始めない
    drag = {point, svg, id: point.dataset.chartEvent, startY: event.clientY, moved: false, value: null};
    svg.setPointerCapture(event.pointerId);
    point.focus({preventScroll: true});
    if (chartEvent !== drag.id) selectChartEvent(drag.id);
  });
  page.addEventListener("pointermove", event => {
    if (!drag) return;
    if (!drag.moved && Math.abs(event.clientY - drag.startY) < 4) return;
    drag.moved = true;
    drag.point.classList.add("mot-dragging");
    // viewBox と画面の大きさは同じなので、SVG の上端からの距離がそのまま座標になる。
    const value = scoreAt(event.clientY - drag.svg.getBoundingClientRect().top);
    if (value !== drag.value) { drag.value = value; previewScore(drag.point, value); }
  });
  const finish = event => {
    if (!drag) return;
    const {id, moved, value} = drag;
    drag = null;
    if (event.type === "pointercancel") return renderChart();
    if (moved) saveScore(id, () => value);
  };
  page.addEventListener("pointerup", finish);
  page.addEventListener("pointercancel", finish);
}

// キーボード: ↑↓で意欲を変え、Enter・スペースでその経験を下に出す。
function chartKey(event) {
  const point = event.target.closest?.("[data-chart-event]");
  if (!point) return false;
  const id = point.dataset.chartEvent;
  if (["Enter", " "].includes(event.key)) { event.preventDefault(); selectChartEvent(id); return true; }
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return false;
  event.preventDefault();
  const delta = event.key === "ArrowUp" ? SCORE_STEP : -SCORE_STEP;
  chartEvent = id;
  saveScore(id, current => clampScore((hasScore(current) ? current.score : PROVISIONAL) + delta));
  return true;
}

function rateExperience(id, from) {
  const event = book.events.find(e => e.id === id);
  if (!event) return;
  chartEvent = event.id;
  openEditor("rating", event, from);
}

function showNextRating(id) {
  chartEvent = id;
  renderChart();
  $("plot").querySelector(`[data-chart-event="${CSS.escape(id)}"]`)?.focus();
}
