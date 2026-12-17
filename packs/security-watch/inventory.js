"use strict";
const SecurityInventory = (() => {
  // Only build candidates locally. Neither file content nor registry URLs leave this parser.
  function parse(filename, text) {
    const unique = new Map();
    let skipped = 0;
    function add(eco, name, version) {
      if (!name || typeof version !== "string" || !SecuritySources.validPackage(eco, name, version)) {
        skipped++;
        return;
      }
      unique.set(JSON.stringify([eco,name,version]), { eco, name, version });
    }
    if (/^package-lock\.json$/i.test(filename)) {
      let data;
      try { data = JSON.parse(text); } catch { throw new Error("package-lock.json を読み取れません。"); }
      if (![2,3].includes(data?.lockfileVersion) || !data.packages || typeof data.packages !== "object" || Array.isArray(data.packages))
        throw new Error("package-lock.json は形式 2・3 に対応しています。");
      for (const [path, entry] of Object.entries(data.packages)) {
        if (!path) continue;
        const name = path.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/)?.[1];
        if (!name || entry?.link || entry?.private || (entry?.resolved && !/^https:\/\/registry\.npmjs\.org\//i.test(entry.resolved))) { skipped++; continue; }
        add("npm", typeof entry?.name === "string" ? entry.name : name, entry?.version);
      }
    } else if (/^requirements.*\.txt$/i.test(filename)) {
      for (const line of text.split(/\r?\n/)) {
        const part = line.replace(/#.*/, "").trim();
        if (!part) continue;
        const match = part.match(/^([a-z0-9_.-]+)\s*==\s*([^\s;]+)$/i);
        if (match) add("PyPI", match[1], match[2]);
        else skipped++;
      }
    } else throw new Error("package-lock.json または requirements.txt を選んでください。");
    if (!unique.size) throw new Error("読み取れる固定版がありません。公開部品を個別に入力できます。");
    return { items: [...unique.values()], skipped };
  }
  return { parse };
})();
