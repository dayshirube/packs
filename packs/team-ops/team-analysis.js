"use strict";

const analysisPeriods = [
  { value: "30d", name: "直近30日" }, { value: "previous", name: "先月" }, { value: "custom", name: "期間指定" },
];
let analysisRange;

function periodRange(preset) {
  if (preset === "custom") return { ...analysisRange, preset };
  if (preset === "previous") {
    const end = addDays(today.slice(0, 7) + "-01", -1);
    return { preset, start: end.slice(0, 7) + "-01", end };
  }
  return { preset, start: addDays(today, -29), end: today };
}

function makeReview(team) {
  const blockers = attention(team).map(({ key, title, note }) => ({ key, title, note }));
  return { date: today, projects: [...team.projectIds].sort(), alerts: blockers.length, blockers,
    tasksRead: taskLoad === "ready",
    goals: team.charter.goals.map(({ id, text, metric, target, actual }) => ({ id, text, metric, target, actual })) };
}

function completionChart(completions, start, end) {
  if (!completions.length) return "";
  const days = diff(end, start) + 1, step = Math.ceil(days / 6);
  const bins = Array.from({length:Math.ceil(days / step)}, (_, i) => ({
    start:addDays(start, i * step), end:addDays(start, Math.min(days - 1, (i + 1) * step - 1)), count:0
  }));
  for (const entry of completions) bins[Math.floor(diff(entry.date, start) / step)].count++;
  const max = Math.max(...bins.map(b => b.count));
  return `<figure class="completion-chart" aria-label="期間内の完了件数の内訳">${bins.map(b => {
    const label = md(b.start) + (b.end === b.start ? "" : " 〜 " + md(b.end)) + "　" + b.count + "件";
    return `<div role="img" aria-label="${esc(label)}" title="${esc(label)}"><span>${b.count}</span>
      <i style="height:${Math.round(30 * b.count / max)}px"></i><time>${Number(b.start.slice(5,7))}/${Number(b.start.slice(8))}</time></div>`;
  }).join("")}</figure>`;
}

function completionList(start, end) {
  if (taskLoad !== "ready") return taskNotice();
  if (TASKS.some(x => !Array.isArray(x.completedDates))) return '<p class="hint">完了履歴を取得できません。画面を再読み込みしてください。</p>';
  const completions = [];
  let undated = 0;
  for (const task of TASKS) {
    const date = task.completedDates.filter(d => d >= start && d <= end).sort().at(-1);
    if (date) completions.push({ task, date });
    else if (task.status === "done" && !task.completedDates.length) undated++;
  }
  completions.sort((a, b) => b.date.localeCompare(a.date));
  const rows = completions.map(({ task, date }) => `<li>${openWork(task)}<small>${md(date)} 完了</small></li>`).join("");
  return `<b class="analysis-count">${completions.length}<small>件</small></b>
    ${completionChart(completions, start, end)}${rows ? `<ul class="attention">${rows}</ul>` : '<p class="hint">この期間の完了記録はありません。</p>'}
    ${undated ? `<p class="hint">別に完了日不明が ${undated}件あります。</p>` : ""}`;
}

function blockerList(last, records) {
  if (!Array.isArray(last?.blockers)) return '<p class="hint">この期間に詰まりの明細を記録した日はありません。</p>';
  const sameScope = records.filter(r => r.date < last.date && r.blockers && r.projects?.join() === last.projects.join());
  const rows = last.blockers.map(item => {
    const previous = sameScope.find(r => r.blockers.some(x => x.key === item.key));
    return `<li><b>${esc(item.title || "名称未入力")}</b><small>${esc(item.note)}${previous ? " ／ " + md(previous.date) + "にも記録" : ""}</small></li>`;
  }).join("");
  const scope = last.tasksRead ? "" : "（タスク未取得）";
  return `<p class="hint">${esc(last.date)} 時点${scope}</p>
    ${rows ? `<ul class="attention">${rows}</ul>` : '<p class="hint">確認できた記録に詰まりはありません。</p>'}`;
}

function reflections(t, start, end) {
  const notes = (pairs) => pairs.filter(([, value]) => hasValue(value)).map(([label, value]) =>
    `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join("");
  const cards = [];
  for (const e of [...t.events].sort((a, b) => (b.date || "").localeCompare(a.date || ""))) {
    if (!e.date || e.date < start || e.date > end) continue;
    const content = notes([["良かったこと", e.retro?.good], ["次に直すこと", e.retro?.next], ["数字", e.retro?.numbers]]);
    if (content) cards.push(`<article class="reflection"><h3>${esc(e.title || "イベント")}</h3><time class="hint">${esc(e.date)}</time><dl>${content}</dl></article>`);
  }
  const old = t.legacy;
  if (old && (!old.start || old.start <= end) && (!old.end || old.end >= start)) {
    const c = old.close || {};
    const content = notes([["良かったこと", c.good], ["次に直すこと", c.next], ["数字", c.numbers],
      ["引き継ぎ", c.handover], ["受け取った引き継ぎ", t.charter.carried]]);
    if (content) cards.push(`<article class="reflection"><h3>旧版の振り返り・引き継ぎ　${esc(old.name || "")}</h3>
      <p class="hint">${esc(old.start || "開始日不明")} 〜 ${esc(old.end || "終了日不明")}</p><dl>${content}</dl></article>`);
  }
  return cards.join("") || '<p class="hint">この期間の振り返りはありません。</p>';
}

function renderAnalysis() {
  analysisRange ??= periodRange("30d");
  const { start, end, preset } = analysisRange;
  const t = T(), el = $("#v-analysis");
  el.innerHTML = `<div class="analysis-period"><h2>期間分析</h2><div id="periodPick"></div>
    ${preset === "custom" ? `<label>開始 <input class="ds-input" type="date" data-range="start" value="${esc(start)}" max="${today}"></label>
      <label>終了 <input class="ds-input" type="date" data-range="end" value="${esc(end)}" max="${today}"></label>`
      : `<span class="hint">${esc(start)} 〜 ${esc(end)}</span>`}</div>`;
  DSUI.pick($("#periodPick"), { cap: "期間", value: preset, items: analysisPeriods, onChange(value) {
    analysisRange = periodRange(value); renderAnalysis();
    $(value === "custom" ? '[data-range="start"]' : "#periodPick button").focus();
  } });
  if (!start || !end || start > end || end > today) {
    el.insertAdjacentHTML("beforeend", '<p role="status">今日までの期間で、開始日と終了日を順に指定してください。</p>'); return;
  }
  const history = [...t.reviews].sort((a, b) => a.date.localeCompare(b.date));
  const inside = history.filter(r => r.date >= start && r.date <= end);
  const last = end === today ? makeReview(t) : inside.at(-1);
  const first = history.filter(r => r.date <= start).at(-1) || inside[0];
  const baseline = first === last ? null : first;
  el.insertAdjacentHTML("beforeend", `<section class="ds-card"><h2 class="ds-h">目標にどこまで近づいたか</h2>
    ${periodOutcomes(t, inside, baseline, last, start, end)}</section>
    <div class="overview-pair analysis-pair"><section class="ds-card"><h2 class="ds-h">期間中に完了した仕事</h2>${completionList(start, end)}</section>
    <section class="ds-card"><h2 class="ds-h">残っている詰まり</h2>${blockerList(last, inside)}</section></div>
    <section class="ds-card"><h2 class="ds-h">振り返り</h2>${reflections(t, start, end)}</section>`);
}

document.addEventListener("change", e => {
  if (!e.target.dataset.range) return;
  analysisRange = { ...analysisRange, preset: "custom", [e.target.dataset.range]: e.target.value };
  renderAnalysis();
});
