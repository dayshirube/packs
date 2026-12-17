"use strict";
// Candidates arrive as JSON files written by an AI, so check them before showing or saving.
const draftText = (value, limit, label) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > limit) throw Error(label+"を1〜"+limit+"文字で指定してください");
  return text;
};
const draftNumber = (value, maximum, label) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > maximum) throw Error(label+"は0〜"+maximum+"の数値で指定してください");
  return value;
};
const draftList = (value, limit, label) => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > limit) throw Error(label+"は"+limit+"件以内の配列で指定してください");
  return value;
};
const draftNames = (value, label) => [...new Set(draftList(value, 30, label).map(x => draftText(x, 80, label)))];
function draftURL(value, label) {
  const text = draftText(value, 2000, label);
  let url;
  try { url = new URL(text); } catch { throw Error(label+"のURLを確認してください"); }
  if (url.protocol !== "https:" || url.username || url.password || /\s/.test(text)) throw Error(label+"はhttpsのURLで指定してください");
  return text;
}
function draftNutrition(value) {
  const out = {};
  for (const key of ["kcal","p","f","c"]) out[key] = value?.[key] == null ? null : draftNumber(value[key], 20000, key);
  return out;
}
function draftLot(row) {
  const lot = {...emptyLot(), name:draftText(row?.name, 80, "食品名"), category:row.category || "food", place:row.place || ""};
  if (!["food","seasoning"].includes(lot.category) || !/^[a-z0-9_-]{0,40}$/.test(lot.place)) throw Error(lot.name+"の種類と置き場所を確認してください");
  for (const [key, limit] of [["zone",40],["position",50],["evidence",240],["purchasedOn",10],["expiresOn",10],["expiryType",4]])
    lot[key] = row[key] ? draftText(row[key], limit, lot.name+"の"+key) : "";
  if (!["","賞味期限","消費期限"].includes(lot.expiryType)) throw Error(lot.name+"の期限の種類を確認してください");
  validateLot(lot);
  return lot;
}
const draftReaders = {
  pantry(raw) {
    const out = {foods:draftNames(raw.foods,"食材"), seasonings:draftNames(raw.seasonings,"調味料"), uncertain:draftList(raw.uncertain,30,"要確認").map(x=>draftText(x,240,"要確認"))};
    const lots = draftList(raw.items, 50, "食品").map(draftLot);
    for (const [group, category] of [["foods","food"],["seasonings","seasoning"]])
      for (const name of out[group]) if (lots.length && !lots.some(l=>l.category===category && l.name===name)) lots.push({...emptyLot(), name, category});
    if (lots.length) out.items = lots;
    if (!lots.length && !out.foods.length && !out.seasonings.length && !out.uncertain.length) throw Error("読み取れた食品がありません");
    return out;
  },
  meal(raw) {
    const portion = draftNumber(raw.portion ?? 1, 100, "食べた量");
    if (!portion || !raw.date || typeof raw.date !== "string" || !isDate(raw.date)) throw Error("食べた日と量を確認してください");
    if (!["",...slots].includes(raw.slot || "")) throw Error("食事の区分を確認してください");
    return {name:draftText(raw.name,100,"料理名"), date:raw.date, slot:raw.slot || "", portion, nutrition:draftNutrition(raw.nutrition), basis:draftText(raw.basis,600,"根拠")};
  },
  recipe(raw) {
    const ingredients = draftList(raw.ingredients, 30, "材料").map(i=>({name:draftText(i?.name,80,"材料名"), amount:draftText(i?.amount,60,"分量"), seasoning:i.seasoning===true}));
    const steps = draftList(raw.steps, 12, "作り方").map(s=>draftText(s,350,"作り方"));
    if (!ingredients.length || !steps.length) throw Error("材料と作り方を指定してください");
    const out = {name:draftText(raw.name,100,"料理名"), minutes:draftNumber(raw.minutes ?? 0,1440,"調理時間") || null, ingredients, steps,
      nutrition:draftNutrition(raw.nutrition), basis:draftText(raw.basis,600,"根拠"), sourceTitle:draftText(raw.sourceTitle,180,"出典"),
      url:draftURL(raw.url,"出典"), popularity:draftText(raw.popularity,240,"人気の根拠"), popularityUrl:draftURL(raw.popularityUrl,"人気の根拠")};
    if (raw.video) out.video = {title:draftText(raw.video.title,100,"動画名"), author:draftText(raw.video.author,100,"動画の作者"),
      source:draftURL(raw.video.source,"動画"), caption:raw.video.caption ? draftText(raw.video.caption,350,"動画の説明") : ""};
    return out;
  },
};
// Returns a normalized copy, or {problem} when the candidate cannot be used.
function readDraft(entry) {
  try {
    if (!Object.hasOwn(draftReaders, entry.kind)) throw Error("候補の種類が分かりません");
    return {kind:entry.kind, state:"draft", ...draftReaders[entry.kind](entry)};
  } catch (error) { return {kind:entry.kind, problem:error.message}; }
}
