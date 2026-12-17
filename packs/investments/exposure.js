'use strict'
// Generic classification of large index constituents. Saved reference data can add more.
const commonIssuers={
 8306:['三菱UFJ','銀行'],7203:['トヨタ自動車','輸送用機器'],6758:['ソニーグループ','電気機器'],
 6501:['日立製作所','電気機器'],6098:['リクルートHD','サービス'],8316:['三井住友FG','銀行'],
 8411:['みずほFG','銀行'],8058:['三菱商事','商社'],6857:['アドバンテスト','電気機器'],8035:['東京エレクトロン','電気機器'],
 AAPL:['Apple','ハードウェア'],MSFT:['Microsoft','ソフトウェア'],NVDA:['NVIDIA','半導体'],
 AMZN:['Amazon','小売'],GOOGL:['Alphabet','メディア'],AVGO:['Broadcom','半導体'],META:['Meta','メディア'],
 TSLA:['Tesla','自動車'],LLY:['Eli Lilly','医薬品'],TSMC:['TSMC','半導体','台湾'],Samsung:['Samsung','ハードウェア','韓国'],
 Hynix:['SK hynix','半導体','韓国'],Tencent:['Tencent','メディア','ケイマン諸島'],Alibaba:['Alibaba','小売','ケイマン諸島']
}
const issuer=id=>Object.hasOwn(customIssuers,id)?customIssuers[id]:Object.hasOwn(commonIssuers,id)?commonIssuers[id]:null
const securityCode=x=>x.name.normalize('NFKC').trim().toUpperCase().split(/\s+/)[0]
function updatedProfiles(cache){
 // Never renormalize the disclosed subset to 100%.
 return fundProfiles.map(f=>{
  const item=cache?.[f.id]
  if(!/^20\d{2}-[01]\d-[0-3]\d$/.test(item?.date)||item.date<=f.date)return f
  const entries=Object.entries(item.weights||{})
  if(entries.length!==Object.keys(f.weights).length||entries.some(([k,v])=>
   !(Number.isFinite(v)&&v>0)||(Object.hasOwn(f.weights,'GOLD')?k!=='GOLD':k!=='GOOG'&&!issuer(k)))
   ||entries.reduce((n,[,v])=>n+v,0)>100)return f
  return {...f,date:item.date,weights:item.weights}
 })
}
function portfolioExposure(hold,cache,proxy=false){
 const profiles=updatedProfiles(cache)
 const issuers=new Map(),funds=new Map(),sector=new Map(),region=new Map()
 const add=(map,k,n)=>map.set(k,(map.get(k)||0)+n)
 const norm=s=>s.normalize('NFKC').replace(/\s/g,'').toUpperCase()
 const unknown='内訳未確認'
 let total=0,unmapped=0
 function record(id,label,source,n){
  const row=issuers.get(id)||{label,parts:new Map(),value:0}
  add(row.parts,source,n)
  row.value+=n
  issuers.set(id,row)
 }
 for(const x of hold){
  const n=Number(x.value)
  if(!(n>0&&Number.isFinite(n)))continue
  total+=n
  const ticker=securityCode(x)
  const same=profiles.find(f=>f.proxyFor.includes(ticker))
  const listed=profiles.find(f=>f.tickers.includes(ticker))
  const fund=same?proxy&&{...same,name:ticker+'（近似）'}:
   listed||x.type==='投資信託'&&profiles.find(f=>[f.name,...f.names].some(n=>norm(x.name)===norm(n)))
  const indirect=x.type==='投資信託'||/ETF|上場投信/i.test(x.sector||'')||same||listed
  if(indirect){
   let covered=0
   if(fund)for(const [symbol,weight] of Object.entries(fund.weights)){
    const id=symbol==='GOOG'?'GOOGL':symbol
    const value=n*weight/100
    if(id==='GOLD'){
     add(sector,'金ETF',value)
     add(region,'金（地域外）',value)
     covered+=value
     continue
    }
    const info=issuer(id)
    const [label,industry=unknown,country]=info||[id]
    record(id,label,fund.name,value)
    add(sector,industry,value)
    add(region,country||(!info?unknown:/^\d/.test(id)?'日本':'米国'),value)
    covered+=value
   }
   const rest=n-covered
   unmapped+=rest
   add(funds,x.name,rest)
   add(sector,unknown,rest)
   const local=(same||fund)?.region
   add(region,local||(['日本','米国'].includes(x.region)?x.region:unknown),rest)
   continue
  }
  const code=x.type==='日本株'&&/^\d[0-9A-Z]{3}$/.test(ticker)||x.type==='米国株'&&/^[A-Z]{1,5}$/.test(ticker)?ticker:null
  const id=code==='GOOG'?'GOOGL':code||x.type+':'+norm(x.name)
  const info=issuer(id)
  record(id,info?.[0]||x.name,'直接保有',n)
  add(sector,info?.[1]||x.sector||unknown,n)
  add(region,info?.[2]||x.region||(info?(x.type==='日本株'?'日本':'米国'):unknown),n)
 }
 const overlaps=[...issuers.values()].filter(r=>r.parts.size>1).sort((a,b)=>b.value-a.value)
 return {overlaps,sector,region,unmapped,total,funds,profiles}
}

// Monthly compounding followed by a month-end contribution. Cap the horizon at 50 years.
function monthsToRecover(goal,balance,annual,monthly){
 const factor=(1+annual/100)**(1/12)
 for(let m=0;m<=600;m++){
  if(balance>=goal-1e-7)return m
  balance=balance*factor+monthly
 }
 return null
}

function riskInsights({hold,cache,proxy,monthly,total,change,rate,e,card,line,stat,yen,pct}){
 const {overlaps,sector,region,unmapped,funds,profiles}=portfolioExposure(hold,cache,proxy)
 const after=total+change
 const duration=m=>m===null?'50年以内に未達':!m?'下落なし':(m>=12?Math.floor(m/12)+'年':'')+(m%12?m%12+'か月':'')
 const recover=deposit=>monthsToRecover(total,after,rate,deposit)
 const withSavings=recover(monthly)
 const rebound=card('下落前の評価額に戻るまで',
  line('<span>回復期の想定年率</span><div id="risk-rate"></div>')+
  '<div class="risk-output">'+stat('必要な上昇率',after>0?pct(Math.max(0,-change/after)):'—')+stat('運用のみ',duration(recover(0)))+stat('毎月の積立込み',duration(withSavings))+'</div>'+
  '<small>月末に '+yen(monthly)+' を追加。'+(withSavings&&monthly?'到達までの追加入金は '+yen(withSavings*monthly)+'。':'')+'年率一定の月複利で、税・手数料は考慮しません。積立込みは入金分を含む残高の回復です。</small>')
 function allocation(map){
  return [...map].sort((a,b)=>b[1]-a[1]).map(([label,n])=>'<div class="exposure-line"><span>'+e(label)+'</span><span>'+yen(n)+'</span><b>'+pct(n/total)+'</b><i class="'+(label==='内訳未確認'?'unmapped':'')+'" style="width:'+100*n/total+'%"></i></div>').join('')
 }
 const detail=overlaps.map(r=>'<details><summary>'+e(r.label)+'　'+pct(r.value/total)+' ・ '+yen(r.value)+'</summary>'+[...r.parts].map(([s,n])=>line('<small>'+e(s)+'</small><b>'+yen(n)+'</b>')).join('')+'</details>').join('')
 const held=new Set(hold.map(securityCode))
 const proxies=profiles.flatMap(f=>f.proxyFor.filter(code=>held.has(code)).map(code=>({code,name:f.name,region:f.region||'登録地域'})))
 const codes=e(proxies.map(p=>p.code).join('・'))
 const overlap=card('投信を通じた重複保有',
  (proxies.length?'<label><input type="checkbox" data-proxy '+(proxy?'checked':'')+'> '+proxies.map(p=>e(p.code)+'を同じ指数の'+e(p.name)+'で近似').join('、')+'</label><small>'+(proxy?'重複・業種・地域に推計を含みます。'+codes+'の実際の組入比率とは異なります。':proxies.map(p=>e(p.code)+'は地域のみ'+e(p.region)+'に集計します。').join(''))+'</small>':'')+
  '<div class="stats">'+stat('複数経路の企業',overlaps.length+'社')+stat('投信・ETFの未確認分',yen(unmapped))+'</div>'+
  '<div class="overlap">'+(detail||'<p>確認できた範囲で重複なし</p>')+'</div>'+
  '<small>投信・ETFの月報にある上位銘柄と直接保有の合計。比率は全評価額に対する推計。企業名を開くと経路別の内訳を表示します。</small>'+
  '<details class="coverage"><summary>未確認分と組入資料</summary>'+[...funds].map(([name,n])=>line('<span>'+e(name)+'</span><b>'+yen(n)+'</b>')).join('')+
  '<p>'+e(fundNote)+(profiles.length?'日付は採用した月報の基準日です。':'投信・ETFの組入比率は未登録です。')+'国内株は先頭コード、米国株は先頭ティッカーで照合し、Alphabetは株式クラスを合算します。</p><div class="actions">'+(profiles.length?'':'<button class="ds-btn" data-action="ai:reference">組入比率を調べる</button>')+profiles.map(f=>!f.report?'<small>'+e(f.name)+' · '+f.date+' 月報</small>':'<button class="ds-btn" data-profile="'+f.id+'" data-month="'+f.date.slice(0,7).replace('-','')+'">'+e(f.name)+' · '+f.date+' 月報</button>').join('')+'</div></details>')
 return rebound+overlap+'<div class="risk-grid">'+card('業種の偏り',allocation(sector)+'<small>組入企業は簡易分類、その他の直接保有は登録業種を使用。</small>')+card('地域の偏り',allocation(region)+'<small>組入先の地域と登録地域を使用。日本・米国の単一地域商品は残りも登録地域に集計。</small>')+'</div>'
}
