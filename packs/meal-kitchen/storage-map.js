"use strict";
let storagePlace = "", storageZone = "";
const storagePhotos = new Map();
const storageScope = () => stock().places.find(p=>p.id===storagePlace);
const inPlace = (lot,id,places) => id===UNPLACED ? !places.some(p=>p.id===lot.place) : lot.place===id;
function showStorage(id="",zone="") {
  storagePlace=id; storageZone=zone; tab="pantry"; notice(""); render();
}
function samplePlan() {
  return '<div class="plan-drawing" aria-hidden="true"><div class="room-kitchen"><span>キッチン</span><i class="worktop"></i></div><div class="room-pantry"><span>食品庫</span></div><div class="room-dining"><span>ダイニング</span><i class="dining-table"></i></div><div class="plan-door"></div></div>';
}
function usablePhoto(record) {
  return record && /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(record.data || "") && record.width>0 && record.height>0;
}
function pinStyle(left,top) {
  const x=Math.max(0,Math.min(100,left)), y=Math.max(0,Math.min(100,top));
  const offset=n=>n<=12 ? 0 : n>=88 ? -100 : -50;
  return `left:${x}%;top:${y}%;transform:translate(${offset(x)}%,${offset(y)}%)`;
}
function planHTML(places, editable=false, active="") {
  const img=storagePhotos.get("home"), hasPhoto=usablePhoto(img);
  const pins=places.map(p=>{
    const count=stock().lots.filter(l=>l.place===p.id).length;
    const style=pinStyle(p.x,p.y);
    return editable ? `<span class="map-pin ${p.id===active?"chosen":""}" data-pin-id="${esc(p.id)}" style="${style}">${esc(p.name)}</span>`
      : `<button type="button" class="map-pin" data-place="${esc(p.id)}" style="${style}"><strong>${esc(p.name)}</strong><small>${count}件</small></button>`;
  }).join("");
  return `<div class="house-plan${hasPhoto ? " own-plan" : ""}" ${editable?'data-position-map':''} style="aspect-ratio:${hasPhoto?Number(img.width)+"/"+Number(img.height):"16/9"}">
    ${hasPhoto?`<img alt="登録した間取り" src="${img.data}">`:samplePlan()}${pins}</div>`;
}
async function loadStoragePhoto(key) {
  if(storagePhotos.has(key)) return;
  const rec=await api("store.get",{group:"storage-photos",key});
  if(!storagePhotos.has(key)) storagePhotos.set(key,rec);
  if(usablePhoto(rec)) updatePhotoView(key);
}
function updatePhotoView(key) {
  if(tab!=="pantry" || (storagePlace || "home")!==key) return;
  const photo=storagePhotos.get(key);
  if(!usablePhoto(photo)) return;
  if(key==="home") {
    const plan=$("#view .house-plan");
    if(plan) plan.outerHTML=planHTML(stock().places);
    const title=$("#view [data-plan-title]");
    if(title) title.textContent="自分の間取り";
  } else {
    const target=$("#view .reference-image");
    if(target) {
      const img=document.createElement("img");img.src=photo.data;img.alt=(storageScope()?.name || "収納")+"の参考写真";
      target.replaceChildren(img);
    }
  }
  const label=$("#view .photo-input span");
  if(label) label.textContent=key==="home"?"間取りを差し替え":"写真を差し替え";
}
function offerPhoto(key, label) {
  return `<label class="ds-btn photo-input"><span>${esc(label)}</span><input type="file" data-storage-image="${esc(key)}" accept="image/jpeg,image/png,image/webp"></label>`;
}
async function storeImage(input) {
  const file=input.files[0], key=input.dataset.storageImage;
  if (!file) return;
  if (!["image/jpeg","image/png","image/webp"].includes(file.type)) throw Error("JPEG・PNG・WebPの写真を選んでください。");
  const expected=storagePhotos.has(key) ? storagePhotos.get(key) : await api("store.get",{group:"storage-photos",key});
  const src=await createImageBitmap(file,{imageOrientation:"from-image"});
  let result=null;
  try {
    for (const edge of [1280,960,720,480]) {
      const scale=Math.min(1,edge/Math.max(src.width,src.height)), c=document.createElement("canvas");
      c.width=Math.max(1,Math.round(src.width*scale)); c.height=Math.max(1,Math.round(src.height*scale));
      const ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(src,0,0,c.width,c.height);
      const data=c.toDataURL("image/jpeg",.77);
      if (data.length<235000) {result={data,width:c.width,height:c.height};break;}
    }
  } finally {src.close();}
  if (!result) throw Error("画像を小さくして、もう一度選んでください。");
  await api("store.set",{group:"storage-photos",key,expected,value:result});
  storagePhotos.set(key,result);updatePhotoView(key);notice(key==="home"?"間取りを設定しました。収納の編集からピンを動かせます。":"収納の参考写真を設定しました。");
}
function lotList(lots, withPlace=false) {
  if (!lots.length) return '<p class="empty">ここに登録した食品はまだありません。</p>';
  return `<div class="lot-list">${[...lots].sort(expiryOrder).map(l=>{
    const expiry=l.expiresOn ? (l.expiryType || "期限")+" "+l.expiresOn : "期限未確認";
    const where=[withPlace?placeName(l.place):"",l.zone,l.position].filter(Boolean).join(" ・ ");
    return `<button type="button" class="lot" data-lot="${esc(l.id)}"><b>${esc(l.name)}</b><span>${esc(where || "段・位置未設定")}</span>
      <small class="${overdue(l)?"past-date":""}">${esc(expiry)}${overdue(l)?"（経過）":""}</small><small>購入日 ${esc(l.purchasedOn || "未確認")}</small></button>`;
  }).join("")}</div>`;
}
function houseView(s) {
  const unplaced=s.lots.filter(l=>inPlace(l,UNPLACED,s.places));
  const img=storagePhotos.get("home");
  return `<div class="section-top view-tools"><p>間取りの収納をタップすると、棚の中身と食品の期限が見られます。</p>
    <div class="actions">${offerPhoto("home",usablePhoto(img)?"間取りを差し替え":"自分の間取りを設定")}${button("new-place","置き場所を追加")}</div></div>
    ${reviewBox()}<div class="storage-columns"><section class="map-panel"><div class="section-top"><h2 data-plan-title>${usablePhoto(img)?"自分の間取り":"見本の間取り"}</h2></div>${planHTML(s.places)}</section>
    <aside class="storage-aside"><h2>置き場所</h2>${s.places.map(p=>`<button class="place-row" data-place="${esc(p.id)}"><span><b>${esc(p.name)}</b><small>${esc(p.room || PLACE_TYPES[p.type])}</small></span><strong>${s.lots.filter(l=>l.place===p.id).length}件 ›</strong></button>`).join("")}
     ${unplaced.length?`<button class="place-row" data-place="${UNPLACED}"><b>置き場所未設定</b><strong>${unplaced.length}件 ›</strong></button>`:""}
    </aside></div><div class="section-top"><h2>家にある食品</h2>${button("new-lot","食品を追加")}</div>${lotList(s.lots,true)}`;
}
function zoneButton(zone,lots) {
  const matches=lots.filter(l=>l.zone===zone);
  return `<button type="button" class="shelf-zone" data-zone="${esc(zone)}" aria-pressed="${storageZone===zone}">
    <b>${esc(zone)}</b><span class="zone-foods">${matches.slice(0,3).map(l=>`<em>${esc(l.name)}${l.position?`<small>${esc(l.position)}</small>`:""}</em>`).join("") || "—"}</span>${matches.length>3?`<small>ほか${matches.length-3}件</small>`:""}</button>`;
}
function cabinetView(p,lots) {
  const zones=ZONES[p.type]||ZONES.shelf;
  const other=[...new Set(lots.map(l=>l.zone).filter(z=>z && !zones.includes(z)))];
  const body=zones.filter(z=>z!=="ドアポケット").map(z=>zoneButton(z,lots)).join("");
  return `<figure class="cabinet-view"><div class="cabinet ${p.type==="fridge"?"is-fridge":p.type==="freezer"?"is-freezer":"is-shelf"}"><div class="shelf-body">${body}</div>
    ${p.type==="fridge"?`<div class="shelf-door">${zoneButton("ドアポケット",lots)}</div>`:""}</div>
    <figcaption>段をタップすると、その段の食品と期限が見られます。</figcaption></figure>
    ${other.length?`<div class="other-zones">${other.map(z=>zoneButton(z,lots)).join("")}</div>`:""}`;
}
function placeView(s) {
  const p=storageScope(), unplaced=storagePlace===UNPLACED;
  const lots=s.lots.filter(l=>inPlace(l,storagePlace,s.places));
  const filtered=storageZone ? lots.filter(l=>l.zone===storageZone):lots;
  const photo=storagePhotos.get(storagePlace);
  const header=`<button class="link back-home" data-place="">‹ 家の間取り</button><section class="intro"><div><h1>${esc(p?.name || "置き場所未設定")}</h1>
    <p>${esc(p ? [p.room,p.name===PLACE_TYPES[p.type]?"":PLACE_TYPES[p.type]].filter(Boolean).join(" ・ ") : "食品を開いて置き場所と段を指定できます。")}</p></div>
    <div class="actions">${p?button("pantry-photo","この収納の写真を送る",true):""}${button("new-lot","食品を追加")}${p?button("edit-place","置き場所を編集"):""}</div></section>`;
  if(unplaced || !p) return header+reviewBox()+lotList(lots);
  return header+reviewBox()+`<div class="storage-columns"><section class="map-panel"><h2>棚の見取り図</h2>${cabinetView(p,lots)}
    <details class="ref-photo"><summary>収納の参考写真</summary><div class="reference-image">${usablePhoto(photo)?`<img src="${photo.data}" alt="${esc(p.name)}の参考写真">`:""}</div>${offerPhoto(p.id,usablePhoto(photo)?"写真を差し替え":"写真を設定")}</details></section>
    <section class="storage-aside"><div class="section-top"><h2>${esc(storageZone||"収納の食品")} <small>${filtered.length}件</small></h2>
    ${storageZone?'<button class="link" data-zone="">すべて表示</button>':""}</div>${lotList(filtered)}</section></div>
    ${p.type==="fridge" && !lots.length?'<details class="sample-stock"><summary>冷蔵庫の記入例を見る</summary><img src="docs/storage.png" loading="lazy" alt="見本の食品を入れた冷蔵庫の段と日付"></details>':""}`;
}
function showPantry() {
  const s=stock();
  if (storagePlace && storagePlace!==UNPLACED && !s.places.some(p=>p.id===storagePlace)) storagePlace="";
  $("#view").innerHTML=storagePlace ? placeView(s):houseView(s);
  const key=storagePlace || "home";
  if(key!==UNPLACED) loadStoragePhoto(key).catch(e=>notice(e.message,true));
}
function placeEditor(id) {
  const s=stock(), current=s.places.find(p=>p.id===id);
  const p=current || {id:"p-"+newKey(),name:"",room:"",type:"shelf",x:50,y:50};
  const layoutPlaces=current ? s.places : [...s.places,{...p,name:"新しい収納"}];
  const option=Object.entries(PLACE_TYPES).map(([k,v])=>`<option value="${k}"${k===p.type?" selected":""}>${v}</option>`).join("");
  modal(current?"置き場所を編集":"置き場所を追加",`<label>収納の名前<input class="ds-input" id="place-name" maxlength="40" value="${esc(p.name)}" placeholder="例　廊下の備蓄棚"></label>
    <div class="fields"><label>部屋<input class="ds-input" id="place-room" maxlength="40" value="${esc(p.room)}"></label><label>収納の種類<select class="ds-input" id="place-type">${option}</select></label></div>
    <h3>間取り上の位置</h3><p class="muted">図をタップするか、横・縦の位置を指定してください。</p>${planHTML(layoutPlaces,true,p.id)}
    <div class="fields"><label>横（%）<input type="number" min="0" max="100" step="any" id="pin-x" class="ds-input" value="${p.x}"></label><label>縦（%）<input type="number" min="0" max="100" step="any" id="pin-y" class="ds-input" value="${p.y}"></label></div>
    ${button("save-place","置き場所を保存",true)}`,{kind:"place",id:p.id});
  const map=$("[data-position-map]"), pin=map.querySelector(".chosen");
  const showPin=()=>{pin.style.cssText=pinStyle($("#pin-x").value,$("#pin-y").value);};
  map.onclick=e=>{const r=map.getBoundingClientRect();$("#pin-x").value=Math.round(100*(e.clientX-r.left)/r.width);$("#pin-y").value=Math.round(100*(e.clientY-r.top)/r.height);showPin();};
  $("#pin-x").oninput=showPin;$("#pin-y").oninput=showPin;
}
async function commitPlace() {
  const id=editing.id, name=$("#place-name").value.trim(), s=stock();
  const x=$("#pin-x").valueAsNumber,y=$("#pin-y").valueAsNumber;
  if (!name || ![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=100)) throw Error("収納の名前と図の位置（0〜100%）を確認してください。");
  const p={id,name,room:$("#place-room").value.trim(),type:$("#place-type").value,x,y};
  const places=s.places.some(v=>v.id===id)?s.places.map(v=>v.id===id?p:v):[...s.places,p];
  await persistInventory({...s,places});closeModal();showStorage();notice("置き場所を保存しました。");
}
document.addEventListener("change",e=>{
  const input=e.target.closest("[data-storage-image]");
  if (input) storeImage(input).catch(err=>notice(err.message,true)).finally(()=>{input.value="";});
});
