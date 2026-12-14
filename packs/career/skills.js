"use strict";
// スキルの棚卸し: 現在地の「キャリアの歩み」（時期×役割の表）と形を分け、スキルごとの回数と使った時期を一覧にする。
let skillSort = "count";
let skillActive = "";
let skillModel;

const monthSerial = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1;

function skillDetail() {
  const events = skillModel.groups.get(skillActive) || [];
  if (!events.length) return "";
  const when = events.length > 1 ? `${monthLabel(events.at(-1).month)}〜${monthLabel(events[0].month)}` : monthLabel(events[0].month);
  return `<div class="atlas-trail-head"><h3>${esc(skillActive)}</h3><span>${events.length}件</span></div>
    <p class="muted skill-detail-when">${esc(when)}</p>${experienceTrail(events)}
    <div class="actions skill-detail-actions"><button class="ds-btn sm" data-skill-strength="${esc(skillActive)}">強みとして整理</button>
      <button class="ds-btn sm" data-skill-rename="${esc(skillActive)}">名前を変える・まとめる</button></div>`;
}

function skillInventory() {
  const events = orderedEvents();
  const groups = skillGroups(events);
  if (!groups.length) return "";
  // 横軸はスキルを付けた最初の経験から。スキルのない子どもの頃などまで含めると点が端に詰まる。
  const tagged = events.filter(e => e.skills?.length);
  const first = monthSerial(tagged.at(-1).month), last = monthSerial(tagged[0].month);
  const span = Math.max(last - first, 1);
  const at = month => ((monthSerial(month) - first) / span * 100).toFixed(2);
  const rows = skillSort === "recent"
    ? [...groups].sort((a, b) => b[1][0].month.localeCompare(a[1][0].month) || b[1].length - a[1].length)
    : groups;
  if (!groups.some(([name]) => name === skillActive)) skillActive = rows[0][0];
  skillModel = {groups: new Map(groups)};
  const peak = Math.max(...groups.map(([, list]) => list.length));
  const items = rows.map(([name, list]) => {
    const from = list.at(-1).month, to = list[0].month;
    const dots = list.map(e => `<i style="left:${at(e.month)}%"></i>`).join("");
    return `<li><button class="skill-row" data-skill="${esc(name)}" aria-pressed="${name === skillActive}" aria-controls="skill-detail"
      aria-label="${esc(name)}、経験${list.length}件、最近は${monthLabel(to)}">
      <span class="skill-name">${esc(name)}</span>
      <span class="skill-count"><span class="skill-meter"><i style="width:${list.length / peak * 100}%"></i></span><b>${list.length}</b></span>
      <span class="skill-strip" aria-hidden="true"><span class="skill-span" style="left:${at(from)}%;width:${at(to) - at(from)}%"></span>${dots}</span>
      <small class="skill-recent">${monthLabel(to)}</small></button></li>`;
  }).join("");
  return `<section class="sheet skills" aria-label="スキルの棚卸し">
    <div class="bar"><div class="actions"><div id="skill-sort"></div>${groups.length > 1 ? '<button class="ds-btn sm" data-ai-skills>AIとまとめ方を相談</button>' : ""}<button class="ds-btn sm" data-add>経験を追加</button></div></div>
    <p class="muted">経験で使った回数と、使った時期の広がりです。${groups.some(([, list]) => list.length < 2) ? "似た名前をまとめると、強みの候補（2件以上）が見えてきます。" : ""}</p>
    <div class="skills-layout"><div>
      <div class="skill-head" aria-hidden="true"><span>スキル</span><span>経験</span>
        <span class="skill-axis"><span>${monthLabel(tagged.at(-1).month)}</span><span>${monthLabel(tagged[0].month)}</span></span><span>最近</span></div>
      <ul class="skill-list">${items}</ul></div>
      <div id="skill-detail" aria-live="polite">${skillDetail()}</div></div></section>`;
}

function skillPicker() {
  if (!$("skill-sort")) return;
  DSUI.pick($("skill-sort"), {cap: "並び", value: skillSort, right: true,
    items: [{value: "count", name: "経験の多い順"}, {value: "recent", name: "最近使った順"}],
    onChange: value => { skillSort = value; render(); $("skill-sort").querySelector("button").focus(); }});
}

function selectSkill(button) {
  skillActive = button.dataset.skill;
  for (const el of $("page").querySelectorAll("[data-skill]")) el.setAttribute("aria-pressed", String(el === button));
  $("skill-detail").innerHTML = skillDetail();
  revealDetail($("skill-detail"), button);
}

function skillToStrength(name, button) {
  const saved = book.strengths.find(s => s.title === name);
  const id = saved ? saved.id : "skill:" + name;
  // 1件だけのスキルは候補に出ないので、その経験を根拠にして強みの入力を開く。
  if (!strengthChoices(book).has(id)) {
    return openEditor("strengths", null, button, {title: name, evidenceIds: skillModel.groups.get(name).map(e => e.id)});
  }
  activeStrength = id;
  activeTarget = "";
  goTab("current");
}

// スキル名の変更。既にある名前にすると、その名前にまとめる。経験のスキル欄だけを書き換える。
let renamingSkill = "";
let renameTrigger;
function openSkillRename(name, button) {
  renamingSkill = name;
  renameTrigger = button;
  const count = skillModel.groups.get(name)?.length || 0;
  $("skill-dialog-note").textContent = `「${name}」を付けた経験${count}件の名前を変えます。一覧にある名前を選ぶと、まとめられます。`;
  $("skill-names").replaceChildren(...[...skillModel.groups.keys()].filter(n => n !== name).map(n => new Option(n)));
  $("skill-new").value = name;
  $("skill-feedback").textContent = "";
  $("skill-dialog").showModal();
  $("skill-new").select();
}
async function saveSkillRename() {
  const to = $("skill-new").value.trim().replace(/[、,，]/g, "");
  if (!to) { $("skill-feedback").textContent = "新しい名前を入力してください。"; return; }
  if (to === renamingSkill) { $("skill-dialog").close(); return; }
  $("skill-save").disabled = true;
  try {
    const raw = await DayShirube.call("store.get");
    const latest = checkedBook(raw);
    if (!latest.events.some(e => (e.skills || []).includes(renamingSkill))) throw Error("別の画面でこのスキルが変わりました。閉じて一覧を確認してください。");
    const merged = latest.events.some(e => (e.skills || []).includes(to));
    const next = {...latest, events: latest.events.map(e => (e.skills || []).includes(renamingSkill)
      ? {...e, skills: [...new Set(e.skills.map(s => s === renamingSkill ? to : s))]} : e)};
    await DayShirube.call("store.set", {expected: raw, value: next});
    book = next;
    skillActive = to;
    $("skill-dialog").close();
    render();
    $("page").querySelector(`[data-skill="${CSS.escape(to)}"]`)?.focus();
    DSUI.toast(merged ? `「${to}」にまとめました` : "名前を変えました");
  } catch (error) { $("skill-feedback").textContent = error.message; }
  finally { $("skill-save").disabled = false; }
}
function bindSkillDialog() {
  $("skill-save").onclick = saveSkillRename;
  $("skill-cancel").onclick = () => $("skill-dialog").close();
  $("skill-new").addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); saveSkillRename(); } });
  $("skill-dialog").addEventListener("close", () => { if (renameTrigger?.isConnected) renameTrigger.focus(); });
}
