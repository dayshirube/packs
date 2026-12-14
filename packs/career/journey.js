"use strict";
// 現在地の上の「進め方」。年表 → 意欲 → 強み → 役割 → 次の一手 の順に、次にやることを1つ示す。
function journeySteps() {
  const scored = book.events.filter(hasScore).length;
  return [
    {key:"event", label:"経験を記録", done:book.events.length > 0, note:book.events.length + "件"},
    {key:"rate", label:"意欲を付ける", done:book.events.length > 0 && scored === book.events.length, note:`${scored} / ${book.events.length}`},
    {key:"strength", label:"強みを言葉にする", done:book.strengths.length > 0, note:book.strengths.length ? book.strengths.length + "件" : "未登録"},
    {key:"target", label:"役割を決める", done:book.targets.length > 0, note:book.targets.length ? book.targets.length + "件" : "未登録"},
    {key:"step", label:"次の一手", done:book.steps.length > 0, note:book.steps.length ? book.steps.length + "件" : "未登録"}
  ];
}

function journey() {
  const steps = journeySteps();
  if (steps.every(s => s.done)) return "";
  const current = steps.find(s => !s.done).key;
  return `<nav class="journey" aria-label="進め方"><ol>${steps.map((s, i) => `<li>
    <button data-go="${s.key}" data-state="${s.done ? "done" : s.key === current ? "current" : "todo"}"${s.key === current ? ' aria-current="step"' : ""}>
      <span class="journey-num" aria-hidden="true">${s.done ? "✓" : i + 1}</span><span><b>${s.label}</b><small>${esc(s.note)}</small></span></button></li>`).join("")}</ol></nav>`;
}

function journeyStep(key, button) {
  if (key === "event") { goTab("timeline"); return openEditor("events", null, button); }
  if (key === "rate") {
    const next = orderedEvents().reverse().find(e => !hasScore(e));
    if (next) chartEvent = next.id;
    goTab("timeline");
    return $("plot")?.querySelector(`[data-chart-event="${CSS.escape(chartEvent || "")}"]`)?.focus();
  }
  if (key === "strength") {
    // 候補を選んでいれば、その名前と根拠の経験を下書きにする。
    const candidate = strengthChoices(book).get(activeStrength);
    return openEditor("strengths", null, button, candidate && !book.strengths.length ? {title:candidate.title, evidenceIds:candidate.evidenceIds} : {});
  }
  if (key === "target") return openEditor("targets", null, button, {strengthId:activeStrength});
  if (key === "step") {
    const target = book.targets.find(r => r.id === activeTarget);
    return openEditor("steps", null, button, target ? {targetId:target.id, action:target.next, origin:target.next, check:target.gap} : {});
  }
  if (key === "current") return goTab("current");
}
