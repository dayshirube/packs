/* 提案箱の計算だけ（画面に触れない）。画面（screen.js）と試験の両方から使う。
 * - 提案ブロック（=== 提案 === …）の読み取り
 * - 保存の形（v: 1）をそろえる・同じ提案を2回足さない・見直す日が来た保留を見つける
 * - 決めたことを AI に渡す文にする・大きくなったら古い見送りの本文を外す */
"use strict";
(function (root, make) {
  const api = make();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.IdeaBox = api;
})(typeof self !== "undefined" ? self : this, () => {
  const STATUS = { new: "未決", go: "進める", hold: "保留", drop: "見送り", done: "済み" };
  const KIND = { fix: "直す", improve: "良くする", sales: "売り方", other: "そのほか" };
  const URGENCY = { high: "急ぎ", mid: "ふつう", low: "いつか" };
  const URGENCY_RANK = { high: 0, mid: 1, low: 2 };
  const STORE_SOFT_LIMIT = 230 * 1024;   // 保存先は 256KB まで。余裕をもって古いものを軽くする

  // ---------- 言葉から値へ ----------
  function kindOf(text) {
    const s = String(text || "").trim().toLowerCase();
    if (KIND[s]) return s;
    if (/直す|修正|バグ|不具合|失敗|脆弱|セキュリティ|fix|bug|security/.test(s)) return "fix";
    if (/良く|改善|機能|追加|強化|improve|feature/.test(s)) return "improve";
    if (/売|値付け|料金|価格|集客|発信|宣伝|sales|pricing|marketing/.test(s)) return "sales";
    return "other";
  }
  function urgencyOf(text) {
    const s = String(text || "").trim().toLowerCase();
    if (URGENCY[s]) return s;
    if (/急ぎ|高|今日|すぐ|high|urgent/.test(s)) return "high";
    if (/いつか|低|余裕|low|later/.test(s)) return "low";
    return "mid";
  }
  const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));

  // ---------- 提案ブロック ----------
  const HEAD = /^\s*={3,}\s*提案\s*={0,}\s*$/;
  const END = /^\s*={3,}\s*(おわり|終わり|end)\s*={0,}\s*$/i;
  const BODY = /^\s*(中身|本文|詳しく|body)\s*[:：]\s*(.*)$/i;
  const KEYS = {
    "題": "title", "題名": "title", "タイトル": "title", "title": "title",
    "対象": "target", "リポジトリ": "target", "商品": "target", "target": "target",
    "種類": "kind", "kind": "kind",
    "急ぎ": "urgency", "優先": "urgency", "優先度": "urgency", "urgency": "urgency",
    "理由": "why", "なぜ": "why", "why": "why",
    "手間": "effort", "effort": "effort",
    "出どころ": "source", "出典": "source", "source": "source",
    "id": "id", "ID": "id",
  };

  /** 貼り付けた文から提案を取り出す。JSON（配列か {ideas: [...]}）も読む。 → {ideas, problems} */
  function parseBlocks(text) {
    const src = String(text || "").replace(/\r\n?/g, "\n");
    const trimmed = src.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        const j = JSON.parse(trimmed);
        const list = Array.isArray(j) ? j : Array.isArray(j?.ideas) ? j.ideas : [];
        return { ideas: list.map((d) => normalizeIdea(d)).filter((d) => d.title), problems: [] };
      } catch (e) { /* 提案ブロックとして読む */ }
    }
    const ideas = [], problems = [];
    let cur = null, inBody = false, n = 0;
    const close = () => {
      if (!cur) return;
      n++;
      cur.body = cur.bodyLines.join("\n").replace(/^\n+|\s+$/g, "");
      delete cur.bodyLines;
      if (!String(cur.title || "").trim()) cur.title = cur.body.split("\n")[0].slice(0, 60);
      if (String(cur.title || "").trim()) ideas.push(normalizeIdea(cur));
      else problems.push(`${n}つ目の提案に題がありません`);
      cur = null; inBody = false;
    };
    for (const line of src.split("\n")) {
      if (HEAD.test(line)) { close(); cur = { bodyLines: [] }; continue; }
      if (END.test(line)) { close(); continue; }
      if (!cur) continue;
      if (inBody) { cur.bodyLines.push(line); continue; }
      const b = line.match(BODY);
      if (b) { inBody = true; if (b[2].trim()) cur.bodyLines.push(b[2]); continue; }
      const kv = line.match(/^\s*([^:：\s]+)\s*[:：]\s*(.*)$/);
      if (kv && KEYS[kv[1]]) { cur[KEYS[kv[1]]] = kv[2].trim(); continue; }
      if (line.trim()) problems.push(`「中身:」の前に読めない行があります: ${line.trim().slice(0, 30)}`);
    }
    close();
    if (!ideas.length && !problems.length) problems.push("「=== 提案 ===」で始まる提案が見つかりません");
    return { ideas, problems };
  }

  let seq = 0;
  function newId(now = Date.now()) {
    seq = (seq + 1) % 1000;
    return "i" + now.toString(36) + seq.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  /** 1件の形をそろえる（足りない項目を埋め、知らない値を直す） */
  function normalizeIdea(d, now = new Date().toISOString()) {
    const o = d && typeof d === "object" ? d : {};
    return {
      id: /^[A-Za-z0-9_-]{1,60}$/.test(String(o.id || "")) ? String(o.id) : newId(),
      title: String(o.title || "").replace(/\s+/g, " ").trim().slice(0, 120),
      target: String(o.target || "").trim().slice(0, 60),
      kind: kindOf(o.kind),
      urgency: urgencyOf(o.urgency),
      why: String(o.why || "").trim().slice(0, 600),
      effort: String(o.effort || "").trim().slice(0, 60),
      body: String(o.body || "").slice(0, 6000),
      source: String(o.source || "").trim().slice(0, 80),
      status: STATUS[o.status] ? o.status : "new",
      note: String(o.note || "").slice(0, 1000),
      holdUntil: isDay(o.holdUntil) ? o.holdUntil : "",
      created: o.created || now,
      updated: o.updated || o.created || now,
      decided: isDay(o.decided) ? o.decided : "",
      handed: isDay(o.handed) ? o.handed : "",
    };
  }

  /** 保存先の値をそろえる（初回の null も読む） */
  function normalizeStore(v) {
    const o = v && typeof v === "object" ? v : {};
    const seen = new Set();
    const ideas = (Array.isArray(o.ideas) ? o.ideas : []).map((d) => normalizeIdea(d)).filter((d) => {
      if (!d.title || seen.has(d.id)) return false;
      seen.add(d.id);
      return true;
    });
    return { v: 1, ideas };
  }

  const flat = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/[\s、。・,.!！?？「」『』（）()]+/g, "");
  const keyOf = (d) => `${flat(d.target)}|${flat(d.title)}`;

  /** 取り込む。同じ id・同じ対象と題のものは足さない → {store, added, skipped} */
  function addIdeas(store, incoming, now = new Date().toISOString()) {
    const s = normalizeStore(store);
    const ids = new Set(s.ideas.map((d) => d.id));
    const keys = new Set(s.ideas.map(keyOf));
    let added = 0, skipped = 0;
    for (const raw of incoming) {
      const d = normalizeIdea({ ...raw, status: "new", created: now, updated: now, decided: "", handed: "", holdUntil: "" }, now);
      if (!d.title || (raw.id && ids.has(raw.id)) || keys.has(keyOf(d))) { skipped++; continue; }
      if (ids.has(d.id)) d.id = newId();
      ids.add(d.id); keys.add(keyOf(d));
      s.ideas.unshift(d);
      added++;
    }
    return { store: s, added, skipped };
  }

  /** 見直す日が来た保留（日付なしの保留は数えない） */
  function dueHolds(store, today) {
    return normalizeStore(store).ideas.filter((d) => d.status === "hold" && d.holdUntil && d.holdUntil <= today);
  }

  /** 並べる順: 未決は急ぎ→新しい順、保留は見直す日の早い順、ほか（進める・見送り・済み）は決めた日の新しい順 */
  function sorted(ideas, status) {
    const list = ideas.filter((d) => d.status === status);
    if (status === "new") return list.sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || String(b.created).localeCompare(String(a.created)));
    if (status === "hold") return list.sort((a, b) => (a.holdUntil || "9999").localeCompare(b.holdUntil || "9999") || String(b.updated).localeCompare(String(a.updated)));
    return list.sort((a, b) => String(b.decided || b.updated).localeCompare(String(a.decided || a.updated)));
  }

  function line(d) {
    const tags = [d.target, KIND[d.kind], URGENCY[d.urgency], d.effort && `手間 ${d.effort}`].filter(Boolean).join("・");
    return `- ${d.title}（${tags}）`;
  }

  const EXPORT_MAX = 3800;   // チャットの欄に貼れる長さ

  /** 決めたことを AI に渡す文にする。渡していない「進める」と、見送り・保留の理由 → {text, goIds, left}
   *  target を渡すと、その対象の提案だけにする。長くて入らない「進める」は goIds に入れず（渡したことにしない）、left に数を返す */
  function exportDecisions(store, { today, days = 30, target = null } = {}) {
    const s = normalizeStore(store);
    const ideas = target ? s.ideas.filter((d) => d.target === target) : s.ideas;
    const since = today ? new Date(Date.parse(today + "T00:00:00Z") - days * 86400000).toISOString().slice(0, 10) : "";
    const go = sorted(ideas, "go").filter((d) => !d.handed);
    const drop = sorted(ideas, "drop").filter((d) => !since || (d.decided || "") >= since);
    const hold = sorted(ideas, "hold");
    const done = sorted(ideas, "done").filter((d) => !since || (d.decided || "") >= since);
    const out = [`提案箱で決めたことです${target ? `（対象: ${target} の分だけ）` : ""}。進めるものは、まず段取りと影響を見せてください。私の OK のあとで作業し、マージ・公開・送信は私がします。`];
    const goIds = [];
    let left = 0;
    out.push("", "## 進める");
    for (const d of go) {
      const block = [line(d)];
      if (d.why) block.push(`  理由: ${d.why.replace(/\s+/g, " ")}`);
      if (d.note) block.push(`  私のメモ: ${d.note.replace(/\s+/g, " ")}`);
      if (d.body) block.push(...d.body.split("\n").slice(0, 12).map((l) => `  ${l}`));
      // 「ほか N件」の1行の分をあけておく。入らなかった提案は渡したことにせず、次のコピーに回す
      // 最初の1件は長くても入れる（切れても渡す）。2件目からは入りきるものだけ
      if (left || (goIds.length && [...out, ...block].join("\n").length > EXPORT_MAX - 60)) { left++; continue; }
      out.push(...block);
      goIds.push(d.id);
    }
    if (left) out.push(`- ほか${left}件は長くて入らないので、次にコピーするときに渡します`);
    if (!go.length) out.push("- まだありません（すでに渡したものは入れていません）");
    if (hold.length) {
      out.push("", "## 保留（今は手を付けない）");
      for (const d of hold) out.push(`${line(d)}${d.holdUntil ? ` 見直す日 ${d.holdUntil}` : ""}${d.note ? ` — ${d.note.replace(/\s+/g, " ")}` : ""}`);
    }
    if (drop.length) {
      out.push("", `## 見送り${days ? `（直近${days}日）` : ""}。同じ提案はくり返さないでください`);
      for (const d of drop) out.push(`${line(d)}${d.note ? ` — ${d.note.replace(/\s+/g, " ")}` : ""}`);
    }
    if (done.length) {
      out.push("", `## 済み${days ? `（直近${days}日）` : ""}。もう提案しないでください`);
      for (const d of done) out.push(`${line(d)}${d.note ? ` — ${d.note.replace(/\s+/g, " ")}` : ""}`);
    }
    return { text: out.join("\n").slice(0, EXPORT_MAX), goIds, left };
  }

  /** 保存先が大きいとき、古い見送り・済み・渡したものから順に本文を外す → {store, trimmed} */
  function compact(store) {
    const s = normalizeStore(store);
    const size = () => (typeof TextEncoder !== "undefined" ? new TextEncoder().encode(JSON.stringify(s)).length : JSON.stringify(s).length * 3);
    let trimmed = 0;
    if (size() <= STORE_SOFT_LIMIT) return { store: s, trimmed };
    const order = [...s.ideas].filter((d) => d.body && (d.status === "drop" || d.status === "done" || d.handed))
      .sort((a, b) => String(a.updated).localeCompare(String(b.updated)));
    for (const d of order) {
      d.body = "";
      trimmed++;
      if (size() <= STORE_SOFT_LIMIT) break;
    }
    return { store: s, trimmed };
  }

  return { STATUS, KIND, URGENCY, kindOf, urgencyOf, parseBlocks, normalizeIdea, normalizeStore, addIdeas, dueHolds, sorted, exportDecisions, compact, newId };
});
