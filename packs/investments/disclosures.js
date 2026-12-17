'use strict'
function createDisclosurePanel({main,U,call}){
 const box=document.createElement('aside')
 main.before(box)
 box.hidden=true
 const type='dividend-watch.v1'
 let report,active=false
 function show(){
  box.hidden=!active||!report
  if(!report)return
  const {state,items=[],codes=[],checked,gap,since}=report
  const stamp=checked?'最終取得 '+checked+'（日本時間）':''
  const summary=state==='failed'?'取得失敗 · 次回再試行':state==='empty'?'対象銘柄なし':codes.length+'銘柄 · 開示 '+items.length+'件'
  const e=U.esc
  const open=box.querySelector('details')?.open
  box.innerHTML='<details class="ds-card" style="margin-top:12px" '+(open?'open':'')+'><summary style="cursor:pointer"><b>増配・減配チェック　'+e(summary)+'</b><br><small>'+e(stamp)+'</small></summary>'+
   '<p class="hint">PC版で定期的に確認。'+(since?e(since)+' 以降の直近60件。':'')+'表題からの判定です。決算短信や分配金は原文で金額を確認してください。予測単価は変更しません。</p>'+
   (gap?'<p>休止期間が長いため '+e(gap)+' より前に未確認の期間があります。</p>':'')+
   items.map((r,i)=>'<div class="row"><div><b>'+e(r.kind)+' · '+e(r.code)+'</b><br>'+e(r.title)+'<br><small>'+e(r.date)+'</small></div><button class="ds-btn" data-doc="'+i+'">原文</button><button class="ds-btn" data-verify="'+i+'">金額を照合</button></div>').join('')+
   '<small>開示一覧　やのしん TDnet WEB-API</small></details>'
  box.onclick=ev=>{
   const key=ev.target.dataset.doc??ev.target.dataset.verify
   if(key==null)return
   const r=items[key]
   if(!/^https:\/\/(www\.release\.tdnet\.info\/inbs\/\d+\.pdf|www\.jpx\.co\.jp\/listing\/disclosure\/01\.html)$/.test(r.url))return
   if(ev.target.dataset.doc!=null)call('ui.openReference',{target:r.url}).catch(()=>U.toast('開示を開けませんでした'))
   else U.chat('投資パックで銘柄 '+r.code+' の '+r.date.slice(0,10)+' の開示（'+r.url+'）を確認して。原文と前回の配当予想を同じ期間・分割調整後の単価で比較し、増減額と影響を教えて。ETFは前年同期の分配実績と比較。変更は保存前に確認して。')
  }
 }
 addEventListener('message',ev=>{
  if(ev.source!==parent||ev.data?.type!==type||!ev.data.report)return
  report=ev.data.report
  show()
 })
 show()
 return visible=>{
  active=visible
  show()
  if(visible)parent.postMessage({type},'*')
 }
}
