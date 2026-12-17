"use strict";
const SecurityDashboard = (() => {
  const e = DSUI.esc;
  const stamp = value => new Date(value).toLocaleString("ja-JP", {month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"});
  const open = (act, text, id = "", cls = "sm") =>
    `<button class="ds-btn ${cls}" data-act="${act}" data-id="${e(id)}">${e(text)}</button>`;
  function coverage(state, id, available) {
    const watches = (state.watches || []).filter(w => w.assetId === id && w.enabled);
    const current = watches.map(w => w.result?.revision === w.revision ? w.result : null).filter(Boolean);
    const success = current.filter(r => r.status === "ok");
    const late = current.filter(r => Date.parse(r.next) <= Date.now()).length;
    const pending = watches.length - current.length, failed = current.length - success.length;
    const next = current.map(r => r.next).filter(Boolean).sort()[0];
    const times = current.map(r => r.at).sort();
    const schedule = !watches.length ? "定期チェックなし" : [
      success.length + " / " + watches.length + " 部品で照会成功",
      failed && failed + "件は一部取得・失敗", pending && pending + "件は取得待ち",
      !available ? "定期取得を利用できません" : late ? late + "件は予定時刻を超過" : next && "次回 " + stamp(next)
    ].filter(Boolean).join(" · ");
    const runs = state.runs.filter(r => r.assetId === id);
    const recent = runs.filter(r => r.source !== "OSV 定期");
    const concerns = recent.filter((r, i) => (r.incomplete || r.notes?.length) &&
      !recent.slice(0, i).some(newer => (r.query || r.source?.startsWith("GitHub ") && r.source === newer.source) && newer.scope === r.scope));
    const trouble = failed || late || (watches.length && !available) || concerns.length;
    const total = success.reduce((sum, r) => sum + r.count, 0);
    const scope = watches.length && success.length === watches.length ?
      "登録した" + watches.length + "部品の固定版に該当する告知 " + total + "件" : "";
    const link = SecurityGitHub.get(id);
    const github = SecurityGitHub.summary(id);
    const githubIssue = link && (link.status !== "ok" || Date.parse(link.next) <= Date.now() || link.observed !== state.githubApplied?.[id] ||
      (link.codeql && (link.codeql.status !== "ok" || Date.parse(link.codeql.next) <= Date.now() || link.codeql.observed !== state.codeqlApplied?.[id])));
    return { schedule, scope, trouble: trouble || githubIssue, pending, runs, concerns, times, watches, github, githubIssue };
  }
  function recommendation(c, active, records) {
    const top = active[0];
    if (top && top.q[0] < 4) return [
      top.p ? top.p.code + "　" + top.p.label : top.q[0] < 2 ? "優先して確認　" + active.filter(x => x.q[0] < 2).length + "件" : "次に確認する指摘",
      (top.p && top.q[1] === top.p.label ? "" : top.q[1] + "　") + top.f.title, open("review", "影響と対処を見る", top.f.id, "primary")];
    if (c.githubIssue) return ["GitHub の確認が必要です", c.github, open("github", "連携状況を見る", "", "primary")];
    if (c.trouble) return ["確認できていない範囲があります", c.concerns.length ? "直近の検査履歴に注意事項があります。対象外や失敗の理由を確認してください。" : c.schedule, open("history", "取得状況を見る", "", "primary")];
    if (c.pending) return ["定期チェックの結果を待っています", c.schedule, open("history", "登録した部品を見る")];
    if (top) return ["保留中の指摘が " + active.length + " 件あります", top.f.title, open("review", "見直し日を確認", top.f.id)];
    if (!c.runs.length && !c.scope && !records) return ["最初のチェックを始めましょう", "フォルダを選んでコードを点検するか、利用中の部品を登録します。", open("intake", "スキャン方法を選ぶ", "", "primary")];
    const r = c.runs[0];
    return [records ? "対応が残っている指摘はありません" : "現在の指摘は 0 件です",
      c.scope || (r ? r.source + " · " + r.scope + "（検査した範囲のみ）" : "登録された指摘のうち、対応が必要なものはありません。"),
      open("intake", "追加でスキャン", "", "primary")];
  }
  function priorities(active) {
    const ranked = active.filter(x => x.p);
    if (!ranked.length) return "";
    const tiles = SecurityReview.priorityLabels.map((label, i) => {
      const n = ranked.filter(x => x.p.level === i).length;
      return `<button type="button" data-act="priority" data-id="P${i}" style="--priority:var(--band${i})"${n ? "" : " disabled"}>
        <span><b>P${i}</b> ${e(label)}</span><strong>${n}<small>件</small></strong></button>`;
    });
    return `<section class="ds-card priorities" aria-label="CodeQL の優先順位">
      <div class="section-head"><h3>CodeQL の優先順位</h3><span class="meta">緊急・高の残り ${ranked.length}件</span></div>
      <div class="priority-grid">${tiles.join("")}</div>
      <details><summary>優先順位の決め方</summary><p class="hint">確認順の目安です。緊急は P0、高は原則 P1。文字列処理・正規表現の一部は P2、テスト・資料・同梱ライブラリは P3 です。高で影響ありと記録した場合は P1 に上げます。完了・影響なしは件数に含めません。</p></details>
    </section>`;
  }
  function breakdown(active) {
    let start = 0;
    const segments = [];
    const rows = SecurityGuidance.levels.map((level, i) => {
      const n = active.filter(x => SecurityGuidance.severity(x.f).level === level).length;
      const end = start + n * 100 / (active.length || 1);
      if (n) segments.push(`var(--band${i}) ${start}% ${end}%`);
      start = end;
      return `<button data-act="severity" data-id="${e(level)}"><i style="background:var(--band${i})"></i>${e(level)}<b>${n}</b></button>`;
    }).join("");
    return `<section class="ds-card"><div class="section-head"><h3>対応が残る指摘</h3>${open("to-queue","一覧へ")}</div>
      <div class="breakdown"><div class="ring" style="background:${segments.length ? "conic-gradient(" + segments.join(",") + ")" : "var(--line)"}"><div><strong>${active.length}</strong>件</div></div>
      <div class="legend">${rows}</div></div></section>`;
  }
  function overview(c, ordered, unchecked, canWatch) {
    const active = ordered.filter(x => x.q[0] < 5);
    const [title, body, action] = recommendation(c, active, ordered.length);
    const last = c.runs[0];
    const when = c.times.length ? "最終試行 " + stamp(c.times.at(-1)) : "";
    return `<div class="stack">
      <section class="ds-card lead"><div><span class="eyebrow">${last ? "直近の照会・取込　" + e(stamp(last.at)) : "照会・取込の履歴なし"}</span>
      <h2>${e(title)}</h2><p>${e(body)}</p></div>${action}</section>
      ${priorities(active)}
      <div class="duo">${breakdown(active)}
      <section class="ds-card"><div class="section-head"><h3>チェック範囲</h3>${open("report","対応サマリー")}</div>
      <button class="scope" data-act="github"><b>GitHub · Dependabot / CodeQL</b><span>${e(c.github || (SecurityGitHub.available() ? "リポジトリを連携する" : "この画面では連携状況を確認できません"))}</span></button>
      <button class="scope" data-act="history"><b>公開部品の定期チェック</b><span>${e(c.schedule)}</span><small>${e([when,c.scope].filter(Boolean).join(" · "))}</small></button>
      <button class="scope" data-act="history"><b>スキャン・取込履歴</b><span>${e(c.concerns.length ? "注意事項あり " + c.concerns.length + "件" : last ? last.source + " · " + last.scope : "未実施")}</span></button>
      <button class="scope" data-act="controls"><b>基本点検</b><span>未点検 ${unchecked} / ${SecurityReview.controls.length} 領域</span></button></section></div>
      ${active.length ? `<section class="ds-card"><div class="section-head"><h3>優先順に確認</h3>${open("to-queue","対応を管理")}</div>
      ${SecurityGroups.collect(active).slice(0,3).map(SecurityGroups.preview).join("")}</section>` : ""}
      <p class="meta">登録した版と実施した検査の結果です。クラウドの構成や配備版の変更は自動で検出しません。${!canWatch && c.watches.length ? " 定期取得は編集モードで確認してください。" : ""}</p>
      </div>`;
  }
  function projects(state, available) {
    return `<section class="ds-card"><div class="section-head"><h2>すべてのプロジェクト</h2>${open("asset-new","追加","", "primary")}</div>` +
      state.assets.map(a => {
        const c = coverage(state,a.id,available);
        const items = state.findings.filter(f => f.assetId === a.id);
        const ranks = items.map(f => SecurityReview.queue(f,a,DSUI.today())[0]);
        const urgent = items.filter((f,i) => ranks[i] < 5 && SecurityReview.priority(f)?.level === 0).length;
        return `<button class="scope" data-act="project" data-id="${e(a.id)}"><b>${e(a.name)} · ${e(a.env)}　${urgent ? "P0 " + urgent + "件 ／ " : ""}優先 ${ranks.filter(n => n < 2).length}件 ／ 残り ${ranks.filter(n => n < 5).length}件</b>
        <span>${e([a.exposure, a.owner, c.github, c.schedule, c.trouble ? "確認が必要" : c.runs.length ? "最終 " + stamp(c.runs[0].at) : "検査履歴なし"].filter(Boolean).join(" · "))}</span></button>`;
      }).join("") + "</section>";
  }
  return {coverage, overview, projects};
})();
