"use strict";
let activeStrength = "";
let activeTarget = "";
let roadmapRole = "";
const stepStates = { planned: "予定", active: "実行中", done: "完了" };
const jobExamples = {
  planning: { title: "企画・調査担当", work: "利用者や市場のニーズを調べ、製品・サービスの企画に反映する。", url: "https://shigoto.mhlw.go.jp/User/Occupation/Detail/434" },
  training: { title: "人事事務（新人の育成）", work: "入社時の案内や従業員の教育訓練に関わる。", url: "https://shigoto.mhlw.go.jp/User/Occupation/Detail/432" }
};

function skillGroups(events) {
  const groups = new Map();
  for (const event of events) {
    for (const skill of new Set(event.skills || [])) {
      if (!groups.has(skill)) groups.set(skill, []);
      groups.get(skill).push(event);
    }
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ja"));
}
function strengthChoices(data) {
  const result = new Map(data.strengths.map(s => [s.id, s]));
  // 強みの候補にするのは、2件以上の経験で使ったスキルだけ（1回きりの道具名は候補にしない）。
  for (const [skill, events] of skillGroups(data.events)) {
    if (events.length < 2) continue;
    const id = "skill:" + skill;
    if (!result.has(id)) result.set(id, { id, title: skill, condition: "", evidenceIds: events.map(e => e.id) });
  }
  return result;
}
function targetRows() {
  return book.targets.filter(role => role.strengthId === activeStrength);
}
function openRoleReference(id) {
  const role = book.targets.find(r => r.id === id);
  if (!role) return;
  activeStrength = role.strengthId;
  activeTarget = role.id;
  goTab("current");
  $("page").querySelector(".role-card")?.scrollIntoView({block:"nearest"});
}
function infoRow(label, value, fallback = "未記入") {
  return `<dt>${esc(label)}</dt><dd>${esc(value || fallback)}</dd>`;
}
function roleName(role) {
  const company = book.companies.find(c => c.id === role.companyId);
  return company ? role.title + " · " + company.name : role.title;
}
function scoreBar(score) {
  if (!SCORE_VALUES.includes(score)) return "";
  return `<span class="score-bar"><meter min="0" max="5" value="${score}" aria-label="記録した意欲"></meter><small>意欲 ${score}/5</small></span>`;
}
function evidenceButton(event) {
  return `<button class="evidence-row" data-evidence="${esc(event.id)}">
    <time>${monthLabel(event.month)}</time><b>${esc(event.title)}</b>${scoreBar(event.score)}<span class="read">年表を見る</span></button>`;
}
function targetPanel(role) {
  const examples = `<details class="examples"><summary>職業情報から役割を追加</summary><div class="actions">
    ${Object.entries(jobExamples).map(([key, e]) => `<button class="ds-btn sm" data-example="${key}">${esc(e.title)}</button>`).join("")}
    </div></details>`;
  if (!role) return `<section class="sheet"><h2>活かせそうな役割</h2>
    <p class="muted">気になる職種や求人を選ぶと、その仕事で担うことと自分の経験を並べて考えられます。</p>
    <div class="actions section-action"><button class="ds-btn" data-new-target>役割・求人を追加</button></div>${examples}</section>`;
  return `<section class="sheet role-card"><div class="bar"><h2>活かせそうな役割</h2>
    <div class="actions"><button class="ds-btn sm" data-new-target>役割・求人を追加</button>${DSUI.iconButton("edit", "役割を編集", { data: { editTarget: "" } })}</div></div>
    <div class="role-heading"><h3>${esc(roleName(role))}</h3><div id="role-picker"></div></div>
    <dl class="comparison">${infoRow("この仕事で担うこと", role.work)}${infoRow("経験から言えること", role.match)}
    ${infoRow("まだ確かめたいこと", role.gap)}${role.goal ? infoRow("目指す状態", role.goal) : ""}</dl>
    ${role.url ? `<button class="ds-btn sm source" data-source>出典：求人・職業情報を開く</button>` : ""}
    <details class="swot"><summary>この役割のSWOT</summary>${swotMatrix(role)}<button class="ds-btn sm" data-role-swot="${esc(role.id)}">SWOT画面で見る</button></details>
    </section>`;
}
function nextPanel(role) {
  if (!role) return "";
  const existing = role.next && book.steps.find(step => step.targetId === role.id && step.origin === role.next);
  return `<section class="sheet next-card"><h2>次の一手</h2><p>${esc(role.next || "経験や役割について、次に何を確かめますか？")}</p>
    ${existing ? `<button class="ds-btn" data-show-roadmap>ロードマップで見る（${esc(stepStates[existing.status])}）</button>`
    : `<button class="ds-btn primary" data-plan>${role.next ? "この一手をロードマップへ" : "試すことを決める"}</button>`}</section>`;
}
function currentView() {
  const choices = strengthChoices(book);
  if (!choices.has(activeStrength)) activeStrength = choices.keys().next().value || "";
  const current = choices.get(activeStrength);
  if (!current) {
    const hasEvents = book.events.length > 0;
    return `${journey()}${careerAtlas()}<section class="sheet first"><p>${hasEvents
      ? "年表にある経験を選んで、自分の言葉で強みを書きましょう。2件以上の経験で使ったスキルも候補になります。"
      : "印象に残っている経験を1件、年表に記録しましょう。使ったスキルが、強みを見つける手がかりになります。"}</p>
      <div class="actions">${hasEvents ? '<button class="ds-btn primary" data-new-strength>強みを登録</button><button class="ds-btn" data-ai-strength>AIに候補を相談</button>' : '<button class="ds-btn primary" data-add>経験を追加</button>'}</div></section>`;
  }
  const roles = targetRows();
  const target = roles.find(r => r.id === activeTarget) || roles[0];
  activeTarget = target?.id || "";
  const ids = new Set(current.evidenceIds);
  const evidence = orderedEvents().filter(e => ids.has(e.id));
  const saved = book.strengths.some(s => s.id === current.id);
  const options = choices.size > 6 ? '<div id="strength-picker"></div>'
    : [...choices.values()].map(s => `<button class="strength-choice" data-strength-choice="${esc(s.id)}" aria-pressed="${s.id === activeStrength}">
      <b>${esc(s.title)}</b><small>年表の経験 ${s.evidenceIds.length}件</small></button>`).join("");
  const atlas = careerAtlas();
  const ownWords = book.strengths.length > 0;
  return `${journey()}${ownWords ? "" : atlas}<div class="position"><aside class="sheet"><h2>強みの候補</h2><div class="strength-list">${options}</div>
    <div class="side-actions"><button class="ds-btn sm" data-new-strength>強みを登録</button><button class="ds-btn sm" data-ai-strength>AIに候補を相談</button></div></aside>
    <div class="position-body"><section class="sheet"><div class="bar"><span class="muted">${saved ? "登録した強み" : "繰り返し使ったスキルからの候補"}</span>
    <button class="ds-btn sm" data-edit-strength>${saved ? "強みを編集" : "自分の言葉で整理"}</button></div><h2 class="strength-title">${esc(current.title)}</h2>
    ${current.condition ? `<p class="condition">${esc(current.condition)}</p>` : ""}
    <h3 class="evidence-heading">根拠になった経験</h3>${evidence.map(evidenceButton).join("") || empty("「強みを編集」から、根拠になる経験を選べます。")}</section>
    ${targetPanel(target)}${nextPanel(target)}
    ${target ? '<button class="ds-btn discuss" data-ai-role>この役割についてAIと相談</button>' : ""}</div></div>${ownWords ? atlas : ""}`;
}
function positionPickers() {
  if ($("strength-picker")) DSUI.pick($("strength-picker"), {cap: "強み", value: activeStrength,
    items: [...strengthChoices(book).values()].map(s => ({value:s.id, name:s.title})),
    onChange: id => { activeStrength = id; activeTarget = ""; render(); $("strength-picker").querySelector("button").focus(); }});
  const el = $("role-picker");
  const rows = targetRows();
  if (el && rows.length > 1) DSUI.pick(el, {cap: "役割を選ぶ", value: activeTarget, right: true,
    items: rows.map(r => ({value:r.id, name:roleName(r)})), onChange: id => { activeTarget = id; render(); }});
}
function stepCard(step) {
  const role = book.targets.find(r => r.id === step.targetId);
  return `<article class="step-card" data-state="${esc(step.status)}"><div class="step-date"><span>${esc(step.due || "日付未定")}</span><small>振り返る日</small></div>
    <div class="step-body"><div class="step-heading"><h3>${esc(step.action)}</h3><span class="ds-tag">${esc(stepStates[step.status])}</span></div>
    ${role ? `<button class="reference" data-role-reference="${esc(role.id)}">${esc(roleName(role))}</button>` : esc(step.roleLabel || "")}
    ${role?.goal ? `<p class="muted">目指す状態　${esc(role.goal)}</p>` : ""}
    ${step.check ? `<p>確かめること　${esc(step.check)}</p>` : ""}${step.result ? `<p>分かったこと　${esc(step.result)}</p>` : ""}</div>
    <button class="ds-btn sm" data-edit-step="${esc(step.id)}">進捗・振り返りを記録</button></article>`;
}
function roadmap() {
  if (!book.targets.some(r => r.id === roadmapRole)) roadmapRole = "";
  const rows = book.steps.filter(s => !roadmapRole || s.targetId === roadmapRole);
  const byDate = (a,b) => (a.due || "9999").localeCompare(b.due || "9999");
  const pending = rows.filter(s => s.status !== "done").sort(byDate);
  const done = rows.filter(s => s.status === "done").sort(byDate);
  return `<section class="sheet" aria-label="ロードマップ"><div class="bar"><div class="actions"><div id="roadmap-picker"></div><button class="ds-btn primary" data-new-step>一手を追加</button></div></div>
    ${rows.length ? `<div class="road-progress"><progress value="${done.length}" max="${rows.length}" aria-label="完了した一手"></progress><span>完了 ${done.length} / ${rows.length}件</span></div>` : ""}
    ${pending.length ? `<h3 class="evidence-heading">これから試すこと</h3>${pending.map(stepCard).join("")}` : ""}
    ${done.length ? `<h3 class="evidence-heading">試したこと</h3>${done.map(stepCard).join("")}` : ""}
    ${!rows.length ? empty("試したいことと振り返る日を登録します。") + (book.targets.length ? "" : '<div class="actions"><button class="ds-btn" data-go="current">先に現在地で役割を決める</button></div>') : ""}</section>`;
}
function roadmapPicker() {
  if (!$("roadmap-picker") || !book.targets.length) return;
  DSUI.pick($("roadmap-picker"), {cap: "役割", value: roadmapRole, right: true,
    items: [{value:"",name:"すべて"}, ...book.targets.map(r => ({value:r.id, name:roleName(r)}))],
    onChange: id => { roadmapRole = id; render(); }});
}
function showEvidence(id) {
  const event = book.events.find(e => e.id === id);
  if (!event) return;
  $("evidence-date").textContent = monthLabel(event.month);
  $("evidence-title").textContent = event.title;
  $("evidence-body").innerHTML = `<dl class="comparison">${infoRow("所属・役割", event.role)}${infoRow("やったこと・結果", event.note)}
    ${infoRow("意欲", hasScore(event) ? event.score + " / 5" : "")}${event.reason ? infoRow("その理由", event.reason) : ""}
    ${infoRow("使ったスキル", (event.skills || []).join("、"))}</dl>`;
  $("evidence-edit").onclick = () => {
    $("evidence-dialog").close();
    openEditor("events", event, document.activeElement);
  };
  $("from-evidence").onclick = () => {
    $("evidence-dialog").close();
    openEditor("strengths", null, document.activeElement, {evidenceIds:[id]});
  };
  $("evidence-dialog").showModal();
}
