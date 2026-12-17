"use strict";
const INITIAL_PLACES = [
  {id:"fridge", name:"冷蔵庫", room:"キッチン", type:"fridge", x:22, y:34},
  {id:"pantry", name:"食品棚", room:"食品庫", type:"shelf", x:76, y:32},
  {id:"spices", name:"調味料棚", room:"キッチン", type:"shelf", x:36, y:72},
];
const PLACE_TYPES = {fridge:"冷蔵庫", freezer:"冷凍庫", shelf:"棚・収納"};
const ZONES = {fridge:["上段","中段","下段","野菜室","冷凍室","ドアポケット"], freezer:["上段","中段","下段"], shelf:["上段","中段","下段"]};
const UNPLACED = "unplaced";
const cleanName = value => String(value || "").normalize("NFKC").trim().toLowerCase();
const emptyLot = () => ({name:"", category:"food", place:"", zone:"", position:"", purchasedOn:"", expiryType:"", expiresOn:"", evidence:""});
function legacyLots(foods=[], seasonings=[]) {
  return [...foods.map((name,i)=>({...emptyLot(),id:"old-food-"+i,name})), ...seasonings.map((name,i)=>({...emptyLot(),id:"old-spice-"+i,name,category:"seasoning"}))];
}
function namesFromLots(lots) {
  const unique = category => [...new Set(lots.filter(l=>l.category===category).map(l=>l.name))];
  return {foods:unique("food"),seasonings:unique("seasoning")};
}
function inventory(raw) {
  const value=raw || {};
  const lots=Array.isArray(value.lots) ? value.lots : legacyLots(value.foods,value.seasonings);
  return {...value,places:value.places || INITIAL_PLACES,reviewed:value.reviewed || [],lots,...namesFromLots(lots)};
}
const stock = () => inventory(pantry);
const placeName = (id, places=stock().places) => places.find(p=>p.id===id)?.name || "置き場所未設定";
function isDate(value, monthAllowed=false) {
  if (!value) return true;
  if(value.startsWith("0000-")) return false;
  if (monthAllowed && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d=new Date(value+"T12:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===value;
}
function validateLot(lot) {
  if (!lot.name || lot.name.length>80) throw Error("食品名を1〜80文字で入力してください。");
  if (!isDate(lot.purchasedOn) || !isDate(lot.expiresOn,lot.expiryType==="賞味期限")) throw Error("購入日と期限を確認してください。賞味期限が年月表示なら YYYY-MM でも登録できます。");
  if (lot.expiresOn && !lot.expiryType) throw Error(lot.name+"の期限が賞味期限か消費期限かを選んでください。読めない日付は空欄で登録できます。");
}
function expiryOrder(a,b) {
  const key = item => item.expiresOn ? (item.expiresOn.length===7 ? item.expiresOn+"-32" : item.expiresOn) : "9999-99-99";
  return key(a).localeCompare(key(b)) || a.name.localeCompare(b.name,"ja");
}
function overdue(item, when=today()) {
  return !!item.expiresOn && item.expiresOn < when.slice(0,item.expiresOn.length);
}
function availableNames(s=stock(),when=today()) {
  return namesFromLots(s.lots.filter(l=>!(l.expiryType==="消費期限" && overdue(l,when))));
}
function compatible(previous, incoming) {
  return ["place","zone","position","purchasedOn","expiryType","expiresOn"].every(k=>!previous[k] || !incoming[k] || previous[k]===incoming[k]);
}
function combineSeen(lots, incoming, choice, observed=new Set()) {
  const same=lots.filter(l=>cleanName(l.name)===cleanName(incoming.name) && l.category===incoming.category);
  let target;
  if (choice==="auto") {
    const matches=same.filter(l=>!observed.has(l.id) && compatible(l,incoming));
    if (matches.length>1) throw Error(incoming.name+"に当てはまる在庫が複数あります。登録先を選んでください。");
    target=matches[0];
  } else if (choice!=="new") {
    target=same.find(l=>l.id===choice);
    if (!target) throw Error("登録先の食品名と種類を確かめてください。");
  }
  if (!target) {
    const added={...incoming,id:newKey()};lots.push(added);observed.add(added.id);return;
  }
  observed.add(target.id);
  const updated={...target,...Object.fromEntries(Object.entries(incoming).filter(([k,v])=>k!=="id" && v!==""))};
  if (incoming.place && incoming.place!==target.place) {
    updated.zone=incoming.zone; updated.position=incoming.position;
  }
  if (incoming.expiryType && incoming.expiryType!==target.expiryType) updated.expiresOn=incoming.expiresOn;
  lots[lots.indexOf(target)]=updated;
}
async function persistInventory(s) {
  await saveStock({...s,...namesFromLots(s.lots),version:2});
}
function reconcileNames(s,foods,seasonings) {
  const desired=[...new Set(foods)].map(name=>({name,category:"food"}))
    .concat([...new Set(seasonings)].map(name=>({name,category:"seasoning"})));
  const same=(a,b)=>a.name===b.name && a.category===b.category;
  const lots=s.lots.filter(l=>desired.some(d=>same(d,l)));
  for(const item of desired) if(!lots.some(l=>same(item,l))) lots.push({...emptyLot(),...item,id:newKey()});
  return {...s,lots};
}
