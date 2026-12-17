'use strict'
function createHoldings({U,main,openNews,btn,stat,sum,known,yen,pct,gain,quote,plot}){
 const e=U.esc
 const sorts={value:'評価額が高い順',rise:'上昇率が高い順',fall:'下落率が高い順',profit:'利益が大きい順',loss:'損失が大きい順',rate:'損益率が高い順',name:'銘柄名・コード順',date:'評価日が新しい順'}
 let type='',account='',sort='value'
 function reset(){type=account=''}
 const profit=x=>known(x.cost)?x.value-x.cost:null
 const rate=x=>x.cost>0?profit(x)/x.cost:null
 function movement(x){
  const q=quote(x)
  return Number.isFinite(q?.delta)&&q.price>q.delta?q.delta/(q.price-q.delta):null
 }
 function compare(a,b){
  if(sort==='name')return a.name.localeCompare(b.name,'ja',{numeric:true})
  if(sort==='date')return b.date.localeCompare(a.date)
  const metric=['rise','fall'].includes(sort)?movement:sort==='value'?x=>x.value:sort==='rate'?rate:profit
  const l=metric(a),r=metric(b)
  if(l==null||r==null)return Number(l==null)-Number(r==null)
  return sort==='loss'||sort==='fall'?l-r:r-l
 }
 const fund=x=>x.type==='投資信託'
 const qty=x=>Number(x.qty).toLocaleString('ja-JP',{maximumFractionDigits:8})+(fund(x)?'口':'株')
 const percent=n=>n==null?'—':(n>0?'+':'')+pct(n)
 function symbol(code){
  if(!companyLogos[code])return ''
  return '<span class="company"><img src="'+companyLogos[code]+'" alt=""></span>'
 }
 const money=v=>v.toLocaleString('ja-JP',{maximumFractionDigits:2})+'円'
 function change(q){
  if(!q||!Number.isFinite(q.delta)||q.price<=q.delta)return '—'
  const d=q.delta,sign=d>0?'+':''
  return '<span class="'+(d>0?'up':d<0?'down':'')+'">'+sign+money(d)+'　'+sign+(100*d/(q.price-d)).toFixed(2)+'%</span>'
 }
 function market(x){
  const q=quote(x)
  const label=fund(x)?'基準価額／1万口':'終値／株'
  return '<div class="market-price"><small class="mobile-caption">'+label+' ・ 前日比</small>'+
   (q?'<b>'+money(q.price)+'</b><small>'+change(q)+'</small><small>'+e(q.date)+(q.stale?' ・ 更新失敗':'')+'</small>':'—')+'</div>'
 }
 function drawPrice(el,q){
  const points=Object.entries(q.points||{}).filter(([date,v])=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(v)&&v>0&&date<=q.date)
   .sort(([a],[b])=>a.localeCompare(b)).map(([date,amount])=>({date,amount}))
  if(points.length===1&&Number.isFinite(q.delta)&&q.price>q.delta)points.unshift({date:'前回',amount:q.price-q.delta})
  plot(points,false,el,money)
 }
 function detail(x,trigger){
  const dialog=document.createElement('dialog')
  dialog.className='position ds-card'
  const unit=fund(x)?'／1万口':'／株'
  const info=[
   ['口座',e(x.account)],['数量',e(qty(x))],['評価日',e(x.date)],['評価額',yen(x.value)],
   ['取得総額',known(x.cost)?yen(x.cost):'未入力'],
   ['取得単価',known(x.cost)&&x.qty>0?yen(x.cost/x.qty*(fund(x)?10000:1))+unit:'—'],
   ['評価損益',known(x.cost)?gain(profit(x))+' （'+percent(rate(x))+'）':'—']
  ]
  if(x.close)info.push(['終値',e(x.close.toLocaleString('ja-JP'))+'円／株'])
  if(x.nav)info.push(['基準価額',yen(x.nav)+'／1万口'])
  if(x.region)info.push(['投資地域',e(x.region)])
  if(x.sector)info.push(['業種・テーマ',e(x.sector)])
  const q=quote(x)
  const graph=q?'<section class="quote-chart"><b>'+(fund(x)?'基準価額（1万口）':'終値（1株）')+'</b><div class="plot-area"></div>'+
   '<small>'+e(q.date)+' 前日比　'+change(q)+(q.stale?' ・ 更新失敗':'')+'</small><small>取得した価格の推移です。分割・分配金は未調整です。</small></section>':''
  dialog.innerHTML='<small>'+e(x.type)+'</small><h3 id="position-title">'+e(x.name)+'</h3>'+graph+'<dl>'+
   info.map(([key,value])=>'<div><dt>'+key+'</dt><dd>'+value+'</dd></div>').join('')+'</dl>'+
   (x.note?'<div class="note">'+e(x.note)+'</div>':'')+'<div class="position-links"><button class="ds-btn" id="dismiss">閉じる</button><button class="ds-btn primary" id="issuer-news">ニュース・決算</button></div>'
  dialog.setAttribute('aria-labelledby','position-title')
  dialog.querySelector('#dismiss').onclick=()=>dialog.close()
  dialog.querySelector('#issuer-news').onclick=()=>{dialog.close();openNews(x.name)}
  dialog.onclose=()=>{dialog.remove();trigger.focus({preventScroll:true})}
  document.body.append(dialog)
  dialog.showModal()
  if(q)drawPrice(dialog.querySelector('.plot-area'),q)
 }
 function row(x,index,total){
  const match=x.type==='日本株'&&/^([0-9][0-9A-Z]{3})\s+(.+)$/.exec(x.name)
  const share=total?x.value/total:0
  const result=profit(x)
  return '<div class="holding">'+
   '<button class="security" title="銘柄の明細を開く" data-position="'+index+'" aria-haspopup="dialog">'+symbol(match?.[1])+'<span><b>'+e(match?match[2]:x.name)+'</b><small>'+
   (match?'<code>'+e(match[1])+'</code>':'')+e(x.type)+' ・ '+e(x.account)+'<span class="mobile-qty"> ・ '+e(qty(x))+'</span></small></span></button>'+
   '<div class="quantity">'+e(qty(x))+'</div>'+market(x)+
   '<div class="valuation"><small class="mobile-caption">評価額</small><b>'+yen(x.value)+'</b><small>'+e(x.date)+'</small></div>'+
   '<div class="result"><small class="mobile-caption">評価損益</small>'+(result==null?'取得額不明':'<b>'+gain(result)+'</b><small>'+percent(rate(x))+'</small>')+'</div>'+
   '<div class="weight"><span class="mobile-caption">全体比 </span>'+(total?pct(share):'—')+'<div><i style="width:'+100*share+'%"></i></div></div>'+
   btn('edit:hold:'+x.id,'編集')+'</div>'
 }
 function draw(all,notice){
  const types=[...new Set(all.map(x=>x.type))]
  if(!types.includes(type))type=''
  const pool=all.filter(x=>!type||x.type===type)
  const accounts=[...new Set(pool.map(x=>x.account))]
  if(!accounts.includes(account))account=''
  const shown=pool.filter(x=>!account||x.account===account).sort(compare)
  const total=sum(all,'value'),balance=sum(shown,'value'),cost=sum(shown,'cost')
  const complete=shown.length&&shown.every(x=>known(x.cost))
  const summary='<div class="ds-card position-summary">'+
   stat('表示中の評価額 ・ '+shown.length+' / '+all.length+'件',shown.length?yen(balance):'—')+
   stat('評価損益',complete?gain(balance-cost):shown.length?'取得額未入力':'—')+
   stat('損益率',complete&&cost?percent((balance-cost)/cost):'—')+
   stat('保有資産全体に占める割合',total?pct(balance/total):'—')+'</div>'
  const header='<div class="holding head"><span>銘柄・口座</span><span>数量</span><span>終値・基準価額<br>前日比 / 騰落率</span><span>評価額 / 評価日</span><span>評価損益 / 率</span><span>全体比</span></div>'
  main.innerHTML=summary+notice+'<div class="position-tools"><div id="pick"></div><div id="account"></div><div id="order"></div>'+
   btn('ai:hold','明細を取り込む')+btn('add:hold','＋ 追加',true)+'</div>'+
   '<section class="ds-card holdings">'+(shown.length?header+shown.map((x,i)=>row(x,i,total)).join(''):'<p class="hint">明細を取り込むか、銘柄を追加してください。</p>')+'</section>'
  for(const trigger of main.querySelectorAll('.security'))trigger.onclick=()=>detail(shown[trigger.dataset.position],trigger)
  function pick(id,label,items,value,change){
   U.pick(document.getElementById(id),{label,items,value,right:id==='account'&&innerWidth<530,onChange:v=>{
    change(v)
    draw(all,notice)
    main.querySelector('#'+id+' button').focus({preventScroll:true})
   }})
  }
  const choices=(title,values)=>[{value:'',name:title},...values.map(value=>({value,name:value}))]
  pick('pick','商品',choices('全商品',types),type,v=>{type=v})
  pick('account','口座',choices('全口座',accounts),account,v=>{account=v})
  pick('order','並べ替え',Object.entries(sorts).map(([value,name])=>({value,name})),sort,v=>{sort=v})
 }
 return {draw,reset}
}
