'use strict'
// Group identical instruments across accounts. Never infer a fund's constituents.
function riskPositions(hold){
 const byKey=new Map()
 for(const x of hold){
  const value=Number(x.value)
  if(!Number.isFinite(value)||value<=0)continue
  const name=x.name.normalize('NFKC').trim()
  const id=x.type==='日本株'?/^([0-9][0-9A-Z]{3})(?:\s|$)/.exec(name)?.[1]:null
  const key=x.type+'|'+(id||name)
  const item=byKey.get(key)||{key,name,type:x.type,value:0}
  item.value+=value
  byKey.set(key,item)
 }
 return [...byKey.values()].sort((a,b)=>b.value-a.value)
}

function riskScenario(positions,target,fall,fx){
 let total=0,price=0,currency=0
 const rows=positions.map((p,i)=>{
  const affected=target==='all'||target===p.type||(target==='largest'&&i===0)
  const move=affected?-p.value*fall/100:0
  const exchange=p.type==='米国株'?(p.value+move)*fx/100:0
  total+=p.value
  price+=move
  currency+=exchange
  return {...p,change:move+exchange}
 })
 return {total,price,currency,change:price+currency,rows}
}

function balanceDecline(history,today){
 const days=new Map()
 for(const x of history){
  if(x.date<=today&&x.amount!=null&&x.amount!==''&&Number.isFinite(+x.amount)&&+x.amount>=0)days.set(x.date,+x.amount)
 }
 const points=[...days].sort(([a],[b])=>a.localeCompare(b))
 let peak=0,start='',worst=0,from='',to='',loss=0
 const path=[]
 for(const [date,value] of points){
  if(value>=peak){peak=value;start=date}
  if(!peak)continue
  const rate=(peak-value)/peak
  if(rate>worst){worst=rate;from=start;to=date;loss=peak-value}
  path.push({date,rate})
 }
 return {path,worst,from,to,loss}
}

function createRisk({U,main,card,line,stat,yen,pct,gain,today,render,call}){
 const e=U.esc
 const labs=createRiskTools({main,e,card,yen,pct})
 let target='all',fall=20,fx=0,rate=5,proxy=false
 function decline(history){
  const {path,worst,from,to,loss}=balanceDecline(history,today)
  if(path.length<2)return '<p class="hint">「推移」に評価額を2日分以上記録すると、過去の高値からの下落を表示します。</p>'
  const last=path.at(-1)
  const stride=Math.ceil(path.length/96)
  const samples=[]
  for(let i=0;i<path.length;i+=stride){
   samples.push(path.slice(i,i+stride).reduce((a,b)=>a.rate>b.rate?a:b))
  }
  const chart=samples.map(p=>'<i title="'+e(p.date)+'　'+pct(p.rate)+'" style="height:'+Math.max(1,100*p.rate/(worst||1))+'%;opacity:'+(p.rate===0?0.2:1)+'"></i>').join('')
  return '<div class="stats">'+stat('最大下落率',pct(worst))+stat('直近の高値からの下落率',pct(last.rate))+'</div>'+
   '<div class="drawdown" aria-hidden="true">'+chart+'</div>'+line('<small>'+e(path[0].date)+'</small><small>記録順 ・ '+path.length+'日分'+(stride>1?'（'+stride+'件ごとの最大値）':'')+'</small><small>'+e(last.date)+'</small>')+
   (worst?'<p>'+e(from)+' → '+e(to)+' に '+yen(loss)+'減少</p>':'<p>記録上の下落なし</p>')+
   '<small>各記録日までの最高評価額と比較。入出金や売買を含み、運用利回りとは異なります。</small>'
 }
 function html(hold,history,monthly,cache,quote){
  const positions=riskPositions(hold)
  const past=card('評価額の落ち込み',decline(history))
  if(!positions.length)return card('リスク試算','評価額のある保有商品を登録してください。')+past
  const targets={all:'全商品',largest:'最大保有商品'}
  for(const x of positions)targets[x.type]=x.type
  if(!Object.hasOwn(targets,target))target='all'
  const {total,price,currency,change,rows}=riskScenario(positions,target,fall,fx)
  const largest=rows[0],top=rows.slice(0,3).reduce((s,p)=>s+p.value,0)
  const exposure=rows.slice(0,5).map(p=>'<div class="risk-row"><span>'+e(p.name)+'</span><b>'+pct(p.value/total)+'</b><span>'+gain(p.change)+'</span><i style="width:'+100*p.value/total+'%"></i></div>').join('')
  const concentration=card('保有の集中度','<div class="stats">'+stat('最大商品',pct(largest.value/total))+stat('上位'+Math.min(3,rows.length)+'商品',pct(top/total))+'</div>'+
   '<div class="risk-row"><small>評価額上位</small><small>比率</small><small>試算の増減</small></div>'+exposure+
   '<small>同一商品は口座をまたいで合算。日本株は先頭の銘柄コードを優先し、その他は商品種別と名称で照合。この欄は商品単位です。組入先の重複は下の企業別集計で確認できます。</small>')
  const scenario=card('下落・為替シミュレーション',
   '<div class="risk-inputs"><div><small>下落する商品</small><div id="risk-target"></div></div><div><small>下落率</small><div id="risk-fall"></div></div><div><small>ドル円の変化</small><div id="risk-fx"></div></div></div>'+
   (target==='largest'?'<p>対象　'+e(largest.name)+'</p>':'')+
   '<div class="risk-output" aria-live="polite">'+stat('全体の増減',gain(change))+stat('全体の変化率',(change<0?'−':change>0?'+':'')+pct(Math.abs(change)/total))+stat('試算後の評価額',yen(total+change))+'</div>'+
   line('<span>価格の影響</span><b>'+gain(price)+'</b>')+line('<span>為替の影響</span><b>'+gain(currency)+'</b>')+
   '<details class="crash"><summary>過去の急落で試算 · 日経平均の1日下落率</summary>'+
   Object.entries(crashDays).map(([v,label])=>line('<button class="ds-btn" data-crash="'+v+'">'+label+' −'+v+'%</button><b>'+gain(riskScenario(positions,target,Number(v),0).change)+'</b>')).join('')+
   '<small>選択対象に指数と同じ下落率を適用。各商品の当時の実績ではありません。選択時に為替変化を0%に戻します。</small><button class="ds-btn" data-crash-source>出典 · 日経平均プロフィル</button></details>'+
   '<p class="hint">選択商品に一律の下落率を適用後、全米国株に為替変化を適用。投信・国内ETFの間接的な為替影響は含みません。仮定の試算です。</p>')
  return '<div class="risk-grid">'+scenario+concentration+'</div>'+riskInsights({hold,cache,proxy,monthly,total,change,rate,e,card,line,stat,yen,pct})+labs.heatmap(rows,hold,quote)+labs.balance(rows)+past
 }
 function bind(hold){
  const toggle=main.querySelector('[data-proxy]')
  if(toggle)toggle.onchange=()=>{
   proxy=toggle.checked
   render()
   main.querySelector('[data-proxy]')?.focus({preventScroll:true})
  }
  if(!main.querySelector('#risk-target'))return
  const targets={all:'全商品',largest:'最大保有商品'}
  for(const x of riskPositions(hold))targets[x.type]=x.type
  labs.bind(riskPositions(hold))
  for(const b of main.querySelectorAll('[data-crash]'))b.onclick=()=>{
   fall=Number(b.dataset.crash)
   fx=0
   render()
   main.querySelector('.crash').open=true
   main.querySelector('#risk-fall button')?.focus({preventScroll:true})
  }
  main.querySelector('[data-crash-source]').onclick=()=>call('ui.openReference',{target:'https://indexes.nikkei.co.jp/nkave/archives/record?select=4'}).catch(()=>U.toast('出典を開けませんでした'))
  function pick(id,label,options,value,set){
   U.pick(document.getElementById(id),{label,items:Object.entries(options).map(([value,name])=>({value,name})),value:String(value),onChange:v=>{
    set(v);render();document.querySelector('#'+id+' button')?.focus({preventScroll:true})
   }})
  }
  pick('risk-rate','想定年率',{'0':'0%','2':'2%','3':'3%','5':'5%','7':'7%','10':'10%'},rate,v=>rate=Number(v))
  for(const b of main.querySelectorAll('[data-profile]'))b.onclick=()=>call('ui.openReference',{target:fundProfiles.find(f=>f.id===b.dataset.profile).report.replace(/(?:\{|%7B)ym(?:\}|%7D)/i,b.dataset.month)}).catch(()=>U.toast('月報を開けませんでした'))
  pick('risk-target','下落する商品',targets,target,v=>target=v)
  pick('risk-fall','下落率',{'0':'変化なし','5':'5%','10':'10%','20':'20%','30':'30%','50':'50%',...Object.fromEntries(Object.entries(crashDays).map(([v,label])=>[v,label+' −'+v+'%']))},fall,v=>fall=Number(v))
  pick('risk-fx','ドル円の変化',{'0':'変化なし','-5':'5% 円高','-10':'10% 円高','-20':'20% 円高','5':'5% 円安','10':'10% 円安'},fx,v=>fx=Number(v))
 }
 return {html,bind}
}
