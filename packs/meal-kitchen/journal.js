"use strict";
const slots = ["朝食", "昼食", "夕食", "間食"];
const macroKeys = ["p", "f", "c"];
const localDate = s => new Date(s+"T12:00:00");
function relativeDay(s, offset) { const d=localDate(s); d.setDate(d.getDate()+offset); return dayString(d); }
function mealTotals(rows) {
  const total={kcal:0,p:0,f:0,c:0,known:0,calories:0,count:rows.length};
  for (const m of rows) {
    const n=m.nutrition || {}, portion=m.portion ?? 1;
    if (Number.isFinite(n.kcal)) {total.kcal+=n.kcal*portion;total.calories++;}
    if (macroKeys.every(k=>Number.isFinite(n[k]))) {
      for (const k of macroKeys) total[k]+=n[k]*portion;
      total.known++;
    }
  }
  return total;
}
const savedMeals = () => Object.entries(entries).filter(([,e])=>e?.kind==="meal" && e.state==="saved");
function summaryStats(rows) {
  const t=mealTotals(rows), energy=[t.p*4,t.f*9,t.c*4], sum=energy.reduce((a,b)=>a+b,0);
  const shares=energy.map(x=>sum ? 100*x/sum : null);
  const stats=[["P","たんぱく質",t.p],["F","脂質",t.f],["C","炭水化物",t.c]];
  return `<div class="summary-card"><div class="section-top"><h2>記録した食事の合計</h2><strong>${t.calories ? Math.round(t.kcal) : "—"} kcal</strong></div>
    <div class="stats">${stats.map(([key,label,x],i)=>`<div><small><i class="dot ${key}"></i>${key}　${label}</small><b>${t.known ? numberText(x) : "—"} <em>g</em></b><span>${shares[i]===null ? "—" : numberText(shares[i])+"%"} </span></div>`).join("")}</div>
    ${sum ? `<div class="ratio-bar" aria-hidden="true">${shares.map((x,i)=>`<i class="${stats[i][0]}" style="width:${x}%"></i>`).join("")}</div>` : ""}
    <p class="muted">PFCを計算できた食事 ${t.known} / ${t.count}件 ・ エネルギー ${t.calories} / ${t.count}件。比率はP・F・Cを1g当たり4・9・4 kcalで換算した目安です。</p></div>`;
}
function journal() {
  const week=period==="week", first=week ? relativeDay(journalDate,-6) : journalDate;
  const rows=savedMeals().filter(([,e])=>e.date>=first && e.date<=journalDate);
  rows.sort((a,b)=>b[1].date.localeCompare(a[1].date) || slots.indexOf(a[1].slot)-slots.indexOf(b[1].slot));
  const caption=week ? first+" 〜 "+journalDate : journalDate;
  const days=Array.from({length:7},(_,i)=>relativeDay(journalDate,-6+i));
  const daily=week ? `<h3>日ごとの記録</h3><div class="week-table">${days.map(day=>{
    const meals=rows.filter(([,e])=>e.date===day).map(([,e])=>e), t=mealTotals(meals);
    return `<div><b>${esc(day.slice(5))}</b><span>${meals.length ? t.count+"件" : "未記録"}</span><span>${t.known ? esc(macroText(t)) : "—"}</span></div>`;
  }).join("")}</div>` : "";
  $("#view").innerHTML=`<div class="actions view-tools">${button("meal-photo","食事の写真を選ぶ",true)}${button("new-meal","手で記録")}</div>
    ${reviewBox()}<div class="section-top"><h2>${esc(caption)}</h2><div class="actions"><label class="date-label">基準日 <input id="journal-date" class="ds-input" type="date" value="${esc(journalDate)}"></label><div id="period"></div></div></div>
    ${summaryStats(rows.map(([,e])=>e))}${daily}<h3>食べたもの</h3><div class="meal-list">${rows.map(([id,e])=>`<button data-meal="${esc(id)}"><span class="meta">${esc(e.date.slice(5))}　${esc(e.slot)}</span><b>${esc(e.name)}</b><span>${numberText(e.portion)}人分　${Number.isFinite(e.nutrition?.kcal) ? "約"+Math.round(e.nutrition.kcal*e.portion)+" kcal" : "栄養値未入力"}</span></button>`).join("") || '<p class="empty">この期間の食事はまだ記録されていません。</p>'}</div>`;
  DSUI.pick($("#period"),{cap:"表示",value:period,items:[{value:"day",name:"1日"},{value:"week",name:"直近7日"}],onChange:v=>{period=v;render();}});
  $("#journal-date").onchange=e=>{if(e.target.value){journalDate=e.target.value;render();}};
}
function mealEditor(meal, key=null) {
  const nutrition=meal.nutrition || {}, estimated=meal.state==="draft";
  const nextSlot=new Date().getHours()<10 ? "朝食" : new Date().getHours()<15 ? "昼食" : "夕食";
  const nutrientFields=[["p","P たんぱく質（g）"],["f","F 脂質（g）"],["c","C 炭水化物（g）"],["kcal","エネルギー（kcal）"]].map(([k,label])=>
    `<label>${label}<input class="ds-input" id="nut-${k}" type="number" min="0" step="any" value="${Number.isFinite(nutrition[k]) ? numberText(nutrition[k]) : ""}"></label>`).join("");
  modal(estimated ? "写真の食事を確認" : "食べた分を記録",`
    ${estimated ? '<p class="review-note">写真からの推定です。料理名と実際に食べた量を確認してください。</p>' : ""}
    <label>料理名<input id="meal-name" class="ds-input" maxlength="100" value="${esc(meal.name || "")}" placeholder="例　おにぎりとみそ汁"></label>
    <div class="fields"><label>食べた日<input id="meal-date" class="ds-input" type="date" value="${esc(meal.date || journalDate)}"></label>
    <label>食事<select id="meal-slot" class="ds-input">${slots.map(x=>`<option${x===(meal.slot || nextSlot) ? " selected" : ""}>${x}</option>`).join("")}</select></label>
    <label>食べた量（人分）<input id="portion" class="ds-input" type="number" min="0.01" max="100" step="any" value="${esc(meal.portion ?? 1)}"></label></div>
    <h3>1人分の栄養</h3><p class="muted">分からない値は空欄で記録できます。</p><div class="nut-fields">${nutrientFields}</div>
    <label>量・数値の根拠<input id="meal-basis" class="ds-input" maxlength="600" placeholder="例　商品ラベル1包装分、写真からの概算" value="${esc(meal.basis || "")}"></label>
    <p id="portion-summary" class="review-note"></p>
    <div class="actions">${button("save-meal","食事を保存",true)}${estimated ? button("discard","この候補を閉じる") : ""}</div>`,{kind:"meal",id:key,meal});
  const preview=()=>{
    const portion=Number($("#portion").value);
    const scaled=Object.fromEntries(macroKeys.map(k=>{
      const value=$("#nut-"+k).value;
      return [k,value!=="" && portion>0 ? Number(value)*portion : null];
    }));
    $("#portion-summary").textContent="食べた分　"+macroText(scaled);
  };
  $("#dialog-body").oninput=preview; preview();
}
async function saveMeal() {
  const name=$("#meal-name").value.trim(), date=$("#meal-date").value, portion=Number($("#portion").value);
  if (!name || !date || !Number.isFinite(portion) || portion<=0 || portion>100) throw Error("料理名、日付、0より大きい食べた量（100人分まで）を入力してください。");
  const n={};
  for (const k of [...macroKeys,"kcal"]) {
    const input=$("#nut-"+k);
    if (input.validity.badInput) throw Error("栄養値を数値で入力してください。");
    n[k]=input.value==="" ? null : Number(input.value);
    if (n[k]!==null && (!Number.isFinite(n[k]) || n[k]<0 || n[k]>20000)) throw Error("栄養値は0〜20000の数値で入力してください。");
  }
  const key=editing.id || newKey();
  const e={...editing.meal,kind:"meal",state:"saved",name,date,slot:$("#meal-slot").value,portion,nutrition:n,basis:$("#meal-basis").value.trim()};
  await put(key,e); journalDate=date; tab="journal"; closeModal();render();notice("食事を保存しました。");
}
