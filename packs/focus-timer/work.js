/* 集中して進めるための部分: 今日の段取り・この1回でやること・浮かんだこと（書き留めて集中に戻る）・集中モード・環境音。
 * データの形は skills/focus-timer/SKILL.md（v3）。保存は app.js の FA.commit を通す。 */
"use strict";
(() => {
  const { esc } = DSUI;
  const $ = (id) => document.getElementById(id);
  const today = () => DSUI.date.today();
  let immersive = false;

  // ---- 段取り ----
  const planItems = () => { const p = FA.data.plan; return p.date === today() ? p.items : []; };
  const isCurrent = (it) => { const r = FA.data.run; return it.task ? r.task === it.task : !r.task && r.title === it.title; };

  function drawPlan() {
    const items = planItems(), d = FA.data, run = d.run;
    const done = items.filter((it) => FT.planDone(d, it, today()) >= it.rounds).length;
    $("planSum").textContent = items.length ? `${done} / ${items.length}` : "";
    if (!items.length) {
      $("planList").innerHTML = `<p class="ft-plan-empty">今日集中して進めることを、順番に並べておきます。</p>
        <button type="button" class="ds-btn sm ft-log-btn" data-w="planAsk"><svg viewBox="0 0 24 24"><path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>今日のフォーカスから AI に組んでもらう</button>`;
      return;
    }
    const busy = run.started != null;
    $("planList").innerHTML = `<ol class="ft-plan-list">${items.map((it, i) => {
      const n = FT.planDone(d, it, today()), fin = n >= it.rounds, cur = isCurrent(it);
      return `<li class="${fin ? "fin" : ""}${cur ? " cur" : ""}">
        <button type="button" class="ft-plan-pick" data-plan="${esc(it.id)}" ${busy && !cur ? 'aria-disabled="true"' : ""} title="${cur ? "選んでいます" : "これに取り組む"}">
          <span class="ft-plan-no">${fin ? '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>' : i + 1}</span>
          <span class="ft-plan-body"><b>${esc(it.intent || it.title)}</b><small>${it.task ? `${esc(it.task)} ` : ""}${esc(it.intent ? it.title : "")}</small></span>
          <span class="ft-plan-dots" aria-label="${n} / ${it.rounds} 回">${Array.from({ length: Math.max(it.rounds, n) }, (_, k) => `<i class="${k < n ? "on" : ""}"></i>`).join("")}</span>
        </button>
        <button type="button" class="ds-btn icon ghost sm" data-planedit="${esc(it.id)}" aria-label="直す"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg></button>
      </li>`; }).join("")}</ol>
      ${done === items.length ? '<p class="ft-plan-done">今日の段取りを終えました。おつかれさまでした</p>' : ""}`;
  }
  function choose(id) {
    const it = planItems().find((x) => x.id === id); if (!it) return;
    const r = FA.data.run;
    if (r.started != null && !isCurrent(it)) { DSUI.toast("今の区切りを終えてから切り替えます", { kind: "warn" }); return; }
    FA.commit((d) => { d.run.task = it.task || ""; d.run.title = it.title || ""; d.run.intent = it.intent || ""; });
  }
  // 記録した1回で段取りの1件が終わったら、次の1件を選ぶ（タイマーが動いていても、次の集中の前なら差し替える）
  function advancePlan(d, s) {
    if (d.plan.date !== s.date) return null;
    const items = d.plan.items, it = items.find((x) => x.task ? x.task === s.task : !s.task && x.title === s.title);
    if (!it || FT.planDone(d, it, s.date) < it.rounds) return null;
    const next = items.find((x) => FT.planDone(d, x, s.date) < x.rounds);
    if (!next || (d.run.phase === "focus" && d.run.started != null)) return null;
    d.run.task = next.task || ""; d.run.title = next.title || ""; d.run.intent = next.intent || "";
    return next;
  }
  const taskOpts = (cur) => {
    const opts = [{ value: "", label: "タスクにしない（名前だけ）" }, ...FA.tasks.map((t) => ({ value: t.id, label: `${t.id} ${t.title}`.slice(0, 60) }))];
    if (cur && !FA.tasks.some((t) => t.id === cur)) opts.splice(1, 0, { value: cur, label: cur });
    return opts;
  };
  async function editPlan(id) {
    const it = id ? planItems().find((x) => x.id === id) : null, run = FA.data.run;
    const v0 = it ? { task: it.task || "", name: it.task ? "" : it.title, intent: it.intent || "", rounds: it.rounds }
      : { task: run.task || "", name: run.task ? "" : run.title, intent: run.intent || "", rounds: 1 };
    const r = await DSUI.dialog({ title: it ? "段取りを直す" : "段取りに足す", ok: it ? "保存" : "足す",
      fields: [
        ...(FA.taskOk ? [{ name: "task", label: "タスク", type: "select", options: taskOpts(v0.task) }] : []),
        { name: "name", label: "名前（タスクにしないとき）", placeholder: "例: 資料を読む" },
        { name: "intent", label: "この件でやること", maxlength: 80, placeholder: "例: 前提条件の表を作る" },
        { name: "rounds", label: "集中の回数", type: "number", min: 1, max: 12, step: 1, required: true },
      ],
      values: v0,
      ...(it ? { more: { label: "段取りから外す", danger: true }, onMore: async () => { FA.commit((d) => { d.plan.items = d.plan.items.filter((x) => x.id !== id); }); return { $more: true }; } } : {}),
      onSave: async (v) => {
        const t = FA.tasks.find((x) => x.id === v.task);
        const title = v.task ? (t ? t.title : it?.title || v.task) : String(v.name || "").trim();
        if (!v.task && !title) throw new Error("タスクか名前を入れてください");
        const x = { id: it?.id || `q${Date.now().toString(36)}`, task: v.task || "", title, intent: String(v.intent || "").trim(), rounds: Math.max(1, Math.min(12, Math.round(v.rounds) || 1)) };
        FA.commit((d) => {
          if (d.plan.date !== today()) d.plan = { date: today(), items: [] };
          const i = d.plan.items.findIndex((y) => y.id === x.id);
          if (i >= 0) d.plan.items[i] = { ...d.plan.items[i], ...x }; else d.plan.items.push(x);
        });
      } });
    if (r && !r.$more) DSUI.toast(it ? "直しました" : "段取りに足しました");
  }
  function askPlan() {
    DSUI.chat("集中タイマーの「今日の段取り」を組んでください。今日のフォーカスと期限の近いタスクから、集中して進めることを3〜5件、順番に。1件ごとに「この件でやること」（最初の具体的な一歩）と集中の回数も。書く前に表で見せてください。", { title: "今日の段取り" });
  }

  // ---- この1回でやること ----
  function drawIntent() {
    const r = FA.data.run, el = $("intent"), show = $("intentShow");
    const lock = r.phase === "focus" && r.started != null;   // 集中を始めたら、書き換えずに見せるだけ
    el.hidden = lock; show.hidden = !lock || !r.intent;
    show.textContent = r.intent || "";
    if (document.activeElement !== el) el.value = r.intent || "";
    $("intent").closest(".ft-intent").hidden = r.phase !== "focus";
  }
  function saveIntent() {
    const v = $("intent").value.trim().slice(0, 80);
    if (v === (FA.data.run.intent || "")) return;
    FA.commit((d) => { d.run.intent = v; });
  }

  // ---- 浮かんだこと ----
  function drawPark() {
    const r = FA.data.run, on = r.phase === "focus" && r.started != null;
    $("park").hidden = !on;
    $("parkN").textContent = r.parked ? `この回 ${r.parked}件` : "";
  }
  function park() {
    const el = $("parkInput"), text = el.value.trim(); if (!text) return;
    FA.commit((d) => FT.park(d, text, Date.now()));
    el.value = ""; el.blur(); $("parkSave").hidden = true;
    DSUI.toast("置いておきました。集中に戻りましょう");
  }

  // ---- スマホへの通知（画面を閉じていても、区切りの終わりに届く。DayShirube のスマホ画面で、通知をオンにしたときだけ） ----
  let notifyKey = "", notifyOff = false;
  function syncNotify() {
    const r = FA.data.run, on = FT.running(r);
    const key = on ? `${r.phase}|${r.end}` : "off";
    // 裏に回っている間は触らない（区切りが画面の中で進んでも、予約した知らせはそのまま PC から届ける）
    if (notifyOff || key === notifyKey || document.hidden) return;
    if (key === "off" && !notifyKey) { notifyKey = key; return; }   // 開いた直後で何も予約していない
    notifyKey = key;
    const S = FA.data.settings, focus = r.phase === "focus";
    const title = focus ? `集中の ${S.focus} 分が終わりました` : "休みが終わりました";
    const body = focus ? (r.intent ? `「${r.intent}」はどうでしたか？ ひと息つきましょう` : "ひと息つきましょう")
      : "次の集中を始めましょう";
    DayShirube.call("notify.at", on ? { tag: "end", at: r.end, title, body } : { tag: "end", at: null })
      .catch((e) => { if (/使えない窓口/.test(e.message)) notifyOff = true; });   // PC の画面など、窓口が無いところでは以後呼ばない
  }

  // ---- 画面を消さない（スマホで計っている間。本体の枠が許すときだけ効く） ----
  let wake = null, wakeBusy = false, wakeOff = !("wakeLock" in navigator);
  async function syncWake() {
    const want = FT.running(FA.data.run) && !document.hidden;
    if (wakeOff || wakeBusy || want === !!wake) return;
    wakeBusy = true;
    try {
      if (want) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => { wake = null; }); }
      else { const w = wake; wake = null; await w?.release(); }
    } catch { wake = null; wakeOff = true; }   // 枠が許していない・電池の節約中など。以後は試さない
    finally { wakeBusy = false; }
  }
  function drawInbox() {
    const open = FA.data.inbox.filter((x) => !x.done);
    $("inboxCard").hidden = !open.length || immersive;
    $("inboxSum").textContent = open.length ? `${open.length}件` : "";
    $("inboxList").innerHTML = open.slice().reverse().slice(0, 30).map((x) => `<li>
      <button type="button" class="ft-inbox-done" data-inbox="${esc(x.id)}" title="片付いた" aria-label="片付いた"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/></svg></button>
      <span><b>${esc(x.text)}</b><small>${esc(x.at.slice(5).replace("-", "/"))}${x.task ? ` · ${esc(x.task)}` : ""}</small></span></li>`).join("");
  }
  function inboxDone(id) {
    const x = FA.data.inbox.find((y) => y.id === id); if (!x) return;
    FA.commit((d) => { const y = d.inbox.find((z) => z.id === id); if (y) y.done = true; });
    DSUI.toast("片付けました", { undo: () => FA.commit((d) => { const y = d.inbox.find((z) => z.id === id); if (y) y.done = false; }) });
  }
  function askInbox() {
    const open = FA.data.inbox.filter((x) => !x.done);
    DSUI.chat(`集中タイマーで集中中に浮かんだことを振り分けてください。新しいタスク・既存タスクへの追記・メモ・やらない、に分けて表で見せ、OK のあと反映して、反映したものは片付いた印を付けてください。\n${open.map((x) => `- ${x.text}${x.task ? `（${x.task} の作業中）` : ""}`).join("\n")}`, { title: "浮かんだこと" });
  }

  // ---- 集中モード ----
  function setImmersive(on) {
    immersive = on;
    document.body.classList.toggle("ft-immersive", on);
    $("immerseLabel").textContent = on ? "戻る" : "集中モード";
    $("immerse").title = on ? "集中モードを終える（Esc）" : "集中モード（Esc で戻る）";
    DayShirube.call("ui.immersive", { on }).catch(() => {});   // スマホの画面では下のタブも隠す（窓口が無い PC では何もしない）
    try {
      if (on && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
      if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } catch {}
    drawInbox();
  }

  // ---- 環境音 ----
  const AMB = FT.AMBIENTS;
  function drawAmbient() {
    const S = FA.data.settings;
    $("ambientLabel").textContent = FAmb.NAMES[S.ambient];
    $("ambient").classList.toggle("on", S.ambient !== "none");
  }
  function cycleAmbient() {
    const S = FA.data.settings, next = AMB[(AMB.indexOf(S.ambient) + 1) % AMB.length];
    FA.commit((d) => FT.applySettings(d, { ambient: next }));
    syncAmbient(true);
    if (next !== "none" && !(FT.running(FA.data.run) && FA.data.run.phase === "focus")) DSUI.toast(`${FAmb.NAMES[next]}は集中のあいだ流れます`);
  }
  let lastAmb = "";
  function syncAmbient(force = false) {
    const r = FA.data.run, S = FA.data.settings, on = FT.running(r) && r.phase === "focus" && S.ambient !== "none";
    const key = `${on}|${S.ambient}|${S.ambientVol}`;
    if (!force && key === lastAmb) return;
    lastAmb = key;
    if (!on && !FAmb.playing) return;   // まだ音を使っていなければ AudioContext を作らない
    FAmb.update({ audio: FA.audio, on, type: S.ambient, volume: S.ambientVol / 100 });
  }

  // ---- 描画・操作 ----
  function draw() { drawPlan(); drawIntent(); drawPark(); drawInbox(); drawAmbient(); syncAmbient(); syncWake(); syncNotify(); }
  function tick() { syncAmbient(); syncWake(); syncNotify(); }

  addEventListener("DOMContentLoaded", () => {
    $("planAdd").onclick = () => editPlan(null);
    $("inboxAsk").onclick = askInbox;
    $("immerse").onclick = () => setImmersive(!immersive);
    $("ambient").onclick = cycleAmbient;
    $("intent").addEventListener("change", saveIntent);
    $("intent").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); saveIntent(); e.target.blur(); } });
    $("parkSave").onclick = park;
    $("parkInput").addEventListener("input", (e) => { $("parkSave").hidden = !e.target.value.trim(); });
    $("parkInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); park(); }
      if (e.key === "Escape") { e.stopPropagation(); e.target.value = ""; e.target.blur(); }
    });
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-plan],[data-planedit],[data-inbox],[data-w]"); if (!b) return;
      if (b.dataset.plan) choose(b.dataset.plan);
      else if (b.dataset.planedit) editPlan(b.dataset.planedit);
      else if (b.dataset.inbox) inboxDone(b.dataset.inbox);
      else if (b.dataset.w === "planAsk") askPlan();
    });
    document.addEventListener("keydown", (e) => {
      const tag = document.activeElement?.tagName, typing = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
      if (FA.view !== "timer" || document.querySelector(".ds-modal") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && immersive && !typing) { setImmersive(false); return; }
      if (typing || e.repeat) return;
      if (e.key === "/" && !$("park").hidden) { e.preventDefault(); $("parkInput").focus(); }
      else if (e.key === "f" || e.key === "F") { e.preventDefault(); setImmersive(!immersive); }
    });
    document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && immersive) setImmersive(false); });
  });

  window.FW = { draw, tick, advancePlan, syncAmbient, editPlan, get immersive() { return immersive; } };
})();
