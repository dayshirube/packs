"use strict";
const SecurityGroups = (() => {
  const e = DSUI.esc;
  const labels = new Map([
    ["py/path-injection", "ファイル操作の範囲"],
    ["py/command-line-injection", "コマンドの実行"],
    ["py/insecure-protocol", "通信方式"],
    ["py/polynomial-redos", "正規表現の処理負荷"],
    ["py/clear-text-storage-sensitive-data", "機密情報の保存方法"],
    ["js/xss-through-dom", "画面での HTML 表示"],
    ["js/incomplete-sanitization", "文字列の変換漏れ"],
    ["js/incomplete-url-substring-sanitization", "URL の判定"],
    ["js/tainted-format-string", "書式文字列の扱い"],
    ["js/prototype-pollution-utility", "オブジェクトのプロパティ更新"],
    ["js/double-escaping", "文字列の二重変換"],
    ["js/insecure-randomness", "乱数の使い方"],
    ["js/client-side-unvalidated-url-redirection", "転送先 URL の確認"]
  ]);
  function key(f) {
    const tool = f.kind === "コード・設定" ? f.component : "";
    return JSON.stringify([f.assetId, f.kind, f.githubRepo?.toLowerCase(), tool, f.ref || null, f.ref ? null : f.id]);
  }
  function title(f) {
    return (f.kind === "GitHub CodeQL" && labels.get(f.ref)) || f.title || f.ref;
  }
  function split(items, getKey) {
    const map = new Map();
    for (const row of items) {
      const id = getKey(row.f);
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(row);
    }
    return map;
  }
  // Keep the first occurrence in queue order. Only the filtered rows participate.
  function collect(rows) {
    return [...split(rows,key)].map(([id,items]) => {
      const f = items[0].f;
      const code = ["GitHub CodeQL","コード・設定","ローカルコード"].includes(f.kind);
      const files = code ? split(items, x => (x.location || "").replace(/[:#]\d+$/, "")) : new Map();
      const locations = new Set(code ? items.map(x => x.f.location).filter(Boolean) : []);
      const counts = new Map();
      for (const {p} of items) if (p) counts.set(p.code, (counts.get(p.code) || 0) + 1);
      const ranks = [...counts].sort().map(([value,count]) => value + " " + count + "件").join(" ／ ");
      const scope = [f.kind, f.ref, locations.size && (files.size - Number(files.has(""))) + "ファイル",
        locations.size && locations.size + "か所", ranks].filter(Boolean).join(" · ");
      return {id, items, f, files, scope};
    });
  }
  function preview(group) {
    const {items,f,scope} = group;
    const {p,q} = items[0];
    const multi = items.length > 1;
    const lead = multi ? items.length + "件" : [p?.code,SecurityGuidance.severity(f).level].filter(Boolean).join(" · ");
    const sub = multi ? scope : [q[1], f.phase !== q[1] && f.phase, f.owner, f.due].filter(Boolean).join(" · ");
    return `<button class="scope" data-act="${multi ? "show-group" : "review"}" data-id="${e(f.id)}"><b>${e(lead)}　${e(title(f))}</b><span>${e(sub)}</span></button>`;
  }
  function list(groups, record, expanded, badge) {
    return groups.map(({id, items, f, files, scope}) => {
      if (items.length === 1) return `<div class="single-group">${record(items[0])}${SecurityPlans.panel(f)}</div>`;
      const levels = SecurityGuidance.levels;
      const severity = Math.min(...items.map(x => levels.indexOf(SecurityGuidance.severity(x.f).level)));
      const byFile = items.length > 10 && files.size > 1;
      const children = byFile ? [...files].sort((a,b) => b[1].length - a[1].length).map(([file,rows]) => {
        const sub = JSON.stringify([id,file]);
        return `<details class="group-file" data-fold="${e(sub)}"${expanded.has(sub) ? " open" : ""}>
          <summary><span>${e(file || "場所の記録なし")}</span><b>${rows.length}件</b></summary>${rows.map(record).join("")}</details>`;
      }).join("") : items.map(record).join("");
      return `<details class="finding-group" data-fold="${e(id)}"${expanded.has(id) ? " open" : ""}>
        <summary>${badge(levels[severity])}<span class="group-body"><b>${e(title(f))}</b>
        ${SecurityPlans.get(f) ? '<span class="has-plan">方針あり</span>' : ""}
        <span class="meta">${e(scope)}</span></span><strong>${items.length}件</strong></summary>
        <div class="members">${SecurityPlans.panel(f)}${children}</div></details>`;
    }).join("");
  }
  return {key, title, collect, preview, list};
})();
