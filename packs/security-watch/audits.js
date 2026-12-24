"use strict";
// The "まとめ点検" tab: what the AI checked with skills/security-watch/audit.py and pentest.py, and the permissions for a penetration test.
// group "audits": one record per target, written by the scripts. "audit-marks/all": what the owner settled. "scopes": permissions, written only here.
const SecurityAudits = (() => {
  const e = DSUI.esc;
  const levels = [["早めに", "修正や無効化を先に進めたいもの"], ["近いうちに", "次の区切りで直したいもの"], ["余裕のあるとき", "守りを厚くするもの"], ["参考", "知っておくとよいこと"]];
  const kinds = {repo:"リポジトリ", machine:"この PC", site:"サイト・API", review:"AI の確認"};
  const own = "自分で運営している", granted = "運営者から書面で許可を得た";
  const markSlot = {group:"audit-marks", key:"all"};
  let audits = [], scopes = [], marks = null, error = "", shown = "", settled = false;

  async function group(name) {
    const index = await DayShirube.call("store.list", {group:name});
    const rows = await Promise.all(Object.keys(index).map(async key => [key, await DayShirube.call("store.get", {group:name, key})]));
    return rows.filter(([, value]) => value && typeof value === "object");
  }
  /** Returns whether anything changed, so that an unchanged screen keeps its open rows. */
  async function read() {
    const before = JSON.stringify([error, audits, scopes, marks]);
    error = "";
    try {
      const [a, s, m] = await Promise.all([group("audits"), group("scopes"), DayShirube.call("store.get", markSlot)]);
      audits = a.filter(([, v]) => v.schema === 1 && Array.isArray(v.findings) && Array.isArray(v.checks))
        .map(([key, v]) => ({...v, key})).sort((x, y) => y.at.localeCompare(x.at));
      scopes = s.map(([key, v]) => ({...v, key})).sort((x, y) => String(x.name).localeCompare(String(y.name), "ja"));
      marks = m;
    } catch (cause) { error = cause.message || "記録を読めません"; }
    return before !== JSON.stringify([error, audits, scopes, marks]);
  }
  const mark = f => { const m = marks?.[f.key]; return m && (!m.until || m.until >= DSUI.today()) ? m : null; };
  const rows = () => audits.filter(a => !shown || a.key === shown).flatMap(a => a.findings.map(f => ({f, a})));
  const open = () => audits.flatMap(a => a.findings).filter(f => !mark(f) && f.level < 2).length;
  const time = at => new Date(at).toLocaleString("ja-JP", {month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"});
  const button = (act, label, cls = "", id = "") => `<button type="button" class="ds-btn ${cls}" data-act="${act}" data-id="${e(id)}">${e(label)}</button>`;

  function finding({f, a}) {
    const m = mark(f);
    return `<details class="audit-row"><summary><span class="sev sev-${f.level}">${levels[f.level][0]}</span><span class="body"><b>${e(f.title)}</b>
      <span class="meta">${e([a.name, m ? m.state : "", f.where].filter(Boolean).join(" · "))}</span></span></summary>
      <dl class="steps"><dt>理由</dt><dd>${e(f.why)}</dd><dt>次の一手</dt><dd>${e(f.action)}</dd>${f.proof ? `<dt>確かめたこと</dt><dd>${e(f.proof)}</dd>` : ""}
      ${m ? `<dt>判断</dt><dd>${e([m.state, m.reason, m.until && "見直し " + m.until].filter(Boolean).join(" · "))}</dd>` : ""}</dl>
      <div class="actions">${button("audit-fix", "AI に直してもらう", "sm primary", f.key)}${button("audit-mark", m ? "判断を変える" : "判断を記録", "sm", f.key)}
      ${f.url ? button("audit-source", "出典を開く", "sm", f.key) : ""}<span class="meta">${e(f.ref)}</span></div></details>`;
  }
  function target(a) {
    const missing = a.checks.filter(c => c.status === "failed" || c.status === "skipped");
    const left = a.findings.filter(f => !mark(f)), counts = levels.map((_, n) => left.filter(f => f.level === n).length);
    return `<article class="audit-target${a.key === shown ? " on" : ""}"><button type="button" class="audit-pick" data-act="audit-show" data-id="${e(a.key)}" aria-pressed="${a.key === shown}">
      <small>${kinds[a.kind] || ""} · ${e(time(a.at))}</small><b>${e(a.name)}</b>
      <span class="audit-counts">${counts.map((n, i) => n ? `<span class="sev sev-${i}">${levels[i][0]} ${n}</span>` : "").join("") || '<span class="meta">残っている指摘なし</span>'}</span></button>
      ${missing.length ? `<details class="audit-missing"><summary>確認できていない範囲 ${missing.length}</summary><ul>${missing.map(c => `<li><b>${e(c.name)}</b> ${e(c.note)}</li>`).join("")}</ul></details>` : ""}
      ${a.gone?.length ? `<p class="meta">前回から消えた指摘 ${a.gone.length}件</p>` : ""}
      ${a.kind === "review" ? "" : button("audit-again", "もう一度点検", "sm", a.key)}</article>`;
  }
  function scope(t) {
    const late = !t.until || t.until < DSUI.today();
    return `<div class="log"><div><b>${e(t.name)}</b><small class="meta">${e([t.url, t.env, t.level].join(" · "))}</small>
      <small class="meta${late ? " audit-late" : ""}">${late ? "許可の期限切れ" : e("許可 " + t.until + " まで")}</small></div>
      <div class="actions">${button("scope-edit", "直す", "sm", t.key)}${late ? "" : button("scope-run", "テストを頼む", "sm primary", t.key)}</div></div>`;
  }
  function draw(el) {
    if (error) { el.innerHTML = `<section class="ds-card"><h2>記録を読めません</h2><p class="hint">${e(error)}</p>${button("audit-reload", "再試行", "sm")}</section>`; return; }
    if (shown && !audits.some(a => a.key === shown)) shown = "";
    const all = rows(), done = all.filter(x => mark(x.f)), left = all.filter(x => !mark(x.f));
    const list = levels.map(([name, note], n) => {
      const part = left.filter(x => x.f.level === n);
      return part.length ? `<section class="audit-level"><h3>${name} <span class="meta">${part.length}件 · ${note}</span></h3>${part.map(finding).join("")}</section>` : "";
    }).join("");
    el.innerHTML = `<section class="ds-card audit-start"><div class="audit-asks">
        ${ask("audit-repo", "リポジトリを点検", "部品・秘密の値・自動処理・GitHub の設定")}${ask("audit-machine", "この PC を点検", "更新・ファイアウォール・暗号化・開いた入口")}
        ${ask("audit-review", "コードを読んで確認", "認証・権限・入力の扱いを AI が確かめる")}${ask("scope-new", "侵入テスト", "許可した自分のサイトや API を外から試す")}</div>
        <p class="meta">ボタンを押すと、AI への依頼文がチャットの下書きに入ります。点検は読み取りだけで、結果はここに並びます。</p></section>
      ${audits.length ? `<div class="audit-targets">${audits.map(target).join("")}</div>` : ""}
      ${audits.length ? `<section class="ds-card" id="audit-list"><div class="section-head"><h2>優先する順</h2><div class="actions">${shown ? button("audit-show", "すべての対象を表示", "sm", shown) : ""}${button("audit-ask", "この一覧を AI と相談", "sm")}</div></div>
        ${list || '<p class="empty">判断が残っている指摘はありません。確認できていない範囲は、対象ごとの欄で分かります。</p>'}
        ${done.length ? `<details class="audit-done" ${settled ? "open" : ""}><summary>判断を済ませた指摘 ${done.length}件</summary>${done.map(finding).join("")}</details>` : ""}</section>`
        : DSUI.empty({title:"まだ点検していません", body:"上の4つから選ぶと、AI が調べて、直す順に並べます。"})}
      <section class="ds-card" id="audit-scopes"><div class="section-head"><h2>侵入テストの対象</h2>${button("scope-new", "対象を登録", "sm")}</div>
        <p class="hint">登録した対象だけを、期限の間だけ調べます。ログインの試行、大量の要求、データの変更はしません。この PC の中で動かしているサーバーは、登録なしで頼めます。</p>
        ${scopes.map(scope).join("") || '<p class="empty">登録した対象がここに並びます。</p>'}</section>`;
    el.querySelector(".audit-done")?.addEventListener("toggle", event => { settled = event.target.open; });
  }
  const ask = (act, title, note) => `<button type="button" class="audit-ask" data-act="${act}"><b>${title}</b><small>${note}</small></button>`;

  async function saveMark(f, value) {
    const before = await DayShirube.call("store.get", markSlot);
    const next = {...before};
    if (value) next[f.key] = value; else delete next[f.key];
    await DayShirube.call("store.set", {...markSlot, value:next, expected:before});
    marks = next;
  }
  function markForm(f) {
    const old = marks?.[f.key];
    return DSUI.dialog({title:"判断を記録", body:f.title,
      fields:[{name:"state", label:"判断", type:"select", options:["影響なし", "受け入れる", "別の場所で対応中"].map(x => ({value:x, label:x}))},
        {name:"reason", label:"理由", type:"textarea", rows:3, required:true, maxlength:500, placeholder:"例　開発用で、外からは届かない"},
        {name:"until", label:"見直す日", type:"date", required:true, min:DSUI.today()}],
      values:old || {state:"影響なし", until:DSUI.date.addDays(DSUI.today(), 90)}, ok:"判断を保存",
      onSave:async v => {
        if (!v.reason.trim()) throw Error("理由を書いてください。");
        await saveMark(f, {state:v.state, reason:v.reason.trim(), until:v.until, at:new Date().toISOString()});
        return true;
      },
      more:old ? {label:"判断を取り消す", confirm:"この指摘を、優先する順の一覧に戻しますか？"} : undefined, onMore:() => saveMark(f, null).then(() => true)});
  }
  function scopeForm(old) {
    const limit = DSUI.date.addDays(DSUI.today(), 365);
    return DSUI.dialog({title:old ? "侵入テストの対象を直す" : "侵入テストの対象を登録",
      body:"許可のない相手を調べると、法律や規約に触れます。自分で運営しているか、許可を得た対象だけを登録してください。",
      fields:[{name:"name", label:"名前", required:true, maxlength:80, placeholder:"例　予約サイト（検証）"},
        {name:"url", label:"調べる URL", required:true, maxlength:300, placeholder:"https://dev.example.com/"},
        {row:[{name:"env", label:"環境", type:"select", options:["検証", "開発", "本番"].map(x => ({value:x, label:x}))},
          {name:"level", label:"調べ方", type:"select", options:[{value:"見るだけ", label:"見るだけ（通信と画面の設定）"}, {value:"試す", label:"試す（弱点を探す要求も送る）"}]}]},
        {name:"basis", label:"許可の根拠", type:"select", options:[own, granted].map(x => ({value:x, label:x}))},
        {name:"proof", label:"許可の記録（許可を得た場合は必須）", maxlength:300, placeholder:"例　12/20 のメールで運営会社の担当から"},
        {name:"until", label:"許可の期限（1年以内）", type:"date", required:true, min:DSUI.today(), max:limit},
        {name:"authPaths", label:"ログインが必要なはずの場所（1行に1つ、10個まで）", type:"textarea", rows:3, maxlength:1200, placeholder:"/admin\n/api/members"},
        {name:"confirmed", label:"この対象を調べる許可があることを確かめました", type:"check", required:true}],
      values:old ? {...old, authPaths:(old.authPaths || []).join("\n"), confirmed:false} : {env:"検証", level:"見るだけ", basis:own, until:DSUI.date.addDays(DSUI.today(), 30)}, ok:"登録",
      onSave:async v => {
        let url;
        try { url = new URL(v.url.trim()); } catch { throw Error("https:// から始まる URL を書いてください。"); }
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw Error("https:// から始まる URL を書いてください。ログイン情報は入れません。");
        if (v.basis === granted && !v.proof.trim()) throw Error("許可の記録（相手・日付・範囲）を書いてください。");
        if (v.until < DSUI.today() || v.until > limit) throw Error("期限は、今日から1年以内にしてください。");
        const paths = v.authPaths.split("\n").map(x => x.trim()).filter(Boolean);
        if (paths.length > 10 || paths.some(p => !/^\/(?!\/)[\x21-\x7e]{0,300}$/.test(p) || p.includes("#"))) throw Error("場所は / から始まる半角で、10個までにしてください。");
        if (!v.confirmed) throw Error("許可があることを確かめてください。");
        const {name, env, level, basis} = v, key = old?.key || crypto.randomUUID();
        const value = {name:name.trim(), url:url.href, env, level, basis, proof:v.proof.trim(), until:v.until, authPaths:paths, confirmed:true, confirmedAt:new Date().toISOString()};
        value.index = {name:value.name, url:value.url, until:value.until};
        const before = await DayShirube.call("store.get", {group:"scopes", key});
        await DayShirube.call("store.set", {group:"scopes", key, value, expected:before});
        await read(); return true;
      },
      more:old ? {label:"対象を外す", danger:true, confirm:"この対象の許可を消しますか？点検の記録は残ります。"} : undefined,
      onMore:async () => {
        await DayShirube.call("store.set", {group:"scopes", key:old.key, value:null, expected:await DayShirube.call("store.get", {group:"scopes", key:old.key})});
        await read(); return true;
      }});
  }
  const say = text => DayShirube.call("chat.draft", {text:DSUI.t(text)});
  const pack = "セキュリティ確認パックの手順で、";
  /** Returns "draw" when the tab must be drawn again. */
  async function action(name, id) {
    const hit = audits.flatMap(a => a.findings.map(f => ({f, a}))).find(x => x.f.key === id), a = audits.find(x => x.key === id), t = scopes.find(x => x.key === id);
    switch (name) {
      case "audit-reload": await read(); return "draw";
      case "audit-show": shown = shown === id ? "" : id; return "draw";
      case "audit-repo": return void await say(pack + "リポジトリを点検してください。点検できるリポジトリを一覧で見せて、対象を確かめてから始めてください。");
      case "audit-machine": return void await say(pack + "この PC を点検してください。設定は変えず、直す順に教えてください。");
      case "audit-review": return void await say(pack + "コードを読んで、認証・権限・入力の扱いの弱点を確かめてください。先に、対象のリポジトリと見る範囲を相談してください。");
      case "audit-ask": return void await say(pack + "まとめ点検の結果を読み、先に直すものと理由、確認できていない範囲を短く教えてください。");
      case "audit-again": return void (a && await say(pack + (a.kind === "machine" ? "この PC をもう一度点検して、前回との違いを教えてください。" :
        a.kind === "site" ? "侵入テストの対象「" + a.name + "」（" + a.place + "）をもう一度調べて、前回との違いを教えてください。" :
          "リポジトリ「" + a.name + "」（" + a.place + "）をもう一度点検して、前回との違いを教えてください。")));
      case "audit-fix": return void (hit && await say(pack + "まとめ点検の指摘 " + id + "（" + hit.a.name + "）を確かめ、直し方と影響を説明してから直してください。直した後に、もう一度点検してください。"));
      case "audit-source": return void (hit?.f.url && await DayShirube.call("ui.openReference", {target:hit.f.url}));
      case "audit-mark": if (hit) await markForm(hit.f); return "draw";
      case "scope-new": await scopeForm(null); return "draw";
      case "scope-edit": if (t) await scopeForm(t); return "draw";
      case "scope-run": return void (t && await say(pack + "侵入テストの対象 " + id + "（" + t.name + "）を調べてください。始める前に、送る内容を見せてください。"));
    }
  }
  return {read, draw, action, open, handles:name => /^(audit|scope)-/.test(name)};
})();
