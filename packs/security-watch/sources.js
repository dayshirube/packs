"use strict";
const SecuritySources = (() => {
  const M = SecurityReview;
  const ecosystems = ["npm", "PyPI", "Go", "Maven", "crates.io", "NuGet", "RubyGems", "Packagist"];
  const kevUrl = "https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json";
  async function getJson(url, options = {}) {
    const res = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal: AbortSignal.timeout(15000), ...options });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }
  function validPackage(eco, name, version) {
    return ecosystems.includes(eco) && /^[a-z0-9@][a-z0-9./_@:+-]{0,179}$/i.test(name) && !name.includes("//") &&
      /^v?\d[0-9a-z.!+_:-]{0,79}$/i.test(version) && !/(?:^|\.)x(?:\.|$)/i.test(version);
  }
  function observation(v, eco, name, version) {
    const canonical = s => eco === "PyPI" ? String(s).toLowerCase().replace(/[-_.]+/g, "-") : String(s);
    const affected = (Array.isArray(v.affected) ? v.affected : []).filter(a =>
      a?.package?.ecosystem === eco && canonical(a.package.name) === canonical(name));
    const fixes = new Set(), cwes = new Set(), scores = [], packageScores = [];
    for (const entry of [v, ...affected]) {
      for (const cwe of entry.database_specific?.cwe_ids || []) if (typeof cwe === "string" && /^CWE-\d{1,5}$/.test(cwe)) cwes.add(cwe);
      for (const row of entry.severity || []) {
        const score = SecurityGuidance.vectorScore(row?.score);
        if (score) (entry === v ? scores : packageScores).push(score);
      }
    }
    for (const a of affected) for (const range of a.ranges || []) if (["ECOSYSTEM", "SEMVER"].includes(range.type))
      for (const event of range.events || []) if (M.clip(event?.fixed)) fixes.add(M.clip(event.fixed, 80));
    const preferred = packageScores.length ? packageScores : scores;
    preferred.sort((a, b) => b.version.localeCompare(a.version) || b.value - a.value);
    const upstream = (v.references || []).filter(r => r?.type === "ADVISORY").map(r => M.verifiedUrl(r.url)).find(Boolean);
    return M.dependency(name, version, eco, M.clip(v.id), v.summary, {
      aliases: Array.isArray(v.aliases) ? v.aliases : [], severity: M.clip(affected.find(a => a.database_specific?.severity)?.database_specific.severity || v.database_specific?.severity),
      cwes: [...cwes].slice(0, 8), fixCandidates: [...fixes].slice(0, 8), publishedScore: preferred[0] || null,
      osvId: M.clip(v.id), upstream: upstream || "", published: M.clip(v.published, 35), modified: M.clip(v.modified, 35),
    });
  }
  async function lookup(eco, name, version) {
    if (!validPackage(eco, name, version)) throw new Error("公開パッケージ名と導入した正確な版を入力してください。");
    const at = new Date().toISOString();
    const run = { at, observed: at, scope: eco + " / " + name + " @ " + version, source: "OSV",
      query: { eco, name, version }, notes: [], observations: [] };
    const ids = new Set(), pages = new Set();
    let token = "";
    do {
      try {
        const request = { package: { name, ecosystem: eco }, version };
        if (token) request.page_token = token;
        const page = await getJson("https://api.osv.dev/v1/query", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
        });
        if (!page || typeof page !== "object" || Array.isArray(page) || page.error ||
            (page.vulns !== undefined && !Array.isArray(page.vulns)) ||
            (page.next_page_token !== undefined && typeof page.next_page_token !== "string")) throw new Error("応答形式が不明です");
        for (const v of page.vulns || []) {
          if (!M.clip(v?.id)) throw new Error("告知の識別子を読み取れません");
          if (v.withdrawn || ids.has(v.id)) continue;
          ids.add(v.id);
          run.observations.push(observation(v, eco, name, version));
        }
        token = page.next_page_token || "";
        if (token && (pages.has(token) || pages.size >= 12)) throw new Error("続きの結果が残っています");
        if (token) pages.add(token);
      } catch (e) {
        run.incomplete = true;
        run.notes.push("OSV の照会が完了していません（" + e.message + "）。再照会してください。");
        break;
      }
    } while (token);
    return run;
  }
  async function indicators(cve) {
    if (!M.cvePattern.test(cve)) throw new Error("CVE 番号を確認してください。");
    const [catalog, forecast] = await Promise.allSettled([
      getJson(kevUrl).then(d => {
        if (!Array.isArray(d?.vulnerabilities) || !d.vulnerabilities.length || d.count !== d.vulnerabilities.length ||
            !Number.isFinite(Date.parse(d.dateReleased))) throw new Error("一覧を読めません");
        return { listed: d.vulnerabilities.some(v => v.cveID === cve), date: d.dateReleased.slice(0, 10) };
      }),
      getJson("https://api.first.org/data/v1/epss?cve=" + encodeURIComponent(cve)).then(d => {
        if (!Array.isArray(d?.data) || d.status !== "OK") throw new Error("予測値を読めません");
        const item = d.data.find(r => r.cve === cve);
        if (!item && !d.data.length) return { value: null, date: "" };
        const score = Number(item?.epss);
        if (!item || item.epss == null || item.epss === "" || !Number.isFinite(score) || score < 0 || score > 1 || !Number.isFinite(Date.parse(item.date))) throw new Error("予測値が不明です");
        return { value: score, date: item.date };
      }),
    ]);
    return { kev: catalog.status === "fulfilled" ? catalog.value : null, epss: forecast.status === "fulfilled" ? forecast.value : null,
      errors: [catalog.status === "rejected" && "KEV", forecast.status === "rejected" && "EPSS"].filter(Boolean), at: new Date().toISOString() };
  }
  return { ecosystems, validPackage, lookup, indicators, observation };
})();
