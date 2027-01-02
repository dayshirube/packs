// GitHub pulse: trending new repositories, watched repositories, and weekly AI digests.
(() => {
  const { esc } = DSUI;
  const API = "https://api.github.com";
  const TTL = 3 * 3600 * 1000;   // refetch from GitHub when the cache is older than 3 hours
  const PARTIAL_TTL = 10 * 60 * 1000;   // a watch list with parts GitHub did not give (often the search limit): try again sooner
  const app = document.getElementById("app");
  const atEl = document.getElementById("at");

  const DEFAULTS = {
    v: 1,
    focus: "",
    fields: [
      { id: "all", label: "総合", topics: [] },
      { id: "agents", label: "AI エージェント", topics: ["ai-agents", "ai-agent", "agents", "agentic-ai"] },
      { id: "mcp", label: "MCP", topics: ["mcp", "model-context-protocol", "mcp-server"] },
      { id: "local-first", label: "ローカル優先", topics: ["local-first", "self-hosted", "offline-first"] },
      { id: "productivity", label: "業務ツール", topics: ["productivity", "note-taking", "knowledge-management", "pkm"] },
      { id: "mobile", label: "スマホ", topics: ["capacitor", "pwa", "mobile-app"] },
    ],
    watch: ["anthropics/claude-code", "openai/codex", "ionic-team/capacitor", "microsoft/playwright"],
    marks: {},
  };

  let raw = null;          // the value as read (used as `expected`)
  let cfg = null;          // normalized settings
  let tab = (location.hash.slice(1) || "trend");
  let span = "7";
  let field = "all";
  let digests = {};        // key -> index
  let digestKey = null;

  const normalize = (v) => {
    const o = v && typeof v === "object" ? v : {};
    return {
      v: 1,
      focus: typeof o.focus === "string" ? o.focus : DEFAULTS.focus,
      fields: Array.isArray(o.fields) && o.fields.length ? o.fields : DEFAULTS.fields,
      watch: Array.isArray(o.watch) ? o.watch : DEFAULTS.watch,
      marks: o.marks && typeof o.marks === "object" ? o.marks : {},
    };
  };

  // ---- dates ----
  const iso = (d) => DSUI.date.iso(d);
  const daysAgo = (n) => iso(new Date(Date.now() - n * 864e5));
  const isoWeek = (d = new Date()) => {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y = t.getUTCFullYear();
    const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
    return `${y}-w${String(w).padStart(2, "0")}`;
  };
  const weekStart = (d = new Date()) => { const day = d.getDay() || 7; return DSUI.date.addDays(iso(d), 1 - day); };
  const ago = (ms) => {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return "たった今";
    if (m < 60) return `${m}分前`;
    if (m < 60 * 24) return `${Math.round(m / 60)}時間前`;
    return `${Math.round(m / 1440)}日前`;
  };
  const num = (n) => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + "k" : String(n);

  // ---- storage ----
  async function loadCfg() {
    raw = await DayShirube.call("store.get");
    cfg = normalize(raw);
  }
  async function saveCfg(mutate) {
    for (let i = 0; i < 2; i++) {
      const next = normalize(JSON.parse(JSON.stringify(cfg)));
      mutate(next);
      try {
        await DayShirube.call("store.set", { value: next, expected: raw });
        raw = next; cfg = next; return true;
      } catch (e) {
        if (i === 0) { await loadCfg(); continue; }   // someone (the AI) wrote first: reload and apply again
        DSUI.toast("保存できませんでした: " + e.message, { kind: "err" });
        return false;
      }
    }
  }
  const cacheGet = async (key) => { try { return await DayShirube.call("store.get", { group: "cache", key }); } catch { return null; } };
  const cacheSet = (key, value) => DayShirube.call("store.set", { group: "cache", key, value }).catch(() => {});

  // ---- GitHub ----
  // With a token in DayShirube's secrets vault, DayShirube itself sends the request with it (the pack never sees the
  // token) and the limit goes from 60 to 5000 an hour. token: null = this DayShirube cannot; {set, kind} otherwise.
  let token = null;
  let rate = null;          // the last limit DayShirube reported for a request with the token
  async function viaHost(path) {
    const a = await DayShirube.call("github.get", { path });
    if (a.rate?.limit && a.rate.resource !== "search") rate = { ...a.rate, at: Date.now() };   // the hourly limit, not the search one
    return { status: a.status, ok: a.status >= 200 && a.status < 300, headers: { get: (k) => k === "x-ratelimit-reset" ? a.rate?.reset : null }, json: async () => a.body };
  }
  async function gh(path) {
    const r = token?.set ? await viaHost(path) : await fetch(API + path, { headers: { Accept: "application/vnd.github+json" } });
    if (r.status === 403 || r.status === 429) {
      const reset = Number(r.headers.get("x-ratelimit-reset")) * 1000;
      const when = reset ? new Date(reset).toLocaleTimeString(DSUI.locale(), { hour: "2-digit", minute: "2-digit" }) : "";
      throw new Error(`GitHub の取得の上限に達しました${when ? `。${when} 以降にもう一度お試しください` : ""}`);
    }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub から読めませんでした（${r.status}）`);
    return r.json();
  }
  // Bait repositories (fake downloads of paid software) game stars with topics like "beginner-<product>".
  const SPAM = /^beginner-|crack|keygen|activator|free-download|full-version|serial-key|license-key|nsfw|adult|porn|hentai|futa|waifu|aigirl|nude|undress|onlyfans|sexy?\b/;
  const isSpam = (x) => (x.topics || []).some((t) => SPAM.test(t)) || SPAM.test(x.full_name.toLowerCase());
  const slimRepo = (r) => ({
    n: r.full_name, d: r.description || "", l: r.language || "", s: r.stargazers_count, f: r.forks_count,
    t: (r.topics || []).slice(0, 5), c: (r.created_at || "").slice(0, 10), u: r.html_url,
  });

  async function trending(force) {
    const key = `trend2-${span}-${field}`.slice(0, 40);   // trend2: cache made after the bait filter
    const cached = await cacheGet(key);
    if (!force && cached && Date.now() - cached.at < TTL) return cached;
    const f = cfg.fields.find((x) => x.id === field) || { topics: [] };
    const days = Number(span);
    const q = [`created:>${daysAgo(days)}`, `stars:>=${days > 7 ? 50 : 20}`];
    if (f.topics?.length) q.push("topic:" + f.topics.join(","));
    try {
      const d = await gh(`/search/repositories?q=${encodeURIComponent(q.join(" "))}&sort=stars&order=desc&per_page=25`);
      const all = d?.items || [];
      const value = { at: Date.now(), total: d?.total_count || 0, items: all.filter((x) => !isSpam(x)).map(slimRepo), hidden: all.filter(isSpam).length };
      await cacheSet(key, value);
      return value;
    } catch (e) {
      if (cached) { DSUI.toast(e.message, { kind: "warn" }); return { ...cached, stale: true }; }
      throw e;
    }
  }

  async function watched(force) {
    const cached = await cacheGet("watch");
    const same = cached && JSON.stringify(cached.list) === JSON.stringify(cfg.watch);
    if (!force && same && Date.now() - cached.at < (cached.partial ? PARTIAL_TTL : TTL)) return cached;
    try {
      const since = daysAgo(14);
      const repos = [];
      // One search returns the basics of every watched repository (saves the hourly limit of 60 plain calls).
      const found = await gh(`/search/repositories?q=${encodeURIComponent(cfg.watch.map((n) => `repo:${n}`).join(" "))}&per_page=100`);
      const byName = new Map((found?.items || []).map((x) => [x.full_name.toLowerCase(), x]));
      for (const name of cfg.watch) {
        const info = byName.get(name.toLowerCase());
        const [rels, hot] = info ? await Promise.all([
          // null = GitHub did not answer (not "nothing new"), so the card says it could not read them
          gh(`/repos/${name}/releases?per_page=3`).then((x) => x || []).catch(() => null),
          gh(`/search/issues?q=${encodeURIComponent(`repo:${name} is:issue created:>${since}`)}&sort=reactions&order=desc&per_page=4`).then((x) => x || { items: [] }).catch(() => null),
        ]) : [];
        if (!info) { repos.push({ n: name, missing: true }); continue; }
        repos.push({
          ...slimRepo(info), p: (info.pushed_at || "").slice(0, 10),
          rel: rels && rels.filter((x) => !x.draft).map((x) => ({ tag: x.tag_name, name: x.name || "", date: (x.published_at || "").slice(0, 10), u: x.html_url, pre: x.prerelease })),
          hot: hot && (hot.items || []).map((x) => ({ title: x.title, num: x.number, u: x.html_url, r: x.reactions?.total_count || 0, c: x.comments, pr: !!x.pull_request })),
        });
      }
      const partial = repos.some((r) => !r.missing && (!r.rel || !r.hot));
      const value = { at: Date.now(), list: cfg.watch.slice(), repos, ...(partial ? { partial } : {}) };
      await cacheSet("watch", value);
      return value;
    } catch (e) {
      if (cached) { DSUI.toast(e.message, { kind: "warn" }); return { ...cached, stale: true }; }
      throw e;
    }
  }

  // ---- visual helpers ----
  const LANG = { Python: "#3572A5", TypeScript: "#3178c6", JavaScript: "#f1e05a", Rust: "#dea584", Go: "#00ADD8", C: "#555555", "C++": "#f34b7d", "C#": "#178600", Swift: "#F05138", Java: "#b07219", Kotlin: "#A97BFF", Ruby: "#701516", Shell: "#89e051", HTML: "#e34c26", CSS: "#563d7c", Dart: "#00B4AB", Zig: "#ec915c", Vue: "#41b883", Lua: "#000080", PHP: "#4F5D95", Jupyter: "#DA5B0B", "Jupyter Notebook": "#DA5B0B" };
  const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const langColor = (l) => LANG[l] || `hsl(${hue(l)} 55% 55%)`;
  const avatar = (n, big) => { const o = n.split("/")[0]; return `<span class="gp-av${big ? " big" : ""}" style="--h:${hue(o)}" aria-hidden="true">${esc(o.slice(0, 1).toUpperCase())}</span>`; };
  const langDot = (l) => l ? `<span class="gp-lang"><i style="background:${langColor(l)}"></i>${esc(l)}</span>` : "";
  const perDay = (r) => Math.round(r.s / Math.max(1, Math.round((Date.now() - Date.parse(r.c)) / 864e5)));
  const daysSince = (d) => Math.round((Date.now() - Date.parse(d)) / 864e5);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function countUp(root) {
    root.querySelectorAll("[data-count]").forEach((el) => {
      const to = Number(el.dataset.count), fmt = el.dataset.fmt === "k" ? num : (v) => v.toLocaleString();
      if (reduced) { el.textContent = fmt(to); return; }
      const t0 = performance.now(), dur = 900;
      const step = (t) => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(Math.round(to * e)); if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  }
  const stagger = (i) => `style="--i:${Math.min(i, 12)}"`;

  const open = (url) => DayShirube.call("ui.openReference", { target: url });
  const failed = (e, retry) => {
    app.innerHTML = DSUI.empty({ title: "読み込めませんでした", body: e.message, button: { label: "再試行", data: { act: "retry" } } });
    app.querySelector('[data-act="retry"]')?.addEventListener("click", retry);
  };
  const markBtn = (n) => {
    const on = !!cfg.marks[n];
    return `<button type="button" class="gp-mark${on ? " on" : ""}" data-mark="${esc(n)}" aria-pressed="${on}" aria-label="気になる" title="${on ? "気になるを外す" : "気になる（次の週のまとめで取り上げる）"}">${on ? "★" : "☆"}</button>`;
  };

  // ---- tab: trending ----
  async function showTrend(force) {
    app.innerHTML = `<div class="ds-bar gp-sub"><div id="span"></div><div id="fields"></div></div><div id="list">${DSUI.loading("cards")}</div>`;
    DSUI.seg(app.querySelector("#span"), { items: [{ value: "7", label: "1週間" }, { value: "30", label: "1か月" }], value: span, onChange: (v) => { span = v; showTrend(); } });
    DSUI.chips(app.querySelector("#fields"), {
      items: cfg.fields.map((f) => ({ value: f.id, label: f.label })), value: field,
      onChange: (v) => { field = v || "all"; showTrend(); },
    });
    const list = app.querySelector("#list");
    try {
      const d = await trending(force);
      atEl.textContent = (d.stale ? "前回の取得 " : "取得 ") + ago(d.at) + rateNote();
      if (!d.items.length) { list.innerHTML = DSUI.empty({ title: "この条件の新しいリポジトリはありません", body: "期間を1か月に広げるか、設定で分野のトピックを見直してください" }); return; }
      const items = d.items.map((r) => ({ ...r, pd: perDay(r) }));
      const maxPd = Math.max(...items.map((r) => r.pd));
      const fastest = items.reduce((a, b) => (b.pd > a.pd ? b : a));
      // languages and topics among the top repositories
      const langs = {}, topics = {};
      items.forEach((r) => { if (r.l) langs[r.l] = (langs[r.l] || 0) + 1; r.t.forEach((t) => { topics[t] = (topics[t] || 0) + 1; }); });
      const langList = Object.entries(langs).sort((a, b) => b[1] - a[1]);
      const langTotal = langList.reduce((s, [, n]) => s + n, 0) || 1;
      const topicList = Object.entries(topics).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 12);
      const topN = topicList[0]?.[1] || 1;
      const [first, ...rest] = items;
      const podium = rest.slice(0, 2), others = rest.slice(2);
      const word = Number(span) > 7 ? "この1か月" : "この1週間";

      const hero = `<button type="button" class="gp-hero gp-in" data-open="${esc(first.u)}">
          <span class="gp-crown">👑 ${word}の1位</span>
          <span class="gp-hero-name">${avatar(first.n, true)}<span><b>${esc(first.n.split("/")[1])}</b><small>${esc(first.n.split("/")[0])}</small></span></span>
          ${first.d ? `<span class="gp-hero-desc">${esc(first.d)}</span>` : ""}
          <span class="gp-hero-nums"><span><em data-count="${first.s}" data-fmt="k">${num(first.s)}</em><small>★ スター</small></span><span><em>+<b data-count="${first.pd}">${first.pd.toLocaleString()}</b></em><small>1日あたり</small></span>${first.l ? `<span><em class="gp-hero-lang"><i style="background:${langColor(first.l)}"></i>${esc(first.l)}</em><small>言語</small></span>` : ""}</span>
        </button>`;
      const pod = podium.map((r, i) => `<div class="gp-pod gp-in" ${stagger(i + 1)}>
          <div class="gp-pod-top"><span class="gp-medal m${i + 2}">${i + 2}</span><button type="button" class="gp-tile-name" data-open="${esc(r.u)}">${avatar(r.n)}<b>${esc(r.n.split("/")[1])}</b></button>${markBtn(r.n)}</div>
          ${r.d ? `<p class="gp-clamp">${esc(r.d)}</p>` : `<p class="gp-clamp gp-dim">説明はありません</p>`}
          <div class="gp-pod-nums"><b>★ <span data-count="${r.s}" data-fmt="k">${num(r.s)}</span></b><span class="gp-up">+${num(r.pd)}/日</span></div>
        </div>`).join("");
      const vibe = `<div class="ds-card gp-vibe gp-in" ${stagger(3)}>
          <div class="ds-kpis gp-kpis">
            <div class="ds-kpi"><small>${word}に生まれて伸びた</small><b data-count="${d.total}">${d.total.toLocaleString()}</b><span>リポジトリ</span></div>
            <div class="ds-kpi"><small>いちばん速い伸び 🚀</small><b>+<em data-count="${fastest.pd}">${fastest.pd.toLocaleString()}</em></b><span>${esc(fastest.n.split("/")[1])}・★/日</span></div>
            <div class="ds-kpi"><small>多い言語</small><b>${esc(langList[0]?.[0] || "—")}</b><span>${langList[0] ? `${langList[0][1]} / ${items.length} 件` : ""}</span></div>
          </div>
          ${langList.length ? `<div class="gp-langbar" role="img" aria-label="言語の内訳">${langList.map(([l, n]) => `<i style="flex:${n};background:${langColor(l)}" title="${esc(l)} ${n}件"></i>`).join("")}</div>
          <div class="gp-langkey">${langList.slice(0, 6).map(([l, n]) => `<span><i style="background:${langColor(l)}"></i>${esc(l)} <b>${Math.round((n / langTotal) * 100)}%</b></span>`).join("")}</div>` : ""}
          ${topicList.length ? `<div class="gp-cloud-h">いま来ているキーワード</div><div class="gp-cloud">${topicList.map(([t, n]) => `<button type="button" class="gp-word" data-open="https://github.com/topics/${esc(t)}" style="--w:${(0.85 + (n / topN) * 0.6).toFixed(2)}">#${esc(t)}<small>${n}</small></button>`).join("")}</div>` : ""}
        </div>`;
      const grid = others.map((r, i) => `<div class="gp-tile gp-in" ${stagger(i + 4)}>
          <div class="gp-tile-top"><span class="gp-rankno">${i + 4}</span><button type="button" class="gp-tile-name" data-open="${esc(r.u)}">${avatar(r.n)}<b>${esc(r.n.split("/")[1])}</b></button>${markBtn(r.n)}</div>
          ${r.d ? `<p class="gp-clamp">${esc(r.d)}</p>` : `<p class="gp-clamp gp-dim">説明はありません</p>`}
          <div class="gp-meter" title="1日あたりの伸び"><i style="width:${Math.max(4, Math.round((r.pd / maxPd) * 100))}%"></i></div>
          <div class="gp-tile-foot">${langDot(r.l)}<span class="ds-spacer"></span><b>★ ${num(r.s)}</b><span class="gp-up">+${num(r.pd)}/日</span></div>
        </div>`).join("");

      list.innerHTML = `<div class="gp-stage"><div class="gp-herowrap">${hero}<div class="gp-hero-mark">${markBtn(first.n)}</div></div><div class="gp-podium">${pod}</div></div>
        ${vibe}
        <div class="gp-grid">${grid}</div>
        <p class="gp-note gp-foot">${word}に作られ、星を集めた順${d.hidden ? `。宣伝の疑いがある ${d.hidden} 件は隠しています` : ""}。☆ を付けると次の週のまとめで取り上げます</p>`;
      countUp(list);
    } catch (e) { failed(e, () => showTrend(true)); }
  }

  // ---- tab: watched ----
  const KIND = [[/^\[?bug\]?|^fix[(:]/i, "bug", "不具合"], [/^\[?feature|^\[?feat|^feat[(:]/i, "feat", "要望"], [/^perf[(:]/i, "perf", "速さ"], [/^\[?docs?\]?/i, "docs", "資料"]];
  const kindOf = (t) => { for (const [re, k, label] of KIND) if (re.test(t)) return { k, label }; return null; };
  const cleanTitle = (t) => t.replace(/^\[[^\]]+\]\s*:?\s*/, "").replace(/^(fix|feat|perf|docs?)\([^)]*\):\s*/i, "");
  async function showWatch(force) {
    app.innerHTML = `<div class="ds-bar gp-sub"><span class="gp-note">新しい版と、この2週間で反応が多かった話題</span><span class="ds-spacer"></span><button type="button" class="ds-btn sm" id="add">＋ 見張るリポジトリ</button></div><div id="list">${DSUI.loading("cards")}</div>`;
    app.querySelector("#add").addEventListener("click", addWatch);
    const list = app.querySelector("#list");
    if (!cfg.watch.length) { list.innerHTML = DSUI.empty({ title: "見張るリポジトリがありません", body: "「owner/名前」の形で足します" }); return; }
    try {
      const d = await watched(force);
      atEl.textContent = (d.stale ? "前回の取得 " : "取得 ") + ago(d.at) + rateNote();
      list.innerHTML = `<div class="gp-watchgrid">` + d.repos.map((r, i) => {
        if (r.missing) return `<div class="ds-card gp-watch gp-in" ${stagger(i)}><div class="gp-watch-head">${avatar(r.n)}<b>${esc(r.n)}</b><span class="ds-spacer"></span>${DSUI.iconButton("trash", "見張るのをやめる", { data: { unwatch: r.n } })}</div><p class="gp-note">見つかりませんでした（名前を確かめてください）</p></div>`;
        const unread = `<div class="ds-empty-line">GitHub から読めませんでした（取得の上限かもしれません。少し待って ↻ で取り直せます）</div>`;
        const fresh = (r.rel || []).filter((x) => daysSince(x.date) <= 7).length;
        const rel = !r.rel ? unread : r.rel.length ? `<div class="gp-pills">${r.rel.map((x, j) => {
          const age = daysSince(x.date), isNew = age <= 3;
          return `<button type="button" class="gp-pill${j === 0 ? " latest" : ""}${isNew ? " new" : ""}" data-open="${esc(x.u)}">${isNew ? `<span class="gp-new">NEW</span>` : ""}<b>${esc(x.tag.replace(/^rust-/, ""))}</b><small>${age <= 0 ? "今日" : `${age}日前`}${x.pre ? "・試験版" : ""}</small></button>`;
        }).join("")}</div>` : `<div class="ds-empty-line">版の公開はありません</div>`;
        const maxR = Math.max(1, ...(r.hot || []).map((x) => x.r));
        const hot = !r.hot ? unread : r.hot.length ? r.hot.map((x) => {
          const k = kindOf(x.title);
          return `<button type="button" class="gp-hot" data-open="${esc(x.u)}">
            <span class="gp-hot-bar"><i style="width:${Math.max(6, Math.round((x.r / maxR) * 100))}%"></i></span>
            <span class="gp-hot-t">${k ? `<span class="gp-kind ${k.k}">${k.label}</span>` : x.pr ? `<span class="gp-kind pr">PR</span>` : ""}${esc(cleanTitle(x.title))}</span>
            <span class="gp-hot-n">👍 ${x.r}<small>💬 ${x.c}</small></span>
          </button>`;
        }).join("") : `<div class="ds-empty-line">この2週間の話題はありません</div>`;
        return `<div class="ds-card gp-watch gp-in" ${stagger(i)}>
          <div class="gp-watch-head">${avatar(r.n, true)}<div class="gp-watch-title"><button type="button" class="gp-tile-name" data-open="${esc(r.u)}"><b>${esc(r.n.split("/")[1])}</b></button><small>${esc(r.n.split("/")[0])}</small></div>
            <span class="ds-spacer"></span>${fresh ? `<span class="gp-fresh">今週 ${fresh} 版</span>` : ""}<span class="gp-star">★ ${num(r.s)}</span>${DSUI.iconButton("trash", "見張るのをやめる", { data: { unwatch: r.n } })}</div>
          ${rel}
          <div class="gp-sec">🔥 反応が多い話題</div>${hot}
        </div>`;
      }).join("") + "</div>";
    } catch (e) { failed(e, () => showWatch(true)); }
  }

  async function addWatch() {
    const v = await DSUI.ask({ title: "見張るリポジトリを足す", label: "owner/名前（例: microsoft/vscode）", singleLine: true });
    const name = (v || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/$/, "");
    if (!name) return;
    if (!/^[\w.-]+\/[\w.-]+$/.test(name)) { DSUI.toast("「owner/名前」の形で書いてください", { kind: "warn" }); return; }
    if (cfg.watch.includes(name)) { DSUI.toast("もう見張っています"); return; }
    if (await saveCfg((c) => c.watch.push(name))) { DSUI.toast(`${name} を足しました`); showWatch(true); }
  }

  // ---- tab: weekly digest ----
  async function showDigest() {
    atEl.textContent = "";
    app.innerHTML = DSUI.loading("doc");
    try {
      digests = (await DayShirube.call("store.list", { group: "digests" })) || {};
    } catch (e) { failed(e, showDigest); return; }
    const keys = Object.keys(digests).sort().reverse();
    const now = isoWeek();
    if (!digestKey || !digests[digestKey]) digestKey = keys[0] || null;
    const marks = Object.keys(cfg.marks);
    const marksHtml = marks.length ? `<div class="gp-marks"><span class="gp-marks-h">☆ 次に取り上げる</span>${marks.map((n) => `<span class="gp-chip">${avatar(n)}<button type="button" class="gp-link" data-open="https://github.com/${esc(n)}">${esc(n.split("/")[1])}</button>${DSUI.removeButton(`${n} を外す`, { data: { mark: n } })}</span>`).join("")}</div>` : "";
    if (!keys.length) {
      app.innerHTML = marksHtml + DSUI.empty({ title: "まだ週のまとめがありません", body: "急上昇と見張るリポジトリから、注目3つと取り入れる案を AI がまとめます", button: { label: "今週のまとめを AI に頼む", data: { act: "ask" } } });
      app.querySelector('[data-act="ask"]')?.addEventListener("click", askDigest);
      return;
    }
    const ask = digests[now] ? "" : `<div class="gp-askbar gp-in"><span>✨ 今週（${esc(DSUI.date.md(weekStart()))}〜）のまとめはまだです</span><button type="button" class="ds-btn sm primary" id="ask">AI に頼む</button></div>`;
    const weeks = keys.length > 1 ? `<div id="weeks"></div>` : "";
    app.innerHTML = `${ask}${weeks}${marksHtml}<div id="doc">${DSUI.loading("doc")}</div>`;
    app.querySelector("#ask")?.addEventListener("click", askDigest);
    if (weeks) DSUI.chips(app.querySelector("#weeks"), { items: keys.map((k) => ({ value: k, label: digests[k]?.period ? DSUI.date.md(digests[k].period.slice(0, 10)) + "〜" : k })), value: digestKey, onChange: (v) => { if (v) { digestKey = v; showOne(); } } });
    showOne();
  }

  async function showOne() {
    const box = app.querySelector("#doc");
    box.innerHTML = DSUI.loading("doc");
    let d;
    try { d = await DayShirube.call("store.get", { group: "digests", key: digestKey }); } catch (e) { box.innerHTML = DSUI.empty({ title: "読み込めませんでした", body: e.message }); return; }
    if (!d) { box.innerHTML = DSUI.empty({ title: "このまとめは見つかりません" }); return; }
    const repos = (list) => (list || []).length ? `<div class="gp-repos">${list.map((n) => `<button type="button" class="gp-chip" data-open="https://github.com/${esc(n)}">${avatar(n)}${esc(n.split("/")[1])}</button>`).join("")}</div>` : "";
    const para = (t) => String(t || "").split(/\n+/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("");
    const more = (t) => t ? `<details class="gp-more"><summary>くわしく</summary>${para(t)}</details>` : "";
    const hook = (x) => x.hook || String(x.body || "").split(/(?<=。)/)[0];
    const nums = (d.numbers || []).slice(0, 4);
    box.innerHTML = `<div class="gp-digest">
      <div class="gp-banner gp-in">
        <span class="gp-banner-week">📡 ${esc(d.index?.period || digestKey)}</span>
        <h2>${esc(d.index?.title || digestKey)}</h2>
        ${d.summary ? `<p>${esc(d.summary)}</p>` : ""}
      </div>
      ${nums.length ? `<div class="gp-nums">${nums.map((n, i) => `<div class="gp-num gp-in" ${stagger(i + 1)}><b>${esc(n.value)}</b><span>${esc(n.label)}</span>${n.note ? `<small>${esc(n.note)}</small>` : ""}</div>`).join("")}</div>` : ""}
      <div class="gp-hls">${(d.highlights || []).map((h, i) => `<article class="gp-hl gp-in" ${stagger(i + 2)}>
        <div class="gp-hl-top"><span class="gp-emoji">${esc(h.emoji || ["🚀", "🧪", "🛠️", "🌱", "⚡"][i % 5])}</span><span class="gp-hl-no">注目 ${i + 1}</span></div>
        <h3>${esc(h.title)}</h3><p class="gp-hook">${esc(hook(h))}</p>${repos(h.repos)}${h.hook ? more(h.body) : ""}
      </article>`).join("")}</div>
      ${(d.ideas || []).length ? `<div class="gp-ideas-h">💡 取り入れるなら</div><div class="gp-ideas">` + d.ideas.map((x, i) => `<article class="gp-idea gp-in" ${stagger(i + 5)}><h3>${esc(x.title)}</h3><p class="gp-hook">${esc(hook(x))}</p>${repos(x.repos)}${x.hook ? more(x.body) : ""}
        <button type="button" class="ds-btn sm" data-try="${i}">これを試す相談をする</button></article>`).join("") + `</div>` : ""}
      ${(d.sources || []).length ? `<details class="gp-src"><summary>出典（${d.sources.length}）</summary><ul>${d.sources.map((s) => `<li><button type="button" class="gp-link" data-open="${esc(s.url)}">${esc(s.label || s.url)}</button></li>`).join("")}</ul></details>` : ""}
    </div>`;
    box.querySelectorAll("[data-try]").forEach((b) => b.addEventListener("click", () => {
      const x = d.ideas[Number(b.dataset.try)];
      DSUI.chat(`「GitHub の動き」の週のまとめ（${d.index?.period || digestKey}）の案「${x.title}」を、小さく試す段取りを一緒に考えて。\n${x.body || ""}${(x.repos || []).length ? `\n参考: ${x.repos.map((n) => "https://github.com/" + n).join(" ")}` : ""}`, { title: x.title });
    }));
  }

  function askDigest() {
    const marks = Object.keys(cfg.marks);
    DSUI.chat(`「GitHub の動き」で今週（${weekStart()}〜）のまとめを作って。${marks.length ? `気になる印: ${marks.join("、")}` : ""}`, { title: "今週の GitHub のまとめ" });
  }

  const rateNote = () => token?.set && rate && Date.now() - rate.at < 3600e3 ? `・残り ${rate.remaining}/${rate.limit}` : "";

  // ---- token (typed and kept by DayShirube, not by the pack) ----
  async function openToken() {
    if (!token?.set) {
      try { if (await DayShirube.call("github.setToken")) { token = await DayShirube.call("github.status"); show(true); } }
      catch (e) { DSUI.toast(e.message, { kind: "err" }); }
      return;
    }
    const kind = token.kind === "fine-grained" ? "Fine-grained token" : token.kind === "classic" ? "従来型のトークン（classic）" : "トークン";
    await DSUI.dialog({
      title: "GitHub のトークン", cancel: false,
      body: `${kind}を使っています。トークンは DayShirube の秘密の保管庫にあり、このパックには渡っていません。${rate ? ` 1時間の残り: ${rate.remaining}/${rate.limit}` : ""}`,
      fields: [],
      more: { label: "トークンを外す", danger: true },
    }).then(async (r) => {
      if (!r?.$more) return;
      try { if (await DayShirube.call("github.clearToken")) { token = await DayShirube.call("github.status"); rate = null; show(true); } }
      catch (e) { DSUI.toast(e.message, { kind: "err" }); }
    });
  }
  function tokenButton() {
    const b = document.getElementById("token");
    if (!b) return;
    b.hidden = token === null;
    b.textContent = token?.set ? "トークン ✓" : "トークン";
    b.title = token?.set ? "GitHub のトークンを使って取得しています（1時間に5000回まで）" : "GitHub のトークンを入れると、取得の上限が1時間に60回から5000回に上がります";
  }

  // ---- settings ----
  async function openSettings() {
    const fieldsText = cfg.fields.filter((f) => f.id !== "all").map((f) => `${f.label}: ${f.topics.join(", ")}`).join("\n");
    await DSUI.dialog({
      title: "設定", wide: true,
      fields: [
        { name: "focus", label: "まとめで参考にする観点", type: "textarea", rows: 2, value: cfg.focus, hint: "例: 自分が作っているアプリに取り入れられること" },
        { name: "watch", label: "見張るリポジトリ（1行に1つ。owner/名前）", type: "textarea", rows: 5, mono: true, value: cfg.watch.join("\n") },
        { name: "fields", label: "急上昇の分野（1行に「名前: トピック, トピック」）", type: "textarea", rows: 6, mono: true, value: fieldsText, hint: "トピックは GitHub の topic。どれか1つが付いたリポジトリを出します" },
      ],
      onSave: async (v) => {
        const watch = [...new Set(v.watch.split(/\n/).map((s) => s.trim()).filter(Boolean))];
        const bad = watch.find((s) => !/^[\w.-]+\/[\w.-]+$/.test(s));
        if (bad) throw new Error(`「${bad}」は owner/名前 の形ではありません`);
        const fields = [{ id: "all", label: "総合", topics: [] }];
        for (const line of v.fields.split(/\n/).map((s) => s.trim()).filter(Boolean)) {
          const m = line.match(/^(.+?)[:：]\s*(.+)$/);
          if (!m) throw new Error(`「${line}」に「:」がありません`);
          const topics = m[2].split(/[,、\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
          if (topics.some((t) => !/^[a-z0-9][a-z0-9-]*$/.test(t))) throw new Error(`「${line}」のトピックは英小文字・数字・ハイフンで書いてください`);
          const id = topics[0].slice(0, 24);
          fields.push({ id: fields.some((f) => f.id === id) ? id + fields.length : id, label: m[1].trim(), topics });
        }
        if (!(await saveCfg((c) => { c.focus = v.focus.trim(); c.watch = watch; c.fields = fields; }))) throw new Error("保存できませんでした");
      },
    }).then((r) => { if (r !== null) { if (!cfg.fields.some((f) => f.id === field)) field = "all"; show(true); } });
  }

  // ---- shell ----
  function show(force) {
    location.hash = tab;
    document.getElementById("refresh").hidden = tab === "digest";
    if (tab === "watch") return showWatch(force);
    if (tab === "digest") return showDigest();
    return showTrend(force);
  }

  app.addEventListener("click", async (e) => {
    const o = e.target.closest("[data-open]");
    if (o) { open(o.dataset.open); return; }
    const m = e.target.closest("[data-mark]");
    if (m) {
      const n = m.dataset.mark, on = !cfg.marks[n];
      if (!(await saveCfg((c) => { if (on) c.marks[n] = { at: iso(new Date()) }; else delete c.marks[n]; }))) return;
      if (tab === "digest") { showDigest(); return; }
      m.outerHTML = markBtn(n);
      DSUI.toast(on ? "次の週のまとめで取り上げます" : "印を外しました");
      return;
    }
    const u = e.target.closest("[data-unwatch]");
    if (u) {
      const n = u.dataset.unwatch;
      if (await saveCfg((c) => { c.watch = c.watch.filter((x) => x !== n); })) {
        DSUI.toast(`${n} を外しました`, { undo: async () => { await saveCfg((c) => { if (!c.watch.includes(n)) c.watch.push(n); }); showWatch(true); } });
        showWatch();
      }
    }
  });

  (async function start() {
    await DSUI.theme();
    try { await loadCfg(); } catch (e) { failed(e, () => { app.innerHTML = DSUI.loading("list"); start(); }); return; }
    if (!["trend", "watch", "digest"].includes(tab)) tab = "trend";
    DSUI.tabs(document.getElementById("tabs"), {
      items: [{ value: "trend", label: "急上昇" }, { value: "watch", label: "見張る", count: cfg.watch.length }, { value: "digest", label: "週のまとめ" }],
      value: tab, onChange: (v) => { tab = v; show(); },
    });
    document.getElementById("refresh").addEventListener("click", () => show(true));
    document.getElementById("settings").addEventListener("click", openSettings);
    token = await DayShirube.call("github.status").catch(() => null);   // older DayShirube, or the permission was not given
    tokenButton();
    document.getElementById("token")?.addEventListener("click", () => openToken().then(tokenButton));
    show();
  })();
})();
