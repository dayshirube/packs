"use strict";
const SecurityPlans = (() => {
  // Store the shared decisions outside the findings ledger so imports never replace them.
  const slot = {group:"plans", key:"by-rule"};
  const e = DSUI.esc;
  let cache = null;
  async function read() {
    const data = await DayShirube.call("store.get", slot);
    if (data !== null && (!data || typeof data !== "object" || Array.isArray(data) ||
      Object.values(data).some(p => typeof p?.text !== "string"))) {
      throw new Error("対応方針の保存形式を確認してください。");
    }
    cache = data;
  }
  const get = f => cache?.[SecurityGroups.key(f)];
  function meta(plan) {
    return [plan.owner && "担当 " + plan.owner, plan.reviewOn && "見直し " + plan.reviewOn,
      plan.updatedAt && "更新 " + new Date(plan.updatedAt).toLocaleDateString("ja-JP")].filter(Boolean).join(" ／ ");
  }
  function preview(f) {
    const plan = get(f);
    return plan ? `<div class="plan-preview"><b>グループの対応方針</b><div class="plan-text">${e(plan.text)}</div><span class="meta">${e(meta(plan))}</span></div>` : "";
  }
  function panel(f) {
    const label = get(f) ? "方針を編集" : "方針を記録";
    return `<div class="plan-panel">${preview(f)}<button type="button" class="ds-btn sm" data-act="group-plan" data-id="${e(f.id)}"
      aria-label="${label}（${e(SecurityGroups.title(f))}）">${label}</button></div>`;
  }
  async function edit(f, project, all) {
    const key = SecurityGroups.key(f);
    const count = all.filter(x => SecurityGroups.key(x) === key).length;
    await read();
    const original = get(f);
    async function save(plan) {
      // Merge edits to other groups. Reject stale changes to this group, including deletion.
      await read();
      if (JSON.stringify(get(f)) !== JSON.stringify(original)) {
        throw new Error("別の画面で方針が変わりました。入力内容を控えてから閉じ、開き直してください。");
      }
      const next = {...cache};
      if (plan) next[key] = plan;
      else delete next[key];
      await DayShirube.call("store.set", {...slot, value:next, expected:cache});
      cache = next;
      return plan ? "対応方針を保存しました。" : "対応方針を削除しました。";
    }
    return DSUI.dialog({
      title:"対応方針 · " + SecurityGroups.title(f),
      body:[project, f.githubRepo, f.kind, f.ref].filter(Boolean).join(" ／ ") +
        "。絞り込みに関係なく、同じ種類の全" + count + "件と今後の指摘に共通です。個別の対応状況は変わりません。",
      fields:[
        {name:"text", label:"対応方針", type:"textarea", rows:4, required:true, maxlength:750,
          placeholder:"例　共通部品から修正し、各画面で確認する"},
        {row:[{name:"owner", label:"担当（任意）", maxlength:80}, {name:"reviewOn", label:"見直し日（任意）", type:"date"}]}
      ],
      values:original || {}, ok:"方針を保存",
      onSave:v => save({text:v.text.trim(), owner:v.owner.trim(), reviewOn:v.reviewOn, updatedAt:new Date().toISOString()}),
      more:original ? {label:"方針を削除", danger:true, confirm:"このグループの対応方針だけを削除しますか？"} : undefined,
      onMore:() => save(null)
    });
  }
  return {read, get, meta, preview, panel, edit};
})();
