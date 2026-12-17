"use strict";
const $ = selector => document.querySelector(selector);
const esc = DSUI.esc;
const api = (method, args) => DayShirube.call(method, args);
const words = text => [...new Set(text.split(/[、,，\n]+/).map(s => s.trim()).filter(Boolean))];
const dayString = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), x=>x.toString(16).padStart(2,"0")).join("");
const today = () => dayString(new Date());
const numberText = x => Number.isFinite(x) ? String(Math.round(x*10)/10) : "—";
const kcalText = x => Number.isFinite(x) ? "約"+Math.round(x)+" kcal" : "kcal未入力";
const macroText = n => ["P","F","C"].map(k => k+" "+numberText(n?.[k.toLowerCase()])+" g").join("　");
const httpURL = value => { try { const url = new URL(value); return ["https:","http:"].includes(url.protocol) ? url.href : ""; } catch { return ""; } };
const ref = (label, url) => httpURL(url) ? `<button class="link" data-ref="${esc(httpURL(url))}">${esc(label)} ↗</button>` : "";
const button = (action, label, primary=false) => `<button class="ds-btn${primary ? " primary" : ""}" data-action="${action}">${label}</button>`;
let pantry = null, entries = {}, tab = "cook", timeLimit = 0, journalDate = today(), period = "day";
let editing = null, busy = false, loaded = false;
function missing(recipe) {
  const {foods,seasonings}=availableNames();
  const available = new Set([...foods,...seasonings].map(cleanName));
  return recipe.ingredients.filter(ing => ![ing.name, ...(Object.hasOwn(ALIASES, ing.name) ? ALIASES[ing.name] : [])].some(x => available.has(cleanName(x))));
}
const allRecipes = () => [...PRESETS, ...Object.entries(entries).filter(([,e]) => e?.kind === "recipe" && e.state === "saved").map(([id,e]) => ({...e,id}))];
const pending = () => Object.entries(entries).filter(([key,e]) => e?.state === "draft" && !(e.kind === "pantry" && stock().reviewed.includes(key)));
function notice(message, error=false) {
  const node = $("#status"); node.textContent = message; node.classList.toggle("error", error);
  if (error && $("#detail").open) $("#dialog-error").textContent = message;
}
function modal(title, html, state) {
  editing = state;
  $("#dialog-body").oninput = null;
  $("#dialog-body").innerHTML = `<div class="modal-top"><h2 id="dialog-title">${esc(title)}</h2>${button("close","閉じる")}</div>${html}<p id="dialog-error" class="error" role="alert"></p>`;
  const dlg = $("#detail");
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
function closeModal() { $("#detail").close(); editing = null; }
const detailDialog=$("#detail");
let backdropPointer=null;
function onRecipeBackdrop(e) {
  if (e.target!==detailDialog || editing?.kind!=="recipe") return false;
  const r=detailDialog.getBoundingClientRect();
  return e.clientX<r.left || e.clientX>=r.right || e.clientY<r.top || e.clientY>=r.bottom;
}
detailDialog.addEventListener("pointerdown",e=>{
  backdropPointer=e.isPrimary && e.button===0 && onRecipeBackdrop(e) ? e.pointerId : null;
});
detailDialog.addEventListener("pointercancel",()=>{backdropPointer=null;});
detailDialog.addEventListener("click",e=>{
  if (backdropPointer!==null && onRecipeBackdrop(e) && !busy) closeModal();
  backdropPointer=null;
});
detailDialog.addEventListener("close",()=>{
  if (!detailDialog.open) {editing=null; backdropPointer=null;}
});
async function refresh() {
  const [saved, list] = await Promise.all([api("store.get"), api("store.list", {group:"entries"})]);
  pantry = saved; entries = list || {}; loaded = true;
  $("#view").setAttribute("aria-busy", "false"); render();
}
async function put(key, entry) {
  const expected = entries[key] ? {index:entries[key]} : null;
  await api("store.set", {group:"entries", key, expected, value:{index:entry}});
  entries[key] = entry;
}
async function saveStock(value) {
  await api("store.set", {expected:pantry, value}); pantry = value;
}
function reviewBox() {
  const drafts = pending();
  if (!drafts.length) return "";
  return `<section class="review"><h2>確認待ち</h2>${drafts.map(([id,e]) => `<button class="ds-btn" data-review="${esc(id)}">${esc(e.kind === "pantry" ? "写真に写った食材・調味料" : e.name || "名前の無い候補")} を確認</button>`).join("")}</section>`;
}
function card(recipe) {
  const m = missing(recipe), hasStock = stock().foods.length + stock().seasonings.length;
  const shortfall = hasStock ? (m.length ? "不足　"+m.map(x=>x.name).join("・") : "材料・調味料がそろっています") : recipe.ingredients.filter(x=>!x.seasoning).slice(0,4).map(x=>x.name).join("・");
  const photo = photoInfo(recipe);
  return `<button class="recipe-card" data-recipe="${esc(recipe.id)}">
    ${photo ? `<img src="${esc(photo.path)}" alt="${esc(recipe.name)}の盛り付け例">` : `<div class="text-cover">元レシピを参照 ↗</div>`}
    <div class="recipe-copy"><span class="meta">${recipe.minutes ? esc(recipe.minutes)+"分" : "時間は目安なし"}　·　1人分 ${kcalText(recipe.nutrition?.kcal)}${recipeVideo(recipe) ? "　·　動画あり" : ""}</span>
    <h3>${esc(recipe.name)}</h3><p class="macro">${esc(macroText(recipe.nutrition))}</p><p class="stock-line">${esc(shortfall)}</p>
    ${photo ? `<small class="photo-by">写真　${esc(photo.author)}　${esc(photo.license)}</small>` : ""}</div></button>`;
}
function photoInfo(recipe) {
  const pic = Object.hasOwn(PHOTOS, recipe.photo) ? PHOTOS[recipe.photo] : null;
  if (pic) return {...pic, path:"docs/"+pic.file+".jpg"};
  const f = recipe.illustration;
  if (f && /^docs\/[a-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(f.path) && httpURL(f.source) && httpURL(f.terms)) return f;
  return null;
}
function cook() {
  const recipes = allRecipes().filter(r=>!timeLimit || (r.minutes && r.minutes<=timeLimit));
  const {foods,seasonings}=availableNames();
  const hasStock=foods.length || seasonings.length;
  if (hasStock) recipes.sort((a,b)=>missing(a).length-missing(b).length);
  $("#view").innerHTML = `<div class="section-top view-tools">
    <p>${hasStock ? "今あるもの　"+esc([...foods,...seasonings].slice(0,8).join("・")) : "冷蔵庫や調味料の棚を撮ると、家にあるもので作れる順に並びます。"}</p>
    <div class="actions">${button("pantry-photo","冷蔵庫・調味料の写真を選ぶ",true)}${button("edit-pantry","食材を入力")}</div></div>
    ${reviewBox()}<div class="section-top"><h2>献立の候補</h2><div class="actions"><div id="time-filter"></div>${button("discover","人気レシピを探す")}</div></div>
    <div class="recipes">${recipes.map(card).join("") || '<p class="empty">この時間で作れる候補はまだありません。</p>'}</div>`;
  DSUI.pick($("#time-filter"), {cap:"調理時間",value:String(timeLimit),items:[{value:"0",name:"指定なし"},{value:"15",name:"15分以内"},{value:"20",name:"20分以内"},{value:"30",name:"30分以内"}],onChange:v=>{timeLimit=Number(v);render();}});
}
function recipeVideo(recipe) {
  const v=recipe.video;
  return v && httpURL(v.source) && v.title ? v : null;
}
function recipeDetail(recipe, pendingId=null) {
  const video=recipeVideo(recipe);
  const photo = photoInfo(recipe);
  const soFar = mealTotals(savedMeals().filter(([,e])=>e.date===today()).map(([,e])=>e));
  const projected = Object.fromEntries(macroKeys.map(k=>[k, soFar[k]+recipe.nutrition?.[k]]));
  const projection = soFar.known && macroKeys.every(k=>Number.isFinite(recipe.nutrition?.[k]))
    ? `<p class="review-note">今日の計算済み${soFar.known}食に1人分を足すと　${esc(macroText(projected))}</p>` : "";
  const ingredients = recipe.ingredients.map(row=>`<li><span>${esc(row.name)}${row.seasoning ? '<small>調味料</small>' : ""}</span><b>${esc(row.amount)}</b></li>`).join("");
  const credit = photo ? `<p class="credit">盛り付け例　${ref(photo.author,photo.source)} · ${ref(photo.license,photo.terms)}（縮小・表示枠でトリミング）</p>` : "";
  const sources = ref("出典："+recipe.sourceTitle,recipe.url);
  modal(recipe.name,`${photo ? `<img class="detail-photo" src="${esc(photo.path)}" alt="${esc(recipe.name)}の盛り付け例">${credit}` : ""}
    <div class="facts"><b>${recipe.minutes ? recipe.minutes+"分　·　" : ""}1人分</b><span>約 ${numberText(recipe.nutrition?.kcal)} kcal　 ${esc(macroText(recipe.nutrition))}</span></div>
    <p class="muted">${esc(recipe.basis)}</p>${projection}${video?ref("動画で見る",video.source):""}<h3>材料</h3><ul class="ingredients">${ingredients}</ul>
    <h3>作り方</h3><ol class="steps">${recipe.steps.map(s=>`<li>${esc(s)}</li>`).join("")}</ol>
    ${video ? `<h3>動画</h3><p>${ref(video.title+"（"+video.author+"）",video.source)}</p>${video.caption?`<p class="muted">${esc(video.caption)}</p>`:""}` : ""}
    <h3>参考にしたレシピ</h3>${sources}<p>${esc(recipe.popularity || "")} ${recipe.popularityUrl ? ref("人気の根拠",recipe.popularityUrl) : ""}</p>
    <div class="actions">${pendingId ? button("keep-recipe","候補に加える",true)+button("discard","この候補を閉じる") : button("record-recipe","食べた分を記録",true)+button("share","レシピをコピー")}</div><div id="share-text"></div>`,{kind:"recipe",recipe,id:pendingId});
}
function shareText(r) {
  return [r.name+"（1人分）",r.minutes ? "調理時間　約"+r.minutes+"分" : "",r.ingredients.map(i=>i.name+" "+i.amount).join("、"),...r.steps.map((s,i)=>(i+1)+". "+s),"目安　"+numberText(r.nutrition?.kcal)+" kcal　"+macroText(r.nutrition),r.basis,r.sourceTitle+" "+r.url].filter(Boolean).join("\n");
}
async function copyRecipe() {
  const text = shareText(editing.recipe);
  try { await navigator.clipboard.writeText(text); DSUI.toast("レシピをコピーしました"); }
  catch { $("#share-text").innerHTML = '<label>共有するレシピ<textarea class="ds-input" rows="6" readonly></textarea></label>'; const t=$("#share-text textarea"); t.value=text; t.focus(); t.select(); }
}
async function draft(kind) {
  const context = {pantry:"添付した棚の全景・食品ラベル・レシートから、食材と調味料を1品ずつ候補にしてください。見える段や左右・前後、賞味期限か消費期限かと印字どおりの日付を記録してください。購入日は本人の申告か品物と対応するレシートで確認し、読めない項目は空欄に。",meal:"添付した食卓の写真から料理と食べた量の候補を作ってください。量、調理油、隠れた材料は推定と示し、判断材料のない栄養値は未入力で。",discover:"手元の材料で作れる人気レシピを探してください。Cookpadやみんなのきょうの料理の原典で人気の指標・時点・作者を確認し、出典付きで候補を保存してください。"}[kind];
  const place=kind==="pantry" && tab==="pantry" ? storageScope() : null;
  const {foods,seasonings}=availableNames();
  const request = ["食卓パックの meal-kitchen スキルを使ってください。手順はDayShirubeワークスペース（tools/tasks.py where）の packs/meal-kitchen/skills/meal-kitchen/SKILL.md にあります。", "依頼ID："+newKey(), context,
    "候補をパックの確認待ちに入れ、食卓に戻ると確認できることを伝えてください。",
    kind==="pantry" ? (place ? "選択した置き場所ID："+place.id+"（"+place.name+"）。段・区画："+(storageZone || "写真で確認")+"。区画の例："+ZONES[place.type].join("、") :
      "登録された置き場所："+stock().places.map(p=>p.name+"（"+p.id+"）").join("、")+"。写真・本人の説明と結び付かない置き場所は空欄。") : "",
    kind==="discover" ? "食材："+foods.join("、")+"\n調味料："+seasonings.join("、")+(timeLimit ? "\n調理時間："+timeLimit+"分以内" : "") : "",
    kind==="meal" ? "記録日："+journalDate : ""].filter(Boolean).join("\n");
  const ok=await api("chat.draft",{text:request.slice(0,4000),choosePhotos:kind!=="discover"});
  if (ok && kind==="discover") notice("依頼文を追加しました。チャットを開いて送信してください。");
}
function render() {
  if (!loaded) return;
  DSUI.seg($("#tabs"), {value:tab,items:[{value:"cook",label:"何を作る？"},{value:"pantry",label:"家の食品庫"},{value:"journal",label:"食事記録"}],onChange:v=>{tab=v;notice("");render();}});
  if (tab==="cook") cook(); else if (tab==="pantry") showPantry(); else journal();
}
document.addEventListener("click", async event => {
  const source=event.target.closest("[data-ref]");
  if (source) {
    event.preventDefault();
    const target=httpURL(source.dataset.ref);
    if (target && !busy) try {await api("ui.openReference",{target});} catch(e){notice(e.message,true);}
    return;
  }
  const el=event.target.closest("button"); if (!el || busy) return;
  const a=el.dataset.action;
  if (el.hasAttribute("data-place")) {showStorage(el.dataset.place);return;}
  if (el.hasAttribute("data-zone")) {showStorage(storagePlace,el.dataset.zone===storageZone ? "" : el.dataset.zone);return;}
  if (el.dataset.lot) {editLot(el.dataset.lot);return;}
  if (el.dataset.recipe) { const r=allRecipes().find(x=>x.id===el.dataset.recipe); if(r) recipeDetail(r); return; }
  if (el.dataset.review) {
    const key=el.dataset.review, e=readDraft(entries[key]);
    if (e.problem) {modal("読み取れない候補",`<p>${esc(e.problem)}。チャットで作り直しを頼めます。</p><div class="actions">${button("discard","この候補を閉じる",true)}</div>`,{kind:"broken",id:key});return;}
    if (e.kind==="pantry") pantryEditor(key); else if (e.kind==="meal") mealEditor(e,key); else if (e.kind==="recipe") recipeDetail(e,key);
    return;
  }
  if (el.dataset.meal) {mealEditor(entries[el.dataset.meal],el.dataset.meal); return;}
  if (!a) return;
  busy=true; el.disabled=true;
  try {
    if (a==="close") closeModal();
    else if (a==="reload") {await refresh(); notice("読み直しました。");}
    else if (a==="pantry-photo" || a==="meal-photo" || a==="discover") await draft(a.split("-")[0]);
    else if (a==="new-place" || a==="edit-place") {await loadStoragePhoto("home");placeEditor(a==="edit-place"?storagePlace:null);}
    else if (a==="save-place") await commitPlace();
    else if (a==="new-lot") editLot();
    else if (a==="save-lot") await commitLot();
    else if (a==="use-lot") confirmUseLot();
    else if (a==="cancel-use") $("#detail .actions").innerHTML=button("save-lot","食品を保存",true)+button("use-lot","使い切った");
    else if (a==="confirm-use") await useLot();
    else if (a==="add-review-row") {
      const rows=$("#review-rows");
      rows.insertAdjacentHTML("beforeend",lotFields(emptyLot(),rows.children.length,true));
      rows.lastElementChild.querySelector("[data-field=name]").focus();
    }
    else if (a==="edit-pantry") pantryEditor();
    else if (a==="save-pantry") await commitPantry();
    else if (a==="keep-recipe") {await put(editing.id,{...editing.recipe,state:"saved"}); closeModal(); render(); notice("献立の候補に加えました。");}
    else if (a==="record-recipe") {
      const r=editing.recipe; mealEditor({name:r.name,nutrition:r.nutrition,basis:r.basis,recipeId:r.id,portion:1});
    } else if (a==="share") await copyRecipe();
    else if (a==="new-meal") mealEditor({});
    else if (a==="save-meal") await saveMeal();
    else if (a==="discard" && editing.id) {await put(editing.id,{...entries[editing.id],state:"dismissed"});closeModal();render();notice("候補を閉じました。");}
  } catch(e){notice(e.message || "保存できませんでした。",true);}
  finally {busy=false;el.disabled=false;}
});
function loadKitchen() {
  DSUI.theme();
  refresh().catch(e=>{
    $("#view").innerHTML=button("reload","読み直す");
    notice(e.message,true);
  });
}
document.addEventListener("DOMContentLoaded",loadKitchen);
