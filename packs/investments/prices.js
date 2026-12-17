'use strict'
function createPrices({main,U,call,render}){
 const type='stock-close.v1'
 const box=document.createElement('details')
 box.className='ds-card stock-close'
 box.hidden=true
 main.after(box)
 let report={}
 const code=x=>x.type==='日本株' && /^([0-9][0-9A-Z]{3})(?:\s|$)/.exec(x.name)?.[1]
 function price(x){
  const n=report.prices?.[code(x)]
  return Number.isFinite(n)&&n>0?n:null
 }
 const fund=x=>x.account==='iDeCo'&&report.funds?.[x.name]
 function apply(x){
  const f=fund(x)
  if(f&&f.date>x.date)return {...x,date:f.date,nav:f.price,value:Math.round(f.price*x.qty/10000)}
  const close=price(x)
  if(!close||!x.date||!(report.date>x.date))return x
  return {...x,date:report.date,value:Math.round(close*x.qty*100)/100,close}
 }
 function sourceName(url){
  try{return new URL(url).hostname.replace(/^www\./,'')}catch{return ''}
 }
 const changes=()=>Object.entries(report.changes||{}).map(([k,v])=>k+' '+(v>0?'+':'')+v+'%')
 function notice(){
  if(box.hidden)return ''
  const alerts=[changes().length?'前取引日比 ±5%以上 '+changes().length+'件':'',
   report.state==='failed'?'価格の取得に失敗':report.missing?.length?'終値の一部を未取得':'',
   report.failedFunds?.length?'投信の更新に失敗':''].filter(Boolean)
  return alerts.length?'<button class="ds-btn price-alert" data-action="prices">'+U.esc(alerts.join(' ・ '))+'　詳細を見る</button>':''
 }
 function open(){
  box.open=true
  box.querySelector('summary').focus({preventScroll:true})
  box.scrollIntoView({block:'start'})
 }
 function show(visible,hold){
  const stocks=hold.filter(code)
  const funds=hold.filter(x=>x.account==='iDeCo'&&x.type==='投資信託')
  box.hidden=!visible||(!stocks.length&&!funds.length)
  if(box.hidden){box.open=false;return}
  const e=U.esc
  function group(title,items,isFund){
   if(!items.length)return ''
   const applied=items.filter(x=>apply(x)!==x).length
   const fetched=items.filter(x=>isFund?fund(x):price(x)).length
   return '<section><h3>'+title+'</h3><small>'+items.length+'件中 '+fetched+'件取得 ・ '+applied+'件反映 ・ '+(items.length-applied)+'件は登録額を使用</small>'+
    items.map(x=>{
     const value=isFund?fund(x)?.price:price(x)
     const date=isFund?fund(x)?.date:report.date
     const failed=isFund?report.failedFunds?.includes(x.name):report.missing?.includes(code(x))
     const quote=value?e(date)+'　'+e(value.toLocaleString('ja-JP'))+(isFund?'円／1万口':'円'):'未取得'
     const source=isFund?sourceName(fund(x)?.url):''
     return '<div class="quote"><div>'+e(x.name)+'<small>'+quote+(failed?'（更新失敗）':'')+(source?'<br>'+e(source):'')+'</small></div>'+
      '<div class="right">'+(apply(x)===x?'登録額':'反映済み')+'<small>登録時の評価日 '+e(x.date)+'</small></div></div>'
    }).join('')+'</section>'
  }
  box.innerHTML='<summary>価格の出典と反映状況</summary>'+
   '<p class="hint">登録した評価日より新しい価格だけを反映します。編集画面には登録時の明細が残ります。株式分割や売買後は数量と評価日を更新してください。</p>'+
   (report.state==='failed'?'<p>取得失敗 · 前回の値または登録額を使用しています。</p>':'')+
   (stocks.length?'<p>前取引日比 ±5%以上　'+(report.prior?e(changes().join('、')||'該当なし')+'（比較日 '+e(String(report.prior).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'))+'）':'比較待ち')+((report.unavailable?.length||report.missing?.length)?' ※比較できない銘柄あり':'')+'</p>':'')+
   '<div class="quote-groups">'+group('東証終値',stocks,false)+group('iDeCo 基準価額',funds,true)+'</div>'+
   (report.checked?'<small>東証終値の最終確認 '+e(report.checked)+'（日本時間）</small>':report.funds?'':'<small>価格の自動取得がないため、登録額を表示しています。「時価を調べる」で更新できます。</small>')
  if(/^https:\/\/www\.jpx\.co\.jp\/automation\/markets\/statistics-equities\/daily\/files\/\d{6}\/stq_\d{8}\.pdf$/.test(report.url)){
   const link=document.createElement('button')
   link.className='ds-btn'
   link.textContent='JPX 相場表（PDF）'
   link.onclick=()=>call('ui.openReference',{target:report.url}).catch(()=>U.toast('相場表を開けませんでした'))
   box.append(link)
  }
 }
 addEventListener('message',ev=>{
  if(ev.source!==parent||ev.data?.type!==type||!ev.data.report)return
  const next=ev.data.report
  if(JSON.stringify(next)===JSON.stringify(report))return
  report=next.state==='failed'&&!next.prices?{...report,profiles:next.profiles??report.profiles,state:'failed'}:next
  render()
 })
 parent.postMessage({type},'*')
 function history(manual){
  const dates=new Set(manual.map(x=>x.date))
  return manual.concat(Object.entries(report.daily||{}).filter(([date])=>!dates.has(date))
   .map(([date,amount])=>({date,amount,auto:true})))
 }
 function quote(x){
  const key=code(x)||(x.account==='iDeCo'&&x.type==='投資信託'?x.name:null)
  const q=key&&report.quotes?.[key]
  if(!q||!Number.isFinite(q.price)||q.price<=0)return null
  const stale=code(x)?report.state==='failed'||report.missing?.includes(key):report.failedFunds?.includes(key)
  return {...q,stale}
 }
 return {apply,show,open,notice,history,quote,profiles:()=>report.profiles,morning:()=>report.morning}
}
