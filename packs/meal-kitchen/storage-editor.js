"use strict";
function option(value,title,selected) {
  return `<option value="${esc(value)}"${selected===value?" selected":""}>${esc(title)}</option>`;
}
function lotFields(lot, index, review=false) {
  const s=stock();
  const field=(label,key,opts="")=>`<label>${label}<input class="ds-input" data-field="${key}" ${opts} value="${esc(lot[key])}"></label>`;
  const places=option("","未設定",lot.place)+s.places.map(p=>option(p.id,p.name,lot.place)).join("");
  const type=option("","未確認",lot.expiryType)+["賞味期限","消費期限"].map(t=>option(t,t,lot.expiryType)).join("");
  const zones=Object.values(ZONES).flat();
  const same=s.lots.filter(l=>cleanName(l.name)===cleanName(lot.name) && l.category===lot.category);
  const choices=option("auto","一致する在庫が1件なら更新","auto")+option("new","別の在庫として追加","")+
    same.map(l=>option(l.id,[placeName(l.place),l.zone,l.expiresOn||"期限未確認",l.purchasedOn?"購入 "+l.purchasedOn:""].filter(Boolean).join(" ・ "),"")).join("");
  return `<fieldset class="lot-fields" data-stock-row="${index}"><legend>${review?`<label class="use-row"><input type="checkbox" data-include checked> ${esc(lot.name || "追加する食品")}</label>`:"食品の情報"}</legend>
    <div class="fields">${field("食品名","name",'maxlength="80"')}<label>種類<select class="ds-input" data-field="category">${option("food","食材",lot.category)}${option("seasoning","調味料",lot.category)}</select></label></div>
    <div class="fields"><label>置き場所<select class="ds-input" data-field="place">${places}</select></label>${field("段・区画","zone",`list="zones-${index}" maxlength="40" placeholder="例　中段"`)}
    ${field("詳しい位置","position",'maxlength="50" placeholder="例　右奥"')}</div>
    <datalist id="zones-${index}">${[...new Set(zones)].map(z=>option(z,z,"")).join("")}</datalist>
    <div class="fields">${field("購入日","purchasedOn",'type="date"')}<label>期限の種類<select class="ds-input" data-field="expiryType">${type}</select></label>
    ${field("表示期限","expiresOn",'maxlength="10" placeholder="YYYY-MM-DD／YYYY-MM"')}</div>
    ${field("ラベル・レシートなどの根拠","evidence",'maxlength="240" placeholder="任意"')}
    ${review&&same.length?`<label>登録先<select class="ds-input" data-merge>${choices}</select></label>`:""}</fieldset>`;
}
function readLot(row) {
  const data={...emptyLot()};
  for (const el of row.querySelectorAll("[data-field]")) data[el.dataset.field]=el.value.trim();
  validateLot(data);return data;
}
function editLot(key) {
  const s=stock(), found=s.lots.find(v=>v.id===key);
  const l=found || {...emptyLot(),place:storageScope()?.id || "",zone:storageZone};
  modal(found?l.name:"食品を追加",lotFields(l,0)+`<div class="actions">${button("save-lot","食品を保存",true)}${found?button("use-lot","使い切った"):""}</div>`,{kind:"lot",id:found?.id});
}
async function commitLot() {
  const s=stock(), id=editing.id;
  const l={...readLot($("#detail [data-stock-row]")),id:id||newKey()};
  const lots=id?s.lots.map(prev=>prev.id===id?{...prev,...l}:prev):[...s.lots,l];
  await persistInventory({...s,lots});closeModal();render();notice("食品を保存しました。");
}
function confirmUseLot() {
  const lot=stock().lots.find(l=>l.id===editing.id);
  if (!lot) return;
  const actions=$("#detail .actions");
  actions.innerHTML=`<p>${esc(lot.name)}を在庫から外しますか？</p>${button("cancel-use","戻る")}${button("confirm-use","在庫から外す",true)}`;
  actions.querySelector("button").focus();
}
async function useLot() {
  const s=stock(), id=editing.id, l=s.lots.find(v=>v.id===id);
  if (!l) return;
  await persistInventory({...s,lots:s.lots.filter(v=>v.id!==id)});closeModal();render();notice("使い切った食品を在庫から外しました。");
}
function pantryEditor(id=null) {
  const e=id && readDraft(entries[id]), s=stock();
  if (!e) {
    const field=(label,key,items)=>`<label>${label}<textarea id="${key}" class="ds-input" maxlength="6000" rows="2">${esc(items.join("、"))}</textarea></label>`;
    modal("食材をまとめて入力","<p>名前を読点か改行で区切ってください。残した名前の購入日や置き場所は引き継がれます。名前を消すと、その名前の在庫がすべて外れます。</p>"+
      field("食材","foods",s.foods)+field("調味料","seasonings",s.seasonings)+button("save-pantry","保存",true),{kind:"bulk"});
    return;
  }
  const rows=e.items?.length?e.items:legacyLots(e.foods,e.seasonings);
  const content=rows.map((l,i)=>lotFields({...emptyLot(),...l},i,true)).join("");
  modal("写真の食品を確認",`<p>写っている食品を選び、段と日付を確かめてください。購入日やラベルを読めない場合は空欄で保存できます。</p>
    ${e.uncertain?.length?`<p class="review-note">要確認　${esc(e.uncertain.join("・"))}</p>`:""}
    <div id="review-rows">${content}</div>${button("add-review-row","食品を1件追加")}
    <div class="actions">${button("save-pantry","確認したものを追加",true)}${button("discard","この候補を閉じる")}</div>`,{kind:"pantry",id});
}
async function commitPantry() {
  const s=stock(), id=editing.id;
  if (!id) {
    const foods=words($("#foods").value), seasonings=words($("#seasonings").value);
    if ([...foods,...seasonings].some(x=>x.length>80)) throw Error("名前は1件80文字以内で入力してください。");
    await persistInventory(reconcileNames(s,foods,seasonings));
  } else {
    const selected=[...$("#review-rows").querySelectorAll("[data-stock-row]")].filter(row=>row.querySelector("[data-include]").checked);
    if(!selected.length) throw Error("追加する食品を選ぶか、この候補を閉じてください。");
    const lots=[...s.lots], observed=new Set();
    for (const row of selected) combineSeen(lots,readLot(row),row.querySelector("[data-merge]")?.value || "auto", observed);
    await persistInventory({...s,lots,reviewed:[...new Set([...s.reviewed,id])]});
  }
  closeModal();render();notice("食品の在庫を更新しました。");
}
