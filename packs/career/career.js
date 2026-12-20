"use strict";
const $ = id => document.getElementById(id);
const esc = DSUI.esc;
const editor = $("editor");
const emptyBook = { events: [], companies: [], strengths: [], targets: [], steps: [] };
let book = emptyBook;
let tab = "current";
let tabsControl;

const monthLabel = month => Number(month.slice(0, 4)) + "年" + Number(month.slice(5)) + "月";
const orderedEvents = () => [...book.events].sort((a, b) => b.month.localeCompare(a.month));
const SCORE_STEP = 0.5;
const SCORE_VALUES = Array.from({length: 9}, (_, i) => 1 + i * SCORE_STEP);
const scoreLabels = {1:"低い", 2:"やや低い", 3:"ふつう", 4:"やや高い", 5:"高い"};
const hasScore = event => SCORE_VALUES.includes(event.score);
const tags = (skills = []) => skills.map(skill => `<span class="ds-tag">${esc(skill)}</span>`).join("");
const empty = message => `<p class="empty">${message}</p>`;
const editButton = (item, label) => `<button class="ds-btn sm edit" data-edit="${esc(item.id)}" aria-label="${esc(label)}を編集">編集</button>`;

// 狭い画面では詳細が一覧の下に回るので、選んだら詳細まで送る（横並びのときは動かさない）。
function revealDetail(panel, from) {
  if (panel.getBoundingClientRect().top > from.getBoundingClientRect().bottom + 40) panel.scrollIntoView({block: "nearest"});
}

function sourceUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && url.hostname && !url.username && !url.password) return url.href;
  } catch {}
  return "";
}

function timelineEntries() {
  return orderedEvents().map(e => `<article class="entry">
    <time datetime="${esc(e.month)}">${monthLabel(e.month)}</time>
    <div class="body"><h3>${esc(e.title)}</h3>${e.role ? `<p class="muted">${esc(e.role)}</p>` : ""}
      ${e.note ? `<p>${esc(e.note)}</p>` : ""}
      ${hasScore(e) || e.reason ? `<p class="muted">意欲 ${hasScore(e) ? e.score + " / 5" : "未記入"}　${esc(e.reason)}</p>` : ""}
      <div class="tags">${tags(e.skills)}</div></div>${editButton(e, e.title)}</article>`).join("") ||
    empty("まずは、よく覚えている仕事や転機を1件記録してみましょう。");
}
function timeline() {
  return `${motivationCard()}<section class="sheet"><div class="bar"><h2>経歴の年表</h2><div class="actions">
    ${book.events.length ? '<button class="ds-btn" data-draft>AIと振り返る</button>' : ""}<button class="ds-btn primary" data-add>経験を追加</button></div></div>
    <div id="timeline-entries">${timelineEntries()}</div></section>`;
}

function skillMap() {
  return skillInventory() || `<section class="sheet" aria-label="スキルの棚卸し"><div class="bar"><button class="ds-btn" data-add>経験を追加</button></div>
    ${empty("経験に使ったスキルを入力すると、スキルごとの回数と時期が並びます。")}</section>`;
}

const views = { current: currentView, timeline, skills: skillMap, swot:swotView, companies: companyList, roadmap };
function render() {
  $("page").hidden = false;
  $("page").innerHTML = views[tab]();
  if (tab === "current") positionPickers();
  if (tab === "skills") skillPicker();
  if (tab === "roadmap") roadmapPicker();
  if (tab === "swot") swotPicker();
  if (tab === "companies") companyPickers();
  if (tab === "timeline") renderChart();
}
function goTab(name) {
  tab = name;
  if (tabsControl.value !== name) tabsControl.set(name);
  render();
}
async function draft(button, company) {
  button.disabled = true;
  try {
    let text;
    if (button.hasAttribute("data-ai-skills")) {
      text = `キャリアパックのcareerスキルで、年表のスキル名（${skillGroups(book.events).length}種類）を見て、同じ意味のものや、まとめて言える名前の案を「元の名前 → まとめた名前」の表で出してください。画面の「名前を変える・まとめる」で私が反映します。`;
    } else if (button.hasAttribute("data-ai-strength")) {
      text = "キャリアパックのcareerスキルで私の年表を読み、行動と結果に根拠のある強みを提案してください。一番根拠のある候補について「現在地」に取り込めるJSONを1件添えてください。";
    } else if (button.hasAttribute("data-ai-role")) {
      const role = book.targets.find(r => r.id === activeTarget);
      text = `キャリアパックのcareerスキルで、役割「${role.title}」（ID ${role.id}）の仕事内容・根拠の経験・SWOTを照合してください。確認できた接点、まだ根拠のない点、次に試せる一手を一つずつ考えたいです。`;
    } else if (company) {
      const track = trackOf(company);
      const focus = {graduate:"配属や研修", intern:"体験できる仕事と指導体制", career:"期待される役割や働き方"}[track] || "志望する仕事の内容";
      text = `キャリアパックの会社メモ「${company.name}」（ID ${company.id}、採用区分：${companyTracks[track]}、${stageOf(company).name}）を読み、私が書いた志望理由・条件・未確認の点をもとに、次の説明会や面接で聞きたい質問を2つ考えてください。${focus}と、自分の経験との接点を確かめたいです。`;
    } else {
      text = "キャリアパックの年表をもとに、意欲が変わった経験とそこで使ったスキルを振り返りたいです。根拠になった年月・出来事を挙げ、次に試せることを一緒に考えてください。";
    }
    if (await DayShirube.call("chat.draft", {text})) DSUI.toast("チャットの下書きに追加しました");
  } catch (error) { DSUI.toast(error.message); }
  finally { button.disabled = false; }
}

$("page").addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const data = button.dataset;
  if (data.quickRate) return quickRate(button);
  if (data.nextRating) return showNextRating(data.nextRating);
  if (data.rateEvent) return rateExperience(data.rateEvent, button);
  if (data.swotKey) return editSwotCell(button);
  if (data.roleSwot) {
    swotTarget = data.roleSwot;
    goTab("swot");
    $("tabs").querySelector('[aria-selected="true"]')?.focus();
    return;
  }
  if ("atlasPeriod" in data) return selectAtlas(button);
  if (data.skill) return selectSkill(button);
  if (data.skillRename) return openSkillRename(data.skillRename, button);
  if (data.go) return journeyStep(data.go, button);
  if (data.skillStrength) return skillToStrength(data.skillStrength, button);
  if (data.companyOpen) return showCompany(data.companyOpen, button);
  if (data.companyProgress) {
    const company = book.companies.find(c => c.id === data.companyProgress);
    if (!company) return;
    openEditor("companies", company, button);
    $("company-stage").focus();
    return;
  }
  if ("allSkills" in data) {
    goTab("skills");
    $("tabs").querySelector('[aria-selected="true"]')?.focus();
    return;
  }
  if ("add" in data || data.edit) {
    const type = tab === "companies" ? "companies" : "events";
    const item = data.edit ? book[type].find(row => row.id === data.edit) : null;
    const seed = type === "companies" && companyTrackFilter !== "all" ? {track:companyTrackFilter} : {};
    return openEditor(type, item, button, seed);
  }
  if ("draft" in data || "aiStrength" in data || "aiRole" in data || "aiSkills" in data) return draft(button);
  if (data.evidence) return showEvidence(data.evidence);
  if (data.strengthChoice) { activeStrength = data.strengthChoice; activeTarget = ""; render(); $("page").querySelector('[data-strength-choice][aria-pressed="true"]')?.focus(); return; }
  if ("newStrength" in data) return openEditor("strengths", null, button);
  if ("editStrength" in data) {
    const saved = book.strengths.find(s => s.id === activeStrength);
    return openEditor("strengths", saved || null, button, strengthChoices(book).get(activeStrength));
  }
  if ("newTarget" in data || data.example) return openEditor("targets", null, button, {strengthId:activeStrength, ...jobExamples[data.example]});
  const target = book.targets.find(r => r.id === activeTarget);
  if ("editTarget" in data) return openEditor("targets", target, button);
  if ("source" in data) return DayShirube.call("ui.openReference", {target:target.url}).catch(e => DSUI.toast(e.message));
  if ("plan" in data) return openEditor("steps", null, button, {targetId:target.id, action:target.next, origin:target.next, check:target.gap});
  if ("showRoadmap" in data) { roadmapRole = activeTarget; return goTab("roadmap"); }
  if ("newStep" in data) return openEditor("steps", null, button, {targetId:roadmapRole});
  if (data.editStep) return openEditor("steps", book.steps.find(s => s.id === data.editStep), button);
  if (data.roleReference) openRoleReference(data.roleReference);
});
$("page").addEventListener("keydown", chartKey);
bindEditor();
bindChartDrag();
bindCompanyDialog();
bindSkillDialog();
let width = 0;
new ResizeObserver(([entry]) => {
  if (entry.contentRect.width === width) return;
  width = entry.contentRect.width;
  renderChart();
}).observe($("page"));

(async () => {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", DSUI.theme);
  $("status").innerHTML = DSUI.loading?.("cards") ?? "読み込み中…";
  DSUI.theme();
  try {
    book = checkedBook(await DayShirube.call("store.get"));
    tabsControl = DSUI.tabs($("tabs"), {value: tab, groups: [
      {label:"自己分析", values:["current","timeline","skills","swot"]},
      {label:"進路", values:["companies","roadmap"]}
    ], items: [
      {value: "current", label: "現在地"}, {value: "timeline", label: "年表・意欲"}, {value: "skills", label: "スキル"}, {value:"swot", label:"SWOT"}, {value: "companies", label: "気になる会社"}, {value: "roadmap", label: "ロードマップ"}
    ], onChange: goTab});
    $("status").replaceChildren();
    render();
  } catch (error) { $("status").textContent = "記録を読み込めませんでした。" + error.message; }
})();
