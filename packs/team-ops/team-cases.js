"use strict";

// 案件の範囲は既存の大枠か、同じ大枠の親課題とその子孫。
function caseChoices() {
  const parents = new Set(TASKS.map(task => task.parent).filter(Boolean));
  return T().projectIds.flatMap(id => {
    const project = projects.find(p => p.id === id);
    if (!project) return [];
    const item = root => ({ key: root ? "task:" + root.id : "project:" + id,
      name: root ? root.title : project.name, project, root });
    return [item(null), ...TASKS.filter(task => task.project.id === id && parents.has(task.id)).map(item)];
  });
}

function selectedCase(choices = caseChoices()) {
  return choices.find(item => item.key === T().caseKey) || choices[0];
}

function caseBranch(root, children) {
  const branch = [], stack = [root], seen = new Set();
  while (stack.length) {
    const task = stack.pop();
    if (seen.has(task.id)) continue;
    seen.add(task.id);
    branch.push(task);
    stack.push(...(children.get(task.id) || []).slice().reverse());
  }
  return branch;
}

function caseNext(tasks, children, byId) {
  const agreed = new Set(T().plans.filter(plan => {
    const task = byId.get(plan.task);
    return task?.status === "todo" && task.assignee.trim() === plan.owner;
  }).map(plan => plan.task));
  const eligible = tasks.filter(task => {
    if ((children.get(task.id) || []).some(child => child.status !== "done")) return false;
    const seen = new Set();
    for (let node = task; node; node = byId.get(node.parent)) {
      if (seen.has(node.id) || !["todo", "doing"].includes(node.status) || (node.start && node.start > today)) return false;
      seen.add(node.id);
    }
    return true;
  });
  const rank = task => agreed.has(task.id) ? 0 : task.status === "doing" ? 1 : 2;
  const pri = { high: 0, mid: 1, low: 2 };
  eligible.sort((a, b) => rank(a) - rank(b) || (a.due || "9999").localeCompare(b.due || "9999")
    || (pri[a.priority] ?? 1) - (pri[b.priority] ?? 1) || a.id.localeCompare(b.id));
  const task = eligible[0];
  if (!task) return null;
  const agreedNext = agreed.has(task.id);
  const reason = agreedNext ? "チームの着手予定" : task.status === "doing" ? "進行中の仕事を再開" :
    eligible.length === 1 ? "今着手できる仕事" : task.due ? "着手できる仕事のうち期限が近い" : "着手できる仕事の中で優先度が高い";
  return { task, reason };
}

function caseIssue(task, label = task.title) {
  return `<button type="button" class="work-link" data-case-issue="${esc(task.id)}">${esc(label)}</button>`;
}

function getCaseContext(item) {
  const team = T(), { project, root } = item;
  const all = TASKS.filter(t => t.project.id === project.id);
  const children = new Map();
  for (const task of all) {
    if (!children.has(task.parent)) children.set(task.parent, []);
    children.get(task.parent).push(task);
  }
  const tasks = root ? caseBranch(root, children) : all;
  const ids = new Set(tasks.map(t => t.id));
  const groups = root ? children.get(root.id) || [] : tasks.filter(t => !ids.has(t.parent));
  const next = caseNext(tasks, children, new Map(all.map(t => [t.id, t])));
  // チーム全体に記載された節目・判断事項は、表示範囲とチームの対象大枠が一致する場合だけ使う。
  const wholeTeam = !root && team.projectIds.length === 1;
  const goals = team.charter.goals.filter(g => g.roots?.length ? g.roots.some(id => ids.has(id)) : wholeTeam);
  const cards = discussionBoards(team).flatMap(board => board.cards).filter(c => c.refs?.some(ref => ref.target?.startsWith("task:") && ids.has(ref.target.slice(5))));
  const milestones = tasks.flatMap(task => (task.milestones || []).map(m => ({ ...m, task })));
  if (wholeTeam) milestones.push(...team.milestones);
  const seen = new Set();
  const schedule = milestones.filter(m => {
    const key = JSON.stringify([m.date || "", m.title]);
    if (!m.title || seen.has(key)) return false;
    seen.add(key); return true;
  });
  const seenDue = new Set(schedule.map(m => m.task?.id + ":" + m.date));
  for (const task of tasks) if (task.due && task.status !== "done" && !seenDue.has(task.id + ":" + task.due))
    schedule.push({ date: task.due, title: task.title, task, due: true });
  schedule.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  const issues = wholeTeam ? team.issues.filter(i => i.status === "open" && i.title) : [];
  const decisions = wholeTeam ? team.decisions.filter(d => d.text) : [];
  const references = new Map();
  for (const ref of [...tasks.flatMap(t => t.references || []), ...cards.flatMap(c => c.refs || [])]) {
    if (boardRefValid(ref.target) && !/^(task|chat):/i.test(ref.target) && !references.has(ref.target))
      references.set(ref.target, ref.label || ref.target);
  }
  return { item, tasks, groups, children, next, goals, schedule, issues, cards, decisions, references };
}

function casePicker(choices, item) {
  if (choices.length === 1) return "";
  const options = choices.filter(c => !c.root).map(c => `<optgroup label="${esc(c.project.name)}">${choices.filter(opt => opt.project.id === c.project.id).map(opt =>
    `<option value="${esc(opt.key)}" ${opt.key === item.key ? "selected" : ""}>${esc(opt.root ? opt.name : opt.name + " 全体")}</option>`).join("")}</optgroup>`).join("");
  return `<label class="case-picker">案件を切り替え<select class="ds-input" id="casePick">${options}</select></label>`;
}

function caseCurrent({tasks, goals, item}) {
  const actuals = goals.filter(g => hasValue(g.actual));
  if (actuals.length) {
    const fact = g => `<div class="case-fact"><div class="case-caption">${esc(g.text || g.metric || "目標の実績")}</div>
    <p>${esc(g.actual)}${hasValue(g.target) ? ' <small>／ 目標 ' + esc(g.target) + '</small>' : ''}</p></div>`;
    return fact(actuals[0]) + (actuals.length > 1 ? '<details><summary>ほかの目標の実績（' + (actuals.length-1) + '）</summary>' + actuals.slice(1).map(fact).join("") + '</details>' : "");
  }
  const note = item.root?.resumeNote || (tasks.length === 1 && tasks[0].resumeNote);
  if (note) return `<p class="case-prose">${esc(note)}</p>`;
  const active = tasks.filter(t => t.status !== "done"), waiting = active.filter(t => t.status === "waiting");
  const recent = tasks.filter(t => t.latestWork?.note).sort((a,b) => String(b.latestWork.date).localeCompare(String(a.latestWork.date)))[0];
  if (recent) return `<div class="case-caption">直近の作業記録 · ${esc(recent.latestWork.date)}</div><p>${esc(recent.latestWork.note.replace(/^\[作業\]\s*/, ""))}</p>`;
  if (!active.length) return `<p>${tasks.length ? "登録された仕事はすべて完了しました。" : "課題はまだ登録されていません。"}</p>`;
  return `<p>残っている仕事は ${active.length} 件${waiting.length ? "、うち " + waiting.length + " 件が待ち" : ""}です。</p>`;
}

function caseAction({ next, tasks }) {
  if (next) {
    const { task, reason } = next;
    return `<div class="case-caption">${esc([reason, task.assignee, task.due && deadline(task)].filter(Boolean).join(" · "))}</div>
      <p class="case-action-title">${esc(task.next_action || task.title)}</p>
      <div class="case-actions"><button class="ds-btn primary" data-case-issue="${esc(task.id)}">課題を開く</button>
      <button class="ds-btn" data-case-consult="${esc(task.id)}">AIと進め方を相談</button></div>`;
  }
  if (tasks.length && tasks.every(t => t.status === "done")) return "<p>この案件の仕事はすべて完了しました。</p>";
  const future = tasks.filter(t => t.start > today && ["doing","todo"].includes(t.status)).sort((a,b) => a.start.localeCompare(b.start))[0];
  const wait = tasks.find(t => t.status === "waiting");
  return `<p>今着手できる候補はありません。</p>${future ? "<div>次の開始予定 · " + esc(md(future.start)) + "　" + caseIssue(future) + "</div>" : ""}
    ${wait ? "<div>確認待ち · " + caseIssue(wait, wait.waitingFor || wait.title) + "</div>" : ""}`;
}

function caseSchedule({schedule}) {
  if (!schedule.length) return "";
  const pending = schedule.filter(m => !m.done);
  function row(m) {
    const state = m.done ? "完了" : m.date && m.date < today ? "超過" : m.due ? "期限" : "節目";
    return `<li class="case-date-row" data-state="${state}"><span class="case-date">${m.date ? esc(md(m.date)) : "日付未定"}</span>
      <div><small>${state}</small>${m.task ? caseIssue(m.task, m.title) : esc(m.title)}</div></li>`;
  }
  const visible = pending.slice(0, 3), rest = [...pending.slice(3), ...schedule.filter(m => m.done)];
  return `<section class="case-panel"><h2>節目と期限</h2><ol class="case-dates">${visible.map(row).join("")}</ol>
    ${rest.length ? '<details><summary>ほかの' + rest.length + '件を見る</summary><ol class="case-dates">' + rest.map(row).join("") + '</ol></details>' : ""}</section>`;
}

function caseDiscussion({cards, issues, decisions, tasks}) {
  const boardItem = c => `<button type="button" class="case-discuss-link" data-case-card="${esc(c.id)}">${esc(c.title)}</button>`;
  const waiting = tasks.filter(t => t.status === "waiting");
  const items = [
    ...issues.map(i => ["要確認", `<strong>${esc(i.title)}</strong>${i.action ? "<p>" + esc(i.action) + "</p>" : ""}`]),
    ...waiting.map(t => ["待ち", caseIssue(t, t.waitingFor || t.title)]),
    ...cards.filter(c => c.kind === "topic").map(c => ["論点", boardItem(c)]),
    ...cards.filter(c => c.kind === "decision").map(c => ["決定", boardItem(c)]),
    ...decisions.map(d => ["決定", esc(d.text)]),
  ];
  if (!items.length) return "";
  const row = ([label, body]) => `<li><small data-kind="${label}">${label}</small><div>${body}</div></li>`;
  return `<section class="case-panel"><h2>論点と決定</h2><ul class="case-discussion">${items.slice(0,4).map(row).join("")}</ul>
    ${items.length > 4 ? '<details><summary>残りの' + (items.length-4) + '件を見る</summary><ul class="case-discussion">' + items.slice(4).map(row).join("") + '</ul></details>' : ""}</section>`;
}

function caseWork({ groups, children }) {
  const row = t => {
    const branch = caseBranch(t, children);
    const done = branch.filter(job => job.status === "done").length;
    const recent = branch.filter(job => job.latestWork?.note).sort((a, b) => String(b.latestWork.date).localeCompare(String(a.latestWork.date)))[0];
    return `<li><div class="case-work-line"><span class="case-status" data-status="${esc(t.status)}">${esc(taskStates[t.status] || t.status)}</span>
      ${caseIssue(t)}<small>${esc([t.assignee, t.due && md(t.due), branch.length > 1 && "完了 " + done + "/" + branch.length].filter(Boolean).join(" · "))}</small></div>
      ${recent ? '<div class="case-log"><time>' + esc(recent.latestWork.date) + '</time>　' + esc(recent.latestWork.note.replace(/^\[作業\]\s*/, "")) + '</div>' : ""}</li>`;
  };
  if (!groups.length) return "";
  const active = groups.filter(t => t.status !== "done"), done = groups.filter(t => t.status === "done");
  return `<section class="case-panel"><h2>仕事と作業記録</h2><ul class="case-work">${active.slice(0,5).map(row).join("")}</ul>
    ${active.length > 5 ? '<details><summary>残りの仕事（' + (active.length-5) + '）</summary><ul class="case-work">' + active.slice(5).map(row).join("") + '</ul></details>' : ""}
    ${done.length ? '<details><summary>完了した仕事（' + done.length + '）</summary><ul class="case-work">' + done.map(row).join("") + '</ul></details>' : ""}</section>`;
}

function renderCases() {
  loadDiscussions(T());
  const panel = $("#v-cases"), choices = caseChoices(), item = selectedCase(choices);
  const notice = taskNotice();
  if (notice || !item) {
    panel.innerHTML = notice || '<p>選べる大枠がありません。</p>' + goButton("charter", "チーム設定");
    return;
  }
  const context = getCaseContext(item), {project, root} = item;
  const goal = root ? (root.requirements || []).join(" ／ ") : project.goal;
  const schedule = caseSchedule(context), discussion = caseDiscussion(context);
  const sources = [...context.references].map(([target, label]) =>
    `<button class="ds-btn sm" data-case-ref="${esc(target)}">${esc(label)}</button>`);
  const sourceList = sources.length ? `<div class="case-sources"><span>関連資料</span>${sources.slice(0,3).join("")}
    ${sources.length > 3 ? "<details><summary>ほか" + (sources.length-3) + "件</summary>" + sources.slice(3).join(" ") + "</details>" : ""}</div>` : "";
  panel.innerHTML = `<div class="case-page">
    <header class="case-head"><div><h1>${esc(item.name)}</h1>${goal ? '<p>' + esc(goal) + '</p>' : ''}
    ${(root ? root.due : project.due) ? '<small>案件の期限　' + esc(md(root ? root.due : project.due)) + '</small>' : ''}${sourceList}</div>
    <div class="case-tools">${casePicker(choices,item)}${project.wiki ? '<button class="ds-btn sm" data-case-wiki>大枠のWiki</button>' : ""}
      ${root ? caseIssue(root, "案件の課題詳細") : ""}</div></header>
    <div class="case-summary"><section class="case-panel case-current"><h2>現在地</h2>${caseCurrent(context)}</section>
    <section class="case-panel case-next"><h2>次の一手</h2>${caseAction(context)}</section></div>
    ${schedule || discussion ? '<div class="case-evidence">' + schedule + discussion + '</div>' : ''}
    ${caseWork(context)}</div>`;
}

document.addEventListener("change", e => {
  if (e.target.id !== "casePick") return;
  T().caseKey = e.target.value;
  save(true); renderCases(); $("#casePick")?.focus();
});
document.addEventListener("click", async e => {
  const button = e.target.closest("[data-case-wiki],[data-case-issue],[data-case-card],[data-case-consult],[data-case-ref]");
  if (!button) return;
  try {
    if (button.hasAttribute("data-case-ref")) return await openBoardReference({target: button.dataset.caseRef});
    if (button.hasAttribute("data-case-card")) {
      const board = discussionBoards(T()).find(b => b.cards.some(c => c.id === button.dataset.caseCard));
      if (board) openDiscussion(T(), board, button.dataset.caseCard);
      return;
    }
    if (button.hasAttribute("data-case-consult")) {
      const item = selectedCase(), task = TASKS.find(t => t.id === button.dataset.caseConsult);
      if (item && task) await DayShirube.call("chat.draft", {text: ("案件「" + item.name + "」の課題 " + task.id + "「" + task.title +
        "」を進めたい。記録された次の一手は「" + (task.next_action || task.title) + "」。案件の資料と直近の状況を確認して、この作業の進め方を具体化して。").slice(0,4000)});
      return;
    }
    if (button.hasAttribute("data-case-wiki")) await DayShirube.call("ui.openProjectWiki", { projectId: selectedCase().project.id });
    else await DayShirube.call("ui.openTask", { id: button.dataset.caseIssue, detail: "issue" });
  } catch (error) { DSUI.toast("開けませんでした。" + error.message); }
});
