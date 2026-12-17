"use strict";
const SecurityGitHub = (() => {
  const e = DSUI.esc, M = SecurityReview;
  const reasons = {
    disabled:"Dependabot alerts が無効です。管理者が GitHub 側で有効にしてから再取得してください。",
    missing:"この PC に GitHub CLI が見つかりません。",
    auth:"GitHub CLI のログインと Dependabot alerts の読み取り権限を確認してください。",
    offline:"GitHub に接続できませんでした。通信状況を確認してください。",
    limited:"GitHub の利用上限に達しました。",
    invalid:"GitHub の応答を確認できませんでした。",
    not_found:"リポジトリ名とアクセス権を確認してください。",
    pending:"初回の取得待ちです。",
    partial:"更新順に80件を取得。残りは GitHub で確認してください。"
  };
  const stamp = t => new Date(t).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
  let links = null;
  const get = id => links && Object.hasOwn(links,id) ? links[id] : null;
  function status(source, code) {
    const label = code ? "CodeQL" : "Dependabot";
    const errors = code ? {auth:"読み取り権限を確認してください。", disabled:"コードスキャンが無効です。",
      unverified:"検査の成功を確認できません。", partial:"一部取得・総数未確認"} : {};
    const message = source.status === "ok" ? "未解決 " + source.rows.length + "件" :
      errors[source.status] || reasons[source.status] || "未確認";
    return label + " " + message + (source.next ? " · " + (Date.parse(source.next) <= Date.now() ?
      "取得予定を超過" : "次回 " + stamp(source.next)) : "");
  }
  function summary(id) {
    const link = get(id);
    if (!link) return "";
    return [link.repo, status(link,false), link.codeql && status(link.codeql,true)].filter(Boolean).join(" ／ ");
  }
  function codeObservation(repo, row) {
    return {key:M.key("codeql",repo.toLowerCase(),row.number), kind:"GitHub CodeQL", ref:row.rule,
      title:row.title || row.rule, component:"CodeQL #" + row.number, severity:row.severity,
      githubRepo:repo, location:row.path + (row.line ? ":" + row.line : ""),
      url:"https://github.com/" + repo + "/security/code-scanning/" + row.number};
  }
  function observation(repo, row) {
    const ref = row.ghsa || row.cve || "#" + row.number;
    return {key:M.key("github",repo.toLowerCase(),row.number), kind:"GitHub Dependabot", ref,
      title:row.summary || row.package + " の依存関係を確認", component:row.package, eco:row.ecosystem,
      cve:M.cvePattern.test(row.cve) ? row.cve : "", severity:row.severity, fix:row.fix,
      githubRepo:repo, location:repo + " #" + row.number, url:"https://github.com/" + repo + "/security/dependabot/" + row.number};
  }
  function applySource(state, a, repo, snapshot, code) {
    const marker = code ? "codeqlApplied" : "githubApplied";
    if (!snapshot?.observed || state[marker]?.[a.id] === snapshot.observed) return false;
    const source = code ? "GitHub CodeQL" : "GitHub Dependabot";
    const observations = snapshot.rows.map(row => code ? codeObservation(repo,row) : observation(repo,row));
    const keys = new Set(observations.map(o => o.key));
    const incomplete = snapshot.snapshotStatus !== "ok";
    for (const f of state.findings) {
      if (f.assetId !== a.id || f.kind !== source || f.githubRepo?.toLowerCase() !== repo.toLowerCase()) continue;
      if (keys.has(f.key)) delete f.githubAbsent;
      else if (!incomplete) f.githubAbsent = snapshot.observed;
    }
    if (code) {
      const rank = o => SecurityGuidance.levels.indexOf(SecurityGuidance.severity(o).level);
      observations.sort((a,b) => rank(a) - rank(b));
    }
    const notes = incomplete ? [code ? "CodeQL は一部取得です。総数は GitHub で確認してください。" : reasons.partial] : [];
    M.recordRun(state,a,{at:snapshot.observed, observed:snapshot.observed, source, scope:repo,
      notes, incomplete, observations});
    (state[marker] ||= {})[a.id] = snapshot.observed;
    return true;
  }
  function apply(state) {
    let changed = false;
    for (const a of state.assets) {
      const link = get(a.id);
      if (!link) continue;
      if (applySource(state,a,link.repo,link,false)) changed = true;
      if (!link.codeql?.observed || state.codeqlApplied?.[a.id] === link.codeql.observed) continue;
      // Keep room for review notes and other feeds in the shared 256 KiB ledger.
      const candidate = structuredClone(state);
      applySource(candidate,a,link.repo,link.codeql,true);
      if (new TextEncoder().encode(JSON.stringify(candidate,null,1)).length > 224 * 1024) continue;
      Object.assign(state,candidate);
      changed = true;
    }
    return changed;
  }
  async function read() {
    const result = await DayShirube.call("githubWatch.list");
    const changed = JSON.stringify(links) !== JSON.stringify(result.links);
    links = result.links;
    return changed;
  }
  function details(source, code) {
    const stale = !["ok","partial"].includes(source.status) && source.observed;
    return `<p class="hint">${e(status(source,code))}<br>${e([source.at && "最終試行 " + stamp(source.at),
      stale && "前回の取得結果を表示中（" + stamp(source.observed) + "）。最新の総数は未確認です。"].filter(Boolean).join(" · "))}</p>`;
  }
  function card(a, btn, field, state) {
    const link = get(a.id);
    const intro = '<section class="ds-card" id="github" tabindex="-1"><h2>GitHub 連携</h2>';
    if (!links) return intro + '<p class="hint">連携設定には対応版の DayShirube をこの PC で開いてください。</p></section>';
    return intro + (link ?
      `<p class="hint">${e(link.repo)} · ${link.hours === 24 ? "毎日" : "毎週"}</p>
      ${details(link,false)}
      ${link.codeql ? details(link.codeql,true) : '<p class="hint">CodeQL を追加すると、既定ブランチの検査結果を同じ間隔で取り込みます。</p>'}
      ${link.codeql?.observed && link.codeql.observed !== state.codeqlApplied?.[a.id] ?
        '<p class="error">CodeQL は一覧に未反映です。保存容量と同期状況を確認してください。GitHub で全件を確認できます。</p>' : ""}
      <div class="actions">${btn("github-refresh","今すぐ確認","primary")}${btn("github-open",link.status === "disabled" ? "GitHub の設定へ" : "Dependabot を開く","sm")}
      ${link.codeql ? btn("github-code","CodeQL を開く","sm") + btn("github-disable-codeql","CodeQL を停止","sm") : btn("github-enable-codeql","CodeQL を追加","sm")}
      ${btn("github-disconnect","連携解除","sm")}</div>` :
      `<p class="hint">GitHub の既定ブランチで Dependabot が検出した未解決の指摘を取り込みます。リポジトリへの書き込みは行いません。</p>
      ${field("リポジトリ名または GitHub の URL","github-repo","",{hint:"owner/repository",max:200})}
      <div class="watch-setup"><div id="github-frequency"></div>${btn("github-connect","GitHub と連携","primary")}</div>`) +
      '<p class="hint">この PC の GitHub CLI のログインを使います。DayShirube の起動中は、画面を閉じても取得します。1プロジェクト1件、全体で24件まで。</p></section>';
  }
  async function change(action, asset, raw, hours) {
    const link = get(asset);
    if (action === "connect" && Object.keys(links).length >= 24) throw Error("24件まで登録できます。先に不要な連携を解除してください。");
    const repo = link?.repo || raw.trim().replace(/^https:\/\/github\.com\//i,"").replace(/\/$/,"").replace(/\.git$/i,"");
    if (!/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(repo) || [".",".."].includes(repo.split("/")[1]))
      throw Error("所有者名/リポジトリ名 の形式で指定してください。");
    if (action === "code") return DayShirube.call("ui.openReference",{target:"https://github.com/" + repo + "/security/code-scanning"});
    if (action === "open") return DayShirube.call("ui.openReference", {target:"https://github.com/" + repo +
      (link.status === "disabled" ? "/settings/security_analysis" : "/security/dependabot")});
    return DayShirube.call("githubWatch.change",{action,asset,repo,hours:link?.hours || hours,revision:link?.revision});
  }
  return {read, get, summary, card, change, apply, available:() => links !== null};
})();
