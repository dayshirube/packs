(() => {
  const M = Norimono,
    T = Travel,
    { esc: e } = DSUI;
  const prefs = ["景色", "電源", "荷物", "降車口"];
  const valid = (x) => M.safeUrl(x.source) && Date.parse(x.checked) <= Date.now() && Date.parse(x.until) > Date.now();
  function seats(t) {
    const { btn, fold, ref } = Companion,
      pref = t.seatPriority || "電源";
    const found = M.list(t.advice?.seats).filter(
      (s) =>
        valid(s) && s.date === t.date && s.train === t.name && s.formation && s.direction && s.features?.includes(pref),
    );
    return fold(
      "座席を選ぶ ・ " + pref,
      `<div class="nj-actions">${prefs.map((v, i) => btn("priority", v, i, v === pref)).join("")}</div>
      ${
        found
          .slice(0, 3)
          .map(
            (s) =>
              `<p><b>${e(s.seat)}</b>　${e(s.reason)}<br>${e(s.formation)} ・ ${e(s.direction)} ${ref(s.source, "座席表")}</p>`,
          )
          .join("") || "編成・進行方向・設備を確認して候補を表示します。"
      }
      <small>空席・予約は別途ご確認ください。</small>${btn("seatAsk", "座席表を調べる")}${ref(t.url, "予約ページ")}`,
    );
  }
  function stops(t, c, x, r) {
    const { btn, ref } = Companion;
    if (r.state !== "ok" || r.spare <= 0) return "";
    const places = M.list(t.advice?.stops)
      .filter(
        (s) =>
          valid(s) &&
          s.index === c.index &&
          s.at === c.at &&
          s.zone &&
          [s.path, s.queue, s.buy].every((n) => M.num(n) !== null) &&
          s.path >= x.walk &&
          Date.parse(s.open) <= T.epoch(t.date, c.arriveAt + x.delay) &&
          Date.parse(s.close) >= T.epoch(t.date, c.departAt - x.buffer),
      )
      .map((s) => ({ ...s, left: r.spare + x.walk - s.path - s.queue - s.buy }))
      .filter((s) => s.left > 0)
      .sort((a, b) => b.left - a.left);
    return `<div class="nt-place">${places
      .slice(0, 2)
      .map(
        (s) =>
          `<p>${e(s.name)} ・ ${e(s.zone)}<br>立ち寄って残り${s.left}分（移動${s.path}分・待ち${s.queue}分・購入${s.buy}分） ${ref(s.source, "確認元")}<small>${e(s.checked)} 時点</small></p>`,
      )
      .join("")}${btn("stopAsk", "駅弁・売店・カフェを調べる", c.index)}</div>`;
  }
  function plan(t) {
    const cfg = t.cabin || {},
      meal = M.num(cfg.meal) ?? 30,
      rest = cfg.rest === true;
    const rides = Journey.legs(t).filter(
      (l) => ["train", "shinkansen", "bus", "air", "ferry"].includes(l.kind) && M.total(l) >= 30,
    );
    const l = rides.sort((a, b) => M.total(b) - M.total(a))[0];
    if (!l) return null;
    const start = M.clock(l.depart) + (M.clock(l.depart) < M.clock(t.depart) ? 1440 : 0);
    const end = start + M.total(l),
      begin = start + (M.num(cfg.late) ?? 0);
    if (end - begin < 23 + meal) return { name: l.name, blocks: [], work: 0, longest: 0 };
    const free = end - begin - 23 - meal,
      first = Math.min(free, 60),
      blocks = [];
    let cursor = begin;
    function add(n, label) {
      if (n > 0) blocks.push(T.time(cursor) + "〜" + T.time(cursor + n) + "　" + label);
      cursor += n;
    }
    add(13, "着席・荷物整理");
    add(first, rest ? "休息" : "集中作業");
    add(meal, "食事");
    add(free - first, rest ? "休息" : "軽い作業");
    add(10, "降車準備");
    return { name: l.name, blocks, work: rest ? 0 : free, longest: rest ? 0 : Math.max(first, free - first) };
  }
  function cabin(t) {
    const p = plan(t),
      { btn, fold } = Companion;
    if (!p) return "";
    return fold(
      `車内の過ごし方 ・ ${p.work ? "作業 " + p.work + "分" : "休息優先"}`,
      `<b>${e(p.name)}</b>
      <div>${p.blocks.map(e).join("<br>") || "食事・降車準備を優先。作業枠はありません。"}</div>
      <small>連続で使える時間は最大${p.longest}分</small>
      <div class="nj-actions">${btn("cabin", "休息・食事を調整")}${p.work ? btn("tasks", "タスクを選ぶ") : ""}${btn("schedule", "時間割を試算")}</div>`,
    );
  }
  const schedule = (t, ask, note = "") =>
    ask(
      `${t.date} ${t.name} の車内計画を既存の予定と照合してdayplanで試算して。${plan(t).blocks.join("、")}。${note} 予定・タスクは変更しないで。`,
    );
  const handlers = {
    priority: ({ save, i }) => save({ seatPriority: prefs[i] }),
    seatAsk: ({ t, ask }) =>
      ask(
        `のりもの旅程 ${t.id} の${t.name}で${t.seatPriority || "電源"}を優先した座席を公式の編成・座席図で調べ、advice.seatsを更新して。予約は不要。`,
      ),
    stopAsk: ({ t, c, x, ask }) =>
      ask(
        `のりもの旅程 ${t.id} の乗換 ${c.index}（${c.at}）で駅弁・売店・カフェを調べ、advice.stopsに記録して。移動は通常${x.walk}分。経由の全移動時間、改札とホーム、営業時間と行列の不確実さを示して。`,
      ),
    cabin: ({ t, save }) =>
      DSUI.dialog({
        title: "車内の過ごし方",
        values: { meal: 30, late: 0, ...t.cabin },
        fields: [
          { name: "rest", label: "休息を優先する", type: "check" },
          Companion.number("meal", "食事（分）"),
          Companion.number("late", "作業開始までの追加ロス（分）"),
          { name: "offline", label: "通信なし", type: "check" },
          { name: "pc", label: "パソコンあり", type: "check" },
        ],
        onSave: async (v) => {
          await save({ cabin: v });
          return true;
        },
      }),
    schedule: ({ t, ask }) => schedule(t, ask),
    tasks: async ({ t, ask }) => {
      const projects = await DayShirube.call("projects.list");
      if (!projects?.length) throw Error("参照できる大枠がありません");
      let id;
      if (
        !(await DSUI.dialog({
          title: "この大枠のタスクだけを表示",
          values: { project: projects[0].id },
          fields: [
            {
              name: "project",
              label: "大枠",
              type: "select",
              options: projects.map((p) => ({ label: p.name, value: p.id })),
            },
          ],
          onSave: (v) => {
            id = v.project;
            return true;
          },
        }))
      )
        return;
      const tasks = (await DayShirube.call("tasks.list", { projectIds: [id] })).filter((a) =>
        ["todo", "doing", "open"].includes(a.status),
      );
      if (!tasks.length) throw Error("着手できるタスクがありません");
      const max = plan(t).longest;
      await DSUI.dialog({
        title: "連続" + max + "分までの作業",
        values: { task: tasks[0].id },
        ok: "試算を依頼",
        fields: [
          { name: "task", type: "select", label: "作業", options: tasks.map((a) => ({ value: a.id, label: a.title })) },
          { ...Companion.number("minutes", "所要時間（分）", max), required: true, min: 1 },
          {
            name: "ok",
            type: "check",
            label: `${t.cabin?.offline ? "通信なし" : "通信あり"}・PC${t.cabin?.pc ? "あり" : "なし"}で可能。周囲に機密が見えない`,
          },
        ],
        onSave: async (v) => {
          if (!v.ok || v.minutes > max) throw Error("時間と作業環境を確認してください");
          await schedule(t, ask, `${v.task} を${v.minutes}分。入らなければ見送り。`);
          return true;
        },
      });
    },
  };
  window.NoriCabin = { plan, cabin, seats, stops, handlers };
})();
