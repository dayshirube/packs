'use strict'
function createPortfolioCharts({U,main,breakdown,yen,pct,gain,known}){
 const e=U.esc
 const palette=['#3981b9','#168e84','#8675bd','#d19a44','#c2677b','#6593a4','#829c53']
 let group='type',mode='auto',period='auto'
 function pick(id,items,value,change){
  const el=main.querySelector('#'+id)
  U.pick(el,{right:true,label:id==='group'?'資産構成の分類':'表示期間',items:Object.entries(items).map(([value,name])=>({value,name})),value,onChange:v=>{
   change(v)
   main.querySelector('#'+id+' button')?.focus({preventScroll:true})
  }})
 }
 function allocation(){
  const box=main.querySelector('#allocation')
  const items=breakdown(group)
  let start=0
  const arcs=items.map(({ratio},i)=>{
   const from=start
   start+=ratio*100
   return palette[i%palette.length]+' '+from+'% '+start+'%'
  })
  const fill=start?'conic-gradient('+arcs.join(',')+')':'var(--line)'
  box.innerHTML='<div class="line"><b class="chart-title">資産構成</b><div id="group"></div></div>'+
   '<div class="mix"><div class="ring" aria-hidden="true" style="background:'+fill+'"><div><small>最大比率</small><strong>'+pct(items[0].ratio)+'</strong></div></div>'+
   '<div class="legend">'+items.map(({label,val,ratio},i)=>'<div class="slice"><i style="background:'+palette[i%palette.length]+'"></i>'+
    '<span>'+e(label)+'</span><b>'+yen(val)+'</b><span>'+pct(ratio)+'</span></div>').join('')+'</div></div>'
  pick('group',{type:'商品別',account:'口座別'},group,v=>{group=v;allocation()})
 }
 function ranking(hold){
  const positions=new Map()
  for(const x of hold){
   const row=positions.get(x.name)||{name:x.name,value:0,complete:true}
   if(!known(x.cost))row.complete=false
   else row.value+=x.value-x.cost
   positions.set(x.name,row)
  }
  const rows=[...positions.values()].filter(x=>x.complete).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)).slice(0,5)
  const max=Math.max(1,...rows.map(x=>Math.abs(x.value)))
  const missing=[...positions.values()].filter(x=>!x.complete).length
  return '<section class="ds-card ranks"><div class="line"><b class="chart-title">銘柄別の評価損益</b><small>損益の大きい順・最大5件</small></div>'+
   rows.map(({name,value})=>'<div class="rank"><span title="'+e(name)+'">'+e(name)+'</span><div class="scale"><i class="'+(value<0?'loss':'profit')+'" style="width:'+50*Math.abs(value)/max+'%"></i></div><b>'+gain(value)+'</b></div>').join('')+
   '<small>同じ銘柄名は口座を合算'+(missing?' ・ 取得額が不明な'+missing+'銘柄を除外':'')+'</small></section>'
 }
 function plot(points,forecast,el=main.querySelector('.plot-area'),format=yen){
  const quote=!!el.closest('.position')
  if(points.length<2){
   el.innerHTML='<p>'+(points.length?e(points[0].date)+'　'+format(points[0].amount):'記録がありません')+'</p><small>2日分の記録がそろうと推移を表示します。</small>'
   return
  }
  const values=points.map(x=>Number(x.amount))
  const low=Math.min(...values), high=Math.max(...values)
  const pad=Math.max(quote?0.01:1,(high-low)*.15,high*.002)
  const factor=quote?100:1
  const min=Math.max(0,Math.floor((low-pad)*factor)/factor),max=Math.ceil((high+pad)*factor)/factor
  const time=points.map((p,i)=>forecast||points[0].date==='前回'?i:Date.parse(p.date))
  const xs=time.map(t=>100*(t-time[0])/(time.at(-1)-time[0]))
  const ys=values.map(v=>100*(max-v)/(max-min))
  const path=xs.map((x,i)=>x+','+ys[i]).join(' ')
  const last=values.length-1
  el.innerHTML='<div class="line readout"><strong></strong><span></span></div>'+
   '<div class="plot-grid"><div class="axis"><small>'+format(max)+'</small><small>'+format((max+min)/2)+'</small><small>'+format(min)+'</small></div>'+
   '<div class="plot" role="slider" tabindex="0" aria-label="'+(forecast?'試算年':'記録日')+'" aria-valuemin="0" aria-valuemax="'+last+'">'+
   '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs>'+
   '<polygon stroke="none" fill="url(#wash)" points="0,100 '+path+' 100,100"/><polyline vector-effect="non-scaling-stroke" stroke-width="2.5" stroke-linejoin="round" points="'+path+'"/></svg>'+
   '<i><em></em></i></div><div class="line ticks"><small>'+e(points[0].date)+'</small><small>'+e(points[last].date)+'</small></div></div>'
  const plot=el.querySelector('.plot'),mark=plot.querySelector('i')
  let current
  function select(i){
   if(i===current)return
   current=i
   const label=points[i].date+'　'+format(values[i])
   el.querySelector('strong').textContent=label
   el.querySelector('.readout>span').innerHTML=quote?'':(forecast?'現在比 ':'初日比 ')+gain(values[i]-values[0])
   mark.style.left=xs[i]+'%'
   mark.firstChild.style.top=ys[i]+'%'
   plot.setAttribute('aria-valuenow',i)
   plot.setAttribute('aria-valuetext',label)
  }
  plot.onpointerdown=plot.onpointermove=ev=>{
   const rect=plot.getBoundingClientRect(),x=100*(ev.clientX-rect.left)/rect.width
   select(xs.reduce((k,v,i)=>Math.abs(v-x)<Math.abs(xs[k]-x)?i:k,0))
  }
  plot.onkeydown=ev=>{
   const next={Home:0,End:last,ArrowLeft:current-1,ArrowDown:current-1,ArrowRight:current+1,ArrowUp:current+1}[ev.key]
   if(next==null)return
   ev.preventDefault()
   select(Math.min(last,Math.max(0,next)))
  }
  select(last)
 }
 function draw(data,amount,history,home){
  if(home&&data.hold.length)allocation()
  const box=main.querySelector('#performance')
  if(!box)return
  const records=[...history].sort((a,b)=>a.date.localeCompare(b.date))
  const canProject=home&&data.hold.length
  const forecast=canProject&&(mode==='future'||(mode==='auto'&&records.length<2))
  const {monthly}=investmentPace(data)
  const options={'30':'30日','90':'90日',all:'全期間'}
  if(canProject)options.future='5年試算'
  const defaultRange=records.length>1&&records.at(-2).date<U.date.addDays(records.at(-1).date,-89)?'all':'90'
  const selected=forecast?'future':home?(mode==='auto'||mode==='future'?defaultRange:mode):(period==='auto'?defaultRange:period)
  const cutoff=records.length&&selected!=='all'&&!forecast?U.date.addDays(records.at(-1).date,1-Number(selected)):''
  const points=forecast?projectAssets({initial:amount,monthly,years:5,target:10000000},3).annual.map((amount,i)=>({date:i?i+'年後':'現在',amount})):records.filter(p=>p.date>=cutoff)
  box.innerHTML='<div class="line"><b class="chart-title">'+(forecast?'資産の5年間の試算':'評価額の推移')+'</b><div id="range"></div></div><div class="plot-area"></div><small>'+
   (forecast?'年率3% ・ 毎月末 '+yen(monthly)+' を積立 ・ 税や費用を除く試算':'最終記録日までの残高 ・ 入出金や売買を含む')+'</small>'
  plot(points,forecast)
  pick('range',options,selected,v=>{
   if(home)mode=v
   else period=v
   draw(data,amount,history,home)
  })
 }
 return {draw,ranking,plot}
}
