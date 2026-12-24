// Pure helpers: no DOM and no storage, so they can be tested with node.
(function (root) {
  const KINDS = {
    shinkansen: "新幹線", train: "電車", air: "飛行機", bus: "バス", ferry: "船", car: "車", taxi: "タクシー", bicycle: "自転車", walk: "徒歩", wait: "待ち",
  };
  const kindOf = (k) => (Object.hasOwn(KINDS,k) ? k : "train");
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

  // "HH:MM" to minutes. Hours past 24 mean the next day ("25:10").
  function clock(v) {
    const m = /^(\d{1,2}):([0-5]\d)$/.exec(String(v || ""));
    return m && +m[1] < 48 ? +m[1] * 60 + +m[2] : null;
  }
  function showClock(v) {
    const t = clock(v);
    if (t === null) return "";
    const s = Math.floor((t % 1440) / 60) + ":" + String(t % 60).padStart(2, "0");
    return t >= 1440 ? "翌" + s : s;
  }
  function duration(min) {
    const n = num(min);
    if (n === null) return "";
    const h = Math.floor(n / 60), m = Math.round(n % 60);
    return (h ? h + "時間" : "") + (m || !h ? m + "分" : "");
  }
  // An arrival earlier than the departure is on the next day.
  function span(o) {
    const start = clock(o.depart);
    let end = clock(o.arrive);
    if (start !== null && end !== null && end < start) end += 1440;
    return { start, end };
  }
  function total(o) {
    const { start, end } = span(o);
    if (start !== null && end !== null) return end - start;
    if (num(o.minutes) !== null) return o.minutes;
    const legs = list(o.legs).map((l) => num(l.minutes));
    return legs.length && legs.every((x) => x !== null) ? legs.reduce((a, b) => a + b, 0) : null;
  }
  // Bar segments of one option, in minutes from its own start. Gaps between timed legs become waits.
  function segments(o) {
    const all = total(o);
    if (!all) return [];
    const base = span(o).start;
    const out = [];
    let at = 0;
    for (const l of list(o.legs)) {
      let s = clock(l.depart), e = clock(l.arrive);
      if (base !== null && s !== null && e !== null) {
        s -= base; e -= base;
        if (s < 0) s += 1440;
        if (e < s) e += 1440;
      } else { s = at; e = at + (num(l.minutes) || 0); }
      s = Math.max(s, at);
      e = Math.min(e, all);
      if (e <= s) continue;
      if (s > at) out.push({ kind: "wait", from: at, to: s, name: "" });
      out.push({ kind: kindOf(l.kind), from: s, to: e, name: String(l.name || "") });
      at = e;
    }
    if (!out.length) return [{ kind: kindOf(o.kind), from: 0, to: all, name: String(o.name || "") }];
    if (at < all) out.push({ kind: "wait", from: at, to: all, name: "" });
    return out;
  }
  // Points of the time-distance diagram: t in minutes from the start, y from 0 (origin) to 1 (destination).
  // Distances are unknown, so y is estimated from a typical speed (km/h) of each kind of transport.
  const SPEED = { shinkansen: 220, train: 45, air: 650, bus: 60, ferry: 35, car: 60, taxi: 40, bicycle: 15, walk: 4, wait: 0 };
  function profile(o) {
    const seg = segments(o);
    const sum = seg.reduce((n, s) => n + SPEED[s.kind] * (s.to - s.from), 0);
    let y = 0;
    return seg.map((s) => {
      const from = y;
      y += sum ? SPEED[s.kind] * (s.to - s.from) / sum : (s.to - s.from) / total(o);
      return { kind: s.kind, name: s.name, t0: s.from, t1: s.to, y0: from, y1: Math.min(1, y) };
    });
  }
  // Where a vehicle is t minutes after it left, and what it is riding.
  function position(points, t) {
    const p = points.find((x) => t <= x.t1) || points[points.length - 1];
    const part = Math.min(1, Math.max(0, (t - p.t0) / (p.t1 - p.t0)));
    return { y: p.y0 + (p.y1 - p.y0) * part, kind: p.kind };
  }
  // Put labels that would overlap on separate lines. Positions are in percent.
  function lanes(positions, gap) {
    const ends = [];
    return positions.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x).map((p) => {
      let lane = ends.findIndex((e) => p.x - e >= gap);
      if (lane < 0) lane = ends.length;
      ends[lane] = p.x;
      return { i: p.i, lane };
    }).sort((a, b) => a.i - b.i).map((p) => p.lane);
  }
  // A shared time axis. Without departure times, every option starts at zero.
  // "until" is the start of the event to be in time for.
  function axis(options, until = null) {
    const spans = options.map(span);
    const timed = options.length > 0 && spans.every((s) => s.start !== null && s.end !== null);
    if (timed) {
      const from = Math.floor(Math.min(...spans.map((s) => s.start)) / 60) * 60;
      return { timed, from, to: Math.ceil(Math.max(until ?? 0, ...spans.map((s) => s.end)) / 60) * 60 };
    }
    return { timed, from: 0, to: Math.ceil(Math.max(60, ...options.map((o) => total(o) || 0)) / 60) * 60 };
  }
  function ticks(ax) {
    const hours = (ax.to - ax.from) / 60;
    const step = [1, 2, 3, 4, 6, 12].find((n) => hours / n <= 7) || 24;
    const out = [];
    for (let t = ax.from; t <= ax.to; t += step * 60) out.push(t);
    return out;
  }
  // The best value is marked only when at least two options can be compared.
  function best(options, read) {
    const v = options.map((o) => ({ id: o.id, n: read(o) })).filter((x) => x.n !== null);
    if (v.length < 2) return [];
    const min = Math.min(...v.map((x) => x.n));
    const hit = v.filter((x) => x.n === min);
    return hit.length === v.length ? [] : hit.map((x) => x.id);
  }
  // A "from" fare is only the lowest fare of that day, so this option may cost more.
  const lowest = (o) => num(o.priceYen) ?? num(o.priceFromYen);
  // Mark the cheapest option only when its exact price is not above any other known lower bound.
  function cheapest(options) {
    const known = options.filter((o) => lowest(o) !== null);
    if (known.length < 2) return [];
    const min = Math.min(...known.map(lowest));
    const hit = known.filter((o) => lowest(o) === min);
    return hit.length === known.length || hit.some((o) => num(o.priceYen) === null) ? [] : hit.map((o) => o.id);
  }
  function sorted(options, by) {
    const read = by === "fast" ? total : by === "cheap" ? lowest : null;
    if (!read) return options.slice();
    return options.slice().sort((a, b) => (read(a) ?? Infinity) - (read(b) ?? Infinity));
  }
  const hhmm = (t) => Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
  // Minutes to spare before the event starts. Negative means too late.
  function spare(o, event) {
    const at = clock(event?.start), { end } = span(o);
    return at === null || end === null ? null : at - end;
  }
  // When to leave home: written on the trip, or the walk to the home station before departure.
  function prepare(t,home) {
    const p=t.prep||{}, dep=clock(t.depart);
    const walk=num(p.walk)??(home?.name===t.from?num(home.walk):null);
    const limit=dep===null||walk===null?null:dep-walk-(num(p.buffer)??10);
    const wish=clock(t.leave);
    const leave=limit===null?wish:Math.min(limit,wish??limit);
    return {walk,limit,wish,leave,start:leave===null?null:leave-(num(p.minutes)??20)};
  }
  function leaveAt(t,home) {
    const n=prepare(t,home).leave;
    return n===null||n<0?"":hhmm(n);
  }
  const dayNumber = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ""); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) / 864e5 : null; };
  // The trip to show on the Today screen, and what comes next: leave home, departure or arrival.
  function upcoming(d, today, minute, days = 3) {
    const now = dayNumber(today) * 1440 + minute;
    const all = list(d.trips).filter(t=>!t.actual).map((t) => {
      const base = dayNumber(t.date), { start, end } = span(t);
      if (base === null || start === null) return null;
      const abs = (v) => (v === null ? null : base * 1440 + v);
      const prep=prepare(t,d.home);
      return { trip: t, away: base - dayNumber(today), ready: abs(prep?.start??null), leave: abs(prep?.leave??clock(leaveAt(t, d.home))), start: abs(start), end: abs(end) };
    }).filter((x) => x && x.away <= days && (x.end ?? x.start) >= now).sort((a, b) => a.start - b.start);
    if (!all.length) return null;
    const x = all[0];
    const step = x.ready!==null && x.ready>now && x.ready-now<=1440 ? ["ready",x.ready] : x.away > 0 && (x.leave===null||x.leave-now>1440) ? ["day", null] : x.leave !== null && now < x.leave ? ["leave", x.leave] : now <= x.start ? ["depart", x.start] : ["arrive", x.end];
    return { ...x, phase: step[0], left: step[1] === null ? null : step[1] - now, more: all.filter((o) => o.trip.date === x.trip.date).length - 1 };
  }
  // Local trains and walks need no booking, so they are never marked as "not booked yet".
  const unbooked = (t) => t.status !== "booked" && !["train", "walk", "wait", "car", "taxi", "bicycle"].includes(kindOf(t.kind));
  const safeUrl = (u) => {
    try { const x = new URL(u); return x.protocol === "https:" && !x.username ? x.href : ""; } catch { return ""; }
  };
  function normalize(v) {
    const d = v && typeof v === "object" && !Array.isArray(v) ? v : {};
    return { ...d, v: Math.max(2, Number(d.v)||1), searches: list(d.searches), trips: list(d.trips), routes: list(d.routes) };
  }
  const api = { KINDS, kindOf, list, num, clock, showClock, duration, span, total, segments, profile, position, lanes, axis, ticks, best, lowest, cheapest, sorted, hhmm, spare, prepare, leaveAt, upcoming, unbooked, safeUrl, normalize };
  if (typeof module !== "undefined") module.exports = api; else root.Norimono = api;
})(globalThis);
