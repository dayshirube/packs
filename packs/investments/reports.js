'use strict'
// Annual columns come from the saved reference data, oldest first.
const sourceButton=(code,key,label)=>referenceLinks[code+':'+key]?'<button class="ds-btn" data-source="'+key+'">'+label+'</button>':''

function issuerReport(code,name,report,entries,e,today,valuation){
 const base=annualHistory[code]||[]
 const periods=new Map(base.map(([end,sales,profit])=>[end,{end,sales,profit}]))
 const updates=(report?.results||[]).filter(x=>x.code===code).sort((a,b)=>a.date.localeCompare(b.date))
 for(const x of updates)if(x.annual)periods.set(x.end,x)
 const years=[...periods.values()].sort((a,b)=>a.end.localeCompare(b.end)).slice(-5)
 const last=years.at(-1),prior=years.at(-2)
 const fmt=v=>(v/100).toLocaleString('ja-JP',{maximumFractionDigits:1})
 const label=e(financials[code]?.[0]||'売上・収益')
 function bars(field,title){
  const amounts=years.map(x=>x[field])
  const low=Math.min(0,...amounts),span=Math.max(0,...amounts)-low||1
  return '<div><strong>'+title+'</strong>'+years.map(x=>{
   const v=x[field]
   return '<div class="period-row"><small>'+e(x.end.slice(0,7).replace('-','/'))+'</small><div><b class="'+(v<0?'loss':'')+'" style="left:'+((Math.min(v,0)-low)*100/span)+'%;width:'+Math.abs(v)*100/span+'%"></b><i style="left:'+(-100*low/span)+'%"></i></div><span>'+fmt(v)+'</span></div>'
  }).join('')+'</div>'
 }
 const delta=(a,b)=>b>0&&a>=0?(a>b?'+':'')+((a/b-1)*100).toFixed(1)+'%':b<0&&a>=0?'黒字転換':b>=0&&a<0?'赤字転換':a>b?'赤字縮小':a<b?'赤字拡大':'横ばい'
 const comparison=prior&&last.end.slice(5,7)===prior.end.slice(5,7)&&Number(last.end.slice(0,4))-Number(prior.end.slice(0,4))===1
 const first=years[0]
 const span=years.length===5&&Number(last.end.slice(0,4))-Number(first.end.slice(0,4))===4&&years.every(x=>x.end.slice(5,7)===first.end.slice(5,7))
 const trend=span?'5期で'+label+'は'+delta(last.sales,first.sales)+'、純利益は'+delta(last.profit,first.profit)+'。赤字は'+years.filter(x=>x.profit<0).length+'期。':''
 const recent=updates.filter(x=>!x.annual&&(!last||x.end>last.end)).sort((a,b)=>a.end.localeCompare(b.end)).at(-1)
 const important=entries.filter(x=>x.code===code&&x.priority==='高').sort((a,b)=>b.date.localeCompare(a.date))[0]
 const next=entries.filter(x=>x.code===code&&x.kind==='決算予定'&&x.date>=(x.approx?today.slice(0,7):today)).sort((a,b)=>a.date.localeCompare(b.date))[0]
 return '<section class="ds-card annual-report"><div class="line"><h3>'+e(name)+' ・ 分析レポート</h3><small>連結通期 ／ 億円</small></div>'+
 valuationPanel(valuation,e)+
 '<div class="report-label">通期業績の推移</div>'+
 (comparison?'<p>'+e(last.end.slice(0,7))+'期　前期比　'+label+' <b>'+delta(last.sales,prior.sales)+'</b>　純利益 <b>'+delta(last.profit,prior.profit)+'</b></p>':'')+
 (years.length?'<div class="period-chart">'+bars('sales',label)+bars('profit','純利益')+'</div><small>各グラフは別目盛り。赤は損失。</small>':'<p>通期の連結実績は未取得です。</p>')+
 (trend?'<p>'+trend+'</p>':'')+
 ratioCharts(code)+comparisonReport(code,e)+
 (recent?'<p>直近累計　'+e(recent.start)+' ～ '+e(recent.end)+'　'+label+' '+fmt(recent.sales)+'億円　純利益 '+fmt(recent.profit)+'億円</p>':'')+
 (next?'<p>決算予定　'+e(next.approx||next.date)+'　'+e(next.title)+'</p>':'')+
 (important?'<p>重要度 高　'+e(important.date)+'　'+e(important.title)+'</p>':'')+
 '<div class="actions">'+sourceButton(code,'annual','通期実績の出典')+sourceButton(code,'ratios','投資指標の出典')+
 [...years,recent].filter(x=>x?.url).map(x=>'<button class="ds-btn" data-result="'+updates.indexOf(x)+'">'+e(x.end.slice(0,7))+'期の開示</button>').join('')+'</div></section>'
}

function ratioCharts(code){
 if(!fiscalRatios[code])return ''
 const {rows:series,first,month}=fiscalRatios[code]
 function panel([name,label,unit],index){
  const values=series[index]
  const known=values.filter(Number.isFinite)
  const low=Math.min(0,...known),span=Math.max(0,...known)-low||1
  const offset=-100*low/span
  const columns=values.map((v,i)=>{
   const height=v===null?0:100*Math.abs(v)/span
   const bar=v===null?'':'<i class="'+(v<0?'negative':'')+'" style="bottom:'+(v<0?offset-height:offset)+'%;height:'+height+'%"></i>'
   return '<div><b>'+(v===null?'—':v.toFixed(2))+'</b><div class="ratio-plot">'+bar+'</div><small>'+(first+i)+'</small></div>'
  }).join('')
  return '<section><strong>'+name+'</strong> <small>'+label+'（'+unit+'）</small><div class="ratio-bars" style="--zero:'+offset+'%">'+columns+'</div></section>'
 }
 return '<div class="ratio-block"><div class="line"><b>投資指標の推移</b><small>'+first+'年'+month+'月期 ～ '+(first+4)+'年'+month+'月期</small></div>'+
  '<div class="ratio-grid">'+[['PER','株価収益率','倍'],['PBR','株価純資産倍率','倍'],['ROE','自己資本利益率','%']].map(panel).join('')+'</div>'+
  '<small>登録した出典の通期値。各指標は別目盛りで、赤はマイナス、— は数値なし。上の業績とは集計基準が異なる場合があります。</small></div>'
}

function comparisonReport(code,e){
 const current=comparisonRatios[code],dividends=annualDpsHistory[code]
 if(!peers[code]||!current||!fiscalRatios[code]||!dividends)return ''
 const [peer,name,group,other]=peers[code]
 const signed=n=>(n>0?'+':'')+n.toFixed(1)+'%'
 const rows=fiscalRatios[code].rows.map((values,i)=>{
  const valid=values.filter(Number.isFinite)
  const avg=valid.reduce((a,b)=>a+b,0)/valid.length
  const delta=i===2?current[i]-avg:100*(current[i]/avg-1)
  const change=i===2?(delta>0?'+':'')+delta.toFixed(1)+'pt':signed(delta)
  const cell=n=>n.toFixed(2)+(i===2?'%':'倍')
  return '<tr><th scope="row">'+['PER','PBR','ROE'][i]+'</th><td><b>'+cell(current[i])+'</b></td><td>'+cell(other[i])+'</td><td>'+cell(avg)+'<small>'+valid.length+'期</small></td><td>'+change+'</td></tr>'
 }).join('')
 const first=fiscalRatios[code].first
 let streak=0
 for(let j=4;j>0&&dividends[j]>dividends[j-1];j--)streak++
 const growth=signed(100*(Math.pow(dividends[4]/dividends[0],1/4)-1))
 const bars=dividends.map((v,i)=>'<div><b>'+v+'</b><div><i style="height:'+v*100/Math.max(...dividends)+'%"></i></div><small>'+(first+i)+'</small></div>').join('')
 return '<section class="issuer-compare"><div class="line"><b>同業・過去平均との比較（固定値）</b><small>'+referenceDate.replaceAll('-','/')+' 確認時点</small></div>'+
 '<p>'+code+' と '+e(peer+' '+name)+' ／ '+e(group)+'</p>'+
 '<table><thead><tr><th>指標</th><th>'+code+'</th><th>'+e(peer)+'</th><th>自社平均</th><th>平均との差</th></tr></thead><tbody>'+rows+'</tbody></table>'+
 '<small>2社は確認時の出典値。上の実績ベースとは計算基準が異なります。平均は自社の直近5期から欠損を除いて算出。PER・PBRのマイナスは平均より低い倍率を示し、割安とは限りません。ROEはポイント差です。</small>'+
 '<div class="line"><b>年間配当の推移</b><small>1株あたり・円</small></div>'+
 '<div class="div-growth"><div class="div-series">'+bars+'</div><div><small>年平均成長率（4年間）</small><strong>'+growth+'</strong>前期比 '+signed(100*(dividends[4]/dividends[3]-1))+'<br>期間内の連続増配 '+streak+'期</div></div>'+
 '<small>出典掲載の通期実績。保有株数や予想配当は含みません。</small>'+
 '<div class="actions">'+sourceButton(code,'peer','比較先の出典')+sourceButton(code,'dps','配当の出典')+'</div></section>'
}

function liveValuation(code,report,q){
 const [end,eps,bps,roe]=valuationBase[code]||[]
 const rows=(report?.results||[]).filter(x=>x.code===code&&x.annual&&(!end||x.end>=end))
 const annual=rows.sort((a,b)=>(b.end+b.date).localeCompare(a.end+a.date))[0]||{end,eps,bps,roe}
 const usable=q&&annual.end&&q.date>=annual.end&&(!annual.date||q.date>=annual.date.slice(0,10))
 const ratio=n=>usable&&Number.isFinite(n)&&n>0?q.price/n:null
 return {code,annual,q,values:[ratio(annual.eps),ratio(annual.bps),annual.roe]}
}
const metricNames=['PER','PBR','ROE']
const metricText=(v,i)=>Number.isFinite(v)?v.toFixed(2)+(i===2?'%':'倍'):'—'
function closeLabel(q,e){
 return q?e(q.date)+(q.registered?' 登録額 ':' 終値 ')+q.price.toLocaleString('ja-JP',{maximumFractionDigits:2})+'円'+(q.stale?'（保存値）':''):'終値未取得'
}
function valuationPanel(row,e){
 const {annual:a,q,values}=row
 const num=x=>Number.isFinite(x)?x.toLocaleString('ja-JP',{minimumFractionDigits:2})+'円':'—'
 return '<div class="valuation"><div class="line"><b>実績ベース</b><small>'+closeLabel(q,e)+'</small></div>'+
  '<div class="metrics">'+values.map((v,i)=>'<div><small>'+metricNames[i]+'</small><strong>'+metricText(v,i)+'</strong></div>').join('')+'</div>'+
  '<small>'+e(a.end||'通期未取得')+(a.end?'期 ・ '+(a.date?'決算短信':'収録値'):'')+'　EPS '+num(a.eps)+'　BPS '+num(a.bps)+'</small></div>'
}
function holdingsBoard(rows,sort,e){
 if(!rows.length)return ''
 const {index,dir}=sort
 const ordered=rows.slice().sort((a,b)=>{
  const x=a.values[index],y=b.values[index]
  if(!Number.isFinite(x)||!Number.isFinite(y))return Number.isFinite(y)-Number.isFinite(x)
  return (x-y)*dir
 })
 const peaks=metricNames.map((_,i)=>Math.max(1,...rows.map(r=>Math.abs(r.values[i]||0))))
 return '<section class="ds-card holdings-board"><div class="line"><h3>保有銘柄の比較</h3><small>国内株式 ・ '+rows.length+'銘柄</small></div>'+
 '<div class="board-row board-head"><span>銘柄 ／ 決算期</span>'+metricNames.map((label,i)=>'<button data-rank="'+i+'" aria-pressed="'+(i===index)+'">'+label+(i===index?(dir<0?' ↓':' ↑'):' ↕')+'</button>').join('')+'</div>'+
 ordered.map(r=>'<button class="board-row board-item" data-issuer="'+e(r.code)+'"><span><b>'+e(r.name)+'</b><small>'+e(r.annual.end?.slice(0,7)||'未収録')+' ・ '+closeLabel(r.q,e)+'</small></span>'+
 r.values.map((v,i)=>'<span>'+metricText(v,i)+'<i style="width:'+Math.abs(v||0)*100/peaks[i]+'%" class="'+(v<0?'negative':'')+'"></i></span>').join('')+'</button>').join('')+
 '<small>指標名で並べ替え、銘柄で詳細を表示。棒は各列の最大絶対値を基準に表示。PER・PBRは終値（未取得なら登録額÷数量）と通期実績から算出し、分母がゼロ以下またはデータ不足の場合は —。株式分割後は単価の基準をご確認ください。</small></section>'
}
