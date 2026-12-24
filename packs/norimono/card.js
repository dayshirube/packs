// The next trip on the Today screen. Takes no space when there is nothing to ride soon.
(() => {
  const M = Norimono, { esc, date: D } = DSUI, card = document.getElementById("card");
  let data = null, shown = null;

  function html(u) {
    const t = u.trip, leave = M.leaveAt(t, data.home);
    const [label, time] = u.phase === "depart" ? ["発車", t.depart] : u.phase === "arrive" ? ["到着", t.arrive] : leave ? ["家を出る", leave] : ["発車", t.depart];
    const prep=Travel.prepare(t,data.home);
    const display=u.phase==="ready"?["支度開始",Travel.time(prep.start)]:(u.phase==="leave"||u.phase==="day")&&prep.leave!==null?["家を出る",Travel.time(prep.leave)]:[label,M.showClock(time)];
    const left = u.phase === "day" ? (u.away === 1 ? "明日" : `${D.mdw(t.date)}`) : u.left < 1 ? "まもなく" : `あと${M.duration(u.left)}`;
    const facts = [t.seat, t.ref && `予約番号 ${t.ref}`, t.event && [M.showClock(t.event.start), t.event.title].filter(Boolean).join(" "), u.more > 0 && `この日あと${u.more}便`].filter(Boolean);
    const legs = M.list(t.legs).length ? M.list(t.legs) : [{ kind: t.kind, name: t.name, depart: t.depart, arrive: t.arrive }];
    const minutes = (l) => Math.max(8, M.num(l.minutes) ?? M.total(l) ?? 8);
    return `<button type="button" class="nc ${u.phase === "leave" && u.left <= 30 ? "is-soon" : ""}">
      <span class="nc-when"><small>${display[0]}</small><b>${esc(display[1])}</b><em>${esc(left)}</em></span>
      <span class="nc-body"><span class="nc-title">${esc(`${t.from} → ${t.to}`)}${M.unbooked(t) ? '<span class="is-todo">未予約</span>' : ""}${facts.map((x) => `<span>${esc(x)}</span>`).join("")}</span>
        <span class="nc-legs">${legs.map((l) => `<span class="k-${M.kindOf(l.kind)}" style="--w:${Math.sqrt(minutes(l)).toFixed(1)}">${M.showClock(l.depart) ? `<b>${esc(M.showClock(l.depart))}</b>` : ""}${esc(l.name || M.KINDS[M.kindOf(l.kind)])}</span>`).join("")}</span></span>
    </button>`;
  }
  function paint() {
    if (!data) return;
    const n = new Date(), u = M.upcoming(data, D.today(), n.getHours() * 60 + n.getMinutes());
    const next = u ? html(u) : "";
    if (next === shown) return;
    shown = next;
    card.innerHTML = next;
    DayShirube.call("ui.resize", { height: next ? card.offsetHeight : 0 }).catch(() => {});
  }
  async function load() {
    try { data = M.normalize(await DayShirube.call("store.get")); } catch { data ||= M.normalize(null); }
    paint();
  }
  card.addEventListener("click", () => DayShirube.call("ui.openScreen", { route: "norimono" }).catch(() => {}));
  addEventListener("resize", () => { if (shown) DayShirube.call("ui.resize", { height: card.offsetHeight }).catch(() => {}); });
  DSUI.theme().then(load, load);
  setInterval(paint, 5000);
  setInterval(load, 30000);
})();
