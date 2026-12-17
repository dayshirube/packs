'use strict'
function paymentMonths(data,year){
 const months=Array.from({length:12},(_,i)=>({
  key:year+'-'+String(i+1).padStart(2,'0'),records:[],estimates:[],received:0,planned:0,estimate:0
 }))
 for(const x of data.pay||[]){
  const month=months.find(m=>x.date.startsWith(m.key+'-'))
  if(!month)continue
  month.records.push(x)
  month[x.state==='受取済'?'received':'planned']+=Number(x.amount)
 }
 const skipped=[]
 for(const x of dividendPositions(data,new Map())){
  if(!x.held)continue
  if(!paymentSchedule[x.code]){skipped.push(x.name);continue}
  for(const p of paymentSchedule[x.code]){
   const m=months[p.month-1],unit=p.unit,amount=x.held*unit
   const start=p.noteMonth===m.key?p.note:''
   const url=p.url||annualDividends[x.code]?.[2]
   m.estimates.push({...x,unit,amount,start,url})
   m.estimate+=amount
  }
 }
 return {months,skipped}
}

function createPaymentCalendar({U,main,card,line,btn,stat,yen,rows,call,today,edit}){
 const e=U.esc
 const initial=Number(today.slice(0,4))+1
 let year=initial,selected=0
 function paint(data){
  const {months,skipped}=paymentMonths(data,year)
  const active=months[selected]
  const total=key=>months.reduce((s,m)=>s+m[key],0)
  const max=Math.max(1,...months.map(m=>m.estimate))
  const years=new Set([initial-1,initial,initial+1,...data.pay.map(x=>Number(x.date.slice(0,4)))])
  const summary=line('<div id="pay-year"></div>'+btn('cal:add','入金・予定を追加',true))+
   '<section class="ds-card stack snapshot"><div class="stats">'+stat('年間目安（税引前）',skipped.length&&!total('estimate')?'—':yen(total('estimate')))+stat('受取済（手取）',yen(total('received')))+stat('登録予定（手取）',yen(total('planned')))+'</div>'+
   '<small>月を選ぶと銘柄別の内訳が開きます。棒は現在の保有数で計算した目安です。</small></section>'
  const grid='<div class="pay-grid">'+months.map((m,i)=>{
   const has=state=>m.records.some(r=>r.state===state)
   return '<button type="button" class="ds-card pay-tile" data-month="'+i+'" aria-pressed="'+(selected===i)+'">'+
    line('<b>'+(i+1)+'月</b><small>'+(m.estimates.length?m.estimates.length+'銘柄':'')+'</small>')+
    '<strong>'+(m.estimates.length?yen(m.estimate):'—')+'</strong><div class="track"><div style="background:var(--accent);width:'+100*m.estimate/max+'%"></div></div>'+
    '<small>'+(has('受取済')?'受取済 '+yen(m.received):'')+(has('受取済')&&has('予定')?' ／ ':'')+(has('予定')?'予定 '+yen(m.planned):'')+(!m.records.length?'記録なし':'')+'</small></button>'
  }).join('')+'</div>'
  const estimates=active.estimates.map((x,i)=>'<div class="row"><div><b>'+e(x.name)+'</b><br><small>'+x.held+' × '+x.unit+'円'+(x.start?' · '+e(x.start):'')+'</small></div><b>'+yen(x.amount)+'</b>'+(x.url?btn('cal:source:'+i,'出典'):'')+'</div>').join('')
  const details='<div id="pay-detail" class="duo">'+card((selected+1)+'月の目安（税引前）',estimates||'<small>対象の支払予測はありません。</small>')+
   card((selected+1)+'月の受取実績・予定（手取）',rows('pay',[...active.records].sort((a,b)=>a.date.localeCompare(b.date))))+'</div>'
  main.innerHTML=summary+grid+details+
   '<div class="hint">'+(referenceDate?referenceLabel()+'確認の':'登録した')+'配当予想・分配実績と支払月を毎年に当てはめた比較用の目安です。NISAの国内株・国内上場ETFが対象。積立による買い増しや試算用の単価変更は含みません。権利日時点の数量、実際の支払日、金額は明細で確認してください。手取の記録は目安に加算しません。'+
   (skipped.length?' 支払月未設定：'+e(skipped.join('、')):'')+'</div>'+(skipped.length?btn('ai:reference','配当と支払月を調べる'):'')
  U.pick(document.getElementById('pay-year'),{value:String(year),items:[...years].sort((a,b)=>b-a).map(v=>({name:v+'年',value:String(v)})),onChange:v=>{year=Number(v);paint(data)}})
  for(const button of main.querySelectorAll('[data-month]'))button.onclick=()=>{
   selected=Number(button.dataset.month);paint(data)
   main.querySelector('[data-month="'+selected+'"]').focus({preventScroll:true})
   document.getElementById('pay-detail').scrollIntoView({block:'nearest'})
  }
  main.querySelector('[data-action="cal:add"]').onclick=()=>edit('pay',null,{date:active.key===today.slice(0,7)?today:'',state:active.key>today.slice(0,7)?'予定':'受取済'})
  for(const b of main.querySelectorAll('[data-action^="cal:source:"]'))b.onclick=()=>{
   const target=active.estimates[Number(b.dataset.action.split(':')[2])].url
   call('ui.openReference',{target}).catch(()=>U.toast('出典を開けませんでした'))
  }
 }
 paint.selectDate=date=>{year=Number(date.slice(0,4));selected=Number(date.slice(5,7))-1}
 return paint
}
