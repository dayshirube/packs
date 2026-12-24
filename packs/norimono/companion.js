(() => {
  const M = Norimono,
    T = Travel,
    { esc: e } = DSUI;
  const btn = (action, label, idx = "", primary = false) =>
    `<button type="button" class="ds-btn sm ${primary ? "primary" : ""}" data-nori="${action}" data-i="${idx}">${e(label)}</button>`;
  const number = (name, label, max = 720) => ({ name, label, type: "number", min: 0, max, step: 1 });
  const opt = (name, label, items) => ({
    name,
    label,
    type: "select",
    options: items.map((x) => ({ label: x, value: x })),
  });
  const fold = (title, html, open = false) =>
    `<details class="nt-fold" ${open ? "open" : ""}><summary>${e(title)}</summary>${html}</details>`;
  const ref = (url, label) =>
    M.safeUrl(url) ? `<button class="ds-btn sm" data-ref="${e(M.safeUrl(url))}">${e(label)}</button>` : "";
  const things = (t) =>
    t.prep?.items ||
    ["切符・ICカード", "充電器", t.purpose === "出張" ? "仕事の資料" : t.purpose === "帰省" ? "手土産" : "着替え"].map(
      (name) => ({ name }),
    );
  function departure(t, d) {
    const p = T.prepare(t, d.home);
    const left = Math.ceil((T.epoch(t.date, p.leave) - Date.now()) / 60000);
    const count = left > 0 && left < 1440 ? `　あと${M.duration(left)}` : "";
    const title = p.leave == null ? "家を出る時刻を設定" : `${T.time(p.leave)} 出発${count}`;
    return title;
  }
  function preparation(t, d) {
    const p = T.prepare(t, d.home),
      items = things(t);
    return `<div class="nt-prep"><strong>${departure(t, d)}</strong>
    <small>${p.limit === null ? "駅までの時間または発車時刻を設定してください" : `${T.time(p.start)} 支度開始 ・ ${T.time(p.limit)} 出発期限${p.wish > p.limit ? "（希望より早く出発）" : ""}`}</small>
    ${fold(
      `支度と持ち物　${items.filter((i) => i.done).length}/${items.length}`,
      `<div class="nj-actions">${btn("prepare", "時間と荷物を設定")}${btn("add", "持ち物を追加")}</div>` +
        items
          .map(
            (x, i) =>
              `<button class="nt-check" aria-pressed="${!!x.done}" data-nori="tick" data-i="${i}">${x.done ? "✓" : "○"}　${e(x.name)}</button>`,
          )
          .join("") +
        NoriWatch.reminders(t),
    )}
    </div>`;
  }
  const samples = new Map(),
    drafts = new Map(),
    focusLink = new Map();
  // Different transfers in a trip may be expanded at the same time.
  const slot = (t, c) => JSON.stringify([t.id, t.date, c.index, c.key, c.departAt]);
  const clear = (t, c) => {
    samples.delete(slot(t, c));
    focusLink.set(t.id, c.index);
  };
  function observed(t, c) {
    const obs = t.observed?.[c.index];
    return obs?.key === c.key ? obs : null;
  }
  function scenario(t, d, c) {
    const x = samples.get(slot(t, c));
    return x?.key === c.key && x.index === c.index
      ? x
      : observed(t, c) || { walk: d.walks?.[c.key]?.value ?? null, delay: 0, buffer: 2, stay: 0 };
  }
  function result(t, c, x) {
    const r = T.transfer(t, c, x);
    const disrupted = NoriWatch.warnings(t).some((n) => n.status === "運休");
    const earlier = Travel.links(t).some(
      (l) => l.index < c.index && observed(t, l) && T.transfer(t, l, observed(t, l)).state !== "ok",
    );
    const label = earlier
      ? "前の乗換が未確定です。先に接続を確認してください"
      : disrupted
        ? "運休情報があります。運行を再確認してください"
        : r.state === "unknown"
          ? "乗換に必要な時間を入力"
          : r.state === "ok"
            ? `${T.time(c.departAt)}発まで余裕${r.spare}分 ・ ${T.time(r.arrive)}着予定`
            : r.state === "backup"
              ? `${T.time(c.departAt)}発に${-r.spare}分不足 ・ ${e(r.b.depart)}発を確認`
              : "接続できる便が未確認 ・ 再検索してください";
    const note =
      earlier || disrupted
        ? ""
        : r.state === "backup"
          ? `${T.time(r.arrive)}着の候補（余裕${r.left}分）。${e(r.b.note || "")} ${e(r.b.conditions || "運行・接続を要確認")} ${ref(r.b.source, "根拠")}${!t.preview && T.confirmed(t, c, r) ? btn("switch", "この経路への変更を確認", c.index) : ""}`
          : r.spare === 0
            ? "余裕がありません。直接ホームへ向かってください。"
            : "";
    const text = Travel.message(t, earlier || disrupted ? {} : r),
      old = drafts.get(slot(t, c));
    return `<div class="nt-result ${!earlier && !disrupted && r.state === "ok" && r.spare > 0 ? "" : "warn"}" aria-live="polite"><strong>${label}</strong><div>${note}</div></div>
      ${earlier || disrupted || t.preview ? "" : NoriCabin.stops(t, c, x, r)}
      <div class="nj-actions">${t.preview ? "" : btn("check", "現在駅から再確認", c.index) + btn("actual", "この遅れを実測として記録", c.index)}${btn("reset", "試算を戻す", c.index)}${observed(t, c) ? btn("forget", "実測を取り消す", c.index) : ""}</div>
      <label>家族への連絡文案<textarea rows="2" data-letter data-base="${e(old?.base ?? text)}">${e(old?.text ?? text)}</textarea></label>
      ${old && old.base !== text ? `<p>見込みが変わりました。更新案　${e(text)}</p>${btn("renew", "更新案に置き換える", c.index)}` : ""}
      ${btn("copy", "文案をコピー")}<small>送信はご自身で行ってください。</small>`;
  }
  function connect(t, d, p) {
    const links = T.links(t);
    if (!links.length) return "";
    const choice = focusLink.get(t.id) ?? links.find((c) => c.departAt >= p?.now)?.index ?? 0;
    return `<div class="nt-links"><h3>乗換を試す</h3>${links
      .map((c) => {
        const x = scenario(t, d, c);
        const field = (name, label, max) =>
          `<label>${label}<input type="number" min="0" max="${max}" step="1" data-field="${name}" value="${M.num(x[name]) ?? ""}" placeholder="未設定"></label>`;
        return fold(
          `${T.time(c.arriveAt)} ${c.prior?.to === c.at ? c.at : (c.prior?.to || "") + " → " + c.at} ・ ${c.gap}分`,
          `<div data-link="${c.index}"><small>${e(c.name)}　${observed(t, c) ? `実測の遅れ ${e(observed(t, c).delay)}分` : "試算は保存されません"}</small>
      <div class="nt-grid">${field("walk", "移動（分）", 360)}${field("delay", "遅れ（分）", 720)}${field("buffer", "乗車前（分）", 120)}${field("stay", "寄り道（分）", 360)}</div>
      <div class="nt-output">${result(t, c, x)}</div></div>`,
          choice === c.index,
        );
      })
      .join("")}</div>`;
  }
  function mount(ctx) {
    const { app, get, replace, draw, ask } = ctx;
    const trip = (el) =>
      el.closest("[data-trial]")?.previewTrip ||
      get().trips.find((t) => t.id === el.closest("[data-trip]")?.dataset.trip);
    app.addEventListener("input", (ev) => {
      const el = ev.target,
        box = el.closest("[data-link]");
      if (!box) return;
      const t = trip(el),
        c = T.links(t)[+box.dataset.link];
      if (el.matches("[data-letter]")) {
        drafts.set(slot(t, c), { base: el.dataset.base, text: el.value });
        return;
      }
      if (!el.matches("[data-field]")) return;
      const x = { index: c.index, key: c.key };
      for (const f of box.querySelectorAll("[data-field]")) {
        if (!f.validity.valid || (!f.value && f.dataset.field !== "walk")) {
          box.querySelector(".nt-output").textContent = "分数を範囲内の整数で入力してください";
          return;
        }
        x[f.dataset.field] = f.value === "" ? null : f.valueAsNumber;
      }
      samples.set(slot(t, c), x);
      focusLink.set(t.id, c.index);
      box.querySelector(".nt-output").innerHTML = result(t, c, x);
    });
    const handlers = {
      prepare: ({ t, save }) =>
        DSUI.dialog({
          title: "出発の準備",
          values: { buffer: 10, minutes: 20, ...t.prep, walk: T.prepare(t, get().home).walk, leave: t.leave || "" },
          fields: [
            { name: "leave", label: "希望の出発時刻", hint: "例 15:00", pattern: "([01]?[0-9]|2[0-3]):[0-5][0-9]" },
            number("walk", "駅まで（分）"),
            number("buffer", "駅での余裕（分）"),
            number("minutes", "支度（分）"),
            { name: "heavy", label: "大きな荷物あり", type: "check" },
          ],
          onSave: async (v) => {
            const { leave, ...rest } = v;
            await save({ leave, prep: { ...t.prep, ...rest } });
            return true;
          },
        }),
      tick: ({ t, i, save }) =>
        save({ prep: { ...t.prep, items: things(t).map((x, j) => (i === j ? { ...x, done: !x.done } : x)) } }),
      add: ({ t, save }) =>
        DSUI.dialog({
          title: "持ち物を追加",
          fields: [{ name: "name", label: "持ち物", required: true, maxlength: 50 }],
          onSave: async (v) => {
            await save({ prep: { ...t.prep, items: [...things(t), { name: v.name.trim() }] } });
            return true;
          },
        }),
      actual: async ({ t, c, x, save }) => {
        if (T.epoch(t.date, c.arriveAt + x.delay) > Date.now() || !Number.isFinite(T.epoch(t.date, c.arriveAt)))
          throw Error("到着後に記録できます");
        if (x.walk === null) throw Error("移動時間も入力してください");
        clear(t, c);
        await save({ observed: { ...t.observed, [c.index]: { ...x, key: c.key, at: Date.now() } } });
      },
      forget: async ({ t, c, save }) => {
        const observed = { ...t.observed };
        delete observed[c.index];
        clear(t, c);
        await save({ observed });
      },
      reset: ({ t, c }) => {
        clear(t, c);
        draw();
      },
      renew: ({ t, el, c, x }) => {
        drafts.delete(slot(t, c));
        el.closest(".nt-output").innerHTML = result(t, c, x);
      },
      copy: async ({ el }) => {
        const area = el.closest(".nt-output").querySelector("textarea");
        area.select();
        try {
          await navigator.clipboard.writeText(area.value);
          DSUI.toast("コピーしました");
        } catch {
          DSUI.toast("文案を選択しました。端末のコピー操作を使えます");
        }
      },
      check: ({ t, c, x }) =>
        ask(
          `のりものの旅程 ${t.id}。${t.date} ${c.prior.to}に${T.time(c.arriveAt + x.delay)}到着と仮定し、${c.at}から${t.to}まで、運行日・接続・料金変更まで公式情報で確認。乗換の移動は${x.walk ?? "未確認"}分、乗車前${x.buffer}分。確認済みの代替案をbackupsに追加する案を提示して。予約・旅程の切替はしない。`,
        ),
      switch: ({ t, c, x, save }) => {
        const r = T.transfer(t, c, x);
        if (NoriWatch.warnings(t).some((n) => n.status === "運休") || !T.confirmed(t, c, r))
          throw Error("根拠と乗換を再確認してください");
        return DSUI.dialog({
          title: "代替経路に変更",
          fields: [{ name: "ok", type: "check", label: `${r.b.conditions}。予約は変わらず、実際の切符を確認しました` }],
          onSave: async (v) => {
            if (!v.ok) throw Error("乗車条件を確認してください");
            const legs = t.legs.slice(0, t.legs.indexOf(c.prior) + 1);
            clear(t, c);
            await save({
              original: t.original || { end: M.span(t).end, legs: t.legs, priceYen: t.priceYen, arrive: t.arrive },
              legs: [...legs, ...r.b.legs],
              arrive: r.b.arrive,
              backups: [],
              caution: "",
              line: [],
              priceYen: null,
              observed: {},
              advice: null,
            });
            return true;
          },
        });
      },
      ...NoriCabin.handlers,
      ...NoriWatch.handlers,
      ...NoriHistory.handlers,
    };
    app.addEventListener("click", async (ev) => {
      const el = ev.target.closest("[data-nori]");
      if (!el || el.disabled) return;
      const t = trip(el),
        i = Number(el.dataset.i),
        d = get(),
        c = t && T.links(t)[i],
        x = c && scenario(t, d, c);
      if (t?.preview && !["reset", "copy", "renew"].includes(el.dataset.nori)) return;
      const panels = Array.from(el.closest("[data-trip]")?.querySelectorAll("details") || []).map((item) => item.open);
      const save = async (patch) => {
        await replace("trips", t, patch);
        draw();
        const updated = Array.from(app.querySelectorAll("[data-trip]")).find((a) => a.dataset.trip === t.id);
        if (!patch.legs)
          updated?.querySelectorAll("details").forEach((item, j) => {
            if (panels[j]) item.open = true;
          });
      };
      el.disabled = true;
      try {
        await handlers[el.dataset.nori]({ ...ctx, t, i, c, x, el, d, save });
      } catch (err) {
        DSUI.toast(err.message, { kind: "err" });
      } finally {
        el.disabled = false;
      }
    });
  }
  window.Companion = { mount, departure, preparation, connect, btn, fold, number, opt, ref };
})();
