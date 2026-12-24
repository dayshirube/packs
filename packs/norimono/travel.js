// Travel times use minutes from local midnight, including the previous/next day.
(function (root) {
  const M = typeof module === "undefined" ? root.Norimono : require("./model.js");
  const J = typeof module === "undefined" ? root.Journey : require("./journey.js");
  const { clock, num, list } = M;
  const time = (n) =>
    !Number.isFinite(n) ? "未確認" : (n < 0 ? "前日" : n >= 1440 ? "翌" : "") + M.hhmm((n + 1440) % 1440);
  const epoch = (date, n) => (Number.isFinite(n) ? Date.parse(date + "T00:00:00") + n * 60000 : NaN);
  const prepare = M.prepare;
  function links(t) {
    const rides = list(t.legs).filter(J.ride);
    return J.connections(t).map((c) => {
      const i = c.rideIndex;
      const prior = rides[i - 1],
        leg = rides[i];
      let depart = clock(c.depart);
      if (depart < clock(t.depart)) depart += 1440;
      const key = JSON.stringify([
        t.purpose || "旅行",
        prior?.to,
        c.at,
        prior?.lineId || prior?.name,
        leg?.lineId || leg?.name,
        t.prep?.heavy === true,
      ]);
      return { ...c, key, prior, leg, departAt: depart, arriveAt: depart - c.gap };
    });
  }
  function transfer(t, c, x) {
    if (!c || num(x.walk) === null) return { state: "unknown" };
    const need = x.walk + (num(x.delay) ?? 0) + (num(x.stay) ?? 0) + (num(x.buffer) ?? 2);
    const spare = c.gap - need;
    if (spare >= 0) return { state: "ok", spare, arrive: M.span(t).end };
    const b = J.fallback(t, c);
    let dep = clock(b?.depart),
      arr = clock(b?.arrive);
    if (dep !== null && arr !== null) {
      if (dep < c.departAt && c.departAt - dep > 720) dep += 1440;
      if (arr < dep) arr += 1440;
      const left = dep - c.arriveAt - need;
      if (dep > c.departAt && left >= 0 && arr >= dep && arr >= M.span(t).end)
        return { state: "backup", spare, left, b, arrive: arr };
    }
    return { state: "missed", spare };
  }
  function message(t, r) {
    if (r.state !== "ok" || r.arrive == null) return "乗り換えを確認中です。着く時間が分かったらまた連絡するね。";
    const diff = r.arrive - (t.original?.end ?? M.span(t).end);
    return `${t.to}には${time(r.arrive)}ごろ着きそう。${diff > 0 ? diff + "分遅れるよ。" : ""}`;
  }
  function confirmed(t, c, r) {
    const b = r.b,
      tail = list(b?.legs);
    if (
      !b?.verified ||
      !M.safeUrl(b.source) ||
      b.date !== t.date ||
      !b.conditions ||
      !tail.length ||
      tail[0].from !== c.at ||
      tail[0].depart !== b.depart ||
      tail.at(-1).to !== t.to ||
      tail.at(-1).arrive !== b.arrive
    )
      return false;
    let cursor = r.arrive;
    for (let i = tail.length - 1; i >= 0; --i) {
      const l = tail[i],
        len = M.total(l);
      if (!len || (i && l.from !== tail[i - 1].to)) return false;
      let end = clock(l.arrive);
      if (end < clock(t.depart)) end += 1440;
      if (end > cursor) return false;
      cursor = end - len;
    }
    return cursor === c.arriveAt + r.left + (c.gap - r.spare);
  }
  const api = { time, epoch, prepare, links, transfer, message, confirmed };
  if (typeof module !== "undefined") module.exports = api;
  else root.Travel = api;
})(globalThis);
