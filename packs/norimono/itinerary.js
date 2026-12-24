(() => {
  const M = Norimono,
    J = Journey,
    { esc, date: D } = DSUI;
  const at = (n) => Travel.time(n);
  const minute = () => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  };
  const current = (t) => J.progress(t, D.today(), minute());
  const btn = (cmd, title) => `<button type="button" class="ds-btn sm" data-act="${cmd}">${title}</button>`;
  function actions(t, d) {
    const paired = t.pairId && d.trips.find((x) => x.pairId === t.pairId && x.id !== t.id);
    const other = t.pairId && d.searches.find((x) => x.pairId === t.pairId && x.id !== t.searchId);
    const p = current(t);
    return `<div class="nj-actions">
      ${paired ? `<small>往復 ・ ${esc(paired.date)} ${esc(paired.name)}</small>` : other ? btn("paired", "もう片道を選ぶ") : btn("return", "帰りを調べる")}
      ${!t.actual ? btn("live", "行程を見る") + btn("plan", "時間割を試算") : ""}
      ${t.date && t.date <= D.today() && (t.actual || !p || p.now >= p.end) ? btn("record", t.actual ? "実績を直す" : "乗車を記録") : ""}</div>`;
  }
  function timeline(t, p, lag) {
    if (!p?.steps.length) return "<p>区間ごとの時刻は未登録です。</p>";
    return `<ol class="nj-steps">${p.steps
      .map(
        (l, i) => `<li class="${p.index === i ? "active" : p.now >= l.b ? "done" : ""}">
      <time>${at(l.a + lag)}</time><div><b>${esc(l.name || M.KINDS[M.kindOf(l.kind)])}</b>
      <small>${esc(l.from)}${l.to !== l.from ? " → " + esc(l.to) : ""}　${at(l.b + lag)}まで</small></div></li>`,
      )
      .join("")}</ol>`;
  }
  let trialId = null;
  function trial(app, data, s) {
    const options = M.list(s?.options).filter((o) => Travel.links(o).length);
    if (!options.length) return false;
    const o = options.find((x) => x.id === trialId) || options.find((x) => x.id === s.pick) || options[0];
    const t = {
      ...o,
      id: JSON.stringify(["trial", s.id, o.id]),
      preview: true,
      date: s.date,
      from: s.from,
      to: s.to,
      observed: {},
    };
    app.innerHTML = `<section class="nj-live" data-trial>
      <div class="ds-bar"><b>乗換プレビュー</b><span class="ds-spacer"></span>${btn("search", "調べる")}</div>
      <p>${esc(s.date)}　${esc(s.from)} → ${esc(s.to)}</p>
      <div class="nj-actions" id="nt-trial"></div>
      <p class="nm-note">検索候補で試算しています。旅程は未登録です。予約や記録は変わりません。</p>
      ${Companion.connect(t, data, null)}</section>`;
    app.querySelector("[data-trial]").previewTrip = t;
    DSUI.pick(app.querySelector("#nt-trial"), {
      label: "検索候補",
      value: o.id,
      items: options.map((x) => ({ value: x.id, name: x.name, note: x.depart + " → " + x.arrive })),
      onChange: (id) => {
        trialId = id;
        trial(app, data, s);
      },
    });
    return true;
  }
  function live(app, data, id, select, preview = false, search = null) {
    const all = data.trips
      .filter((t) => !t.actual)
      .sort(
        (a, b) =>
          String(a.date || "9999").localeCompare(String(b.date || "9999")) ||
          (M.clock(a.depart) ?? Infinity) - (M.clock(b.depart) ?? Infinity),
      );
    const t =
      all.find((x) => x.id === id) ||
      all.find((x) => {
        const p = current(x);
        return p && p.now < p.end;
      }) ||
      all.at(-1);
    if (!t) {
      if (!preview && trial(app, data, search)) return;
      app.innerHTML = DSUI.empty({
        title: "これからの旅程はありません",
        body: "候補を選ぶと、ここで当日の乗換を確認できます。",
        button: { label: "調べる", data: { act: "search" } },
      });
      return;
    }
    const p = current(t),
      lag = 0;
    let title = t.to,
      note = "時刻は未登録",
      left = "",
      next = "",
      work = "";
    if (p) {
      const l = p.active,
        leave = Travel.prepare(t, data.home).leave;
      if (p.now < p.start) {
        const home = leave !== null && p.now < leave;
        const prep = Travel.prepare(t, data.home);
        const preparing = home && p.now < prep.start && prep.start - p.now <= 1440;
        title = preparing ? "支度を始める" : home ? "家を出る" : t.from + "を出発";
        note = at(preparing ? prep.start : home ? leave : p.start);
        const leftMinutes = (preparing ? prep.start : home ? leave : p.start) - p.now;
        left = leftMinutes >= 1440 ? "あと" + Math.floor(leftMinutes / 1440) + "日" : "あと" + M.duration(leftMinutes);
        next = l?.name || t.name;
      } else if (p.now >= p.end) {
        title = "到着予定時刻を過ぎました";
        note = t.to;
        next = "実際に乗ったときだけ記録してください";
      } else if (l) {
        const waiting = p.now < l.a;
        title = waiting ? l.name : J.ride(l) ? l.to + "で降りる" : l.name;
        note = waiting ? "発車予定" : J.ride(l) ? l.name : "乗換・徒歩";
        left = "あと" + M.duration((waiting ? l.a : l.b) - p.now);
        next = p.next ? `次は ${at(p.next.a + lag)}　${p.next.from}　${p.next.name}` : "";
        if (!waiting && ["train", "shinkansen", "bus", "air", "ferry"].includes(l.kind) && l.b - p.now > 10)
          work = `降りる準備に10分残すと、あと${M.duration(l.b - p.now - 10)}`;
      } else {
        title = t.to + "に到着予定";
        note = t.name;
        left = "あと" + M.duration(p.end - p.now);
      }
    }
    const alerts = NoriWatch.warnings(t);
    const missed = Travel.links(t).find(
      (c) => t.observed?.[c.index]?.key === c.key && Travel.transfer(t, c, t.observed[c.index]).state !== "ok",
    );
    if (missed || alerts.some((a) => a.status === "運休")) {
      title = "接続を再確認";
      note = missed?.at || "運休情報";
      left = "";
      next = "運行・代替便を確認してください";
      work = "";
    }
    app.innerHTML = `<div class="ds-bar"><div id="nj-trips"></div></div>
      <section class="nj-live" data-trip="${esc(t.id)}">
      <div class="nj-board"><span>${esc(t.date)}　${esc(note)}</span><h2>${esc(title)}</h2>
      <b>${esc(left)}</b><p>${esc(next)}</p><p>${esc(work)}</p></div>
      <p class="nm-note">予定時刻による表示。現在地は自動取得しません。</p>
      <div class="nj-actions">${btn("reroute", "運行・代替便を確認")}${btn("plan", "時間割を試算")}
      ${p && p.now >= p.end ? btn("record", "乗車を記録") : ""}${btn("edit-trip", "便を直す")}</div>
      <div class="nt-weather">${NoriWatch.panel(t)}</div>
      ${preview ? "" : Companion.connect(t, data, p) + NoriCabin.cabin(t) + NoriCabin.seats(t)}
      ${timeline(t, p, lag)}</section>`;
    if (preview) return;
    DSUI.pick(app.querySelector("#nj-trips"), {
      label: "旅程",
      value: t.id,
      items: all.map((x) => ({ value: x.id, name: x.name, note: x.date + " " + x.from + " → " + x.to })),
      onChange: select,
    });
  }
  function plan(t, home) {
    const leave = Travel.prepare(t, home).leave;
    const steps = J.legs(t)
      .map((l) => [l.depart, l.arrive, l.name, l.from, l.to].join(" "))
      .join("\n");
    return `のりものの旅程 ${t.date} ${t.from} → ${t.to}。${leave !== null ? "家を出る " + Travel.time(leave) : "家を出る時刻は未確定"}。${NoriCabin.plan(t)?.blocks.join("、") || "作業枠未設定"}。車内計画と休息を優先。\n${steps}\n既存予定と照合し、荷造り、乗換、食事、長い乗車中にできるタスク、到着後の休みを dayplan で試算して。運転中は作業を入れず、予定・予約は変更しないで。`;
  }
  window.NoriTrips = { actions, live, plan };
})();
