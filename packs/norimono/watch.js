(() => {
  const M = Norimono,
    T = Travel,
    { esc: e } = DSUI;
  const active = (n, now) => M.safeUrl(n.source) && Date.parse(n.checked) <= now && Date.parse(n.until) > now;
  const notices = (t) => M.list(t.advice?.notices).filter((n) => n.date === t.date);
  function warnings(t, now = Date.now()) {
    return notices(t).filter((n) => active(n, now) && ["運休", "遅延", "雨", "荒天"].includes(n.status));
  }
  function panel(t) {
    const { fold, ref, btn } = Companion,
      now = Date.now(),
      alerts = warnings(t, now),
      all = notices(t);
    const lead = alerts.find((n) => n.status === "運休") || alerts[0];
    const rows = all
      .map(
        (n) => `<p><b>${e(n.scope)}　${active(n, now) ? e(n.status) : "期限切れ・未確認"}</b>
      ${active(n, now) ? e(n.text) : ""}<small>${e(n.checked)} 確認 ・ ${e(n.until)} まで</small>${ref(n.source, "発表元")}</p>`,
      )
      .join("");
    return (
      (lead
        ? `<div class="nt-result warn"><strong>${e(lead.scope)} ・ ${e(lead.status)}</strong>
      ${["雨", "荒天"].includes(lead.status) ? "移動時間を長めに試算してください。" : "運行と後続の乗換を再確認してください。"}${btn("inspect", "最新情報を確認")}</div>`
        : "") +
      fold(
        "天気と運行情報" + (!all.some((n) => active(n, now)) ? " ・ 未確認" : " ・ 保存情報"),
        rows + `<small>公式情報をチャットで照会。常時監視は行いません。</small>${btn("inspect", "天気・運行を調べる")}`,
      )
    );
  }
  function reminders(t) {
    return `<p>スマホ通知　${e(t.alerts?.label || "オフ")}</p>
      <small>支度・出発・運行確認を24時間以内に予約。PCの配信とスマホの通知設定が必要です。</small>
      ${Companion.btn("alarm", t.alerts ? "通知を取り消す" : "通知を予約")}`;
  }
  const names = ["天気・運行の確認", "支度を始める", "出発の時間"];
  function events(t, home) {
    const p = T.prepare(t, home);
    return [p.start === null ? null : p.start - 30, p.start, p.leave].map((n) => T.epoch(t.date, n));
  }
  const pending = new Set();
  async function sync(t, home, save, now = Date.now()) {
    if (pending.has(t.id)) return;
    pending.add(t.id);
    try {
      const enabled = t.alerts.enabled,
        times = events(t, home),
        sent = [...(t.alerts.sent || [])];
      let failed = false,
        waiting = 0,
        count = 0;
      for (let i = 0; i < times.length; i++) {
        const target = times[i],
          later = enabled && target > now + 86400000;
        const at = enabled && target > now && !later ? target : null;
        if (later) waiting++;
        if (at) count++;
        if (at === (sent[i] ?? null)) continue;
        try {
          const ok = await DayShirube.call("notify.at", {
            tag: t.alerts.id + "-" + i,
            at,
            title: "のりもの",
            body: names[i],
          });
          if (ok === false) throw Error();
          sent[i] = at;
        } catch {
          failed = true;
        }
      }
      const label = failed
        ? "一部失敗・要再確認"
        : waiting
          ? `${count}件予約・${waiting}件は24時間以内に再度開く`
          : count
            ? count + "件予約済み"
            : "予約対象なし";
      const alerts = enabled || failed ? { ...t.alerts, sent, label } : null;
      if (JSON.stringify(alerts) !== JSON.stringify(t.alerts)) await save({ alerts });
    } finally {
      pending.delete(t.id);
    }
  }
  async function cancel(t) {
    if (!t.alerts) return;
    for (let i = 0; i < 3; i++) {
      const ok = await DayShirube.call("notify.at", { tag: t.alerts.id + "-" + i, at: null, title: "", body: "" });
      if (ok === false) throw Error("通知を取り消せませんでした");
    }
  }
  const handlers = {
    inspect: ({ t, ask }) =>
      ask(
        `のりもの旅程 ${t.id}（${t.date}）の出発地・乗換・到着の天気と各便の運行を公式発表から確認し、advice.noticesを更新して。情報のない区間は未確認。運休・遅延があれば代替案も提示。旅程や予約の変更は不要。`,
      ),
    alarm: async ({ t, d, save }) => {
      if (t.alerts) {
        await cancel(t);
        await save({ alerts: null });
        return;
      }
      if (!events(t, d.home).some((v) => v > Date.now())) throw Error("今後の出発時刻を設定してください");
      const alerts = {
        enabled: true,
        id: "nori-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
      };
      await save({ alerts });
      // The refresh pass schedules only after the preference has been saved.
    },
  };
  window.NoriWatch = { panel, reminders, events, warnings, handlers, sync, cancel };
})();
