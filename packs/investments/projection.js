'use strict'
function projectAssets({initial, monthly, years, target}, rate) {
 const growth = (1 + rate / 100) ** (1 / 12)
 let amount = initial
 let hit = amount >= target ? 0 : null
 const annual = [amount]
 for(let m=1; m<=years*12; m++){
  amount = amount * growth + monthly
  if(hit===null && amount+1e-7>=target) hit=m
  if(m%12===0) annual.push(amount)
 }
 return {rate,annual,hit,amount}
}

// Month-end deposits. Use the same monthly compounding as projectAssets.
function requiredMonthly(initial,target,rate,months){
 const r=Math.expm1(Math.log1p(rate/100)/12)
 const gain=Math.expm1(Math.log1p(rate/100)*months/12)
 const factor=r===0?months:gain/r
 return Math.max(0,Math.ceil((target-initial*(1+gain))/factor-1e-8))
}

function investmentPace(data){
 const plan=data.monthlyPlan
 const flows=[plan?.deposit,plan?.employee?.amount,data.ideco?.monthly].map(v=>Number(v??0))
 return {flows,monthly:flows.reduce((s,n)=>s+n,0)}
}

function arrival(months,start){
 if(months===null)return '期間内に未達'
 if(months===0)return '達成済み'
 const [year,month]=start.split('-').map(Number)
 const end=month-1+months
 const duration=(months>=12?Math.floor(months/12)+'年':'')+(months%12?months%12+'か月':'')
 return duration+'後（'+(year+Math.floor(end/12))+'年'+(end%12+1)+'月）'
}

function createProjection({U,main,stat,card,btn,line,yen,gain}){
 let custom=null
 const field=(name,label,min,max,step=1)=>({name,label,type:'number',required:true,min,max,step})
 const fields=[
  field('initial','開始時の資産（円）',0,1e12,'any'),
  field('monthly','毎月末の投資額（円）',0,1e8),
  {row:[field('years','期間（1〜50年）',1,50),field('rate','年率（−50〜20%）',-50,20,'any')]},
  field('target','目標資産（円）',1,1e12)
 ]
 function paint(data,balance){
  const {flows,monthly:deposit}=investmentPace(data)
  const defaults={initial:balance,monthly:deposit,years:20,rate:3,target:10000000}
  const p=custom||defaults
  const {initial,monthly,years,rate,target}=p
  const chosen=projectAssets(p,rate)
  const base=initial+monthly*12*years
  const cases=[...new Set([0,3,5,rate])].sort((a,b)=>a-b).map(r=>projectAssets(p,r))
  const header=line('<div id="horizon"></div>'+btn('model:edit','条件を変更',true)+btn('model:reset','初期値に戻す'))
  const hero='<section class="ds-card hero stack"><div><b>'+years+'年後の資産額 · 年率 '+rate+'%</b><div class="big" id="forecast">'+yen(chosen.amount)+'</div></div>'+
   '<div class="stats">'+stat('開始時の資産',yen(initial))+stat('毎月の投資額',yen(monthly))+stat('累計追加額',yen(monthly*12*years))+stat('試算期間の運用損益',gain(chosen.amount-base))+'</div></section>'
  const colors=['var(--portfolio-blue)','#c18735','#9670ca']
  let idx=0
  for(const c of cases)c.color=c.rate===rate?'var(--accent)':colors[idx++]
  const max=Math.max(1,...cases.flatMap(c=>c.annual))
  const y=n=>166-155*n/max
  const paths=cases.slice().sort((a,b)=>Number(a.rate===rate)-Number(b.rate===rate)).map(c=>
   '<polyline style="stroke:'+c.color+';stroke-width:'+(c.rate===rate?3:1.6)+'" vector-effect="non-scaling-stroke" points="'+c.annual.map((n,i)=>i*500/years+','+y(n)).join(' ')+'"/>').join('')
  const goal=target<=max?'<path d="M0 '+y(target)+'h500" style="stroke:var(--ink-2);stroke-width:1;stroke-dasharray:5 5"/>':''
  const chart='<small>'+yen(max)+'</small><svg aria-label="年率別の資産推移" role="img" width="100%" height="172" viewBox="0 0 500 172" preserveAspectRatio="none"><path d="M0 11h500 M0 88.5h500 M0 166h500" style="stroke:var(--line)"/>'+goal+paths+'</svg>'+
   line('<small>現在</small><small>'+years+'年後</small>')+
   '<p class="hint">太線は選択中の年率'+(goal?'、破線は目標額':'')+'。0%は開始額と積立額の合計です。</p>'
  const comparison=cases.map(c=>'<div class="row"><div><b><span style="color:'+c.color+'">●</span> 年率 '+c.rate+'%</b><br><small>目標到達　'+arrival(c.hit,U.date.today())+'</small></div><strong>'+yen(c.amount)+'</strong></div>').join('')
  const marks=[...new Set([1,5,10,15,20,25,30,40,years])].filter(n=>n<=years).sort((a,b)=>a-b)
  const milestones=marks.map(n=>'<div class="row"><b>'+n+'年後</b><div class="right"><b>'+yen(chosen.annual[n])+'</b><br><small>運用損益 '+gain(chosen.annual[n]-initial-12*n*monthly)+'</small></div></div>').join('')
  main.innerHTML=header+hero+'<div class="duo">'+card('年率別の資産推移',chart)+card('目標 '+yen(target)+' への到達時期',comparison)+'</div>'+
   '<div class="duo">'+card('試算の前提','<p>初期値は登録済みの評価額と、証券口座への入金 '+yen(flows[0])+'・持株会 '+yen(flows[1])+'・iDeCo '+yen(flows[2])+' の合計月額です。未登録の残高・掛金は含みません。</p><p>翌月末から毎月全額を投資し、一定の年率を月利に換算して複利運用。配当・分配金は再投資し、税金・手数料・物価変動・引き出しは考慮しません。</p><p class="hint">将来の収益を保証するものではありません。条件はこの画面だけに適用され、再読み込みで戻ります。</p>')+
   card('年率 '+rate+'% の内訳',milestones)+'</div>'
  U.seg(document.getElementById('horizon'),{items:[5,10,20,30].map(value=>({value,label:value+'年'})),value:years,onChange:v=>{custom={...p,years:v};paint(data,balance)}})
  main.querySelector('[data-action="model:reset"]').onclick=()=>{custom=null;paint(data,balance)}
  main.querySelector('[data-action="model:edit"]').onclick=()=>U.dialog({title:'試算条件',fields,values:p,ok:'試算する',onSave:v=>{
   for(const f of fields.flatMap(f=>f.row||[f])){
    const n=v[f.name]
    if(!Number.isFinite(n)||n<f.min||n>f.max||(f.step===1&&!Number.isInteger(n)))throw Error(f.label+' の範囲と桁数を確認してください')
   }
   custom=v;paint(data,balance)
  }})
 }
 return paint
}
