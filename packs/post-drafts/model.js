/* 発信の下書き帳の計算だけ（画面に触れない）。画面（screen.js）と点検の試験の両方から使う。
 * - 下書きブロック（=== 下書き === …）の読み取り
 * - X の文字数（重み付き。280 まで）・Zenn の前付け・縦型動画の台本の秒数・前に出したものとの似かた・出してよいかの注意
 * - 保存の形（v: 1）をそろえる・大きくなったら古いものの本文を外す・ふりかえり用の書き出し */
"use strict";
(function (root, make) {
  const api = make();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PostDrafts = api;
})(typeof self !== "undefined" ? self : this, () => {
  const MEDIA = {
    x: { label: "X", short: "X" },
    zenn: { label: "Zenn", short: "Zenn" },
    video: { label: "縦型動画", short: "動画" },
    other: { label: "そのほか", short: "ほか" },
  };
  const STATUS = {
    draft: "確認待ち",
    ok: "出してよい",
    posted: "投稿済み",
    dropped: "見送り",
  };
  const X_MAX = 280;
  const X_URL = 23;
  const STORE_SOFT_LIMIT = 230 * 1024;   // 保存先は 256KB まで。余裕をもって古いものを軽くする

  // ---------- 媒体の名前 ----------
  function mediaOf(text) {
    const s = String(text || "").trim().toLowerCase();
    if (!s) return "other";
    if (/^(x|twitter|ツイッター|エックス|ポスト)$/.test(s) || /^x[\s（(]/.test(s)) return "x";
    if (/zenn|ゼン/.test(s)) return "zenn";
    if (/動画|video|reel|リール|short|ショート|instagram|インスタ|youtube|ユーチューブ|tiktok/.test(s)) return "video";
    return "other";
  }

  // ---------- 下書きブロック ----------
  const HEAD = /^\s*={3,}\s*下書き\s*={0,}\s*$/;
  const END = /^\s*={3,}\s*(おわり|終わり|end)\s*={0,}\s*$/i;
  const BODY = /^\s*(本文|body)\s*[:：]\s*(.*)$/i;
  const KEYS = {
    "媒体": "media", "media": "media", "種類": "media",
    "題": "title", "題名": "title", "タイトル": "title", "title": "title",
    "商品": "product", "対象": "product", "product": "product",
    "予定": "planned", "予定日": "planned", "出す日": "planned", "planned": "planned",
    "id": "id", "ID": "id",
    "メモ": "note", "note": "note",
  };

  /** 貼り付けた文から下書きを取り出す。JSON（配列か {drafts: [...]}）も読む。 → {drafts, problems} */
  function parseBlocks(text) {
    const src = String(text || "").replace(/\r\n?/g, "\n");
    const trimmed = src.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        const j = JSON.parse(trimmed);
        const list = Array.isArray(j) ? j : Array.isArray(j?.drafts) ? j.drafts : [];
        return { drafts: list.map((d) => normalizeDraft(d)).filter((d) => d.body.trim()), problems: [] };
      } catch (e) { /* 下書きブロックとして読む */ }
    }
    const lines = src.split("\n");
    const drafts = [], problems = [];
    let cur = null, inBody = false;
    const close = () => {
      if (!cur) return;
      cur.body = cur.bodyLines.join("\n").replace(/^\n+|\s+$/g, "");
      delete cur.bodyLines;
      if (cur.body) drafts.push(normalizeDraft(cur));
      else problems.push(`${drafts.length + problems.length + 1}つ目の下書きに本文がありません`);
      cur = null; inBody = false;
    };
    for (const line of lines) {
      if (HEAD.test(line)) { close(); cur = { bodyLines: [] }; continue; }
      if (END.test(line)) { close(); continue; }
      if (!cur) continue;
      if (inBody) { cur.bodyLines.push(line); continue; }
      const b = line.match(BODY);
      if (b) { inBody = true; if (b[2].trim()) cur.bodyLines.push(b[2]); continue; }
      const kv = line.match(/^\s*([^:：\s]+)\s*[:：]\s*(.*)$/);
      if (kv && KEYS[kv[1]]) { cur[KEYS[kv[1]]] = kv[2].trim(); continue; }
      if (line.trim()) problems.push(`「本文:」の前に読めない行があります: ${line.trim().slice(0, 30)}`);
    }
    close();
    if (!drafts.length && !problems.length) problems.push("「=== 下書き ===」で始まる下書きが見つかりません");
    return { drafts, problems };
  }

  let seq = 0;
  function newId(now = Date.now()) {
    seq = (seq + 1) % 1000;
    return "d" + now.toString(36) + seq.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  /** 出す予定日。YYYY-MM-DD（2026/1/5 も読む）で、ありえる日だけ。ほかは "" */
  function dayOf(v) {
    const m = String(v || "").trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (!m) return "";
    const day = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    const t = new Date(day + "T00:00:00Z");
    return !isNaN(t) && t.toISOString().slice(0, 10) === day ? day : "";
  }
  /** 出してよいの並び: 予定日の早い順、予定日なしは後ろ（その中は新しく OK した順） */
  function byPlan(list) {
    return [...list].sort((a, b) => (a.planned || "9999").localeCompare(b.planned || "9999") || String(b.updated).localeCompare(String(a.updated)));
  }

  /** 確認待ちの並び: 予定日が今日か過ぎたものを先に（予定日の早い順）、ほかは今までの順のまま */
  function draftOrder(list, today) {
    const due = (d) => d.planned && d.planned <= today;
    return [...byPlan(list.filter(due)), ...list.filter((d) => !due(d))];
  }
  /** 予定日が今日か過ぎている下書き（確認待ち・出してよい）。予定日の早い順 */
  function dueDrafts(store, today) {
    return byPlan(normalizeStore(store).drafts.filter((d) => (d.status === "draft" || d.status === "ok") && d.planned && d.planned <= today));
  }

  /** 1件の形をそろえる（足りない項目を埋め、知らない状態・媒体を直す） */
  function normalizeDraft(d, now = new Date().toISOString()) {
    const o = d && typeof d === "object" ? d : {};
    const media = MEDIA[o.media] ? o.media : mediaOf(o.media);
    const id = /^[A-Za-z0-9_-]{1,60}$/.test(String(o.id || "")) ? String(o.id) : newId();
    return {
      id,
      media,
      title: String(o.title || "").trim().slice(0, 120),
      product: String(o.product || "").trim().slice(0, 40),
      body: String(o.body || ""),
      status: STATUS[o.status] ? o.status : "draft",
      note: String(o.note || "").slice(0, 1000),
      created: o.created || now,
      updated: o.updated || o.created || now,
      posted: o.posted || "",
      url: /^https:\/\/\S+$/.test(String(o.url || "")) ? String(o.url) : "",
      reaction: String(o.reaction || "").slice(0, 200),
      planned: dayOf(o.planned),
    };
  }

  /** 保存先の値をそろえる（初回の null も読む） */
  function normalizeStore(v) {
    const o = v && typeof v === "object" ? v : {};
    const settings = { videoTarget: 60, ...(o.settings || {}) };
    const target = Number(settings.videoTarget);
    settings.videoTarget = Number.isFinite(target) && target >= 5 && target <= 600 ? Math.round(target) : 60;
    const seen = new Set();
    const drafts = (Array.isArray(o.drafts) ? o.drafts : []).map((d) => normalizeDraft(d)).filter((d) => {
      if (seen.has(d.id)) return false;
      seen.add(d.id);
      return true;
    });
    return { v: 1, drafts, settings };
  }

  /** 取り込む。同じ id・同じ本文は足さない → {store, added, skipped} */
  function addDrafts(store, incoming, now = new Date().toISOString()) {
    const s = normalizeStore(store);
    const ids = new Set(s.drafts.map((d) => d.id));
    const bodies = new Set(s.drafts.map((d) => flat(d.body)));
    let added = 0, skipped = 0;
    for (const raw of incoming) {
      const d = normalizeDraft({ ...raw, status: "draft", created: now, updated: now }, now);
      if ((raw.id && ids.has(raw.id)) || bodies.has(flat(d.body))) { skipped++; continue; }
      if (ids.has(d.id)) d.id = newId();
      ids.add(d.id); bodies.add(flat(d.body));
      s.drafts.unshift(d);
      added++;
    }
    return { store: s, added, skipped };
  }

  // ---------- X の文字数 ----------
  const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null;
  const PICTO = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
  function lightCode(cp) {
    return (cp >= 0x0000 && cp <= 0x10ff) || (cp >= 0x2000 && cp <= 0x200d) || (cp >= 0x2010 && cp <= 0x201f) || (cp >= 0x2032 && cp <= 0x2037);
  }
  function graphemes(s) {
    return segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s);
  }
  /** X の重み付きの長さ（漢字・かなは2、英数字は1、URL は23、絵文字は2）。目安で、最後は X の画面で確かめる */
  function xLength(text) {
    let s = String(text || "").normalize("NFC");
    let n = 0;
    s = s.replace(/https?:\/\/[^\s　]+/g, () => { n += X_URL; return ""; });
    for (const g of graphemes(s)) {
      if (PICTO.test(g)) { n += 2; continue; }
      for (const ch of g) n += lightCode(ch.codePointAt(0)) ? 1 : 2;
    }
    return n;
  }
  /** X の続き（スレッド）。「---」だけの行で分ける */
  function xParts(body) {
    return String(body || "").split(/\n\s*-{3,}\s*\n/).map((p) => p.trim()).filter(Boolean);
  }

  // ---------- Zenn の前付け ----------
  function unquote(v) {
    const s = String(v).trim();
    return /^(["']).*\1$/.test(s) ? s.slice(1, -1) : s;
  }
  /** 前付け（--- で囲んだ最初の部分）を読む → {data, end} か null */
  function frontMatter(body) {
    const m = String(body || "").replace(/\r\n?/g, "\n").match(/^\s*---\n([\s\S]*?)\n---(?:\n|$)/);
    if (!m) return null;
    const data = {};
    let listKey = null;
    for (const line of m[1].split("\n")) {
      const item = line.match(/^\s*-\s+(.*)$/);
      if (item && listKey) { data[listKey].push(unquote(item[1])); continue; }
      const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (!kv) continue;
      const [, k, raw] = kv;
      const v = raw.replace(/\s+#.*$/, "").trim();
      listKey = null;
      if (v === "") { data[k] = []; listKey = k; continue; }
      if (/^\[.*\]$/.test(v)) data[k] = v.slice(1, -1).split(",").map(unquote).filter((x) => x !== "");
      else if (v === "true" || v === "false") data[k] = v === "true";
      else data[k] = unquote(v);
    }
    return { data, rest: String(body).slice(m[0].length) };
  }

  // ---------- 縦型動画の台本 ----------
  const TIME = /(?:^|\[|【|\s)(\d{1,2}):(\d{2})\s*[-〜~–—]\s*(\d{1,2}):(\d{2})/;
  /** 「[0:00-0:05] …」の行から場面と長さを出す → {scenes, total} */
  function videoScenes(body) {
    const scenes = [];
    for (const line of String(body || "").split("\n")) {
      const m = line.match(TIME);
      if (!m) continue;
      const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
      scenes.push({ start: a, end: b, text: line.replace(TIME, "").replace(/^[\]】\s:：]+/, "").trim() });
    }
    const total = scenes.reduce((mx, s) => Math.max(mx, s.end), 0);
    return { scenes, total };
  }
  const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

  // ---------- 似かた ----------
  function flat(s) {
    return String(s || "").normalize("NFKC").toLowerCase().replace(/https?:\/\/\S+/g, "").replace(/[\s\p{P}\p{S}]+/gu, "");
  }
  function bigrams(s) {
    const f = flat(s), out = new Set();
    for (let i = 0; i < f.length - 1; i++) out.add(f.slice(i, i + 2));
    return out;
  }
  /** 2つの本文の似かた（0〜1。文字の2つ組の重なり） */
  function similarity(a, b) {
    const x = bigrams(a), y = bigrams(b);
    if (!x.size || !y.size) return 0;
    let both = 0;
    for (const g of x) if (y.has(g)) both++;
    return both / (x.size + y.size - both);
  }

  // ---------- 点検 ----------
  const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
  const TOKEN = /(?<![\w/.-])[A-Za-z0-9_-]{32,}(?![\w/.-])/;
  const SECRETISH = /社外秘|部外秘|未公開|非公開|内部資料|confidential|embargo/i;
  const HTTP = /(?<![\w/])http:\/\/\S+/;

  /** 1件の点検 → [{level: "error"|"warn"|"ok", text}] と数字（meter） */
  function check(d, store) {
    const out = [];
    const add = (level, text) => out.push({ level, text });
    const body = String(d.body || "");
    let meter = null;
    if (!body.trim()) add("error", "本文がありません");
    if (d.media === "x") {
      const parts = xParts(body);
      const lens = parts.map(xLength);
      const over = lens.map((n, i) => ({ n, i })).filter((x) => x.n > X_MAX);
      meter = { kind: "x", parts: lens, max: X_MAX };
      if (over.length) over.forEach((x) => add("error", `${parts.length > 1 ? `${x.i + 1}本目が` : ""}${x.n}字分で、${X_MAX}字分を${x.n - X_MAX}字分こえています`));
      else if (parts.length) add("ok", parts.length > 1 ? `${parts.length}本のつづき。どれも${X_MAX}字分以内` : `${lens[0]}／${X_MAX}字分`);
      const tags = (body.match(/(?:^|\s)[#＃][^\s#＃]+/g) || []).length;
      if (tags > 3) add("warn", `ハッシュタグが${tags}個あります。多いと読みにくくなります`);
    } else if (d.media === "zenn") {
      const fm = frontMatter(body);
      if (!fm) add("error", "先頭に前付け（--- で囲んだ title・emoji・type・topics・published）がありません");
      else {
        const f = fm.data;
        if (!String(f.title || "").trim()) add("error", "前付けに title がありません");
        const em = String(f.emoji || "");
        if (!em) add("error", "前付けに emoji がありません");
        else if (graphemes(em).length !== 1) add("error", "emoji は1文字にします");
        if (!["tech", "idea"].includes(f.type)) add("error", "type は tech か idea にします");
        if (!Array.isArray(f.topics)) add("error", "topics は [\"a\", \"b\"] の形の並びにします");
        else {
          if (!f.topics.length) add("warn", "topics が空です。見つけてもらう手がかりになります");
          if (f.topics.length > 5) add("warn", `topics が${f.topics.length}個あります。5つまでにそろえると安心です`);
          const odd = f.topics.filter((t) => !/^[a-z0-9]+$/.test(t));
          if (odd.length) add("warn", `topics は英小文字と数字にそろえます: ${odd.join("・")}`);
        }
        if (typeof f.published !== "boolean") add("error", "published は true か false にします");
        else if (f.published) add("warn", "published が true です。push するとすぐ公開になります。OK の前は false のままにします");
        if (f.slug !== undefined && !/^[a-z0-9_-]{12,50}$/.test(String(f.slug))) add("warn", "slug は英小文字・数字・ハイフン・下線の12〜50字にします");
        const chars = fm.rest.replace(/\s+/g, "").length;
        meter = { kind: "zenn", chars };
        if (chars < 400) add("warn", `本文が${chars}字と短めです`);
        else add("ok", `本文 ${chars}字`);
      }
    } else if (d.media === "video") {
      const target = normalizeStore(store).settings.videoTarget;
      const v = videoScenes(body);
      meter = { kind: "video", total: v.total, scenes: v.scenes.length, target };
      if (!v.scenes.length) add("warn", "「[0:00-0:05] テロップ」の形の場面が無いので、長さを測れません");
      else if (v.total > target) add("warn", `${mmss(v.total)}で、目安の${mmss(target)}をこえています`);
      else add("ok", `${v.scenes.length}場面・${mmss(v.total)}（目安 ${mmss(target)}）`);
      for (let i = 1; i < v.scenes.length; i++) {
        if (v.scenes[i].start !== v.scenes[i - 1].end) { add("warn", `${i + 1}場面目の始まり（${mmss(v.scenes[i].start)}）が前の終わりとつながっていません`); break; }
      }
    }
    if (EMAIL.test(body)) add("warn", "メールアドレスらしい文字があります。載せてよいか確かめます");
    if (TOKEN.test(body)) add("warn", "鍵や番号らしい長い英数字があります。載せてよいか確かめます");
    if (SECRETISH.test(body)) add("warn", "「社外秘」「未公開」などの言葉があります。外に出してよい内容か確かめます");
    if (HTTP.test(body)) add("warn", "http:// のリンクがあります。https:// にできるか確かめます");
    const posted = normalizeStore(store).drafts.filter((x) => x.status === "posted" && x.id !== d.id);
    let best = null;
    for (const p of posted) {
      const sim = similarity(body, p.body);
      if (sim >= 0.6 && (!best || sim > best.sim)) best = { sim, p };
    }
    if (best) add("warn", `前に出した「${best.p.title || best.p.body.slice(0, 20)}」と${Math.round(best.sim * 100)}%似ています`);
    return { items: out, meter, errors: out.filter((x) => x.level === "error").length, warns: out.filter((x) => x.level === "warn").length };
  }

  // ---------- 保存の大きさ ----------
  /** 保存先に入るよう、古い投稿済み・見送りの本文を短くする → {store, trimmed} */
  function compact(store, limit = STORE_SOFT_LIMIT) {
    const s = normalizeStore(store);
    const size = () => new TextEncoder().encode(JSON.stringify(s)).length;
    let trimmed = 0;
    if (size() <= limit) return { store: s, trimmed };
    const old = s.drafts
      .filter((d) => d.status === "posted" || d.status === "dropped")
      .sort((a, b) => String(a.posted || a.updated).localeCompare(String(b.posted || b.updated)));
    for (const d of old) {
      if (size() <= limit) break;
      if (d.body.length > 140) { d.body = d.body.slice(0, 140) + "…（古いので短くしました）"; trimmed++; }
    }
    while (size() > limit && old.length) {
      const d = old.shift();
      s.drafts = s.drafts.filter((x) => x.id !== d.id);
      trimmed++;
    }
    return { store: s, trimmed };
  }

  // ---------- ふりかえり用の書き出し ----------
  /** 投稿済み・見送り・直してほしいメモを、次の下書きを作る人（AI）に渡す文にする */
  function exportReview(store, { days = 30, now = new Date() } = {}) {
    const s = normalizeStore(store);
    const since = new Date(now.getTime() - days * 86400000).toISOString();
    const pick = (st) => s.drafts.filter((d) => d.status === st && String(d.posted || d.updated) >= since);
    const line = (d) => {
      const bits = [`- [${MEDIA[d.media].label}] ${d.title || d.body.replace(/\s+/g, " ").slice(0, 40)}`];
      if (d.product) bits.push(`商品: ${d.product}`);
      if (d.posted) bits.push(`出した日: ${d.posted.slice(0, 10)}`);
      if (d.url) bits.push(`URL: ${d.url}`);
      if (d.reaction) bits.push(`反応: ${d.reaction}`);
      if (d.note) bits.push(`メモ: ${d.note.replace(/\s+/g, " ")}`);
      return bits.join(" ／ ");
    };
    const posted = pick("posted"), dropped = pick("dropped");
    const asked = s.drafts.filter((d) => (d.status === "draft" || d.status === "ok") && d.note);
    const out = [`=== 発信のふりかえり（${days}日分・${now.toISOString().slice(0, 10)}） ===`];
    out.push(`投稿済み ${posted.length}件`, ...posted.map(line));
    out.push(`見送り ${dropped.length}件`, ...dropped.map(line));
    if (asked.length) out.push(`直してほしいメモ ${asked.length}件`, ...asked.map(line));
    out.push("=== おわり ===");
    return out.join("\n");
  }

  return { MEDIA, STATUS, X_MAX, dayOf, byPlan, draftOrder, dueDrafts, mediaOf, parseBlocks, normalizeDraft, normalizeStore, addDrafts, xLength, xParts, frontMatter, videoScenes, mmss, similarity, check, compact, exportReview };
});
