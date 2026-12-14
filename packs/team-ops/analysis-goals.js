"use strict";

function periodOutcomes(team, inside, baseline, last, start, end) {
  if (!last) return '<p class="hint">この期間の実績はまだ記録されていません。</p>';
  if (!last.goals.length) return '<p class="hint">この時点の目標は未入力です。</p>';
  return last.goals.map(goal => {
    const name = goal.text || team.charter.goals.find(g => g.id === goal.id)?.text || goal.metric || "目標名未記録";
    const match = review => review?.goals.find(g => g.id === goal.id && g.metric === goal.metric);
    const previous = match(baseline);
    // 記録日と終了側の入力を日ごとにまとめる。同日の記録と現在値は比較欄で区別する。
    const dates = new Map();
    for (const review of inside) {
      const raw = match(review)?.actual;
      if (hasValue(raw)) dates.set(review.date, raw);
    }
    if (hasValue(goal.actual)) dates.set(last.date, goal.actual);
    const points = [...dates].map(([date, raw]) => ({date, raw, n:measure(raw)}));
    const actual = measure(goal.actual), target = measure(goal.target);
    const latestNumber = hasValue(goal.actual) ? actual : points.at(-1)?.n;
    const numeric = !!latestNumber && points.every(p => p.n?.unit === latestNumber.unit);
    let chart = "";
    if (points.length) chart = numeric ? numericGoalPlot(points, target, start, end) : noteCalendar(points, start, end);
    const change = delta(goal.actual, previous?.actual), gap = delta(goal.actual, goal.target);
    const earlier = hasValue(previous?.actual) ? `<p class="outcome-prior">比較元 ${esc(md(baseline.date))}　${esc(previous.actual)}${change ? ` <strong>（${esc(change)}）</strong>` : ""}</p>` : "";
    const targetInfo = hasValue(goal.target) ? `<p class="outcome-target">目標値 <b>${esc(goal.target)}</b>${gap ? `　実績 − 目標 ${esc(gap)}` : ""}</p>` : "";
    return `<article class="outcome-card"><div class="outcome-plot"><h3>${esc(name)}</h3>
      ${goal.metric && goal.metric !== name ? `<p class="outcome-metric">${esc(goal.metric)}</p>` : ""}
      ${chart}${targetInfo}</div>
      <div class="outcome-notes"><h4>${end === today ? "現在の実績" : "期間末の実績"}</h4>
      <p class="outcome-latest${actual ? " numeric" : ""}">${esc(hasValue(goal.actual) ? goal.actual : "未入力")}</p>
      <p class="outcome-date">${esc(md(last.date))}${end === today ? " 時点の入力" : " の記録"}</p>
      ${earlier}${!numeric && points.length > 1 ? `<ol class="outcome-history">${points.filter(p => p.date !== last.date && (!earlier || p.date !== baseline.date)).map(p =>
        `<li><time>${esc(md(p.date))}</time> ${esc(p.raw)}</li>`).join("")}</ol>` : ""}</div></article>`;
  }).join("");
}

function periodAxis(start, end) {
  const dates = [start];
  if (diff(end, start) > 6) dates.push(addDays(start, Math.round(diff(end, start) / 2)));
  if (start !== end) dates.push(end);
  return `<div class="period-axis${dates.length === 1 ? " single" : ""}">${dates.map(d => `<time datetime="${esc(d)}">${esc(md(d))}</time>`).join("")}</div>`;
}

function noteCalendar(points, start, end) {
  const days = diff(end, start) + 1, step = Math.ceil(days / 32);
  const bins = Array.from({length:Math.ceil(days / step)}, () => []);
  for (const p of points) bins[Math.floor(diff(p.date, start) / step)].push(p);
  const note = p => md(p.date) + "　" + p.raw;
  return `<figure class="period-plot timeline"><figcaption>実績を確認できる日</figcaption>
    <div class="note-calendar" role="img" aria-label="${esc(points.map(note).join("、"))}">${bins.map((bin,i) => {
      const date = addDays(start,i * step);
      return `<i class="${bin.length ? "has-entry" : ""}" title="${esc(bin.length ? bin.map(note).join("、") : md(date) + (step > 1 ? "からの区間" : "") + "　確認記録なし")}"></i>`;
    }).join("")}</div>${periodAxis(start,end)}</figure>`;
}

function numericGoalPlot(points, target, start, end) {
  const span = diff(end, start);
  const x = date => span ? 3 + 94 * diff(date, start) / span : 50;
  const hasTarget = target?.unit === points[0].n.unit;
  const values = points.map(p => p.n.value);
  if (hasTarget) values.push(target.value);
  const min = Math.min(...values), max = Math.max(...values);
  const y = v => max === min ? 50 : 80 - 60 * (v - min) / (max - min);
  const dots = points.map(p => ({x:x(p.date), y:y(p.n?.value), label:md(p.date) + "　" + p.raw}));
  const line = pos => `<line x1="3%" x2="97%" y1="${pos}%" y2="${pos}%" class="plot-grid"/>`;
  const path = dots.length > 1 ? `<svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${dots.map(p => `${p.x},${p.y}`).join(" ")}"/></svg>` : "";
  const unit = points[0].n.unit;
  const scale = min === max ? `<span style="top:50%">${esc(min + unit)}</span>` :
    `<span style="top:20%">${esc(max + unit)}</span><span style="top:80%">${esc(min + unit)}</span>`;
  return `<figure class="period-plot trend"><figcaption>実績の推移${hasTarget ? '<span class="target-key">目標値</span>' : ""}</figcaption>
    <div class="trend-frame"><div class="trend-scale" data-size="${esc(String(min).length > String(max).length ? min + unit : max + unit)}" aria-hidden="true">${scale}</div><div class="trend-dates">
    <svg role="img" aria-label="${esc("実績の推移：" + dots.map(p => p.label).join("、"))}">
    ${[20,50,80].map(line).join("")}
    ${hasTarget ? `<line class="period-target" x1="3%" x2="97%" y1="${y(target.value)}%" y2="${y(target.value)}%"><title>目標値 ${esc(target.value + target.unit)}</title></line>` : ""}
    ${path}${dots.map((p,i) => `<circle cx="${p.x}%" cy="${p.y}%" r="${i === dots.length - 1 ? 5 : 3.5}"><title>${esc(p.label)}</title></circle>`).join("")}</svg>
    ${periodAxis(start,end)}</div></div></figure>`;
}
