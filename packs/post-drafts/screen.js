/* 発信の下書き帳の画面。下書きを取り込み、点検を見て、OK・投稿済み・見送りを付ける。
 * 保存はパックの保存先（data/pack-store/post-drafts.json）。形は skills/post-drafts/SKILL.md */
"use strict";
(() => {
  const { esc } = DSUI;
  const P = window.PostDrafts;
  const listEl = document.querySelector("#list");
  const tabsEl = document.querySelector("#tabs");
  const ORDER = ["draft", "ok", "posted", "dropped"];
  let snap = null;            // 保存先から読んだそのままの値（expected に渡す）
  let store = P.normalizeStore(null);
  let tab = "draft";
  let mediaFilter = null;
  const copiedPart = {};      // X のつづきを何本目までコピーしたか（id → 0 から数えた番号。画面を開いている間だけ）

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
        if (trimmed) DSUI.toast(`保存先が大きくなったので、古い${trimmed}件の本文を短くしました`, { kind: "warn" });
        paint();
        return result;
      } catch (e) {
        if (attempt) throw e;
        await load();   // 先に書かれていた。読み直してもう一度
      }
    }
  }
  const nowIso = () => new Date().toISOString();
  const find = (s, id) => s.drafts.find((d) => d.id === id);

  // ---------- 描く ----------
  function counts() {
    const c = { draft: 0, ok: 0, posted: 0, dropped: 0 };
    for (const d of store.drafts) c[d.status]++;
    return c;
  }
  function paintTabs() {
    const c = counts();
    DSUI.tabs(tabsEl, {
      value: tab,
      items: ORDER.map((v) => ({ value: v, label: P.STATUS[v], count: c[v] })),
      onChange: (v) => { tab = v; paintList(); },
    });
  }
  function meterHtml(m) {
    if (!m) return "";
    if (m.kind === "x") {
      return `<div class="pd-meter">${m.parts.map((n, i) => {
        const pct = Math.min(100, Math.round((n / m.max) * 100));
        const cls = n > m.max ? "crit" : n > m.max * 0.9 ? "warn" : "good";
        return `<span class="ds-tag${n > m.max ? " warn" : ""}" title="X の重み付きの文字数（目安）">${m.parts.length > 1 ? `${i + 1}本目 ` : ""}${n}／${m.max}</span>
          <span class="ds-track slim" aria-hidden="true"><i class="${cls}" style="width:${pct}%"></i></span>`;
      }).join("")}</div>`;
    }
    if (m.kind === "video") return `<div class="pd-meter"><span class="ds-tag${m.total > m.target ? " warn" : ""}">${P.mmss(m.total)}／目安 ${P.mmss(m.target)}</span><span class="ds-tag">${m.scenes}場面</span></div>`;
    if (m.kind === "zenn") return `<div class="pd-meter"><span class="ds-tag">本文 ${m.chars}字</span></div>`;
    return "";
  }
  // 出す予定日の札。出してよい・確認待ちのときだけ。過ぎた日・今日は目立たせる
  function planTag(d) {
    if (!d.planned || (d.status !== "draft" && d.status !== "ok")) return "";
    const today = DSUI.date.today(), label = DSUI.date.mdw(d.planned);
    if (d.planned < today) return `<span class="ds-tag warn" title="出す予定日を過ぎています">予定 ${esc(label)}（過ぎています）</span>`;
    if (d.planned === today) return `<span class="ds-tag warn">今日出す予定</span>`;
    return `<span class="ds-tag">予定 ${esc(label)}</span>`;
  }
  function card(d) {
    const ck = P.check(d, store);
    const media = P.MEDIA[d.media];
    const when = d.status === "posted" && d.posted ? `出した日 ${DSUI.date.mdw(d.posted.slice(0, 10))}` : `${DSUI.date.mdw(d.created.slice(0, 10))}に作成`;
    const head = `<div class="pd-head">
        <span class="ds-tag accent">${esc(media.label)}</span>
        ${d.product ? `<span class="ds-tag">${esc(d.product)}</span>` : ""}
        ${planTag(d)}
        ${ck.errors ? `<span class="ds-tag warn">直すところ ${ck.errors}</span>` : ck.warns ? `<span class="ds-tag">注意 ${ck.warns}</span>` : ""}
        <span class="ds-spacer"></span><span class="pd-sub">${esc(when)}</span>
      </div>
      <h2 class="pd-title">${esc(d.title || d.body.replace(/\s+/g, " ").slice(0, 40) || "（題なし）")}</h2>`;
    const checks = d.status === "draft" || d.status === "ok"
      ? `${meterHtml(ck.meter)}<ul class="pd-checks">${ck.items.map((x) => `<li class="${x.level}">${esc(x.text)}</li>`).join("")}</ul>` : "";
    const note = d.note ? `<p class="pd-note">${esc(d.note)}</p>` : "";
    const reaction = d.reaction ? `<p class="pd-sub">反応: ${esc(d.reaction)}</p>` : "";
    const acts = [];
    const b = (act, label, cls = "", part = null) => acts.push(`<button type="button" class="ds-btn sm ${cls}" data-act="${act}" data-id="${esc(d.id)}"${part === null ? "" : ` data-part="${part}"`}>${label}</button>`);
    const xThread = d.media === "x" ? P.xParts(d.body) : [];
    if (d.status === "draft") {
      b("ok", "出してよい", ck.errors ? "" : "primary"); b("edit", "直す"); b("ai", "AI に直してもらう"); b("copy", "本文をコピー");
      acts.push('<span class="ds-spacer"></span>'); b("drop", "見送る", "ghost");
    } else if (d.status === "ok") {
      if (xThread.length > 1) {
        // つづきは1本ずつ投稿するので、1本ずつコピーする。次にコピーする1本を目立たせる
        const next = Math.min(xThread.length - 1, (copiedPart[d.id] ?? -1) + 1);
        xThread.forEach((_, i) => b("copypart", `${i + 1}本目をコピー`, i === next ? "primary" : "", i));
      } else b("copy", "本文をコピー", "primary");
      b("posted", "投稿済みにする"); b("plan", d.planned ? "予定日を変える" : "予定日を決める"); b("edit", "直す");
      acts.push('<span class="ds-spacer"></span>'); b("back", "確認待ちに戻す", "ghost");
    } else if (d.status === "posted") {
      if (d.url) b("open", "開く");
      b("posted", "記録を直す"); b("copy", "本文をコピー");
      acts.push('<span class="ds-spacer"></span>'); b("back", "確認待ちに戻す", "ghost");
    } else {
      b("back", "確認待ちに戻す"); b("edit", "直す");
      acts.push('<span class="ds-spacer"></span>'); b("delete", "消す", "ghost");
    }
    const short = d.status === "posted" || d.status === "dropped";
    return `<article class="ds-card pd-card" data-card="${esc(d.id)}">${head}
      <pre class="pd-body${short ? " short" : ""}">${esc(d.body)}</pre>${checks}${note}${reaction}
      <div class="pd-acts">${acts.join("")}</div></article>`;
  }
  function paintList() {
    const all = store.drafts.filter((d) => d.status === tab);
    const kinds = [...new Set(all.map((d) => d.media))];
    if (mediaFilter && !kinds.includes(mediaFilter)) mediaFilter = null;
    let shown = mediaFilter ? all.filter((d) => d.media === mediaFilter) : all;
    if (tab === "ok") shown = P.byPlan(shown);
    // 確認待ちでも、予定日が今日か過ぎたものは先頭に（ほかは今までの順のまま）
    const today = DSUI.date.today();
    if (tab === "draft") shown = P.draftOrder(shown, today);
    // ほかのタブにいるとき、出してよいに予定日が今日か過ぎたものがあれば知らせる
    const dueOk = tab === "ok" ? [] : P.dueDrafts(store, today).filter((d) => d.status === "ok");
    const banner = dueOk.length
      ? `<p class="pd-banner">出す予定日が今日か過ぎている「出してよい」が${dueOk.length}件あります。<button type="button" class="ds-btn sm" data-act="show-ok">出してよいを見る</button></p>` : "";
    if (tab === "posted") shown.sort((a, b) => String(b.posted).localeCompare(String(a.posted)));
    if (!all.length) {
      const empty = {
        draft: { title: "確認待ちの下書きはありません", body: "Claude から届いた「=== 下書き ===」の文を貼り付けるか、チャットで「発信の下書きを作って」と頼みます。", button: { label: "貼り付けて取り込む", data: { act: "paste" } } },
        ok: { title: "出してよい下書きはありません", body: "確認待ちで「出してよい」を押すと、ここに並びます。出したら「投稿済みにする」を押します。" },
        posted: { title: "投稿済みはまだありません", body: "出した日・URL・反応を残すと、次の下書きで同じ話をくり返さずに済みます。" },
        dropped: { title: "見送った下書きはありません", body: "見送るときに理由をメモしておくと、ふりかえりで次の下書きに生かせます。" },
      }[tab];
      listEl.innerHTML = banner + DSUI.empty(empty);
      return;
    }
    const chips = kinds.length > 1 ? '<div id="media"></div>' : "";
    listEl.innerHTML = `${banner}${chips}<div class="pd-list">${shown.map(card).join("")}</div>`;
    if (kinds.length > 1) {
      DSUI.chips(listEl.querySelector("#media"), {
        items: kinds.map((k) => ({ value: k, label: P.MEDIA[k].label, count: all.filter((d) => d.media === k).length })),
        value: mediaFilter,
        onChange: (v) => { mediaFilter = v; paintList(); },
      });
    }
  }
  function paint() { paintTabs(); paintList(); }

  // ---------- 操作 ----------
  const MEDIA_OPTIONS = Object.entries(P.MEDIA).map(([value, m]) => ({ value, label: m.label }));
  const PASTE_HINT = "「=== 下書き ===」の行から始め、「媒体: X」（X・Zenn・縦型動画）・「題:」・「商品:」・「予定:」（出す日。なくてよい）のあとに「本文:」の行、その下に本文。X のつづきは「---」だけの行で分けます。";

  async function paste() {
    let result = null;
    await DSUI.dialog({
      title: "下書きを取り込む", ok: "取り込む", wide: true,
      fields: [{ name: "text", label: "Claude から届いた下書き", type: "textarea", rows: 14, mono: true, required: true,
        placeholder: "=== 下書き ===\n媒体: X\n題: …\n商品: …\n本文:\n…", hint: PASTE_HINT }],
      validate: ({ text }) => {
        const r = P.parseBlocks(text);
        if (!r.drafts.length) return r.problems[0] || "下書きが見つかりません";
        result = r;
        return "";
      },
      onSave: async () => {
        const out = await save((s) => {
          const r = P.addDrafts(s, result.drafts, nowIso());
          s.drafts = r.store.drafts;
          return r;
        });
        tab = "draft"; mediaFilter = null; paint();
        const extra = [out.skipped ? `同じもの${out.skipped}件は足していません` : "", result.problems.length ? `読めない所が${result.problems.length}か所あります` : ""].filter(Boolean).join("。");
        DSUI.toast(`${out.added}件を確認待ちに足しました${extra ? `。${extra}` : ""}`, { kind: result.problems.length ? "warn" : "ok" });
      },
    });
  }
  async function write() {
    await DSUI.dialog({
      title: "下書きを書く", ok: "足す", wide: true,
      fields: [
        { row: [{ name: "media", label: "媒体", type: "select", options: MEDIA_OPTIONS, value: "x" }, { name: "product", label: "商品", placeholder: "商品A など" }] },
        { name: "title", label: "題（自分用）" },
        { name: "body", label: "本文", type: "textarea", rows: 10, required: true },
      ],
      onSave: async (v) => {
        await save((s) => { s.drafts.unshift(P.normalizeDraft({ ...v, status: "draft" }, nowIso())); });
        tab = "draft"; paint();
        DSUI.toast("確認待ちに足しました");
      },
    });
  }
  async function edit(id) {
    const d = find(store, id);
    if (!d) return;
    await DSUI.dialog({
      title: "下書きを直す", ok: "保存", wide: true,
      fields: [
        { row: [{ name: "media", label: "媒体", type: "select", options: MEDIA_OPTIONS, value: d.media }, { name: "product", label: "商品", value: d.product }] },
        { name: "title", label: "題（自分用）", value: d.title },
        { name: "body", label: "本文", type: "textarea", rows: 12, value: d.body, required: true },
        { name: "note", label: "メモ（直してほしいこと・見送る理由）", type: "textarea", rows: 2, value: d.note },
      ],
      onSave: async (v) => {
        await save((s) => { const x = find(s, id); if (x) Object.assign(x, { media: v.media, product: v.product.trim(), title: v.title.trim(), body: v.body, note: v.note, updated: nowIso() }); });
        DSUI.toast("保存しました");
      },
    });
  }
  async function setStatus(id, status, extra = {}) {
    const before = { ...find(store, id) };
    await save((s) => { const x = find(s, id); if (x) Object.assign(x, { status, updated: nowIso() }, extra); });
    DSUI.toast(`「${P.STATUS[status]}」にしました`, { undo: () => save((s) => { const x = find(s, id); if (x) Object.assign(x, { status: before.status, note: before.note }); }) });
  }
  async function markOk(id) {
    const d = find(store, id);
    const ck = P.check(d, store);
    if (ck.errors && !await DSUI.confirm(`直すところが${ck.errors}つ残っています。このまま「出してよい」にしますか？`, { ok: "出してよいにする" })) return;
    await setStatus(id, "ok");
  }
  async function posted(id) {
    const d = find(store, id);
    const today = DSUI.date.today();
    await DSUI.dialog({
      title: d.status === "posted" ? "出した記録を直す" : "投稿済みにする", ok: "記録する",
      fields: [
        { name: "day", label: "出した日", type: "date", value: (d.posted || today).slice(0, 10), required: true },
        { name: "url", label: "URL（あれば）", type: "url", value: d.url, placeholder: "https://…", pattern: "https://.+" },
        { name: "reaction", label: "反応（あとからでよい）", value: d.reaction, placeholder: "いいね 12・表示 800 など", maxlength: 200 },
      ],
      onSave: async (v) => {
        await save((s) => { const x = find(s, id); if (x) Object.assign(x, { status: "posted", posted: v.day, url: v.url.trim(), reaction: v.reaction.trim(), updated: nowIso() }); });
        tab = "posted"; paint();
        DSUI.toast("投稿済みにしました");
      },
    });
  }
  async function plan(id) {
    const d = find(store, id);
    await DSUI.dialog({
      title: "出す予定日", ok: "決める",
      fields: [{ name: "day", label: "出す日（空にすると予定なし）", type: "date", value: d.planned || DSUI.date.today() }],
      onSave: async (v) => {
        const day = P.dayOf(v.day);
        await save((s) => { const x = find(s, id); if (x) Object.assign(x, { planned: day, updated: nowIso() }); });
        DSUI.toast(day ? `${DSUI.date.mdw(day)}に出す予定にしました` : "予定日を外しました");
      },
    });
  }
  async function drop(id) {
    const d = find(store, id);
    const why = await DSUI.ask({ title: "見送る", label: "理由（任意。次の下書きに生かします）", value: d.note, rows: 2 });
    if (why === null) return;
    await setStatus(id, "dropped", { note: why });
  }
  async function askAi(id) {
    const d = find(store, id);
    const ck = P.check(d, store);
    const issues = ck.items.filter((x) => x.level !== "ok").map((x) => `- ${x.text}`).join("\n") || "- 点検で気になる所はありません";
    // A long draft does not fit in the request: say so, so the AI reads the whole text before rewriting it
    const long = d.body.length > 2400;
    const text = `発信の下書き帳の下書き（id: ${d.id}・${P.MEDIA[d.media].label}${d.product ? `・${d.product}` : ""}）を直してください。
直したら、見せてから data/pack-store/post-drafts.json の同じ id の本文だけを書き換えてください。出すのは私がします。

点検で出たこと:
${issues}
${d.note ? `\n私のメモ:\n${d.note}\n` : ""}
${long ? "今の本文（長いので先頭だけです。必ず保存先の同じ id で全文を読んでから直し、続きを消さないでください）" : "今の本文"}:
${long ? d.body.slice(0, 2400) : d.body}`.slice(0, 3800);
    await DSUI.chat(text, { title: `下書きを直す: ${d.title || P.MEDIA[d.media].label}` });
  }
  async function review() {
    const text = P.exportReview(store, { days: 30 });
    await DSUI.copy(text, "ふりかえりをコピーしました。Claude に貼ると次の下書きに生かします");
  }

  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const id = el.dataset.id;
    try {
      switch (el.dataset.act) {
        case "paste": return await paste();
        case "write": return await write();
        case "review": return await review();
        case "edit": return await edit(id);
        case "ok": return await markOk(id);
        case "posted": return await posted(id);
        case "plan": return await plan(id);
        case "show-ok": tab = "ok"; mediaFilter = null; return paint();
        case "drop": return await drop(id);
        case "back": return await setStatus(id, "draft");
        case "ai": return await askAi(id);
        case "copy": {
          const d = find(store, id);
          return await DSUI.copy(d.media === "x" ? P.xParts(d.body).join("\n\n") : d.body, "本文をコピーしました");
        }
        case "copypart": {
          const d = find(store, id);
          const parts = d ? P.xParts(d.body) : [];
          const i = Number(el.dataset.part);
          if (!(i >= 0 && i < parts.length)) return;
          if (await DSUI.copy(parts[i], `${i + 1}本目をコピーしました。${i + 1 < parts.length ? `次は${i + 2}本目です` : "これで最後です"}`) === false) return;
          copiedPart[id] = i;
          return paintList();
        }
        case "open": return await DayShirube.call("ui.openReference", { target: find(store, id).url });
        case "delete": {
          if (!await DSUI.confirm("この下書きを消しますか？", { ok: "消す", danger: true })) return;
          const keep = find(store, id);
          await save((s) => { s.drafts = s.drafts.filter((x) => x.id !== id); });
          return DSUI.toast("消しました", { undo: () => save((s) => { s.drafts.unshift(keep); }) });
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
      const dueOk = P.dueDrafts(store, DSUI.date.today()).some((d) => d.status === "ok");
      if (dueOk || (!store.drafts.some((d) => d.status === "draft") && store.drafts.some((d) => d.status === "ok"))) tab = "ok";
      paint();
    } catch (err) {
      listEl.innerHTML = DSUI.empty({ title: "下書きを読めませんでした", body: String(err.message || err) });
    }
  })();
})();
