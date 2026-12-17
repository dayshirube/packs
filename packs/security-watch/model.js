"use strict";
const SecurityReview = (() => {
  const controls = [
    ["scope", "資産・責任者・委託先", "本番で使う製品・版、重要データ、委託先、担当者を資産台帳と照合します。"],
    ["identity", "認証・権限", "多要素認証、退職者の無効化、管理者権限とテナント境界を確認します。"],
    ["app", "アプリ・API", "設計上の信頼境界、入力検証、セッション、認可、利用制限をコードレビューと既存の試験結果で確かめます。"],
    ["dependencies", "依存部品・SBOM", "直接・間接依存、サポート終了、配備版を部品表と公式告知に突き合わせます。"],
    ["delivery", "ビルド・配布", "CI/CD の権限、署名と配布物の由来、保護された変更手順を確認します。"],
    ["cloud", "クラウド・コンテナ", "公開範囲、IaC の設定差分、配備イメージと端末・OSの更新記録を確認します。"],
    ["secrets", "秘密情報・個人データ", "鍵の保管と失効、暗号化、保持・削除、アクセス記録を確認します。証跡には秘密の値を含めません。"],
    ["monitor", "ログ・検知", "認証・管理操作の記録、保管期間、通知が担当者に届いた記録を確認します。"],
    ["incident", "事故対応・連絡", "初動担当、連絡先、委託先との分担と、直近の机上訓練の結果を確認します。"],
    ["recovery", "バックアップ・復旧", "復旧目標、隔離したバックアップ、復元訓練の結果と所要時間を確認します。"],
    ["ai", "生成AI・エージェント", "外部入力の指示、送信データ、出力の検証、ツール権限、重要操作の承認と利用上限を確認します。"],
    ["people", "端末・メール・教育", "端末保護、フィッシングの報告経路、従業員・管理者への教育記録を確認します。"],
  ];
  const impacts = ["未判定", "影響あり", "影響なし"];
  const phases = ["未着手", "対応中", "再確認待ち", "完了", "期限付き保留"];
  const outcomes = ["未点検", "確認済み", "要対応", "対象外"];
  const cvePattern = /^CVE-\d{4}-\d{4,}$/i;
  const clip = (v, n = 180) => typeof v === "string" ? v.trim().slice(0, n) : "";
  const key = (...parts) => JSON.stringify(parts);
  const empty = () => ({ schema: 1, assets: [], findings: [], checks: {}, runs: [], watches: [] });
  function verifiedUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
    } catch { return ""; }
  }
  function makeFinding(observation, asset, now) {
    return { ...observation, id: crypto.randomUUID(), assetId: asset.id, first: now, last: now,
      impact: "未判定", phase: "未着手", owner: asset.owner, due: "", decision: "", action: "", verification: "" };
  }
  function recordReview(finding, fields, at) {
    if (Object.entries(fields).every(([name, value]) => (finding[name] ?? "") === value)) return;
    if (finding.reviewedAt) {
      const previous = {};
      for (const name of ["impact", "phase", "decision", "action", "owner", "due", "verification", "cvss", "cvssVersion", "reviewedAt"]) previous[name] = finding[name] || "";
      (finding.history ||= []).push(previous);
    }
    Object.assign(finding, fields, { reviewedAt: at });
  }
  function recordRun(state, asset, run) {
    let added = 0;
    const matches = new Map();
    for (const obs of run.observations) {
      const time = obs.observed || run.observed || run.at;
      const aliases = new Set([obs.ref, ...(obs.aliases || [])]);
      const found = state.findings.find(f => f.assetId === asset.id && (f.key === obs.key ||
        (f.kind === "依存部品" && obs.kind === f.kind && f.component === obs.component && f.version === obs.version &&
         (!f.eco || !obs.eco || f.eco === obs.eco) && [f.ref, ...(f.aliases || [])].some(id => aliases.has(id)))));
      if (!found) {
        const fresh = makeFinding(obs, asset, time);
        state.findings.push(fresh); matches.set(fresh.id, fresh);
        added++;
      } else if (time >= found.last) {
        found.last = time;
        if (obs.kind === "GitHub CodeQL") Object.assign(found, obs);
        if (!found.cve && obs.cve) found.cve = obs.cve;
        if (!found.osvId && obs.osvId) found.osvId = obs.osvId;
        if (obs.aliases?.length) found.aliases = [...new Set([...(found.aliases || []), obs.ref, ...obs.aliases])].filter(ref => ref !== found.ref);
        if (obs.fix) found.fix = obs.fix;
        if (obs.severity) found.severity = obs.severity;
        if (obs.modified && obs.title !== obs.ref && (found.title === found.ref || obs.modified >= (found.modified || ""))) found.title = obs.title;
        if (obs.modified && obs.modified > (found.modified || "")) found.modified = obs.modified;
        if (obs.published && (!found.published || obs.published < found.published)) found.published = obs.published;
        if (obs.upstream && (!found.upstream || obs.ref === found.ref)) found.upstream = obs.upstream;
        for (const prop of ["publishedScore", "location"]) if (obs[prop]) found[prop] = obs[prop];
        for (const prop of ["cwes", "fixCandidates"]) if (obs[prop]?.length) found[prop] = obs[prop];
        if (found.phase === "完了" && (obs.observed || run.observed) && time > found.reviewedAt)
          recordReview(found, { phase: "再確認待ち", verification: "" }, time);
      }
      if (found) matches.set(found.id, found);
    }
    const { observations, ...entry } = run;
    const featured = [...matches.values()].sort((a, b) => SecurityGuidance.levels.indexOf(SecurityGuidance.severity(a).level) -
      SecurityGuidance.levels.indexOf(SecurityGuidance.severity(b).level)).slice(0, 3).map(f => f.id);
    state.runs.unshift({ ...entry, assetId: asset.id, count: observations.length, added, featured });
    state.runs.sort((a, b) => b.at.localeCompare(a.at));
    let count = 0;
    state.runs = state.runs.filter(item => item.assetId !== asset.id || ++count <= 10);
    return added;
  }
  // Derive review priority from the original CodeQL metadata, independently of local CVSS edits.
  const priorityLabels = ["最優先", "配布前", "次に確認", "利用状況を確認"];
  const secondaryRules = new Set(["js/double-escaping", "js/incomplete-sanitization",
    "js/incomplete-url-substring-sanitization", "js/tainted-format-string", "py/polynomial-redos"]);
  function priority(f) {
    if (f.kind !== "GitHub CodeQL") return null;
    const severity = String(f.severity).toLowerCase();
    const rank = (level, reason) => ({level, code:"P" + level, label:priorityLabels[level], reason});
    if (severity === "critical") return rank(0, "CodeQL が緊急と判定した指摘です。");
    if (severity !== "high") return null;
    if (f.impact === "影響あり") return rank(1, "この環境で影響が確認されています。");
    const path = String(f.location || "").replaceAll("\\","/").replace(/^\.\//, "");
    if (/^(?:tests?|docs)\/|(?:^|\/)vendor\//i.test(path))
      return rank(3, "テスト・資料・同梱ライブラリの指摘です。実データの利用や公開範囲を確認してください。");
    if (secondaryRules.has(f.ref)) return rank(2, f.ref === "py/polynomial-redos" ?
      "正規表現の処理負荷に関する指摘です。" : "文字列・URL・書式の扱いに関する指摘です。");
    if (f.ref === "py/path-injection") return rank(1, "ファイル操作が許可した範囲に収まるか、配布前に確認してください。");
    if (f.ref === "js/xss-through-dom") return rank(1, "画面での HTML 表示を配布前に確認してください。");
    if (f.ref === "py/insecure-protocol") return rank(1, "通信方式を配布前に確認してください。");
    return rank(1, "CodeQL の高深刻度の指摘です。配布前に影響を確認してください。");
  }
  function queue(f, asset, today) {
    if (f.impact === "影響なし" || f.phase === "完了") return [5, f.impact === "影響なし" ? "影響なし" : "完了"];
    if (f.due && f.due < today) return [0, f.phase === "期限付き保留" ? "保留期限超過" : "期限超過"];
    if (f.phase === "期限付き保留") return [4, "保留中"];
    if (f.intel?.kev?.listed) return [0, f.impact === "未判定" ? "悪用確認・要照合" : "悪用確認あり"];
    if (f.phase === "再確認待ち") return [1, "再確認待ち"];
    const p = priority(f);
    if (p) return [p.level, p.label];
    const high = ["High", "Critical"].includes(SecurityGuidance.severity(f).level);
    if (high && (asset.exposure === "外部公開" || asset.importance === "高")) return [1, asset.exposure === "外部公開" ? "高深刻度・外部公開" : "高深刻度・重要度が高い業務"];
    if (f.impact === "未判定") return [2, "影響を確認"];
    return [3, f.phase];
  }
  function reviewError(fields, today) {
    if (fields.impact !== "未判定" && !fields.decision) return "影響を判断した根拠を記入してください。";
    if (fields.impact === "影響なし" && fields.phase !== "未着手") return "影響なしの指摘は、対応状況を「未着手」に戻して記録してください。";
    if (fields.phase === "完了" && (fields.impact !== "影響あり" || !fields.verification)) return "完了にするには、影響ありの判断と修正後の版・再検査の証跡が必要です。";
    if (fields.phase === "期限付き保留" && (!fields.decision || !fields.owner || !fields.due || fields.due < today)) return "保留には理由、担当、今日以降の見直し日が必要です。";
    if (fields.cvss !== "" && (!/^(?:10(?:\.0)?|[0-9](?:\.\d)?)$/.test(fields.cvss) || !fields.cvssVersion)) return "CVSS は 0〜10 の点数と、告知に記載された方式を指定してください。";
    return "";
  }
  function dependency(name, version, eco, ref, title, extra = {}) {
    const aliases = (extra.aliases || []).filter(x => typeof x === "string" && x.length < 100);
    return { key: key("dep", eco, name, version, ref), kind: "依存部品", ref, title: clip(title) || ref, component: name, version, eco,
      url: "https://osv.dev/vulnerability/" + encodeURIComponent(ref), ...extra, aliases,
      cve: [ref, ...aliases].find(x => cvePattern.test(x))?.toUpperCase() || "" };
  }
  function bridgeReport(data, run) {
    run.source = "DayShirube 依存関係";
    run.observed = isoDate(data.checked_at);
    run.scope = data.items.length + "部品";
    if (!Array.isArray(data.errors) || data.errors.length) run.notes.push("照会エラーの有無または全件の結果を確認できません。");
    let missing = 0, noDetails = 0;
    for (const item of data.items) {
      if (!item || !clip(item.name) || !clip(item.version) || !Array.isArray(item.vulns)) { missing++; continue; }
      if (!item.vulns.length) noDetails++;
      for (const v of item.vulns) {
        if (!v || !clip(v.id)) { missing++; continue; }
        run.observations.push(dependency(clip(item.name), clip(item.version), clip(item.ecosystem) || (item.kind === "vendor" ? "npm" : ""), clip(v.id), v.summary,
          { severity: clip(v.severity), fix: clip(v.fixed) }));
      }
    }
    if (missing) run.notes.push("欠損・照会失敗 " + missing + "件");
    if (noDetails) run.notes.push("告知の記載なし " + noDetails + "部品。旧形式では照会対象外も含みます。");
  }
  function isoDate(value) {
    const time = typeof value === "string" ? Date.parse(value) : NaN;
    return Number.isFinite(time) ? new Date(time).toISOString() : "";
  }
  function sarifReport(data, run) {
    run.source = "SARIF 2.1.0";
    run.scope = data.runs.length + "実行";
    let skipped = 0;
    for (const unit of data.runs) {
      const tool = clip(unit?.tool?.driver?.name);
      if (!tool || !Array.isArray(unit.results)) { skipped++; continue; }
      const invocations = Array.isArray(unit.invocations) ? unit.invocations : [];
      const observed = invocations.map(i => isoDate(i?.endTimeUtc)).filter(Boolean).sort().at(-1) || "";
      if (invocations.some(i => i?.executionSuccessful === false)) run.notes.push(tool + " は実行失敗を報告しています。");
      const rules = Array.isArray(unit.tool.driver.rules) ? unit.tool.driver.rules : [];
      const byRule = new Map(rules.filter(r => r?.id).map(r => [r.id, r]));
      for (const r of unit.results) {
        if (r?.kind && !["fail", "review", "open"].includes(r.kind)) continue;
        if (r?.baselineState === "absent" || r?.suppressions?.some(s => s?.status === "accepted")) continue;
        const ref = clip(r?.ruleId) || clip(rules[r?.ruleIndex]?.id);
        const loc = r?.locations?.[0]?.physicalLocation;
        const uri = clip(loc?.artifactLocation?.uri, 260).split(/[?#]/)[0];
        const path = /^(?:[A-Za-z]:|\/|\\|[a-z]+:)/i.test(uri) ? "" : uri;
        const line = Number.isInteger(loc?.region?.startLine) ? loc.region.startLine : 0;
        const column = Number.isInteger(loc?.region?.startColumn) ? loc.region.startColumn : 0;
        const fp = Object.entries(r?.fingerprints || r?.partialFingerprints || {}).sort(([a], [b]) => a.localeCompare(b))[0];
        const identity = fp && clip(fp[1]) ? key(clip(fp[0]), clip(fp[1])) : path ? key(path, line, column) : "";
        if (!ref || !identity) { skipped++; continue; }
        const rule = byRule.get(ref);
        const severity = rule?.properties?.["security-severity"];
        const tags = Array.isArray(rule?.properties?.tags) ? rule.properties.tags : [];
        const cwes = tags.map(x => String(x).match(/\bCWE-0*(\d{1,5})\b/i)?.[1]).filter(Boolean).map(n => "CWE-" + Number(n));
        run.observations.push({ key: key("sarif", tool, ref, identity), kind: "コード・設定", ref, title: clip(rule?.shortDescription?.text) || ref,
          component: tool, version: "", location: path + (path && line ? "#" + line : ""), observed, severity: clip(String(severity ?? "")), cwes,
          url: verifiedUrl(rule?.helpUri), cve: cvePattern.test(ref) ? ref.toUpperCase() : "" });
      }
    }
    if (skipped) run.notes.push("識別情報または結果が不足し、取込対象外 " + skipped + "件");
    if (!data.runs.length) run.notes.push("実行記録がありません。");
  }
  function readReport(data, at) {
    const run = { at, notes: [], observations: [] };
    if (data?.version === "2.1.0" && Array.isArray(data.runs)) sarifReport(data, run);
    else if (Array.isArray(data?.items) && typeof data.checked_at === "string") bridgeReport(data, run);
    else throw new Error("DayShirube の deps.py check --json または SARIF 2.1.0 のファイルを選んでください。");
    return run;
  }
  return { controls, impacts, phases, outcomes, cvePattern, clip, key, empty, verifiedUrl, makeFinding, recordReview, recordRun, priority, priorityLabels, queue, reviewError, dependency, readReport };
})();
