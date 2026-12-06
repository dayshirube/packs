/* 「記録」タブ: 日ごとの集中・時間帯・タスク別・1回ずつの記録と、その直し・足し・消し。 */
"use strict";
(() => {
  const { esc } = DSUI;
  const root = () => document.getElementById("view-records");
  let range = "week", built = false, seg;

  const RANGES = { week: { label: "7日", days: 7 }, month: { label: "30日", days: 30 }, quarter: { label: "12週", days: 84, weeks: true } };

  function build() {
    root().innerHTML = `<div class="ds-bar ft-rec-bar"><div id="recRange"></div><span class="ds-spacer"></span>
        <button type="button" class="ds-btn sm" id="recAdd"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>記録を足す</button></div>
      <div class="ds-kpis ft-kpis" id="recKpis"></div>
      <div class="ft-rec-grid">
        <div class="ds-card"><div class="ds-h">集中した時間 <small id="recChartNote"></small></div><div id="recChart" class="ft-chart"></div></div>
        <div class="ds-card"><div class="ds-h">集中しやすい時間帯</div><div id="recHours" class="ft-hours"></div><p class="ft-cap" id="recPeak"></p></div>
      </div>
      <div class="ft-rec-grid">
        <div class="ds-card"><div class="ds-h">タスク別</div><div id="recTasks"></div></div>
        <div class="ds-card"><div class="ds-h">1回ずつの記録 <small>押すと直せます</small></div><div id="recList" class="ft-rec-list"></div></div>
      </div>`;
    seg = DSUI.seg(document.getElementById("recRange"), { items: Object.entries(RANGES).map(([value, x]) => ({ value, label: x.label })), value: range,
      onChange: (v) => { range = v; draw(); } });
    document.getElementById("recAdd").onclick = () => add(DSUI.date.today());
    built = true;
  }

  function draw() {
    if (!built) build();
    const d = FA.data, S = d.settings, today = DSUI.date.today(), R = RANGES[range];
    const from = DSUI.date.addDays(today, -(R.days - 1));
    const list = d.sessions.filter((s) => s.date >= from && s.date <= today);
    const days = FT.byDay(d);
    let total = 0, n = 0, active = 0;
    for (let i = 0; i < R.days; i++) { const x = days.get(DSUI.date.addDays(from, i)); if (x?.n) { total += x.min; n += x.n; active++; } }
    document.getElementById("recKpis").innerHTML = `<div class="ds-kpi"><span>合計</span><b>${esc(FA.hmLabel(total))}</b></div>
      <div class="ds-kpi"><span>集中</span><b>${n}<small>回</small></b></div>
      <div class="ds-kpi"><span>1日あたり</span><b>${esc(FA.hmLabel(Math.round(total / R.days)))}</b></div>
      <div class="ds-kpi"><span>集中した日</span><b>${active}<small>/ ${R.days}日</small></b></div>
      <div class="ds-kpi"><span>続けて</span><b>${FT.streak(d, today)}<small>日</small></b></div>`;
    drawChart(days, from, today, R, S);
    drawHours(list);
    const rows = FT.byTask(list), max = Math.max(1, ...rows.map((x) => x.min));
    document.getElementById("recTasks").innerHTML = rows.length ? rows.slice(0, 12).map((x) => `<div class="ft-trow"><div class="ft-trow-name">${x.task ? `<b>${esc(x.task)}</b> ${esc(x.title)}` : '<span class="ds-muted">タスクなし</span>'}</div>
      <div class="ds-track"><i style="width:${(x.min / max * 100).toFixed(1)}%"></i></div><span class="ds-num">${esc(FA.hmLabel(x.min))}<small> · ${x.n}回</small></span></div>`).join("")
      : DSUI.empty({ title: "この期間の記録はありません", icon: false });
    // 1回ずつ（新しい順・日ごと）
    const byDate = new Map();
    for (const s of list.slice().sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))) (byDate.get(s.date) || byDate.set(s.date, []).get(s.date)).push(s);
    document.getElementById("recList").innerHTML = byDate.size ? [...byDate].map(([date, xs]) => `<div class="ft-day-h"><b>${esc(DSUI.date.title(date))}</b><span>${xs.length}回 · ${esc(FA.hmLabel(xs.reduce((a, s) => a + (Number(s.min) || 0), 0)))}</span></div>
      <ul class="ft-sessions">${xs.map(FA.sessionRow).join("")}</ul>`).join("")
      : DSUI.empty({ title: "この期間の記録はありません", body: "タイマーで集中を終えると、ここに並びます", icon: false });
  }

  // 日ごと（12週は週ごと）の棒。目標の線つき
  function drawChart(days, from, today, R, S) {
    const bars = [];
    if (R.weeks) {
      for (let w = 0; w < 12; w++) {
        let min = 0; const start = DSUI.date.addDays(from, w * 7);
        for (let i = 0; i < 7; i++) min += days.get(DSUI.date.addDays(start, i))?.min || 0;
        bars.push({ key: start, min, label: DSUI.date.md(start), now: w === 11 });
      }
    } else {
      for (let i = 0; i < R.days; i++) { const k = DSUI.date.addDays(from, i); bars.push({ key: k, min: days.get(k)?.min || 0, label: R.days <= 7 ? DSUI.date.weekday(k, "narrow") : DSUI.date.md(k), now: k === today }); }
    }
    const goal = R.weeks ? S.goal * S.focus * 5 : S.goal * S.focus;
    const max = Math.max(goal * 1.15, ...bars.map((b) => b.min), 60);
    const W = 640, H = 200, P = { l: 34, r: 8, t: 10, b: 24 }, iw = W - P.l - P.r, ih = H - P.t - P.b, bw = iw / bars.length;
    const y = (v) => P.t + ih - v / max * ih;
    const step = max > 600 ? 240 : max > 240 ? 120 : 60;
    const grid = []; for (let v = 0; v <= max; v += step) grid.push(v);
    const every = bars.length > 14 ? Math.ceil(bars.length / 10) : 1;
    document.getElementById("recChartNote").textContent = R.weeks ? `週ごと · 点線は目標（${S.goal}回×5日）` : `点線は1日の目標（${S.goal}回）`;
    document.getElementById("recChart").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="集中した時間の棒グラフ">
      ${grid.map((v) => `<line class="g" x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${P.l - 6}" y="${y(v) + 4}" text-anchor="end">${v / 60}h</text>`).join("")}
      ${bars.map((b, i) => { const h = Math.max(b.min ? 2 : 0, ih - (y(b.min) - P.t)); const x = P.l + i * bw + bw * 0.18;
        return `<rect class="b${b.now ? " now" : ""}${b.min >= goal ? " hit" : ""}" x="${x.toFixed(1)}" y="${(P.t + ih - h).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(5, bw * 0.2).toFixed(1)}"><title>${esc(b.key)} ${esc(FA.hmLabel(b.min))}</title></rect>`
          + (i % every === 0 || b.now ? `<text class="ax${b.now ? " now" : ""}" x="${(P.l + i * bw + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(b.label)}</text>` : ""); }).join("")}
      <line class="goal" x1="${P.l}" x2="${W - P.r}" y1="${y(goal)}" y2="${y(goal)}"/></svg>`;
  }

  function drawHours(list) {
    const h = FT.byHour(list);
    const lo = Math.min(6, ...h.map((v, i) => v ? i : 24)), hi = Math.max(22, ...h.map((v, i) => v ? i + 1 : 0));
    const max = Math.max(1, ...h), peak = h.indexOf(Math.max(...h));
    document.getElementById("recHours").innerHTML = h.slice(lo, hi).map((v, j) => { const i = lo + j;
      return `<div class="ft-hour${i === peak && v ? " peak" : ""}" title="${i}時台 ${v}分"><i style="height:${(v / max * 100).toFixed(1)}%"></i><span>${i % 3 === 0 ? i : ""}</span></div>`; }).join("");
    document.getElementById("recPeak").textContent = h[peak] ? `いちばん集中しているのは ${peak}時台（この期間で ${FA.hmLabel(h[peak])}）` : "記録がたまると、集中しやすい時間帯が分かります";
  }

  // 1回の記録を直す・足す
  const taskOptions = (cur) => {
    const opts = [{ value: "", label: "タスクなし" }, ...FA.tasks.map((t) => ({ value: t.id, label: `${t.id} ${t.title}`.slice(0, 60) }))];
    if (cur?.task && !FA.tasks.some((t) => t.id === cur.task)) opts.splice(1, 0, { value: cur.task, label: `${cur.task} ${cur.title || ""}`.slice(0, 60) });
    return opts;
  };
  const fieldsFor = (s, withDate) => [
    ...(withDate ? [{ name: "date", label: "日付", type: "date", required: true }] : []),
    { row: [{ name: "start", label: "始めた時刻", type: "time", required: true }, { name: "min", label: "分", type: "number", min: 1, max: 600, step: 1, required: true }] },
    ...(FA.taskOk ? [{ name: "task", label: "タスク", type: "select", options: taskOptions(s) }] : []),
    { name: "note", label: "進んだこと", type: "textarea", rows: 2, maxlength: 200, placeholder: "一言" },
  ];
  const endOf = (start, min) => { const m = FT.toMin(start) + min; return m >= 1440 ? "23:59" : `${FT.pad(Math.floor(m / 60))}:${FT.pad(m % 60)}`; };
  function apply(s, v) {
    const t = FA.tasks.find((x) => x.id === v.task);
    s.start = v.start; s.min = Math.round(v.min); s.end = endOf(v.start, s.min); s.note = String(v.note || "").trim();
    if (v.date) s.date = v.date;
    if ("task" in v) { if (v.task !== s.task) s.title = t ? t.title : ""; s.task = v.task || ""; if (!s.task) s.title = ""; }
    delete s.early;
  }
  async function edit(id) {
    const s = FA.data.sessions.find((x) => x.id === id); if (!s) return;
    const r = await DSUI.dialog({ title: `${DSUI.date.title(s.date)} の集中`, ok: "保存", fields: fieldsFor(s, false),
      values: { start: s.start, min: s.min, task: s.task, note: s.note },
      more: { label: "削除", danger: true, confirm: "この記録を消しますか？" },
      onMore: async () => { FA.commit((d) => { d.sessions = d.sessions.filter((x) => x.id !== id); }); return { $more: true }; },
      onSave: async (v) => { FA.commit((d) => { const x = d.sessions.find((y) => y.id === id); if (x) apply(x, v); }); } });
    if (r?.$more) {
      const removed = { ...s };
      DSUI.toast("記録を消しました", { undo: () => FA.commit((d) => { if (!d.sessions.some((x) => x.id === removed.id)) d.sessions.push(removed); }) });
    }
  }
  async function add(date) {
    const now = new Date(), S = FA.data.settings, st = new Date(now.getTime() - S.focus * FT.MIN);
    const run = FA.data.run;
    const r = await DSUI.dialog({ title: "集中の記録を足す", body: "タイマーを使わずに集中したときに。", ok: "足す", fields: fieldsFor(null, true),
      values: { date, start: FT.hm(st.getTime()), min: S.focus, task: run.task || "" },
      onSave: async (v) => {
        FA.commit((d) => { const s = { id: `m${Date.now().toString(36)}`, date: v.date, task: "", title: "" }; apply(s, v); d.sessions.push(s); });
      } });
    if (r) DSUI.toast("記録を足しました");
  }

  window.FTViews = Object.assign(window.FTViews || {}, { records: { draw: (force) => { if (force || !root().hidden) draw(); }, edit, add } });
})();
