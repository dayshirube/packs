"use strict";
const forms = {
  events: {label:"経験", box:"event", first:"month", fields:{month:"month",title:"title",role:"role",note:"note",score:"score",reason:"reason",skills:"skills"}},
  rating: {label:"意欲", box:"rating", first:"rating-reason", fields:{reason:"rating-reason"}},
  quadrant: {label:"SWOT", box:"quadrant", first:"quadrant-text", fields:{text:"quadrant-text"}},
  companies: {label:"会社", box:"company", first:"name", fields:{
    name:"name", track:"company-track", position:"company-position", stage:"company-stage", due:"company-due",
    nextAction:"company-next", url:"company-url", interest:"interest", conditions:"company-conditions", question:"question"
  }},
  strengths: {label:"強み", box:"strength", first:"strength-title", fields:{title:"strength-title",condition:"strength-condition"}},
  targets: {label:"役割・求人", box:"target", first:"target-title", fields:{
    title:"target-title",strengthId:"target-strength",companyId:"target-company",url:"target-url",work:"target-work",
    match:"target-match",gap:"target-gap",s:"target-s",w:"target-w",o:"target-o",t:"target-t",goal:"target-goal",next:"target-next"
  }},
  steps: {label:"一手", box:"step", first:"step-action", fields:{
    action:"step-action",targetId:"step-target",due:"step-due",status:"step-status",check:"step-check",result:"step-result"
  }}
};
let collection, original, initialValues, trigger, deleteArmed;

function fillOptions(id, pairs, placeholder) {
  const options = pairs.map(([key, title]) => new Option(title, key));
  if (placeholder) options.unshift(new Option(placeholder, ""));
  $(id).replaceChildren(...options);
}
function openEditor(type, item, from, seed = {}) {
  collection = type;
  original = item;
  initialValues = item || {id:crypto.randomUUID(), ...seed};
  trigger = from;
  deleteArmed = false;
  const form = forms[type];
  $("editor-title").textContent = form.label + (item ? "を編集" : type === "strengths" ? "を登録" : "を追加");
  for (const [name, info] of Object.entries(forms)) $(info.box + "-fields").hidden = name !== type;
  if (type === "events") {
    fillOptions("score", SCORE_VALUES.map(n => [n, scoreLabels[n] ? `${n} · ${scoreLabels[n]}` : n]), "未記入");
  }
  if (type === "rating") {
    $("editor-title").textContent = "意欲を記録";
    $("rating-month").textContent = monthLabel(item.month);
    $("rating-title").textContent = item.title;
    const score = hasScore(item) ? item.score : 0;
    $("rating-options").innerHTML = [...SCORE_VALUES, 0].map(n =>
      `<label><input type="radio" name="rating-score" value="${n}" ${score === n ? "checked" : ""}>
        <span>${n ? `<b>${n}</b>${scoreLabels[n] ? `<small>${scoreLabels[n]}</small>` : ""}` : "未入力"}</span></label>`).join("");
  }
  if (type === "quadrant") {
    const factor = swotFactors[seed.key];
    $("editor-title").textContent = factor.name + "を編集";
    $("quadrant-subject").textContent = seed.subject;
    $("quadrant-prompt").textContent = factor.prompt;
  }
  if (type === "companies") {
    fillOptions("company-track", Object.entries(companyTracks));
    fillOptions("company-stage", Object.entries(companyStages).map(([key, stage]) => [key, stage.name]));
  }
  if (type === "strengths") {
    const ids = new Set(initialValues.evidenceIds || []);
    $("evidence-options").innerHTML = orderedEvents().map(e =>
      `<label class="check-event"><input type="checkbox" value="${esc(e.id)}" ${ids.has(e.id) ? "checked" : ""}><span>${monthLabel(e.month)}　${esc(e.title)}</span></label>`).join("") || '<p class="muted">先に年表に経験を追加してください。</p>';
    $("ai-json").value = "";
    $("import-box").open = false;
  }
  if (type === "targets") {
    fillOptions("target-strength", [...strengthChoices(book)].map(([id, s]) => [id, s.title]));
    fillOptions("target-company", book.companies.map(c => [c.id, c.name]), "指定しない");
    $("swot-fields").open = false;
  }
  if (type === "steps") fillOptions("step-target", book.targets.map(r => [r.id, roleName(r)]), initialValues.roleLabel && !initialValues.targetId ? initialValues.roleLabel + "（元の役割）" : "指定しない");
  for (const [key, id] of Object.entries(form.fields)) {
    const value = initialValues[key];
    $(id).value = Array.isArray(value) ? value.join("、") : value ?? (key === "status" ? "planned" : "");
  }
  if (type === "companies") {
    $("company-track").value = trackOf(initialValues);
    $("company-stage").value = Object.hasOwn(companyStages, initialValues.stage) ? initialValues.stage : "research";
  }
  $("remove").hidden = !item || type === "rating";
  $("remove").textContent = "削除";
  $("feedback").textContent = "";
  editor.showModal();
  (type === "rating" ? $("rating-options").querySelector("input:checked") : $(form.first)).focus();
}
function importStrength() {
  try {
    const text = $("ai-json").value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const proposal = JSON.parse(text);
    if (typeof proposal?.title !== "string" || !proposal.title.trim() || proposal.title.length > 140 ||
        (proposal.condition != null && (typeof proposal.condition !== "string" || proposal.condition.length > 500))) {
      throw Error("強みの名前（140文字以内）と条件（500文字以内）を確認してください。");
    }
    const ids = new Set(Array.isArray(proposal.evidenceIds) ? proposal.evidenceIds : []);
    if (!ids.size || [...ids].some(id => !book.events.some(e => e.id === id))) throw Error("この年表にある経験のIDを指定してください。");
    $("strength-title").value = proposal.title.trim();
    $("strength-condition").value = proposal.condition || "";
    for (const el of $("evidence-options").querySelectorAll("input")) el.checked = ids.has(el.value);
    $("import-box").open = false;
    $("feedback").textContent = "";
    $("strength-title").focus();
  } catch (e) { $("feedback").textContent = e instanceof SyntaxError ? "AIの返事にあるJSONを1件貼り付けてください。" : e.message; }
}
function inputRecord() {
  const values = Object.fromEntries(Object.entries(forms[collection].fields).map(([key, id]) => [key, $(id).value.trim()]));
  switch (collection) {
    case "rating":
      values.score = Number($("rating-options").querySelector("input:checked").value) || null;
      break;
    case "events":
      if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(values.month) || !values.title) throw Error("年月と経験・出来事を入力してください。");
      values.score = values.score ? Number(values.score) : null;
      values.skills = [...new Set(values.skills.split(/[、,，]/).map(s => s.trim()).filter(Boolean))];
      break;
    case "companies":
      if (!values.name) throw Error("会社名を入力してください。");
      if ($("company-due").validity.badInput || (values.due && !/^\d{4}-\d{2}-\d{2}$/.test(values.due))) throw Error("次の期日を確認してください。");
      break;
    case "strengths":
      values.evidenceIds = [...$("evidence-options").querySelectorAll("input:checked")].map(el => el.value);
      if (!values.title || !values.evidenceIds.length) throw Error("強みの名前を入力し、根拠になる経験を1件以上選んでください。");
      break;
    case "targets":
      if (!values.strengthId || !values.title) throw Error("強みと役割・求人名を入力してください。");
      break;
    case "steps":
      if (!values.action) throw Error("試すことを入力してください。");
      if ($("step-due").validity.badInput || (values.due && !/^\d{4}-\d{2}-\d{2}$/.test(values.due))) throw Error("振り返る日を確認してください。");
      if (values.targetId !== initialValues.targetId) { values.origin = ""; values.roleLabel = ""; }
      break;
  }
  if (values.url) {
    values.url = sourceUrl(values.url);
    if (!values.url) throw Error("出典には http または https のWebページのURLを入力してください。");
  }
  return {...initialValues, ...values};
}
function checkedBook(raw) {
  if (raw === null) return emptyBook;
  if (!Array.isArray(raw.events) || !Array.isArray(raw.companies)) throw Error("キャリアの保存形式を確認してください。");
  const data = {...emptyBook, ...raw};
  for (const key of ["strengths", "targets", "steps"]) if (!Array.isArray(data[key])) throw Error("キャリアの保存形式を確認してください。");
  if (data.personalSwot != null && (typeof data.personalSwot !== "object" || Array.isArray(data.personalSwot))) throw Error("自分のSWOTの保存形式を確認してください。");
  return data;
}
function updateRating(latest, item, originalEvent) {
  const event = latest.events.find(e => e.id === item.id);
  if (!event) throw Error("この経験は別の画面で削除されました。年表を確認してください。");
  const changes = {};
  for (const [key, blank] of [["score", null], ["reason", ""]]) {
    const previous = originalEvent[key] ?? blank;
    const current = event[key] ?? blank;
    if (item[key] === previous || item[key] === current) continue;
    if (current !== previous) throw Error("別の画面で意欲の記録が変わりました。入力を控え、開き直して確認してください。");
    changes[key] = item[key];
  }
  if (!Object.keys(changes).length) return latest;
  return {...latest, events:latest.events.map(e => e.id === item.id ? {...e, ...changes} : e)};
}
function updateRecord(latest, item, remove) {
  if (collection === "quadrant") return updateQuadrant(latest, item);
  if (collection === "rating") return updateRating(latest, item, original);
  const rows = latest[collection];
  const previous = rows.find(row => row.id === item.id) || null;
  if (JSON.stringify(previous) !== JSON.stringify(original)) {
    if ((!previous && remove) || (!remove && JSON.stringify(previous) === JSON.stringify(item))) return latest;
    throw Error("別の画面でこの記録が変わりました。必要な入力を控え、閉じて最新の記録を開いてください。");
  }
  const next = {...latest};
  if (remove) {
    if (collection === "strengths" && latest.targets.some(r => r.strengthId === item.id)) {
      throw Error("この強みを使う役割があります。「役割を編集」で別の強みに移すか、役割を削除してから操作してください。");
    }
    if (collection === "events") next.strengths = latest.strengths.map(s => s.evidenceIds.includes(item.id)
      ? {...s, evidenceIds:s.evidenceIds.filter(id => id !== item.id)} : s);
    if (collection === "companies") next.targets = latest.targets.map(r => r.companyId === item.id ? {...r, companyId:""} : r);
    if (collection === "targets") next.steps = latest.steps.map(s => s.targetId === item.id ? {...s, targetId:"", roleLabel:previous.title, origin:""} : s);
    next[collection] = rows.filter(row => row.id !== item.id);
    return next;
  }
  if (collection === "strengths" && item.evidenceIds.some(id => !latest.events.some(e => e.id === id))) throw Error("根拠の経験が別の画面で削除されました。開き直して選んでください。");
  if (collection === "targets") {
    const strength = strengthChoices(latest).get(item.strengthId);
    if (!strength) throw Error("結び付ける強みが変わりました。開き直して確認してください。");
    if (item.companyId && !latest.companies.some(c => c.id === item.companyId)) throw Error("選んだ会社が見つかりません。開き直して確認してください。");
    // タグが後から変わっても、記録した役割とその根拠を再び開けるようにする。
    if (!latest.strengths.some(s => s.id === strength.id)) next.strengths = [...latest.strengths, strength];
  }
  if (collection === "steps") {
    if (item.targetId && !latest.targets.some(r => r.id === item.targetId)) throw Error("選んだ役割が別の画面で削除されました。開き直して確認してください。");
    if (item.origin && latest.steps.some(s => s.id !== item.id && s.targetId === item.targetId && s.origin === item.origin)) throw Error("この一手は既にロードマップにあります。閉じてロードマップを確認してください。");
  }
  next[collection] = previous ? rows.map(row => row.id === item.id ? item : row) : [...rows, item];
  return next;
}
async function save(remove = false) {
  if ($("fields").disabled) return;
  $("fields").disabled = true;
  try {
    const item = remove ? original : inputRecord();
    const raw = await DayShirube.call("store.get");
    book = checkedBook(raw);
    const next = updateRecord(book, item, remove);
    if (next !== book) await DayShirube.call("store.set", {expected: raw, value: next});
    book = next;
    if (!remove && collection === "companies") {
      if (companyTrackFilter !== "all" && companyTrackFilter !== trackOf(item)) companyTrackFilter = "all";
      if (companyView === "compare" && !original) comparedCompanies[comparedCompanies[0] ? 1 : 0] = item.id;
    }
    if (!remove && collection === "strengths") activeStrength = item.id;
    if (!remove && collection === "targets") { activeStrength = item.strengthId; activeTarget = item.id; }
    if (!remove && collection === "steps") { roadmapRole = item.targetId || ""; goTab("roadmap"); }
    else if (!remove && collection === "strengths") goTab("current");
    else render();
    editor.close();
    DSUI.toast(remove ? "削除しました" : "保存しました");
  } catch (error) {
    render();
    $("feedback").textContent = error.message;
  } finally { $("fields").disabled = false; }
}
function bindEditor() {
  $("apply-ai").onclick = importStrength;
  $("evidence-close").onclick = () => $("evidence-dialog").close();
  $("save").onclick = () => save();
  $("remove").onclick = () => {
    if (deleteArmed) return save(true);
    deleteArmed = true;
    $("remove").textContent = "削除を確定";
    $("feedback").textContent = "この記録を削除しますか？";
  };
  $("cancel").onclick = () => editor.close();
  editor.addEventListener("cancel", e => { if ($("fields").disabled) e.preventDefault(); });
  editor.addEventListener("close", () => {
    if (editor.open) return;
    if (collection === "companies" && tab === "companies") {
      const key = trigger?.hasAttribute("data-company-progress") ? "data-company-progress" : "data-company-open";
      const button = trigger?.isConnected ? trigger :
        $("page").querySelector(`[${key}="${CSS.escape(initialValues.id)}"]`) || $("page").querySelector("[data-add]");
      button?.focus();
      return;
    }
    if (collection === "rating" && $("plot")) {
      drawChartExperiences();
      const button = $("page").querySelector(`[data-rate-event="${CSS.escape(initialValues.id)}"]`);
      if (button) { button.focus(); return; }
    }
    if (collection === "quadrant") {
      const cell = $("page").querySelector(`[data-swot-key="${initialValues.key}"][data-swot-owner="${CSS.escape(initialValues.owner)}"]`);
      if (cell) { if (cell.closest("details")) cell.closest("details").open = true; cell.focus(); return; }
    }
    const liveTrigger = trigger?.isConnected && !trigger.closest("[hidden]") ? trigger : null;
    const target = liveTrigger || $("page").querySelector('button[aria-pressed="true"], [data-add], [data-new-step]') || $("tabs").querySelector('[aria-pressed="true"]');
    target?.focus();
  });
  editor.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing && (e.target.matches('input:not([type="month"],[type="date"],[type="checkbox"],[type="radio"])') || (e.target.matches("textarea") && (e.ctrlKey || e.metaKey)))) {
      e.preventDefault();
      save();
    }
  });
}
