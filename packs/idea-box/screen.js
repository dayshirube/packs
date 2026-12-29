/* 提案箱の画面。AI のレビューや会話から出た提案を取り込み、進める・保留・見送りを決め、決めたことを AI に渡す。
 * 保存はパックの保存先（data/pack-store/idea-box.json）。形は skills/idea-box/SKILL.md */
"use strict";
(() => {
  const { esc } = DSUI;
  const P = window.IdeaBox;
  const listEl = document.querySelector("#list");
  const tabsEl = document.querySelector("#tabs");
  const ORDER = ["new", "go", "hold", "drop", "done"];
  let snap = null;            // 保存先から読んだそのままの値（expected に渡す）
  let store = P.normalizeStore(null);
  let tab = "new";
  let targetFilter = null;

  // ---------- 保存 ----------
  async function load() {
    snap = await DayShirube.call("store.get");
    store = P.normalizeStore(snap);
  }
  /** 変更を保存する。別の画面や AI が先に書いていたら、読み直して同じ変更をかけ直す */
  async function save(change) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const next = P.normalizeStore(JSON.parse(JSON.stringify(store)));
      const result = change(next);
      const { store: fit, trimmed } = P.compact(next);
      try {
        snap = await DayShirube.call("store.set", { value: fit, expected: snap });
        store = P.normalizeStore(snap);
        if (trimmed) DSUI.toast(`保存先が大きくなったので、古い${trimmed}件の詳しい中身を外しました`, { kind: "warn" });
        paint();
        return result;
      } catch (e) {
        if (attempt) throw e;
        await load();   // 先に書かれていた。読み直してもう一度
      }
    }
  }
  const nowIso = () => new Date().toISOString();
  const today = () => DSUI.date.today();
  const find = (s, id) => s.ideas.find((d) => d.id === id);

  // ---------- 描く ----------
  function paintTabs() {
    const c = { new: 0, go: 0, hold: 0, drop: 0, done: 0 };
    for (const d of store.ideas) c[d.status]++;
    DSUI.tabs(tabsEl, {
      value: tab,
      items: ORDER.map((v) => ({ value: v, label: P.STATUS[v], count: c[v] })),
      onChange: (v) => { tab = v; targetFilter = null; paintList(); },
    });
  }
  function card(d) {
    const due = d.status === "hold" && d.holdUntil && d.holdUntil <= today();
    const when = d.status === "hold" && d.holdUntil ? `見直す日 ${DSUI.date.mdw(d.holdUntil)}`
      : d.decided ? `${DSUI.date.mdw(d.decided)}に${d.status === "done" ? "済んだ" : "決めた"}` : `${DSUI.date.mdw(d.created.slice(0, 10))}に届いた`;
    const tags = [
      d.target && `<span class="ds-tag accent">${esc(d.target)}</span>`,
      `<span class="ds-tag">${esc(P.KIND[d.kind])}</span>`,
      d.status === "new" && d.urgency !== "mid" && `<span class="ds-tag${d.urgency === "high" ? " warn" : ""}">${esc(P.URGENCY[d.urgency])}</span>`,
      d.effort && `<span class="ds-tag">手間 ${esc(d.effort)}</span>`,
      due && '<span class="ds-tag warn">見直す日が来ました</span>',
      d.handed && `<span class="ds-tag">${esc(DSUI.date.mdw(d.handed))}に AI へ渡した</span>`,
    ].filter(Boolean).join("");
    const acts = [];
    const b = (act, label, cls = "") => acts.push(`<button type="button" class="ds-btn sm ${cls}" data-act="${act}" data-id="${esc(d.id)}">${label}</button>`);
    if (d.status === "new") {
      b("go", "進める", "primary"); b("hold", "保留"); b("ai", "AI に聞く"); b("edit", "直す");
      acts.push('<span class="ds-spacer"></span>'); b("drop", "見送る", "ghost");
    } else if (d.status === "go") {
      b("ai", "AI に段取りを頼む", "primary"); b("done", "済みにする"); b("edit", "直す");
      acts.push('<span class="ds-spacer"></span>'); b("back", "未決に戻す", "ghost");
    } else if (d.status === "done") {
      b("reopen", "進めるに戻す"); b("edit", "直す");
      acts.push('<span class="ds-spacer"></span>'); b("delete", "消す", "ghost");
    } else if (d.status === "hold") {
      b("back", "未決に戻す", due ? "primary" : ""); b("hold", "見直す日を変える"); b("edit", "直す");
      acts.push('<span class="ds-spacer"></span>'); b("drop", "見送る", "ghost");
    } else {
      b("back", "未決に戻す"); b("edit", "直す");
      acts.push('<span class="ds-spacer"></span>'); b("delete", "消す", "ghost");
    }
    const body = d.body ? `<details class="ib-more"${d.status === "new" ? " open" : ""}><summary>詳しく</summary><pre class="ib-body">${esc(d.body)}</pre></details>` : "";
    return `<article class="ds-card ib-card" data-card="${esc(d.id)}">
      <div class="ib-head">${tags}<span class="ds-spacer"></span><span class="ib-sub">${esc(when)}</span></div>
      <h2 class="ib-title">${esc(d.title)}</h2>
      ${d.why ? `<p class="ib-why">${esc(d.why)}</p>` : ""}${body}
      ${d.note ? `<p class="ib-note">${esc(d.note)}</p>` : ""}
      ${d.source ? `<p class="ib-sub">出どころ: ${esc(d.source)}</p>` : ""}
      <div class="ib-acts">${acts.join("")}</div></article>`;
  }
  function paintList() {
    const all = P.sorted(store.ideas, tab);
    const targets = [...new Set(all.map((d) => d.target).filter(Boolean))];
    if (targetFilter && !targets.includes(targetFilter)) targetFilter = null;
    const shown = targetFilter ? all.filter((d) => d.target === targetFilter) : all;
    const dueN = P.dueHolds(store, today()).length;
    const banner = tab === "new" && dueN
      ? `<p class="ib-banner">見直す日が来た保留が${dueN}件あります。<button type="button" class="ds-btn sm" data-act="show-hold">保留を見る</button></p>` : "";
    if (!all.length) {
      const empty = {
        new: { title: "未決の提案はありません", body: "朝のレビューなどで Claude から届いた「=== 提案 ===」の文を貼り付けるか、チャットで「今朝の提案を提案箱に入れて」と頼みます。", button: { label: "貼り付けて取り込む", data: { act: "paste" } } },
        go: { title: "進める提案はありません", body: "未決で「進める」を押すと、ここに並びます。「決めたことをコピー」で AI に渡せます。" },
        hold: { title: "保留の提案はありません", body: "今は決めないものを、見直す日を付けて置いておけます。日が来ると未決のタブで知らせます。" },
        drop: { title: "見送った提案はありません", body: "見送る理由を残すと、AI が同じ提案をくり返さずに済みます。" },
        done: { title: "済みの提案はありません", body: "進めた提案が終わったら「済みにする」を押すと、ここに移ります。進めるのタブには、まだ途中のものだけが残ります。" },
      }[tab];
      listEl.innerHTML = banner + DSUI.empty(empty);
      return;
    }
    const chips = targets.length > 1 ? '<div id="targets"></div>' : "";
    listEl.innerHTML = `${banner}${chips}<div class="ib-list">${shown.map(card).join("")}</div>`;
    if (targets.length > 1) {
      DSUI.chips(listEl.querySelector("#targets"), {
        items: targets.map((t) => ({ value: t, label: t, count: all.filter((d) => d.target === t).length })),
        value: targetFilter,
        onChange: (v) => { targetFilter = v; paintList(); },
      });
    }
  }
  function paint() { paintTabs(); paintList(); }

  // ---------- 操作 ----------
  const KIND_OPTIONS = Object.entries(P.KIND).map(([value, label]) => ({ value, label }));
  const URGENCY_OPTIONS = Object.entries(P.URGENCY).map(([value, label]) => ({ value, label }));
  const PASTE_HINT = "「=== 提案 ===」の行から始め、「題:」「対象:」「種類:」（直す・良くする・売り方）「急ぎ:」（急ぎ・ふつう・いつか）「理由:」「手間:」のあとに「中身:」の行、その下に詳しい中身。";

  async function paste() {
    let result = null;
    await DSUI.dialog({
      title: "提案を取り込む", ok: "取り込む", wide: true,
      fields: [{ name: "text", label: "Claude から届いた提案", type: "textarea", rows: 14, mono: true, required: true,
        placeholder: "=== 提案 ===\n題: …\n対象: …\n種類: 直す\n急ぎ: ふつう\n理由: …\n中身:\n…\n=== おわり ===", hint: PASTE_HINT }],
      validate: ({ text }) => {
        const r = P.parseBlocks(text);
        if (!r.ideas.length) return r.problems[0] || "提案が見つかりません";
        result = r;
        return "";
      },
      onSave: async () => {
        const out = await save((s) => {
          const r = P.addIdeas(s, result.ideas, nowIso());
          s.ideas = r.store.ideas;
          return r;
        });
        tab = "new"; targetFilter = null; paint();
        const extra = [out.skipped ? `同じもの${out.skipped}件は足していません` : "", result.problems.length ? `読めない所が${result.problems.length}か所あります` : ""].filter(Boolean).join("。");
        DSUI.toast(`${out.added}件を未決に足しました${extra ? `。${extra}` : ""}`, { kind: result.problems.length ? "warn" : "ok" });
      },
    });
  }
  function ideaFields(d = {}) {
    return [
      { name: "title", label: "題", value: d.title, required: true, maxlength: 120 },
      { row: [{ name: "target", label: "対象", value: d.target, placeholder: "商品A・社内サイト など", suggest: [...new Set(store.ideas.map((x) => x.target).filter(Boolean))] },
        { name: "kind", label: "種類", type: "select", options: KIND_OPTIONS, value: d.kind || "improve" },
        { name: "urgency", label: "急ぎ", type: "select", options: URGENCY_OPTIONS, value: d.urgency || "mid" }] },
      { name: "why", label: "理由", type: "textarea", rows: 2, value: d.why },
      { name: "effort", label: "手間（目安）", value: d.effort, placeholder: "30分・半日 など", maxlength: 60 },
      { name: "body", label: "詳しく", type: "textarea", rows: 6, value: d.body },
      { name: "note", label: "メモ（決めた理由・条件）", type: "textarea", rows: 2, value: d.note },
    ];
  }
  const pick = (v) => ({ title: v.title.trim(), target: v.target.trim(), kind: v.kind, urgency: v.urgency, why: v.why.trim(), effort: v.effort.trim(), body: v.body, note: v.note });
  async function write() {
    await DSUI.dialog({
      title: "提案を書く", ok: "足す", wide: true, fields: ideaFields(),
      onSave: async (v) => {
        await save((s) => { s.ideas.unshift(P.normalizeIdea({ ...pick(v), status: "new", source: "自分で書いた" }, nowIso())); });
        tab = "new"; paint();
        DSUI.toast("未決に足しました");
      },
    });
  }
  async function edit(id) {
    const d = find(store, id);
    if (!d) return;
    await DSUI.dialog({
      title: "提案を直す", ok: "保存", wide: true, fields: ideaFields(d),
      onSave: async (v) => {
        await save((s) => { const x = find(s, id); if (x) Object.assign(x, pick(v), { updated: nowIso() }); });
        DSUI.toast("保存しました");
      },
    });
  }
  async function setStatus(id, status, extra = {}) {
    const before = { ...find(store, id) };
    await save((s) => {
      const x = find(s, id);
      if (x) Object.assign(x, { status, updated: nowIso(), decided: status === "new" ? "" : today() }, status === "hold" ? {} : { holdUntil: "" }, extra);
    });
    DSUI.toast(`「${P.STATUS[status]}」にしました`, { undo: () => save((s) => { const x = find(s, id); if (x) Object.assign(x, { status: before.status, decided: before.decided, holdUntil: before.holdUntil, note: before.note, handed: before.handed }); }) });
  }
  async function hold(id) {
    const d = find(store, id);
    await DSUI.dialog({
      title: d.status === "hold" ? "見直す日を変える" : "保留にする", ok: "保留にする",
      fields: [
        { name: "day", label: "見直す日（任意）", type: "date", value: d.holdUntil || DSUI.date.addDays(today(), 14), min: today() },
        { name: "note", label: "メモ（何を待つか）", type: "textarea", rows: 2, value: d.note },
      ],
      onSave: async (v) => { await setStatus(id, "hold", { holdUntil: v.day || "", note: v.note }); },
    });
  }
  async function drop(id) {
    const d = find(store, id);
    const why = await DSUI.ask({ title: "見送る", label: "理由（任意。AI が同じ提案をくり返さないように渡します）", value: d.note, rows: 2 });
    if (why === null) return;
    await setStatus(id, "drop", { note: why });
  }
  async function finish(id) {
    const d = find(store, id);
    const how = await DSUI.ask({ title: "済みにする", label: "どう終わったか（任意。PR の番号・結果など）", value: d.note, rows: 2 });
    if (how === null) return;
    await setStatus(id, "done", { note: how });
  }
  async function askAi(id) {
    const d = find(store, id);
    const head = d.status === "go"
      ? "提案箱で「進める」と決めた提案です。段取り（変えるところ・確かめ方・影響）を見せてください。私の OK のあとで作業し、マージ・公開・送信は私がします。"
      : "提案箱の提案です。進めるか決めたいので、良い点・心配な点・手間の見積もりを短く教えてください。まだ作業はしないでください。";
    const text = `${head}

題: ${d.title}（id: ${d.id}）
${[d.target && `対象: ${d.target}`, `種類: ${P.KIND[d.kind]}`, d.effort && `手間: ${d.effort}`, d.why && `理由: ${d.why}`, d.note && `私のメモ: ${d.note}`].filter(Boolean).join("\n")}
${d.body ? `\n詳しく${d.body.length > 2400 ? "（長いので先頭だけです。全文は data/pack-store/idea-box.json の同じ id で読んでください）" : ""}:\n${d.body.slice(0, 2400)}` : ""}`.slice(0, 3800);
    await DSUI.chat(text, { title: `提案: ${d.title}`.slice(0, 60) });
  }
  async function hand() {
    // 対象で絞っているときは、その対象の分だけ（よそのリポジトリの段取りまで頼まないように）
    const { text, goIds, left } = P.exportDecisions(store, { today: today(), target: targetFilter });
    const whose = targetFilter ? `${targetFilter} の` : "";
    const msg = goIds.length ? `${whose}決めたことをコピーしました。Claude に貼ると、進める${goIds.length}件の段取りから始めます` : `${whose}決めたことをコピーしました`;
    if (!await DSUI.copy(text, left ? `${msg}。長くて入らなかった${left}件は、次のコピーで渡します` : msg)) return;
    if (!goIds.length) return;
    const day = today();
    await save((s) => { for (const id of goIds) { const x = find(s, id); if (x) Object.assign(x, { handed: day }); } });
  }

  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const id = el.dataset.id;
    try {
      switch (el.dataset.act) {
        case "paste": return await paste();
        case "write": return await write();
        case "hand": return await hand();
        case "show-hold": tab = "hold"; return paint();
        case "edit": return await edit(id);
        case "go": return await setStatus(id, "go");
        case "hold": return await hold(id);
        case "drop": return await drop(id);
        case "back": return await setStatus(id, "new", { handed: "" });
        case "done": return await finish(id);
        case "reopen": return await setStatus(id, "go");
        case "ai": return await askAi(id);
        case "delete": {
          if (!await DSUI.confirm("この提案を消しますか？", { ok: "消す", danger: true })) return;
          const keep = find(store, id);
          await save((s) => { s.ideas = s.ideas.filter((x) => x.id !== id); });
          return DSUI.toast("消しました", { undo: () => save((s) => { s.ideas.unshift(keep); }) });
        }
      }
    } catch (err) {
      DSUI.toast(`できませんでした: ${err.message || err}`, { kind: "err" });
    }
  });

  (async () => {
    await DSUI.theme();
    listEl.innerHTML = DSUI.loading("cards");
    try {
      await load();
      if (!store.ideas.some((d) => d.status === "new") && P.dueHolds(store, today()).length) tab = "hold";
      paint();
    } catch (err) {
      listEl.innerHTML = DSUI.empty({ title: "提案を読めませんでした", body: String(err.message || err) });
    }
  })();
})();
