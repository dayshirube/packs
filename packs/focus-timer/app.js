/* 集中タイマーの画面（タイマー・今日のまとめ）と、保存・音。記録と設定のタブは records.js・settings.js。 */
"use strict";
(() => {
  const { esc } = DSUI;
  const $ = (id) => document.getElementById(id);
  const clone = (x) => JSON.parse(JSON.stringify(x ?? null));
  const LABEL = { focus: "集中", short: "短い休み", long: "長い休み" };
  const ICON_PLAY = '<path d="M7 4.5v15l12-7.5z"/>', ICON_PAUSE = '<path d="M8 5v14M16 5v14"/>';

  let data = FT.normalize(null);
  let synced = "null";                // 最後に保存先と一致した値（JSON）
  let pending = 0, queue = Promise.resolve();
  let tasks = [], taskOk = true, reflectId = null, view = "timer";

  // ---- 保存（ほかの画面・スマホ・AI が先に書いていたら、最新に同じ変更をかけ直す） ----
  function commit(mut) {
    const out = mut(data);
    paint();
    pending++;
    queue = queue.then(() => sync(mut)).catch((e) => DSUI.toast(`保存できませんでした: ${e.message}`, { kind: "err" }))
      .finally(() => { pending--; });
    return out;
  }
  async function sync(mut) {
    for (let i = 0; ; i++) {
      const base = await DayShirube.call("store.get");
      const next = FT.normalize(clone(base));
      mut(next);
      try {
        const saved = await DayShirube.call("store.set", { value: next, expected: base });
        synced = JSON.stringify(saved ?? next);
        if (pending <= 1) { data = FT.normalize(clone(saved ?? next)); paint(); }
        return;
      } catch (e) {
        if (i >= 2 || !/別の画面/.test(e.message)) throw e;
      }
    }
  }
  // 別の画面・AI が書いた分を取り込む
  async function refresh() {
    if (pending) return;
    try {
      const v = await DayShirube.call("store.get");
      const s = JSON.stringify(v);
      if (s === synced || pending) return;
      synced = s; data = FT.normalize(v); paint();
    } catch {}
  }

  // ---- 音（やわらかいチャイム。最初に「始める」を押したときに音を使えるようにする） ----
  let audio = null;
  function unlockAudio() {
    try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); } catch {}
  }
  function chime(kind = "focus", force = false) {
    if (!audio || (!data.settings.sound && !force)) return;
    const notes = kind === "focus" ? [659.25, 830.61, 987.77, 1318.51] : [987.77, 783.99, 659.25];
    const t0 = audio.currentTime + 0.02;
    notes.forEach((f, i) => {
      const at = t0 + i * 0.16;
      for (const [type, mul, vol] of [["sine", 1, 0.22], ["triangle", 2, 0.04]]) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = type; o.frequency.value = f * mul;
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + 1.6);
        o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 1.7);
      }
    });
  }

  // ---- タスク ----
  const STATUS_SKIP = new Set(["done", "dropped", "cancelled", "waiting"]);
  const PRI = { high: 0, mid: 1, low: 2 };
  async function loadTasks() {
    try {
      const all = await DayShirube.call("tasks.list");
      tasks = all.filter((t) => !STATUS_SKIP.has(t.status))
        .sort((a, b) => (a.status === "doing" ? 0 : 1) - (b.status === "doing" ? 0 : 1) || (PRI[a.priority] ?? 1) - (PRI[b.priority] ?? 1)
          || String(a.due || "9999").localeCompare(String(b.due || "9999")));
    } catch { taskOk = false; tasks = []; }
  }
  const taskNote = (t) => [t.project?.name, t.due ? `期限 ${DSUI.date.md(t.due)}` : "", t.next_action].filter(Boolean).join(" · ").slice(0, 90);
  const taskItem = (t) => ({ value: t.id, name: `${t.id}  ${t.title}`, note: taskNote(t) });
  function taskGroups() {
    const r = data.run, none = { value: "", name: "タスクを選ばずに計る", note: "何をしたかは終わったあとに一言残せます" };
    const doing = tasks.filter((t) => t.status === "doing"), high = tasks.filter((t) => t.status !== "doing" && t.priority === "high");
    const rest = tasks.filter((t) => t.status !== "doing" && t.priority !== "high");
    const groups = [{ h: "", items: [none] }, { h: "進行中", items: doing.map(taskItem) }, { h: "優先度が高い", items: high.map(taskItem) }, { h: "そのほか", items: rest.map(taskItem) }];
    if (r.task && !tasks.some((t) => t.id === r.task)) groups.splice(1, 0, { h: "選んでいるタスク", items: [{ value: r.task, name: `${r.task}  ${r.title}`, note: "" }] });
    return groups;
  }

  // ---- 時計を進める ----
  function onFinished(res) {
    if (!res.finished) return;
    const { phase, late } = res.finished;
    const s = res.sessions.at(-1);
    if (s) reflectId = s.id;
    if (late) return;   // 画面を閉じていた間に終わった分は、音も知らせも出さない
    chime(phase === "focus" ? "focus" : "break");
    const msg = phase === "focus"
      ? `集中の ${s?.min ?? data.settings.focus} 分おつかれさまでした。${data.run.end ? `${LABEL[data.run.phase]}に入ります` : "休みましょう"}`
      : data.run.end ? "休みが終わりました。次の集中を始めました" : "休みが終わりました。準備ができたら始めましょう";
    DayShirube.call("ui.toast", { text: msg }).catch(() => DSUI.toast(msg));
  }
  function tick() {
    const now = Date.now();
    if (FT.running(data.run) && data.run.end <= now) {
      let res; commit((d) => { const r = FT.catchUp(d, now); res ||= r; return r; });
      onFinished(res);
    }
    drawClock(now);
    window.FW?.tick(now);
  }

  // ---- 描画 ----
  const fmt = (ms) => { const s = Math.ceil(ms / 1000), m = Math.floor(s / 60); return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
  const hmLabel = (min) => min >= 60 ? `${Math.floor(min / 60)}時間${min % 60 ? `${min % 60}分` : ""}` : `${min}分`;
  let lastTitle = "";
  function drawClock(now = Date.now()) {
    const r = data.run, total = FT.len(data.settings, r.phase), left = FT.remaining(r, now);
    $("clock").textContent = fmt(left);
    const done = total ? 1 - left / total : 0;
    $("ringBar").style.strokeDashoffset = String(1000 * (1 - Math.min(1, Math.max(0, done))));
    $("endsAt").textContent = FT.running(r) ? `${FT.hm(r.end)} に終わる` : FT.paused(r) ? "一時停止中" : `${hmLabel(Math.round(total / FT.MIN))}`;
    const title = FT.running(r) ? `${fmt(left)} ${LABEL[r.phase]}` : "";
    if (title !== lastTitle) { document.title = title ? `${title} · 集中タイマー` : "集中タイマー"; lastTitle = title; }
  }

  let phaseSeg, pick;
  function paint() {
    const r = data.run, S = data.settings, runningNow = FT.running(r), started = r.started != null;
    const stage = $("stage");
    stage.dataset.phase = r.phase; stage.classList.toggle("is-running", runningNow); stage.classList.toggle("is-paused", FT.paused(r));
    phaseSeg.set(r.phase);
    $("phase").classList.toggle("locked", started);
    $("phase").setAttribute("aria-disabled", String(started));
    $("phaseLabel").textContent = LABEL[r.phase];
    $("startIcon").innerHTML = runningNow ? ICON_PAUSE : ICON_PLAY;
    $("startLabel").textContent = runningNow ? "一時停止" : FT.paused(r) ? "再開" : r.phase === "focus" ? "始める" : "休みを始める";
    $("finishLabel").textContent = r.phase === "focus" ? "完了" : "飛ばす";
    $("finish").title = r.phase === "focus" ? "ここまでを記録して休みへ" : "休みを飛ばして集中へ";
    $("finish").disabled = r.phase === "focus" && !started;
    $("reset").disabled = !started && r.phase === "focus";
    // 長い休みまでの回数
    const inCycle = r.round % S.every || (r.round && r.phase === "long" ? S.every : 0);
    $("cycle").innerHTML = Array.from({ length: S.every }, (_, i) => {
      const cls = i < inCycle ? "done" : i === inCycle && r.phase === "focus" ? (started ? "now" : "next") : "";
      return `<i class="${cls}"></i>`;
    }).join("") + `<span>${r.phase === "long" ? "長い休みでひと区切り" : r.phase === "short" ? `長い休みまで あと ${S.every - inCycle} 回`
      : `${Math.min(inCycle + 1, S.every)} 回目 / ${S.every}`}</span>`;
    // タスク
    if (taskOk) pick.set(r.task || "", taskGroups());
    $("taskPick").hidden = !taskOk;
    $("openTask").hidden = !r.task;
    drawClock();
    drawReflect();
    drawToday();
    window.FW?.draw();
    if (view !== "timer") window.FTViews?.[view]?.draw?.();
  }

  function drawReflect() {
    const s = reflectId && data.sessions.find((x) => x.id === reflectId);
    const box = $("reflect");
    if (!s) { box.hidden = true; box.innerHTML = ""; return; }
    if (box.dataset.id === s.id && !box.hidden) return;   // 書いている途中は描き直さない
    box.dataset.id = s.id; box.hidden = false;
    box.innerHTML = `<div class="ft-reflect-h"><b>${esc(s.min)}分の集中</b><span>${esc(s.start)}–${esc(s.end || "")}${s.task ? ` · ${esc(s.task)} ${esc(s.title)}` : ""}</span>
        <button type="button" class="ds-btn icon ghost sm" data-act="closeReflect" aria-label="閉じる"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
      ${s.intent ? `<div class="ft-reflect-q"><span>「${esc(s.intent)}」は？</span><div id="reflectResult"></div></div>` : ""}
      <div class="ft-reflect-q"><span>集中の深さ</span><div id="reflectDepth"></div></div>
      <div class="ft-reflect-row"><input class="ds-input" id="reflectNote" maxlength="200" placeholder="何が進んだ？（一言。Enter で残す）" value="${esc(s.note || "")}">
        <button type="button" class="ds-btn primary sm" data-act="saveReflect">残す</button></div>`;
    reflectPick = { result: s.result || "", depth: s.depth || 0 };
    if (s.intent) DSUI.seg($("reflectResult"), { items: RESULTS, value: reflectPick.result, onChange: (v) => { reflectPick.result = v; } });
    DSUI.seg($("reflectDepth"), { items: DEPTHS, value: reflectPick.depth || "", onChange: (v) => { reflectPick.depth = v; } });
  }
  const RESULTS = [{ value: "done", label: "やりきった" }, { value: "part", label: "途中まで" }, { value: "none", label: "進まなかった" }];
  const DEPTHS = [{ value: 1, label: "散った" }, { value: 2, label: "ふつう" }, { value: 3, label: "深い" }];
  let reflectPick = { result: "", depth: 0 };

  function drawToday() {
    const today = DSUI.date.today(), S = data.settings;
    $("todayDate").textContent = DSUI.date.title(today);
    const list = data.sessions.filter((s) => s.date === today).sort((a, b) => a.start.localeCompare(b.start));
    const min = list.reduce((a, s) => a + (Number(s.min) || 0), 0);
    const streak = FT.streak(data, today);
    $("todayKpis").innerHTML = `<div class="ds-kpi"><span>集中</span><b>${list.length}<small>回</small></b></div>
      <div class="ds-kpi"><span>合計</span><b>${min >= 60 ? `${Math.floor(min / 60)}<small>時間</small>${min % 60}` : min}<small>分</small></b></div>
      <div class="ds-kpi"><span>続けて</span><b>${streak}<small>日</small></b></div>`;
    const goalPct = Math.min(1, list.length / S.goal);
    $("goal").innerHTML = `<div class="ft-goal-h"><span>今日の目標 ${S.goal} 回</span><b>${list.length >= S.goal ? "達成" : `あと ${S.goal - list.length} 回`}</b></div>
      <div class="ft-goal-dots">${Array.from({ length: Math.max(S.goal, list.length) }, (_, i) => `<i class="${i < list.length ? "on" : ""}${i >= S.goal ? " extra" : ""}"></i>`).join("")}</div>`;
    $("goal").style.setProperty("--pct", goalPct);
    // 1日の流れ
    const tl = $("timeline");
    if (!list.length) {
      tl.hidden = true;
      $("todayList").innerHTML = DSUI.empty({ title: "今日の集中はまだありません", body: "タスクを1つ選んで、最初の1回を始めましょう", icon: false });
    } else {
      tl.hidden = false;
      const first = Math.min(8 * 60, ...list.map((s) => FT.toMin(s.start))), last = Math.max(20 * 60, ...list.map((s) => FT.toMin(s.start) + (Number(s.min) || 0)));
      const from = Math.floor(first / 60) * 60, to = Math.ceil(last / 60) * 60, span = to - from;
      const ticks = []; for (let h = from / 60; h <= to / 60; h += (span > 12 * 60 ? 3 : 2)) ticks.push(h);
      const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
      tl.innerHTML = `<div class="ft-line-track">${list.map((s) => `<i style="left:${((FT.toMin(s.start) - from) / span * 100).toFixed(2)}%;width:${Math.max(0.6, (Number(s.min) || 0) / span * 100).toFixed(2)}%" title="${esc(s.start)} ${esc(s.min)}分 ${esc(s.title || "")}"></i>`).join("")}
        ${nowMin > from && nowMin < to ? `<b style="left:${((nowMin - from) / span * 100).toFixed(2)}%"></b>` : ""}</div>
        <div class="ft-line-ticks">${ticks.map((h) => `<span style="left:${((h * 60 - from) / span * 100).toFixed(2)}%">${h}</span>`).join("")}</div>`;
      $("todayList").innerHTML = `<ul class="ft-sessions">${list.slice().reverse().map(sessionRow).join("")}</ul>`;
    }
    const withTask = list.filter((s) => s.task);
    $("toLog").hidden = !withTask.length;
    const rows = FT.byTask(list);
    $("taskCard").hidden = !list.length;
    const max = Math.max(1, ...rows.map((x) => x.min));
    $("taskRows").innerHTML = rows.map((x) => `<div class="ft-trow"><div class="ft-trow-name">${x.task ? `<b>${esc(x.task)}</b> ${esc(x.title)}` : '<span class="ds-muted">タスクなし</span>'}</div>
      <div class="ds-track"><i style="width:${(x.min / max * 100).toFixed(1)}%"></i></div><span class="ds-num">${esc(hmLabel(x.min))}</span></div>`).join("");
  }
  const RESULT_MARK = { done: "✓", part: "…", none: "×" };
  function sessionRow(s) {
    return `<li><button type="button" data-session="${esc(s.id)}"><span class="ft-s-time">${esc(s.start)}<small>${esc(s.end || "")}</small></span>
      <span class="ft-s-body"><b>${s.task ? `${esc(s.task)} ${esc(s.title)}` : s.title ? esc(s.title) : '<span class="ds-muted">タスクなし</span>'}</b>${s.intent ? `<small class="ft-s-intent">${RESULT_MARK[s.result] || "・"} ${esc(s.intent)}</small>` : ""}${s.note ? `<small>${esc(s.note)}</small>` : ""}</span>
      <span class="ft-s-min">${esc(s.min)}分${s.depth ? `<small class="ft-depth d${Number(s.depth)}">${["", "散った", "ふつう", "深い"][s.depth] || ""}</small>` : ""}${s.early ? '<small>早めに完了</small>' : ""}${s.parked ? `<small>浮かんだこと ${Number(s.parked)}</small>` : ""}</span></button></li>`;
  }

  // ---- 操作 ----
  function toggleRun() {
    unlockAudio();
    const now = Date.now();
    if (FT.running(data.run)) commit((d) => FT.pause(d, now));
    else commit((d) => FT.start(d, now));
  }
  async function finishNow() {
    const now = Date.now(), r = data.run;
    if (r.phase === "focus") {
      const used = Math.round((FT.len(data.settings, "focus") - FT.remaining(r, now)) / FT.MIN);
      if (used < 1) { DSUI.toast("1分に満たないので記録しません。やめるときは「やめる」を押します", { kind: "warn" }); return; }
    }
    let res; commit((d) => { const x = FT.finish(d, now); res ||= x; return x; });
    if (res?.session) { reflectId = res.session.id; chime("focus"); }
    paint();
  }
  async function resetNow() {
    const now = Date.now(), r = data.run;
    if (r.phase === "focus" && r.started != null) {
      const used = Math.round((FT.len(data.settings, "focus") - FT.remaining(r, now)) / FT.MIN);
      if (used >= 3 && !await DSUI.confirm(`${used}分の集中を記録せずにやめますか？`, { body: "記録するときは「完了」を押します。", ok: "記録せずにやめる", danger: true })) return;
    }
    commit((d) => FT.reset(d));
  }
  function saveReflect() {
    const id = $("reflect").dataset.id, note = $("reflectNote").value.trim().slice(0, 200);
    const { result, depth } = reflectPick;
    let nextItem = null;
    commit((d) => {
      const s = d.sessions.find((x) => x.id === id); if (!s) return;
      s.note = note;
      if (result) s.result = result; else delete s.result;
      if (depth) s.depth = Number(depth); else delete s.depth;
      // やりきったら、この1回でやることを空にし、段取りが終わっていれば次の1件を選ぶ
      if (result === "done" && d.run.intent === s.intent) d.run.intent = "";
      nextItem = window.FW?.advancePlan(d, s) || null;
    });
    reflectId = null; $("reflect").hidden = true;
    DSUI.toast(nextItem ? `段取りの次は「${nextItem.intent || nextItem.title}」です` : note ? "一言を残しました" : "記録しました");
  }
  function askLog() {
    const today = DSUI.date.today(), list = data.sessions.filter((s) => s.date === today && s.task);
    const lines = FT.byTask(list).map((x) => `- ${x.task} ${x.title}: 集中 ${x.n}回（${hmLabel(x.min)}）${x.notes.length ? `。進んだこと: ${x.notes.join(" / ")}` : ""}`);
    DSUI.chat(`集中タイマーの今日（${today}）の記録を、それぞれのタスクの作業ログに残してください。書く前に、残す内容を見せてください。\n${lines.join("\n")}`, { title: "集中の記録" });
  }

  function onKey(e) {
    if (e.code !== "Space" || e.repeat) return;
    const tag = document.activeElement?.tagName;
    if (view !== "timer" || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag) || document.querySelector(".ds-modal")) return;
    e.preventDefault(); toggleRun();
  }

  // records.js・settings.js から使う
  window.FA = {
    get data() { return data; }, get tasks() { return tasks; }, get taskOk() { return taskOk; }, get view() { return view; },
    get audio() { unlockAudio(); return audio; },
    commit, chime: (k) => { unlockAudio(); chime(k, true); }, paint, hmLabel, sessionRow, taskItem, LABEL, toggleRun,
  };

  async function init() {
    await DSUI.theme();
    phaseSeg = DSUI.seg($("phase"), { items: FT.PHASES.map((p) => ({ value: p, label: LABEL[p] })), value: "focus",
      onChange: (p) => {
        if (data.run.started != null) { phaseSeg.set(data.run.phase); DSUI.toast("「やめる」で止めてから切り替えます", { kind: "warn" }); return; }
        commit((d) => FT.setPhase(d, p));
      } });
    pick = DSUI.pick($("taskPick"), { cap: "取り組むこと", groups: [{ h: "", items: [{ value: "", name: "読み込み中…" }] }],
      onChange: (id) => {
        const t = tasks.find((x) => x.id === id);
        commit((d) => { if ((d.run.task || "") !== (id || "")) d.run.intent = ""; d.run.task = id || ""; d.run.title = t ? t.title : ""; });
      } });
    DSUI.tabs($("tabs"), { items: [{ value: "timer", label: "タイマー" }, { value: "records", label: "記録" }, { value: "settings", label: "設定" }],
      onChange: (v) => {
        view = v;
        for (const el of document.querySelectorAll("[data-view]")) el.hidden = el.dataset.view !== v;
        if (v !== "timer") window.FTViews[v].draw(true);
      } });

    const [raw] = await Promise.all([DayShirube.call("store.get").catch(() => null), loadTasks()]);
    synced = JSON.stringify(raw);
    data = FT.normalize(raw);
    if (raw && raw.v !== 3) commit(() => {});   // 古い形なら今の形で保存し直す
    phaseSeg.set(data.run.phase);
    tick();   // 閉じていた間に終わった区切りを進める
    // 直前（15分以内）に終えた集中に一言がなければ聞く
    const lastS = data.sessions.at(-1);
    if (!reflectId && lastS && !lastS.note && lastS.date === DSUI.date.today() && lastS.end) {
      const ago = (new Date().getHours() * 60 + new Date().getMinutes()) - FT.toMin(lastS.end);
      if (ago >= 0 && ago <= 15) reflectId = lastS.id;
    }
    paint();
    $("app").setAttribute("aria-busy", "false");
    $("intent").disabled = false;   // 読み込む前に書いた分が、読み込んだ記録で上書きされないように

    $("start").onclick = toggleRun;
    $("finish").onclick = finishNow;
    $("reset").onclick = resetNow;
    $("openTask").onclick = () => data.run.task && DSUI.openTask(data.run.task).then((ok) => ok || DSUI.toast("タスクが見つかりません", { kind: "warn" }));
    $("toLog").onclick = askLog;
    $("addToday").onclick = () => window.FTViews.records.add(DSUI.date.today());
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act],[data-session]"); if (!b) return;
      if (b.dataset.session) return window.FTViews.records.edit(b.dataset.session);
      if (b.dataset.act === "saveReflect") saveReflect();
      if (b.dataset.act === "closeReflect") { reflectId = null; $("reflect").hidden = true; }
    });
    document.addEventListener("keydown", (e) => {
      if (e.target.id === "reflectNote" && e.key === "Enter" && !e.isComposing) { e.preventDefault(); saveReflect(); }
    });
    document.addEventListener("keydown", onKey);
    setInterval(tick, 250);
    setInterval(refresh, 15000);
    addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { refresh(); tick(); } });
  }
  init().catch((e) => { $("status").textContent = `読み込めませんでした: ${e.message}`; });
})();
