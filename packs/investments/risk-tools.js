'use strict'
const crashDays={
 '14.9':'1987/10/20 ブラックマンデー翌日',
 '11.41':'2008/10/16 金融危機',
 '12.4':'2024/08/05 令和の急落'
}

function dailyMoves(points){
 const dates=Object.keys(points).sort(), moves=new Map()
 for(let i=1;i<dates.length;i++){
  const a=dates[i-1],b=dates[i]
  if([points[a],points[b]].every(v=>Number.isFinite(v)&&v>0)&&Date.parse(b)-Date.parse(a)<=7*86400000)
   moves.set(a+'/'+b,points[b]/points[a]-1)
 }
 return moves
}
function pairedMoves(a,b){
 const keys=[...a.keys()].filter(k=>b.has(k)).slice(-60)
 const n=keys.length
 let x=0,y=0,xx=0,yy=0,xy=0,i=0
 for(const k of keys){
  const dx=a.get(k)-x,dy=b.get(k)-y
  i++
  x+=dx/i
  y+=dy/i
  xx+=dx*(a.get(k)-x)
  yy+=dy*(b.get(k)-y)
  xy+=dx*(b.get(k)-y)
 }
 const r=n>=20&&xx>0&&yy>0?Math.min(1,Math.max(-1,xy/Math.sqrt(xx*yy))):null
 return {r,n,range:n?keys[0].split('/')[0]+' ～ '+keys[n-1].split('/')[1]:''}
}

// Allocate whole units by cumulative rounding so the last row absorbs no net error.
function splitUnits(weights,amount){
 const sum=weights.reduce((s,w)=>s+w,0)
 let cumulative=0,used=0
 return weights.map(w=>{
  cumulative+=w
  const end=Math.round(amount*cumulative/sum)
  const part=end-used
  used=end
  return part
 })
}

function createRiskTools({main,e,card,yen,pct}){
 let pairs=[],assets=[],draft=new Map(),cash='0',selected=''
 function heatmap(rows,hold,quote){
  const available=new Map()
  for(const x of hold){
   const q=quote(x)
   if(q?.points)available.set(riskPositions([x])[0]?.key,dailyMoves(q.points))
  }
  assets=rows.filter(x=>available.has(x.key)).sort((a,b)=>available.get(b.key).size-available.get(a.key).size)
  pairs=[]
  let count=0
  const matrix=assets.map((a,i)=>'<tr><th scope="row">'+(i+1)+' · '+e(a.name)+'</th>'+assets.map((b,j)=>{
   const p=pairedMoves(available.get(a.key),available.get(b.key))
   if(i<j&&p.r!==null)count++
   const id=pairs.push({a,b,...p})-1
   const color=p.r===null?'transparent':'color-mix(in srgb,'+(p.r<0?'#e58938':'#229d96')+' '+Math.round(Math.abs(p.r)*48)+'%,transparent)'
   return '<td><button type="button" data-pair="'+id+'" aria-label="'+e(a.name+' × '+b.name)+'" style="background:'+color+'">'+(p.r===null?'—':p.r.toFixed(2))+'</button></td>'
  }).join('')+'</tr>').join('')
  return card('銘柄別の相関','<p>価格履歴あり '+assets.length+' / '+rows.length+'商品　・　算出可能 '+count+'組</p>'+
   '<small>直近最大60回の騰落率の相関。開始日と終了日が一致する変化が20回未満、または変動がない場合は — 。分割・分配金の調整はありません。</small>'+
   (assets.length>1?'<p class="pair-note" aria-live="polite">セルを選ぶと銘柄・期間を表示します。橙 −1 逆方向　｜　0　｜　青緑 +1 同方向</p><div class="pair-scroll"><table><thead><tr><th>商品 ／ 列番号</th>'+assets.map((_,i)=>'<th scope="col">'+(i+1)+'</th>').join('')+'</tr></thead><tbody>'+matrix+'</tbody></table></div>':
   '<p>東証終値の自動更新で2商品以上の履歴を取得すると表示します。</p>'))
 }
 function balance(rows){
  const key=JSON.stringify(rows.map(x=>x.key).sort())
  if(key!==selected){
   selected=key
   draft.clear()
  }
  const total=rows.reduce((s,x)=>s+x.value,0)
  const weights=splitUnits(rows.map(x=>x.value),10000)
  return card('リバランス試算','<div class="balance-lab"><div class="actions"><label>追加入金（円） <input id="sim-cash" type="number" min="0" step="1" value="'+e(cash)+'"></label><button class="ds-btn" data-split="equal">均等配分</button><button class="ds-btn" data-split="reset">現在比率に戻す</button></div>'+
   '<p aria-live="polite" id="sim-result"></p><div class="sim-row"><small>商品 ／ 現在</small><small>目標 %</small><small>売買差額</small></div>'+
   rows.map((x,i)=>'<div class="sim-row"><span>'+e(x.name)+'<small>'+pct(x.value/total)+'</small></span><input type="number" min="0" max="100" step="0.01" aria-label="'+e(x.name)+' の目標比率" value="'+e(draft.get(x.key)??String(weights[i]/100))+'"><b></b></div>').join('')+
   '<small>＋は買付、−は売却。口座の制約・売買単位・税・手数料を考慮しない概算です。保有データや注文は変更しません。</small></div>')
 }
 function bind(rows){
  for(const btn of main.querySelectorAll('[data-pair]'))btn.onclick=()=>{
   const {a,b,r,n,range}=pairs[btn.dataset.pair]
   main.querySelector('.pair-note').textContent=a.name+' × '+b.name+'　'+(r===null?(n<20?'履歴不足':'変動なし'):r.toFixed(3))+' · '+n+'回 '+range
  }
  const box=main.querySelector('.balance-lab')
  if(!box)return
  const fields=[...box.querySelectorAll('.sim-row input')]
  const deposit=box.querySelector('#sim-cash'),result=box.querySelector('#sim-result')
  const values=rows.map(x=>x.value)
  const total=Math.round(values.reduce((s,n)=>s+n,0))
  const current=splitUnits(values,total)
  const initial=splitUnits(values,10000)
  function update(){
   cash=deposit.value
   const weights=fields.map((f,i)=>{
    draft.set(rows[i].key,f.value)
    return Math.round(Number(f.value)*100)
   })
   const sum=weights.reduce((s,n)=>s+n,0)
   const valid=sum===10000&&[deposit,...fields].every(f=>f.value!==''&&f.validity.valid)&&Number.isSafeInteger(total+Number(cash))
   const targets=valid?splitUnits(weights.every((w,i)=>w===initial[i])?values:weights,total+Number(cash)):null
   let buy=0,sell=0
   fields.forEach((f,i)=>{
    const delta=valid?targets[i]-current[i]:0
    buy+=Math.max(0,delta)
    sell+=Math.max(0,-delta)
    f.nextElementSibling.textContent=valid?(delta>0?'+':'')+yen(delta):'—'
   })
   result.textContent='目標合計 '+(sum/100).toFixed(2)+'%　'+(valid?'買付 '+yen(buy)+' ／ 売却 '+yen(sell):'合計100%・小数2桁以内、入金は0円以上の整数で入力してください。')
  }
  box.oninput=update
  for(const b of box.querySelectorAll('[data-split]'))b.onclick=()=>{
   splitUnits(b.dataset.split==='equal'?values.map(()=>1):values,10000).forEach((v,i)=>fields[i].value=v/100)
   update()
  }
  update()
 }
 return {heatmap,balance,bind}
}
