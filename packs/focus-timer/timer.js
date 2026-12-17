/* 集中タイマーの中身（画面に頼らない計算だけ）。
 * 時間は「終わる時刻」で持つので、画面を離れても・読み込み直しても続きから数えられる。
 * データの形は skills/focus-timer/SKILL.md と同じ。 */
"use strict";
window.FT = (() => {
  const MIN = 60000;
  const DEFAULTS = Object.freeze({ focus: 25, short: 5, long: 15, every: 4, goal: 8, autoBreak: true, autoFocus: false, sound: true,
    ambient: "none", ambientVol: 40 });
  const AMBIENTS = ["none", "rain", "waves", "brown", "white"];
  const PHASES = ["focus", "short", "long"];
  const KEEP_DAYS = 120;          // これより古い1回ずつの記録は、日ごとの合計（days）にまとめる
  const pad = (n) => String(n).padStart(2, "0");
  const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const clamp = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };

  function settings(s = {}) {
    return {
      focus: clamp(s.focus, 1, 180, DEFAULTS.focus), short: clamp(s.short, 1, 60, DEFAULTS.short), long: clamp(s.long, 1, 90, DEFAULTS.long),
      every: clamp(s.every, 1, 12, DEFAULTS.every), goal: clamp(s.goal, 1, 24, DEFAULTS.goal),
      autoBreak: s.autoBreak ?? DEFAULTS.autoBreak, autoFocus: s.autoFocus ?? DEFAULTS.autoFocus, sound: s.sound ?? DEFAULTS.sound,
      ambient: AMBIENTS.includes(s.ambient) ? s.ambient : DEFAULTS.ambient, ambientVol: clamp(s.ambientVol, 0, 100, DEFAULTS.ambientVol),
    };
  }
  const len = (S, phase) => S[phase] * MIN;
  const fresh = (S, phase = "focus", rest = {}) => ({ phase, left: len(S, phase), started: null, end: null, round: 0, task: "", title: "", intent: "", parked: 0, ...rest, phase });
  // 次の区切りへ持ち越すもの（タスク・この1回でやること）
  const carry = (r) => ({ task: r.task, title: r.title, intent: r.intent || "" });

  // 保存された値を今の形（v3）にそろえる。v2 は inbox・plan・run.intent が無いだけ。v1（log: [{date, time, task, title}]。time は終わった時刻・25分固定）も読む
  function normalize(raw) {
    const d = raw && typeof raw === "object" ? raw : {};
    const S = settings(d.settings);
    let sessions = Array.isArray(d.sessions) ? d.sessions.filter((x) => x && x.date && x.start) : [];
    if (!d.v && Array.isArray(d.log)) {
      sessions = d.log.filter((x) => x && x.date && x.time).map((x, i) => {
        const [h, m] = String(x.time).split(":").map(Number), endMin = h * 60 + m, st = Math.max(0, endMin - 25);
        return { id: `v1-${i}`, date: x.date, start: `${pad(Math.floor(st / 60))}:${pad(st % 60)}`, end: String(x.time).slice(0, 5), min: 25, task: x.task || "", title: x.title || "", note: "" };
      });
    }
    const run = d.run && PHASES.includes(d.run.phase) ? { ...fresh(S, d.run.phase), ...d.run } : fresh(S);
    const inbox = Array.isArray(d.inbox) ? d.inbox.filter((x) => x && x.id && x.text).slice(-200) : [];
    const plan = d.plan && typeof d.plan === "object" && Array.isArray(d.plan.items)
      ? { date: String(d.plan.date || ""), items: d.plan.items.filter((x) => x && x.id && (x.task || x.title)).map((x) => ({ ...x, rounds: clamp(x.rounds, 1, 12, 1) })) }
      : { date: "", items: [] };
    const out = { v: 3, settings: S, run, sessions, days: d.days && typeof d.days === "object" ? d.days : {}, inbox, plan };
    compact(out);
    return out;
  }

  // 古い記録を日ごとの合計にまとめる（保存先の 256KB に収める）
  function compact(d, today = dayOf(Date.now())) {
    const t = new Date(today); t.setDate(t.getDate() - KEEP_DAYS);
    const limit = dayOf(t.getTime());
    const old = d.sessions.filter((x) => x.date < limit);
    if (!old.length) return;
    for (const x of old) { const k = (d.days[x.date] ||= { n: 0, min: 0 }); k.n += 1; k.min += Number(x.min) || 0; }
    d.sessions = d.sessions.filter((x) => x.date >= limit);
  }

  const running = (r) => r.end != null;
  const paused = (r) => r.end == null && r.started != null;
  const remaining = (r, now) => running(r) ? Math.max(0, r.end - now) : r.left;

  function start(d, now) {
    const r = d.run; if (running(r)) return false;
    if (r.started == null) r.started = now;
    r.end = now + r.left; return true;
  }
  function pause(d, now) {
    const r = d.run; if (!running(r)) return false;
    r.left = Math.max(1000, r.end - now); r.end = null; return true;
  }

  // 集中の1回を記録する（at は終わった時刻、min は分）
  function record(d, r, at, min, early) {
    const startMs = r.started ?? at - min * MIN;
    const s = { id: `s${Math.round(at).toString(36)}`, date: dayOf(startMs), start: hm(startMs), end: hm(at), min, task: r.task || "", title: r.title || "", note: "" };
    if (early) s.early = true;
    if (r.intent) s.intent = r.intent;
    if (r.parked) s.parked = r.parked;
    if (!d.sessions.some((x) => x.id === s.id)) d.sessions.push(s);
    return s;
  }

  // 今の区切りを終えて次へ。at は区切りが終わった時刻。catchUp（画面を閉じている間に終わった）なら、新しい集中は自動では始めない
  // 戻り値 { session, next }（session は記録した集中の1回）
  function advance(d, at, { catchUp = false, min = null, early = false } = {}) {
    const S = d.settings, r = d.run;
    let session = null, next;
    if (r.phase === "focus") {
      const m = min ?? S.focus;
      if (m >= 1) session = record(d, r, at, m, early);
      const round = r.round + (session ? 1 : 0);
      next = round > 0 && round % S.every === 0 ? "long" : "short";
      d.run = fresh(S, next, { round, ...carry(r) });
      if (S.autoBreak) { d.run.started = at; d.run.end = at + len(S, next); }
    } else {
      d.run = fresh(S, "focus", { round: r.phase === "long" ? 0 : r.round, ...carry(r) });
      if (S.autoFocus && !catchUp) { d.run.started = at; d.run.end = at + len(S, "focus"); }
    }
    return { session, next: d.run.phase };
  }

  // 時間が来ていれば区切りを進める（閉じていた間に過ぎた分もまとめて）。戻り値は記録した集中の一覧と、最後に終えた区切り
  function catchUp(d, now) {
    const done = [];
    let finished = null;
    for (let i = 0; i < 6 && running(d.run) && d.run.end <= now; i++) {
      const at = d.run.end, phase = d.run.phase;
      const late = now - at > 5000;
      const { session } = advance(d, at, { catchUp: late });
      if (session) done.push(session);
      finished = { phase, at, late };
      if (late && phase !== "focus") break;   // 閉じている間に休みまで終わっていたら、そこで待つ
    }
    return { sessions: done, finished };
  }

  // 「完了」: 集中を今の時点で終えて記録する。休みなら飛ばす
  function finish(d, now) {
    const r = d.run;
    if (r.phase !== "focus") return advance(d, now);
    const used = len(d.settings, "focus") - remaining(r, now);
    const min = Math.round(used / MIN);
    return advance(d, now, { min, early: used < len(d.settings, "focus") - 30000 });
  }
  // 「やめる」: 記録せず、今の区切りを最初に戻す（休みなら集中へ）
  function reset(d) {
    const S = d.settings, r = d.run;
    d.run = r.phase === "focus" ? fresh(S, "focus", { round: r.round, ...carry(r) })
      : fresh(S, "focus", { round: r.phase === "long" ? 0 : r.round, ...carry(r) });
  }
  // 始める前に区切りを選び直す
  function setPhase(d, phase) {
    if (running(d.run) || paused(d.run) || !PHASES.includes(phase)) return false;
    d.run = fresh(d.settings, phase, { round: d.run.round, ...carry(d.run) }); return true;
  }
  // 設定を変えたら、まだ始めていない区切りの長さに反映する
  function applySettings(d, s) {
    d.settings = settings({ ...d.settings, ...s });
    if (!running(d.run) && !paused(d.run)) d.run.left = len(d.settings, d.run.phase);
  }

  // 集計
  function byDay(d) {
    const map = new Map(Object.entries(d.days).map(([k, v]) => [k, { n: v.n, min: v.min }]));
    for (const s of d.sessions) { const k = map.get(s.date) || { n: 0, min: 0 }; k.n += 1; k.min += Number(s.min) || 0; map.set(s.date, k); }
    return map;
  }
  function streak(d, today) {
    const map = byDay(d); let n = 0; const t = new Date(`${today}T12:00`);
    if (!map.has(today)) t.setDate(t.getDate() - 1);   // 今日まだなら、昨日まで続いていれば数える
    while (map.get(dayOf(t.getTime()))?.n) { n++; t.setDate(t.getDate() - 1); }
    return n;
  }
  function byTask(list) {
    const map = new Map();
    for (const s of list) {
      const k = s.task || "";
      const x = map.get(k) || { task: k, title: s.title || "", n: 0, min: 0, notes: [] };
      x.n += 1; x.min += Number(s.min) || 0; if (s.note) x.notes.push(s.note); if (s.title) x.title = s.title;
      map.set(k, x);
    }
    return [...map.values()].sort((a, b) => b.min - a.min);
  }
  function byHour(list) {
    const h = Array(24).fill(0);
    for (const s of list) { const [hh, mm] = s.start.split(":").map(Number); let left = Number(s.min) || 0, t = hh * 60 + mm;
      while (left > 0 && t < 24 * 60) { const take = Math.min(left, 60 - (t % 60)); h[Math.floor(t / 60)] += take; left -= take; t += take; } }
    return h;
  }
  // 段取りの1件が今日何回進んだか（タスクが同じ、タスクなしなら名前が同じ集中を数える）
  const planDone = (d, item, today) => d.sessions.filter((s) => s.date === today && (item.task ? s.task === item.task : !s.task && s.title === item.title)).length;
  // 浮かんだこと（集中中に書き留めたもの）を足す
  function park(d, text, now) {
    const t = String(text || "").trim().slice(0, 200); if (!t) return null;
    const x = { id: `p${Math.round(now).toString(36)}`, at: `${dayOf(now)} ${hm(now)}`, text: t, task: d.run.task || "", done: false };
    d.inbox.push(x);
    if (d.run.phase === "focus" && d.run.started != null) d.run.parked = (d.run.parked || 0) + 1;
    return x;
  }
  const toMin = (s) => { const [h, m] = String(s).split(":").map(Number); return h * 60 + m; };

  return Object.freeze({ MIN, DEFAULTS, PHASES, AMBIENTS, settings, planDone, park, normalize, compact, fresh, len, running, paused, remaining, start, pause,
    advance, catchUp, finish, reset, setPhase, applySettings, byDay, streak, byTask, byHour, dayOf, hm, toMin, pad });
})();
