'use strict'
function dividendPositions(data,overrides){
 const byCode=new Map()
 function include(x,key){
  if(!x.account?.startsWith('NISA')&&!['旧NISA'].includes(x.account))return
  const code=x.name.match(/^([0-9][A-Z0-9]{3})(?=\s|$)/)?.[1]||x.name
  if(!byCode.has(code))byCode.set(code,{code,name:x.name,held:0,buy:0,unit:overrides.get(code)??annualDividends[code]?.[0]})
  byCode.get(code)[key]+=Number(x.qty)
 }
 for(const x of data.hold)if(x.type==='日本株')include(x,'held')
 for(const x of data.monthlyPlan?.orders||[])include(x,'buy')
 return [...byCode.values()]
}
function dividendSeries(positions,{years,goal,growth,months}){
 const included=positions.filter(x=>Number.isFinite(x.unit))
 const base=included.reduce((s,x)=>s+x.held*x.unit,0)
 const step=included.reduce((s,x)=>s+x.buy*x.unit,0)
 const values=Array.from({length:years*12+1},(_,m)=>
  (base+step*Math.min(m,months))*(1+growth/100)**Math.floor(m/12)/12)
 return {values,hit:values.findIndex(v=>v+1e-8>=goal),base,step}
}
function createDividends({U,main,card,line,btn,stat,yen,call}){
 const defaults={goal:10000,years:10,growth:0,months:360}
 const overrides=new Map()
 let settings={...defaults}
 const e=U.esc
 function paint(data){
  const list=dividendPositions(data,overrides)
  const {goal,years,growth,months}=settings
  const {values,hit,base}=dividendSeries(list,settings)
  const last=values.at(-1),current=values[0],coverage=list.filter(x=>Number.isFinite(x.unit)).length
  const progress=Math.min(100,current/goal*100)
  const controls=line('<div id="div-years"></div>'+btn('div:edit','目標・条件を変更',true)+btn('div:reset','初期値に戻す'))
  const hero='<section class="ds-card hero stack">'+line('<div><b>月平均の目標 '+yen(goal)+'</b><div class="big" id="div-hit">'+arrival(hit<0?null:hit,U.date.today())+'</div></div>'+stat('現在の達成率',(current/goal*100).toFixed(1)+'%'))+
   '<div class="track" style="margin:0"><div style="background:var(--accent);width:'+progress+'%"></div></div><div class="stats">'+stat('現在の年換算',yen(base))+stat('現在の月平均',yen(current))+stat(years+'年後の月平均',yen(last))+stat(years+'年後の年換算',yen(last*12))+'</div></section>'
  const max=Math.max(goal,...values)*1.08
  const y=v=>165-160*v/max, x=i=>500*i/(values.length-1)
  const points=values.map((v,i)=>x(i)+','+y(v)).join(' ')
  const chart=line('<small>'+yen(max)+'</small><b>破線　月平均 '+yen(goal)+'</b>')+
   '<svg width="100%" height="176" viewBox="0 0 500 176" preserveAspectRatio="none" role="img" aria-label="配当の月平均と目標額の推移">'+
   '<path d="M0 165H500 M0 85H500" style="stroke:var(--line)"/>'+
   '<polygon points="0,165 '+points+' 500,165" style="fill:var(--accent-soft);stroke:none"/>'+
   '<path d="M0 '+y(goal)+'H500" style="stroke:var(--ink-2);stroke-dasharray:6 5" vector-effect="non-scaling-stroke"/>'+
   '<polyline points="'+points+'" style="stroke:var(--accent);stroke-width:3" vector-effect="non-scaling-stroke"/>'+
   (hit>=0?'<circle cx="'+x(hit)+'" cy="'+y(values[hit])+'" r="5" style="fill:var(--surface);stroke:var(--accent);stroke-width:3"/>':'')+
   '</svg>'+line('<small>現在</small><small>'+years/2+'年後</small><small>'+years+'年後</small>')+
   '<p class="hint">各時点の保有数で受け取れる年間配当・分配金の試算を12で割った値です。入金月やその年の受取総額とは異なります。</p>'
  const marks=[...new Set([1,3,5,10,15,20,years])].filter(n=>n<=years).sort((a,b)=>a-b)
  const table=marks.map(n=>'<div class="row"><b>'+n+'年後</b><div class="right"><b>月 '+yen(values[n*12])+'</b><br><small>年 '+yen(values[n*12]*12)+'</small></div></div>').join('')
  const rows=list.map((r,i)=>{
   const source=annualDividends[r.code]
   const origin=overrides.has(r.code)?'試算用の入力値':source?.[1]||'単価未設定・集計外'
   const links=source?.slice(2).map((url,j)=>btn('div:ref:'+i+':'+j,['出典','前期','分割'][j])).join('')||''
   return '<div class="row"><div><b>'+e(r.name)+'</b><br><small>保有 '+r.held+' · 毎月 ＋'+r.buy+'（株・口） · '+e(origin)+'</small></div><div class="right">'+
    (Number.isFinite(r.unit)?'<b>年 '+yen(r.held*r.unit)+'</b><br><small>単価 '+r.unit+'円</small>':'—')+'</div>'+links+btn('div:unit:'+i,'単価を試す')+'</div>'
  }).join('')
  const note='<p class="hint">NISA国内株・国内上場ETFの '+coverage+' / '+list.length+' 銘柄を集計。基準単価は'+(referenceDate?referenceLabel()+'確認分':'未登録')+'。iDeCo・持株会は対象外です。</p>'+
   '<p class="hint">登録数量を毎月'+(months===0?'買い増さず':Math.min(years*12,months)+'か月間買い増し')+'、1株・1口あたりの配当を1年ごとに '+growth+'% 変更。税引前、再投資なし。資金不足や減配で実際の金額は変わります。変更は再読み込みで戻ります。</p>'
  const warning=coverage<list.length?line('<b>単価未設定の銘柄は集計から除いています。</b>'+btn('ai:reference','配当と支払月を調べる')):''
  main.innerHTML=controls+warning+(coverage?hero+'<div class="duo">'+card('月平均の配当・分配金',chart)+card('期間別の見込み',table)+'</div>':'')+
   card('試算の条件',note)+card('銘柄別の内訳',rows||'対象の保有資産・積立設定がありません。')
  U.seg(document.getElementById('div-years'),{items:[5,10,20,30].map(value=>({value,label:value+'年'})),value:years,onChange:v=>{settings.years=v;paint(data)}})
  const number=(name,label,min,max,step=1)=>({name,label,type:'number',min,max,step,required:true})
  for(const button of main.querySelectorAll('[data-action^="div:"]'))button.onclick=()=>{
   const [,cmd,i,j]=button.dataset.action.split(':')
   if(cmd==='reset'){settings={...defaults};overrides.clear();paint(data);return}
   if(cmd==='ref')return call('ui.openReference',{target:annualDividends[list[i].code][2+Number(j)]}).catch(()=>U.toast('出典を開けませんでした'))
   const unit=cmd==='unit'
   const fields=unit?[number('unit','年間配当・分配金（円／株・口）',0,1e7,'any')]:
    [number('goal','目標の月平均額（円）',1,1e8),number('growth','年間の増配率（%・減配は負の値）',-100,30,'any'),number('months','積立を続ける月数（0〜360）',0,360)]
   U.dialog({title:unit?list[i].name:'配当の試算条件',values:unit?{unit:list[i].unit}:settings,fields,ok:'試算する',onSave:v=>{
    for(const f of fields)if(!Number.isFinite(v[f.name])||v[f.name]<f.min||v[f.name]>f.max||(f.step===1&&!Number.isInteger(v[f.name])))throw Error(f.label+' の値を確認してください')
    if(unit)overrides.set(list[i].code,v.unit)
    else Object.assign(settings,v)
    paint(data)
   }})
  }
 }
 return paint
}
