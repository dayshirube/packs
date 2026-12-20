"use strict";

const taskStates = { todo: "未着手", doing: "進行中", waiting: "待ち", done: "完了" };
let scheduleOffset = 0;
let workFilter = "all";

function scopeLabel(t) {
  return t.projectIds.map(id => projects.find(p => p.id === id)?.name || id).join("・") || "対象の大枠が未設定";
}

function scopeControls(t) {
  const choices = projects.map(p => '<label><input type="checkbox" data-project="' + esc(p.id) + '"' +
    (t.projectIds.includes(p.id) ? " checked" : "") + '> ' + esc(p.name) + '</label>');
  for (const id of t.projectIds.filter(id => !projects.some(p => p.id === id))) {
    choices.push(`<label><input type="checkbox" data-project="${esc(id)}" checked> ${esc(id)}（大枠を確認できません）</label>`);
  }
  return `<fieldset class="scope-choices"><legend>このチームの大枠</legend>
    <p class="hint">このチームのメンバー表・ガント・WBS に載せる仕事を選びます。</p>
    ${projectLoadError ? "大枠を取得できません。画面を再読み込みしてください。" : choices.join("") || "大枠がまだありません。"}</fieldset>`;
}

function taskNotice() {
  if (taskLoad === "ready") return "";
  if (taskLoad === "loading") return DSUI.loading?.("rows", "チームの仕事を読み込み中…") ?? "<p>チームの仕事を読み込み中…</p>";
  const states = { unset: "このチームの大枠を選ぶと、チームの仕事が表示されます。", error: "タスクを取得できません。画面を再読み込みしてください。" };
  return `<p class="work-notice">${states[taskLoad]} ${taskLoad === "unset" ? goButton("charter", "大枠を選ぶ") : ""}</p>`;
}

function goButton(view, label) {
  return `<button type="button" class="ds-btn sm" data-go="${view}">${label}</button>`;
}

function openWork(task) {
  return `<button type="button" class="work-link" data-work="${esc(task.id)}" title="${esc(task.id)}">${esc(task.title)}</button>`;
}

function deadline(task) {
  if (!task.due) return "期限未定";
  if (task.status === "done") return md(task.due) + "・完了";
  const days = diff(task.due, today);
  return md(task.due) + "・" + (days < 0 ? -days + "日超過" : days === 0 ? "今日期限" : "あと" + days + "日");
}

function delta(actual, reference) {
  // 同じ単位の数値だけを引き算する。指標の良し悪しは推定しない。
  const a = measure(actual), b = measure(reference);
  if (!a || !b || a.unit !== b.unit) return "";
  const n = Number((a.value - b.value).toFixed(6));
  if (!Number.isFinite(n)) return "";
  return (n > 0 ? "+" : "") + n + (a.unit === "%" ? "ポイント" : a.unit);
}

const hasValue = value => value != null && String(value).trim() !== "";

function measure(raw) {
  const match = String(raw ?? "").trim().match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*([^\d\s]*)$/);
  if (!match || !Number.isFinite(Number(match[1]))) return null;
  return { value: Number(match[1]), unit: match[2].replace("％", "%") };
}

function goalTrends(t) {
  const charts = [];
  for (const goal of t.charter.goals) {
    const samples = new Map();
    for (const r of t.reviews) {
      const record = r.goals.find(g => g.id === goal.id && g.metric === goal.metric);
      if (record && hasValue(record.actual)) samples.set(r.date, record.actual);
    }
    if (hasValue(goal.actual)) samples.set(today, goal.actual);
    const points = [...samples].sort(([a], [b]) => a.localeCompare(b)).map(([date, raw]) => ({ date, raw, n: measure(raw) }));
    const last = points.at(-1);
    if (!last?.n) continue;
    const series = points.filter(p => p.n?.unit === last.n.unit).slice(-8);
    const target = measure(goal.target);
    const withTarget = target?.unit === last.n.unit;
    const vals = series.map(p => p.n.value);
    if (withTarget) vals.push(target.value);
    const min = Math.min(...vals), max = Math.max(...vals), first = series[0];
    const x = date => series.length === 1 ? 150 : 7 + 286 * diff(date, first.date) / diff(last.date, first.date);
    const y = v => min === max ? 30 : 50 - 40 * (v - min) / (max - min);
    const label = series.map(p => md(p.date) + " " + p.raw).join("、");
    charts.push(`<figure class="goal-trend"><figcaption><b>${esc(goal.metric || goal.text || "実績")}</b>
      <span>${esc(last.raw)} ${withTarget ? `<small>目標 ${esc(goal.target)}</small>` : ""}</span></figcaption>
      <svg viewBox="0 0 300 60" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>
      ${withTarget ? `<line class="target-line" x1="0" x2="300" y1="${y(target.value)}" y2="${y(target.value)}"/>` : ""}
      <polyline points="${series.map(p => x(p.date) + "," + y(p.n.value)).join(" ")}"/>
      ${series.map(p => `<circle cx="${x(p.date)}" cy="${y(p.n.value)}" r="3.5"><title>${esc(md(p.date) + " " + p.raw)}</title></circle>`).join("")}</svg>
      <div class="chart-axis"><small>${esc(first.date + "　" + first.raw)}</small>${series.length > 1 ? `<small>${esc(last.date + "　" + last.raw)}</small>` : ""}</div></figure>`);
  }
  return charts.join("") || '<p class="hint">数値の実績を入力すると、記録日ごとの変化がここに出ます。</p>';
}

function stateChart() {
  if (taskLoad !== "ready") return taskNotice();
  const counts = Object.entries(taskStates).map(([status, name]) => ({
    status, name, count: TASKS.filter(x => x.status === status).length,
  }));
  return `<p class="task-total"><b>${TASKS.length}</b> 件のタスク</p>
    <div class="state-bar" aria-hidden="true">${counts.filter(c => c.count).map(c =>
      `<i class="state-${c.status}" style="flex:${c.count}"></i>`).join("")}</div>
    <ul class="state-key">${counts.map(c => `<li><i class="state-${c.status}"></i>${c.name} <b>${c.count}件</b></li>`).join("")}</ul>`;
}

function goalTable(t) {
  const goals = t.charter.goals;
  if (!goals.length) return '<p class="work-notice">目標と実績が未入力です。</p>';
  const rows = goals.map(g => {
    const prior = t.reviews.at(-1)?.goals.find(x => x.id === g.id && x.metric === g.metric);
    const gap = delta(g.actual, g.target);
    const change = prior && hasValue(prior.actual) && hasValue(g.actual)
      ? (String(prior.actual) === String(g.actual) ? "変化なし" : delta(g.actual, prior.actual) || (prior.actual + " → " + g.actual))
      : "比較記録なし";
    return `<tr><th scope="row">${esc(g.text || "目標名未入力")}<small>${esc(g.metric)}</small></th>
      <td>${esc(hasValue(g.target) ? g.target : "未入力")}</td><td><b>${esc(hasValue(g.actual) ? g.actual : "未入力")}</b></td>
      <td>${esc(gap || "—")}</td><td>${esc(change)}</td></tr>`;
  }).join("");
  return workTable(["目標・指標", "目標値", "実績", "実績 − 目標", "前回比"], rows);
}

function workTable(cols, rows) {
  return `<div class="work-scroll"><table class="ds-table work-table"><thead><tr>${cols.map(c => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function byDeadline(a, b) {
  return (a.due || "9999").localeCompare(b.due || "9999") || a.id.localeCompare(b.id);
}

function teamRows(t) {
  const notice = taskNotice();
  const headers = ["メンバー・役割", "今の仕事", "納期状態", "次の仕事（合意済み）"];
  if (notice) {
    const members = t.charter.members.filter(m => m.name.trim());
    return notice + (members.length ? workTable(headers, members.map(m =>
      `<tr><th scope="row">${esc(m.name)}<small>${esc(m.role || "役割未設定")}</small></th><td colspan="3" class="hint">タスク未取得</td></tr>`).join("")) : "");
  }
  const active = TASKS.filter(x => x.status !== "done").sort(byDeadline);
  const owners = new Map();
  for (const m of t.charter.members) if (m.name.trim()) owners.set(m.name.trim(), m.role);
  for (const task of active) {
    const name = task.assignee.trim();
    if (name && !owners.has(name)) owners.set(name, "");
  }
  owners.set("", "");
  return workTable(headers, [...owners].map(([name, role]) => {
    const jobs = active.filter(x => x.assignee.trim() === name);
    const options = jobs.filter(x => x.status === "todo");
    const more = !name && options.length > 3;
    const preview = new Set(name ? [] : options.slice(0, 3));
    const current = jobs.filter(x => x.status !== "todo" || preview.has(x));
    const agreed = options.find(x => x.id === t.plans.find(p => p.owner === name)?.task);
    const picker = `<button type="button" class="work-link" aria-haspopup="dialog" data-plan="${esc(name)}" aria-label="${esc(name || "担当未定")}の次の仕事を選ぶ">${esc(agreed?.title || "次は未定")} <span class="hint">変更</span></button>`;
    const lines = current.length ? current : [null];
    const span = lines.length + Number(more);
    const rendered = lines.map((x, i) => `<tr>
      ${i === 0 ? `<th scope="row" rowspan="${span}">${esc(name || "担当未定")}<small>${esc(name ? role || "役割未設定" : "")}</small></th>` : ""}
      <td>${x ? openWork(x) + "<small>" + esc(taskStates[x.status] || x.status) + "</small>" : '<span class="hint">該当する仕事なし</span>'}</td>
      <td class="${x?.due && x.due < today ? "late" : ""}">${x ? esc(deadline(x)) : "—"}</td>
      ${i === 0 ? `<td rowspan="${span}">${options.length ? picker : "次は未定"}${agreed ? `<small>着手 ${agreed.start ? md(agreed.start) : "日付未定"} ／ ${esc(deadline(agreed))}</small>` : ""}</td>` : ""}</tr>`).join("");
    if (!more) return rendered;
    return rendered + `<tr><td colspan="2"><button type="button" class="work-link" data-work-filter="unassigned">担当未定の仕事をすべて見る（${jobs.length}件）</button></td></tr>`;
  }).join(""));
}

function attention(t) {
  const s = stats(t);
  return [
    ...s.lateMs.map(m => ({ key: "ms:" + m.id, title: m.title || "節目", note: md(m.date) + "・節目を超過", go: "charter" })),
    ...s.lateTodos.map(x => ({ key: "prep:" + x.ev.id + ":" + x.id, title: x.title, note: md(x.due) + "・準備が遅延", go: "events", id: x.ev.id })),
    ...s.open.filter(i => i.kind === "issue" || i.level === "high").map(i => ({
      key: "issue:" + i.id, title: i.title, note: i.action || (i.kind === "issue" ? "未解決の課題" : "高いリスク"), go: "issues" })),
    ...TASKS.filter(x => x.status !== "done" && (x.status === "waiting" || (x.due && x.due < today))).sort(byDeadline)
      .map(x => ({ key: "task:" + x.id, title: x.title, note: [x.status === "waiting" &&
        (x.waitingSince ? md(x.waitingSince) + "から待ち" : "待ち"), deadline(x)].filter(Boolean).join(" ／ "), go: "task", id: x.id })),
  ];
}

function renderHome() {
  const t = T(), goals = t.charter.goals, alerts = attention(t);
  const missing = [];
  if (!goals.length) missing.push("目標");
  else if (goals.some(g => !hasValue(g.target) || !hasValue(g.actual))) missing.push("目標値・実績");
  if (taskLoad !== "ready") missing.push("チームのタスク");
  const upcoming = t.milestones.filter(m => !m.done && m.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const undated = t.milestones.some(m => !m.done && !m.date);
  const booked = [...t.meetings].filter(m => m.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const meeting = [booked?.date, nextMeeting(t)].filter(Boolean).sort()[0];
  const review = t.reviews.at(-1);
  const nextButton = booked && booked.date === meeting
    ? `<button class="ds-btn sm" data-go="meetings" data-meeting-id="${esc(booked.id)}">定例を開く</button>`
    : meeting ? `<button class="ds-btn sm" data-go="meetings" data-go-mt="${esc(meeting)}">下書きを作る</button>` : "";
  const comparison = review && taskLoad === "ready" && review.projects?.join() === [...t.projectIds].sort().join()
    ? `前回の要対応 ${review.alerts}件 → 今回 ${alerts.length}件` : "";
  const list = alerts.map(({title, note: why, go: dest, id}) =>
    `<li><button class="work-link" type="button" ${dest === "task" ? `data-work="${esc(id)}"` : `data-go="${dest}" ${id ? `data-go-ev="${esc(id)}"` : ""}`}>${esc(title || "名称未入力")}</button><small>${esc(why)}</small></li>`).join("");
  $("#v-home").innerHTML = `<div class="overview">
    <div class="overview-heading"><h1>チームの現在地</h1>${alerts.length ? `<span class="pill bad">要対応 ${alerts.length}件</span>` : ""}
      ${missing.length ? `<span class="pill warn">情報不足</span><span class="hint">${missing.join("・")}を確認</span>` : ""}</div>
    <div class="overview-pair"><section class="ds-card"><h2 class="ds-h">目的と目標 ${goButton("charter", "チーム設定")}</h2>
      <p class="purpose">${esc(t.charter.purpose || "目的はまだ入力されていません。")}</p>${goalTable(t)}</section>
    <section class="ds-card milestone-card"><h2 class="ds-h">次の節目</h2>
      <strong>${esc(upcoming?.title || (upcoming ? "名称未入力" : undated ? "日付未定" : "予定なし"))}</strong>
      ${upcoming ? `<p>${md(upcoming.date)}・${rel(upcoming.date)}</p>` : ""}
      <div class="meeting-next"><small>次の定例</small> ${meeting ? md(meeting) : "曜日未設定"} ${nextButton} ${goButton("meetings", "定例の記録")}</div></section></div>
    <div class="overview-pair chart-pair"><section class="ds-card"><h2 class="ds-h">目標の実績推移</h2>${goalTrends(t)}</section>
    <section class="ds-card"><h2 class="ds-h">仕事の内訳</h2>${stateChart()}</section></div>
    <section class="ds-card"><h2 class="ds-h">メンバーの仕事 <span>${goButton("schedule", "ガント")} ${goButton("wbs", "WBS")}</span></h2>
      ${teamRows(t)}</section>
    <div class="overview-pair"><section class="ds-card"><h2 class="ds-h">詰まり・判断が必要なこと ${goButton("issues", "課題と決定")}</h2>
      ${list ? `<ul class="attention">${list}</ul>` : '<p class="hint">入力済みの記録に該当項目はありません。</p>'}</section>
    <section class="ds-card"><h2 class="ds-h">前回からの変化</h2>
      <p>${review ? `前回確認 ${esc(md(review.date))}。目標ごとの変化は上の「前回比」に表示します。` : "初回の確認記録がまだありません。"}</p>
      ${comparison ? `<p>${esc(comparison)}</p>` : ""}
      <button type="button" class="ds-btn sm" data-review ${taskLoad === "loading" || taskLoad === "error" ? "disabled" : ""}>今の状態を比較用に記録</button></section></div>
    </div>`;
}

function backlogEntries() {
  const t = T();
  const entries = TASKS.map(x => ({ date: x.due, title: openWork(x), kind: "タスク", who: x.assignee.trim(),
    status: taskStates[x.status] || x.status, done: x.status === "done" }));
  for (const e of t.events.filter(e => e.status !== "cancel")) {
    const link = title => `<button class="work-link" data-ev="${esc(e.id)}">${esc(title || "名称未入力")}</button>`;
    entries.push({ date: e.date, title: link(e.title), kind: "イベント", who: e.owner,
      status: STATUS.find(s => s.value === e.status)?.name, done: e.status === "done" });
    for (const item of e.todos) entries.push({ date: item.due, title: link(item.title) + "<small>" + esc(e.title) + "</small>",
      kind: "準備", who: item.owner, status: item.done ? "完了" : "未完了", done: item.done });
  }
  for (const m of t.milestones) entries.push({ date: m.date, title: `<button class="work-link" data-go="charter">${esc(m.title || "名称未入力")}</button>`,
    kind: "節目", who: "", status: m.done ? "達成" : "予定", done: m.done });
  return entries;
}

function renderWorkList() {
  const entries = backlogEntries(), open = entries.filter(x => !x.done).length;
  $("#v-work").innerHTML = `<button type="button" class="backlog-entry" data-backlog aria-haspopup="dialog">
    <strong>バックログ</strong><span class="backlog-counts">未完了 ${open}件<span>完了 ${entries.length - open}件</span></span>
    <span class="backlog-open">全${entries.length}件を見る</span></button>${taskNotice()}`;
  if ($("#backlogDialog").open) renderBacklog(entries);
}

function renderBacklog(entries = backlogEntries()) {
  const lists = { all:entries, open:entries.filter(x => !x.done), done:entries.filter(x => x.done),
    unassigned:entries.filter(x => !x.done && x.kind === "タスク" && !x.who) };
  const filters = [["all", "すべて"], ["open", "未完了"], ["done", "完了"], ["unassigned", "担当未定"]];
  const visible = lists[workFilter].sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  const rows = visible.map(x => `<tr><td class="${!x.done && x.date && x.date < today ? "late" : ""}">${x.date ? md(x.date) : "日程未定"}</td>
    <td>${x.title}</td><td>${x.kind}</td><td>${esc(x.who || (x.kind === "節目" ? "—" : "担当未定"))}</td><td>${esc(x.status)}</td></tr>`).join("");
  $("#backlogList").innerHTML = `<div class="ds-seg" role="group" aria-label="バックログの絞り込み">${filters.map(([key, label]) =>
    `<button type="button" data-work-filter="${key}" aria-pressed="${key === workFilter}">${label}（${lists[key].length}）</button>`).join("")}</div>
    ${taskNotice()}${rows ? workTable(["日程", "件名", "種類", "担当", "状態"], rows) : '<p class="hint">該当する項目はありません。</p>'}`;
}

function renderWbs() {
  const t = T(), goals = t.charter.goals;
  const children = new Map(), seen = new Set(), byId = new Set(TASKS.map(x => x.id));
  for (const x of TASKS) {
    if (!children.has(x.parent)) children.set(x.parent, []);
    children.get(x.parent).push(x);
  }
  function branch(task, inherited) {
    if (seen.has(task.id)) return "";
    seen.add(task.id);
    const own = goals.find(g => g.roots?.includes(task.id)), goal = own || inherited;
    const label = goal ? (own ? "" : "上位と同じ・") + (goal.text || "目標名未入力") : "目標未設定";
    const childCards = (children.get(task.id) || []).map(x => branch(x, goal)).join("");
    return `<li><div class="wbs-card"><small>${esc(task.id)} · ${esc(taskStates[task.status] || task.status)}</small>
      ${openWork(task)}<span>${esc(task.assignee || "担当未定")} ／ ${esc(deadline(task))}</span>
      ${goals.length ? `<button class="work-link" aria-haspopup="dialog" data-goal-task="${esc(task.id)}" aria-label="${esc(task.title)}の目標を選ぶ">${esc(label)} <small>変更</small></button>` : esc(label)}</div>
      ${childCards ? `<ul>${childCards}</ul>` : ""}</li>`;
  }
  const roots = TASKS.filter(x => !byId.has(x.parent)).map(x => branch(x, null));
  for (const x of TASKS) if (!seen.has(x.id)) roots.push(branch(x, null));
  $("#v-wbs").innerHTML = `<h2 class="ds-h">仕事の親子関係（WBS） ${goButton("charter", "チーム設定")}</h2>
    <p class="hint">親の仕事から子の仕事へ線が続きます。目標は子の仕事にも引き継がれます。</p>
    ${taskNotice() || (roots.length ? `<ul class="wbs-tree">${roots.join("")}</ul>` : "この大枠に仕事はありません。")}`;
}

document.addEventListener("change", event => {
  const el = event.target, t = T();
  if (el.hasAttribute("data-project")) {
    const id = el.dataset.project;
    t.projectIds = el.checked ? [...new Set([...t.projectIds, id])] : t.projectIds.filter(x => x !== id);
    save(true); loadTeamTasks();

  }
});

function chooseOption(title, choices, selected, apply) {
  const dialog = document.createElement("dialog");
  dialog.className = "team-dialog"; dialog.setAttribute("aria-labelledby", "choiceTitle");
  dialog.innerHTML = `<h2 id="choiceTitle">${esc(title)}</h2><div class="team-options">
    ${choices.map(([id, label, note]) => `<button type="button" class="ds-item" data-choice="${esc(id)}" ${id === selected ? 'aria-current="true" autofocus' : ""}>
      ${esc(label)}${id === selected ? " ✓" : ""}${note ? `<small>${esc(note)}</small>` : ""}</button>`).join("")}</div>
    <button type="button" class="ds-btn sm" data-cancel>キャンセル</button>`;
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.onclick = event => {
    const item = event.target.closest("[data-choice]");
    if (item) { dialog.close(); apply(item.dataset.choice); }
    else if (event.target.closest("[data-cancel]")) dialog.close();
  };
  document.body.append(dialog); dialog.showModal();
}

document.addEventListener("click", async event => {
  const plan = event.target.closest("[data-plan]");
  if (plan) {
    const t = T(), owner = plan.dataset.plan;
    const jobs = TASKS.filter(x => x.status === "todo" && x.assignee.trim() === owner).sort(byDeadline);
    const agreed = jobs.find(x => x.id === t.plans.find(p => p.owner === owner)?.task);
    chooseOption((owner || "担当未定") + "の次の仕事", [["", "次は未定"], ...jobs.map(x => [x.id, x.title, x.id + " ／ " + deadline(x)])], agreed?.id || "", id => {
      t.plans = t.plans.filter(p => p.owner !== owner && p.task !== id);
      if (id) t.plans.push({ owner, task: id });
      save(true); renderHome();
      $("#v-home").querySelector(`[data-plan="${CSS.escape(owner)}"]`)?.focus();
    });
    return;
  }
  const link = event.target.closest("[data-goal-task]");
  if (link) {
    const id = link.dataset.goalTask, goals = T().charter.goals;
    const own = goals.find(g => g.roots?.includes(id));
    chooseOption("仕事に結び付く目標", [["", "個別の指定を外す（上位の目標を使う）"], ...goals.map(g => [g.id, g.text || "目標名未入力"])], own?.id || "", chosen => {
      for (const g of goals) {
        g.roots = (g.roots || []).filter(root => root !== id);
        if (g.id === chosen) g.roots.push(id);
      }
      save(true); renderWbs();
      $("#v-wbs").querySelector(`[data-goal-task="${CSS.escape(id)}"]`)?.focus();
    });
    return;
  }
  const task = event.target.closest("[data-work]");
  if (task && TASKS.some(x => x.id === task.dataset.work)) {
    try { await DayShirube.call("ui.openTask", { id: task.dataset.work }); }
    catch (e) { DSUI.toast("タスクを開けませんでした: " + e.message); }
  }
  if (event.target.closest("[data-review]")) {
    const t = T();
    const review = makeReview(t);
    t.reviews = t.reviews.filter(r => r.date !== today);
    t.reviews.push(review);
    save(true); render();
  }
  const filter = event.target.closest("[data-work-filter]"), opener = event.target.closest("[data-backlog]");
  if (filter || opener) {
    workFilter = filter?.dataset.workFilter || "all";
    const dialog = $("#backlogDialog");
    renderBacklog();
    if (!dialog.open) dialog.showModal();
    else dialog.querySelector('[aria-pressed="true"]').focus();
    return;
  }
  if (event.target.closest("[data-backlog-close]")) $("#backlogDialog").close();
  const shift = event.target.closest("[data-weeks]");
  if (shift) {
    scheduleOffset = shift.dataset.weeks === "today" ? 0 : scheduleOffset + Number(shift.dataset.weeks);
    renderSchedule();
  }
});
