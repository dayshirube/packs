"use strict";
const SecuritySchedules = (() => {
  const stamp = t => t ? new Date(t).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "未取得";
  function describe(w) {
    const r = w.result;
    if (!r) return w.enabled ? "初回の取得待ち" : "停止中";
    if (w.enabled && r.revision !== w.revision) return "設定変更後の取得待ち · 前回の試行 " + stamp(r.at);
    const status = r.status === "ok" ? "取得 " + r.count + "件" : r.status === "partial" ? "一部のみ取得" : "取得失敗";
    return status + " · 最終試行 " + stamp(r.at) + (r.status !== "ok" ? " · 最終成功 " + stamp(r.lastGood) : "") +
      (w.enabled ? " · 次回 " + stamp(r.next) : " · 停止中");
  }
  function configure(state, a, eco, name, version, hours) {
    if (!SecuritySources.validPackage(eco, name, version) || ![24, 168].includes(hours)) throw new Error("公開部品名と固定版・取得間隔を確認してください。");
    const watches = state.watches ||= [];
    const old = watches.find(w => w.assetId === a.id && w.eco === eco && w.name === name && w.version === version);
    if (!old?.enabled && watches.filter(w => w.enabled).length >= 24) throw new Error("定期取得は24部品までです。先に使い終えた登録を停止してください。");
    const revision = crypto.randomUUID();
    if (old) Object.assign(old, { enabled: true, hours, revision });
    else watches.push({ id: crypto.randomUUID(), assetId: a.id, eco, name, version, hours, revision, enabled: true });
  }
  async function apply(next) {
    if (!next.watches?.length) return false;
    const index = await DayShirube.call("store.list", { group: "osv-watch" });
    let changed = false;
    for (const w of next.watches) {
      const head = index[w.id];
      if (!head?.at || head.at <= (w.appliedAt || "")) continue;
      const record = await DayShirube.call("store.get", { group: "osv-watch", key: w.id });
      const meta = record?.index, a = next.assets.find(a => a.id === w.assetId);
      if (!meta || !a || meta.at <= (w.appliedAt || "") || JSON.stringify(meta.identity) !== JSON.stringify([w.assetId, w.eco, w.name, w.version])) continue;
      const groups = new Map();
      for (const item of Object.values(record.pending || {})) {
        if (item.at <= (w.appliedAt || "")) continue;
        if (!groups.has(item.at)) groups.set(item.at, []);
        groups.get(item.at).push(SecuritySources.observation(item.advisory, w.eco, w.name, w.version));
      }
      if (!groups.has(meta.at)) groups.set(meta.at, []);
      for (const time of [...groups.keys()].sort()) {
        SecurityReview.recordRun(next, a, { at: time, observed: time, scope: w.eco + " / " + w.name + " @ " + w.version, source: "OSV 定期",
          query: { eco: w.eco, name: w.name, version: w.version }, observations: groups.get(time),
          notes: time === meta.at ? record.notes || [] : [], incomplete: time === meta.at && meta.status !== "ok" });
      }
      w.appliedAt = meta.at; w.result = meta; changed = true;
    }
    return changed;
  }
  return { describe, configure, apply };
})();
