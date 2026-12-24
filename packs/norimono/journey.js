// All calculations operate on saved options. Missing evidence stays missing.
(function (root) {
  const M = typeof module === "undefined" ? root.Norimono : require("./model.js");
  const { list, num, total, span, clock, hhmm } = M;
  const factors = { train: 17, shinkansen: 17, air: 91, bus: 57, car: 125, walk: 0, bicycle: 0, wait: 0 };
  const source = "https://www.mlit.go.jp/sogoseisaku/transport/content/002011013.pdf#page=38";
  const axes = {
    arrival: "早く着く",
    depart: "遅く出る",
    fast: "所要時間",
    cheap: "総額",
    changes: "乗換回数",
    eco: "CO₂排出量",
    comfort: "快適さ",
    work: "作業時間",
    margin: "乗換の余裕",
  };
  const presets = {
    帰省: [2, 1, 4, 3, 4, 3, 5, 4, 3],
    出張: [5, 1, 5, 2, 3, 3, 3, 5, 5],
    旅行: [1, 3, 2, 4, 3, 3, 4, 1, 3],
  };
  const weights = (d, p) => Object.keys(axes).map((k, i) => num(d.weights?.[p]?.[i]) ?? presets[p][i]);
  const ride = (l) => !["wait", "walk"].includes(l.kind);
  const legs = (o) => (list(o.legs).length ? list(o.legs) : [o]);
  function impact(o) {
    const moved = legs(o).filter((l) => l.kind !== "wait");
    let grams = 0,
      distance = 0;
    for (const l of moved) {
      const km = num(l.km),
        rate = factors[l.kind];
      distance = km === null || distance === null ? null : distance + km;
      if (rate === 0) continue;
      if (km === null || !Number.isFinite(rate)) grams = null;
      else if (grams !== null) grams += km * rate;
    }
    return { km: moved.length ? distance : null, kg: !moved.length || grams === null ? null : grams / 1000 };
  }
  // v1 sometimes stored the airport access breakdown only in the fare note.
  function fare(o) {
    if (num(o.priceYen) !== null) return { amount: o.priceYen, exact: true };
    if (num(o.priceFromYen) === null) return { amount: null };
    let extra = num(o.extraYen);
    const note = String(o.priceNote || "");
    const m = note.match(/別途((?:[ぁ-龯ー]+[\d,]+円[＋+]?)+)$/);
    if (extra === null && m)
      extra = [...m[1].matchAll(/([\d,]+)円/g)].reduce((a, x) => a + Number(x[1].replaceAll(",", "")), 0);
    const partial = extra === null && (o.kind === "air" || note.includes("のみ"));
    return { amount: partial ? null : o.priceFromYen + (extra || 0), extra, partial, exact: false };
  }
  function connections(o) {
    let prev;
    const result = [];
    for (const [rideIndex,l] of list(o.legs).filter(ride).entries()) {
      if (prev && clock(prev.arrive) !== null && clock(l.depart) !== null) {
        let gap = clock(l.depart) - clock(prev.arrive);
        if (gap < 0) gap += 1440;
        if (gap < 0 || (total(o) !== null && gap > total(o))) {
          prev = l;
          continue;
        }
        result.push({ rideIndex, at: l.from, depart: l.depart, gap, name: l.name, index: result.length });
      }
      prev = l;
    }
    return result;
  }
  function fallback(o, c) {
    const explicit = list(o.backups).find((b) => b.at === c.at && b.missed === c.depart);
    if (explicit) return explicit;
    const m = String(o.caution || "").match(/(\d\d?:\d\d)に遅れた場合は(\d\d?:\d\d)([^。]+?)で(\d\d?:\d\d)着/);
    if (m && m[1] === c.depart && connections(o).filter((x) => x.depart === c.depart).length === 1)
      return { depart: m[2], note: m[3], arrive: m[4] };
    return null;
  }
  function metrics(o) {
    const times = connections(o),
      f = fare(o),
      { start, end } = span(o);
    const long =
      !list(o.legs).length && o.transfers > 0
        ? 0
        : Math.max(
            0,
            ...legs(o)
              .filter(ride)
              .map((l) => total(l) || 0),
          );
    const work = num(o.workMinutes);
    return {
      arrival: end,
      depart: start,
      fast: total(o),
      cheap: f.exact ? f.amount : null,
      changes: num(o.transfers),
      eco: impact(o).kg,
      comfort: o.comfortNote && num(o.comfort) >= 1 && o.comfort <= 5 ? o.comfort : null,
      work: work !== null && long >= work ? work : null,
      margin: times.length && times.length === o.transfers ? Math.min(...times.map((x) => x.gap)) : null,
      long: long || null,
    };
  }
  const high = (k) => ["depart", "work", "comfort", "margin"].includes(k);
  function rank(options, w, mode, event) {
    const rows = options.map((o) => ({ o, m: metrics(o), points: 0, contributions: {} }));
    const shared = [],
      used = [];
    Object.keys(axes).forEach((k, i) => {
      const values = rows.map((r) => r.m[k]);
      if (!w[i] || !rows.length || values.includes(null)) return;
      shared.push(k);
      const lo = Math.min(...values),
        hi = Math.max(...values);
      if (lo === hi) return;
      used.push(k);
      rows.forEach((r) => {
        const fraction = (r.m[k] - lo) / (hi - lo);
        const score = high(k) ? fraction : 1 - fraction;
        r.points += w[i] * score;
        r.contributions[k] = w[i] * score;
      });
    });
    const read = (r) => (mode === "pick" ? -r.points : r.m[mode] === null ? Infinity : r.m[mode] * (high(mode) ? -1 : 1));
    rows.sort((a, b) => read(a) - read(b));
    // A missed deadline must never earn a recommendation.
    const deadline = clock(event?.start);
    const eligible = (r) => deadline === null || (r.m.arrival !== null && r.m.arrival <= deadline);
    if (mode === "pick" && deadline !== null) rows.sort((a, b) => Number(eligible(b)) - Number(eligible(a)));
    const winner =
      mode === "pick" && rows.length > 1 && eligible(rows[0]) && (!eligible(rows[1]) || rows[0].points > rows[1].points)
        ? rows[0]
        : null;
    return { rows, shared, used, winner };
  }
  function simulate(o, { start, walk, limit, budget, connection, buffer, miss, green }) {
    const f = fare(o),
      issues = [],
      unknown = [];
    let { start: dep, end } = span(o),
      backup = null;
    if (start != null) {
      if (dep === null) unknown.push("出発時刻");
      else if (start + (walk || 0) > dep) issues.push("出発に間に合わない");
    }
    const c = connections(o)[connection];
    if (c && (c.gap < buffer || miss)) {
      backup = fallback(o, c);
      const later = clock(backup?.depart),
        at = clock(backup?.arrive);
      if (
        at === null ||
        later === null ||
        later <= clock(c.depart) ||
        later - clock(c.depart) + c.gap < buffer ||
        at < later
      ) {
        end = null;
        backup = null;
        unknown.push("次の接続");
      } else end = at;
    }
    if (limit != null) {
      if (end === null) unknown.push("到着時刻");
      else if (end > limit) issues.push("希望時刻を超過");
    }
    const changed = c && (c.gap < buffer || miss);
    const amount = changed ? null : green ? num(o.greenYen) : f.amount;
    if (budget != null) {
      // A partial fare is still a lower bound unless the itinerary or class changed.
      const floor = !green && !changed && !f.exact ? (amount ?? num(o.priceFromYen)) : null;
      if (floor !== null && floor > budget) issues.push("最低額でも予算超過");
      else if (amount === null || (!green && !f.exact)) unknown.push("確定額");
      else if (amount > budget) issues.push("予算超過");
    }
    return { end, backup, issues, unknown, amount };
  }
  const day = (d) => Date.parse(String(d) + "T00:00:00Z") / 86400000;
  function progress(t, date, minute, delay = 0) {
    const { start, end } = span(t);
    const now = (day(date) - day(t.date)) * 1440 + minute - delay;
    if (!Number.isFinite(now) || start === null || end === null) return null;
    const steps = legs(t)
      .map((l) => {
        let a = clock(l.depart),
          b = clock(l.arrive);
        if (a === null || b === null) return null;
        if (a < start) a += 1440;
        if (b < a) b += 1440;
        return { ...l, a, b };
      })
      .filter(Boolean);
    const index = steps.findIndex((l) => l.b > now);
    return {
      now,
      start,
      end,
      steps,
      index,
      active: steps[index],
      next: index < 0 ? null : steps.slice(index + 1).find(ride),
    };
  }
  function stats(trips, year) {
    const entries = trips.filter((t) => t.actual && t.date?.slice(0, 4) === year);
    const sum = (read) => {
      const known = entries.map(read).filter((x) => num(x) !== null);
      return { count: known.length, value: known.reduce((a, b) => a + b, 0) };
    };
    return {
      entries,
      cost: sum((t) => t.actual.cost),
      distance: sum((t) => num(t.actual.km) ?? (t.actual.same ? impact(t).km : null)),
      time: sum((t) => total(t.actual)),
      work: sum((t) => t.actual.work),
      carbon: sum((t) => (t.actual.same ? impact(t).kg : null)),
    };
  }
  const api = {
    axes,
    weights,
    presets,
    metrics,
    rank,
    fare,
    impact,
    connections,
    fallback,
    simulate,
    progress,
    stats,
    source,
    legs,
    ride,
  };
  if (typeof module !== "undefined") module.exports = api;
  else root.Journey = api;
})(globalThis);
