(async()=>{
const U=DSUI, e=U.esc, call=(...args)=>DayShirube.call(...args), main=document.querySelector('main')
await U.theme()
const today=U.date.today(), year=today.slice(0,4)
const labels={home:'概要',hold:'保有資産',monthly:'積立',future:'将来試算',analysis:'分析',watch:'ウォッチ',pay:'配当',news:'ニュース・決算',log:'投資日記',history:'推移'}
const tabPaths={
 home:'M3 3h7v8H3z M14 3h7v5h-7z M3 15h7v6H3z M14 12h7v9h-7z',
 hold:'M3 7h18v13H3z M8 7V4h8v3 M3 12h18 M10 12v2h4v-2',
 monthly:'M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5 M12 13v5 M9.5 15.5h5',
 future:'M3 19l7-8 4 4 7-10 M14 5h7v7',
 analysis:'M10 3a9 9 0 1 0 11 11H10z M14 3v7h7a8 8 0 0 0-7-7z',
 watch:'M2 12Q12-3 22 12Q12 27 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 pay:'M3 7h18v13H3z M3 7l14-4v4 M21 11h-7v5h7 M17 13.5h.5',
 news:'M6 4h15v15q0 2-2 2H5q-2 0-2-2V8h3z M6 8v10 M10 9h7 M10 13h7 M10 17h4',
 log:'M5 3h15v18H5z M3 7h4 M3 12h4 M3 17h4 M10 8h6 M10 12h4',
 history:'M4 4v16h17 M9 16v-5 M14 16V5 M19 16V8'
}
const tabIcon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+tabPaths[k]+'"/></svg>'
const text=(name,label,required=false,type='text')=>({name,label,required,type})
const num=(n,l,r=true)=>({...text(n,l,r,'number'),min:0})
const choice=(name,label,list)=>({name,label,type:'select',options:list.map(value=>({value}))})
const date={...text('date','日付',true,'date'),value:today}, name=text('name','銘柄名・コード',true)
const note=text('note','メモ・判断の理由',false,'textarea')
const fields={
 hold:[name,choice('type','商品',['日本株','米国株','投資信託']),choice('account','口座',['特定','NISA成長','NISAつみたて','旧NISA','iDeCo','一般','その他']),num('qty','数量（株・口）'),num('value','評価額の合計（円）'),num('cost','取得額の合計（円）',false),{...date,label:'評価日'},text('sector','業種・テーマ'),text('region','投資地域'),note],
 watch:[name,choice('unit','単位',['円','ドル','円／1万口']),num('price','現在値',false),num('target','目標値',false),choice('direction','注目条件',['以下','以上']),date,note],
 pay:[date,name,choice('state','区分',['受取済','予定']),num('amount','受取額（円換算・手取）'),note],
 news:[date,name,choice('kind','種類',['ニュース','決算予定','決算発表','分析','権利日']),text('title','見出し',true),text('url','出典（https）',true),note],
 log:[date,name,choice('kind','行動',['購入','売却','積立','見送り','振り返り']),text('note','判断の理由・結果',true,'textarea'),text('review','見直す日',false,'date')],
 history:[date,num('amount','保有商品の評価額合計（円）'),note]
}
let raw,data,tab='home',dimension='type',period=year,shock=-10
const read=async()=>{
 raw=(await call('store.get'))??null
 if(raw && raw.v!==1)throw Error('未対応の保存形式です')
 data={v:1,...raw}
 for(const k in fields)data[k]??=[]
 loadReference(data.reference)
}
const yen=n=>Math.round(n).toLocaleString('ja-JP')+'円'
const known=n=>n!==''&&n!=null
const sum=(a,k)=>a.reduce((s,r)=>s+Number(r[k]),0)
const gain=n=>`<span class="${n>=0?'up':'down'}">${n>0?'+':''}${yen(n)}</span>`
const pct=n=>(100*n).toFixed(1)+'%'
const card=(title,body)=>`<section class="ds-card"><h3>${e(title)}</h3>${body}</section>`
const btn=(id,label,p=false)=>`<button class="ds-btn ${p?'primary':''}" data-action="${e(id)}">${e(label)}</button>`
const stat=(label,v)=>`<div><small>${e(label)}</small><strong>${v}</strong></div>`
const line=body=>`<div class="line">${body}</div>`
const ordered=a=>[...a].sort((a,b)=>b.date.localeCompare(a.date))
const pricedHoldings=()=>data.hold.map(prices.apply)
const total=()=>sum(pricedHoldings(),'value')
const validURL=u=>{try{return new URL(u).protocol==='https:'}catch{return false}}
function edit(k,id,prefill){
 const old=data[k].find(x=>x.id===id)
 const expected=raw
 async function save(row){
  if(raw!==expected)throw Error('最新の画面から開き直してください')
  const next={...data,[k]:data[k].filter(x=>x!==old)}
  if(row){
   for(const f of fields[k]){
    if(typeof row[f.name]==='string')row[f.name]=row[f.name].trim()
    if(f.type==='number'&&known(row[f.name])){
     const n=Number(row[f.name])
     if(!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER)throw Error('数値を確認してください')
     row[f.name]=n
    }
   }
   if(k==='news'&&!validURL(row.url))throw Error('出典は https のURLを指定してください')
   if(k==='hold'&&(!row.qty||next.hold.some(x=>x.name===row.name&&x.account===row.account&&x.type===row.type)))throw Error('数量がゼロ、または同じ口座・商品の銘柄が登録済みです')
   if(k==='history'&&next.history.some(x=>x.date===row.date))throw Error('同じ日の記録を編集してください')
   next[k].push({...old,...row,id:old?.id||crypto.randomUUID()})
  }
  try{await call('store.set',{value:next,expected})}
  catch(err){await read();render();throw Error('保存できません。最新の一覧を読み直しました。閉じて再編集してください。'+err.message)}
  raw=data=next
  if(row&&k==='pay'){period=row.date.slice(0,4);showCalendar.selectDate(row.date)}
  holdings.reset();render();U.toast(row?'保存しました':'削除しました')
 }
 U.dialog({title:labels[k]+(old?'を編集':'を追加'),fields:fields[k],values:old||prefill||(k==='history'?{amount:total()}:{}),ok:'保存',onSave:save,
 ...(old?{more:{label:'削除',danger:true,confirm:'この記録を削除しますか？'},onMore:()=>save(null)}:{})})
}
const releases=createNews({main,U,call,btn,today,validURL,quote:x=>prices.quote(x)})
function openNews(name){
 releases.focus(name)
 portfolioTabs.set('news')
 selectPage('news')
}
const holdings=createHoldings({U,main,openNews,btn,stat,sum,known,yen,pct,gain,quote:x=>prices.quote(x),plot:(...args)=>charts.plot(...args)})
function rows(k,a){
 return a.map(x=>{
 let title=x.name,sub=x.date,right='',extra=''
 if(k==='watch'){
  const hit=reached(x)
  sub+=' · '+(hit?'条件到達':'確認時点')
  right=e((x.price||x.price===0?x.price:'—')+' '+x.unit)+'<br>目標 '+e(known(x.target)?x.target+' '+x.unit+x.direction:'未設定')
 }
 if(k==='pay'){sub+=' · '+x.state;right=yen(x.amount)}
 if(k==='history'){title=x.date;sub=x.auto?'自動記録':'手動記録';right=yen(x.amount)}
 if(k==='news'){title=x.title;sub+=' · '+x.kind+' · '+x.name;extra=btn('source:'+x.id,'出典')}
 if(k==='log')sub+=' · '+x.kind+(x.review?' · 見直し '+x.review:'')
 return `<div class="row"><div><b>${e(title)}</b><br><small>${e(sub)}</small>${x.note?'<div class="note">'+e(x.note)+'</div>':''}</div><div class="right">${right}</div>${extra}${x.auto?'':btn('edit:'+k+':'+x.id,'編集')}</div>`
 }).join('')||'<p class="hint">該当する記録はありません。</p>'
}
function reached(x){
 return known(x.price)&&known(x.target)&&(x.direction==='以下'?x.price<=x.target:x.price>=x.target)
}
function overviewStrip(items){
 return '<section class="ds-card stats snapshot">'+items.map(([label,v])=>stat(label,v)).join('')+'</section>'
}
const dims={type:'商品別',account:'口座別',region:'投資地域別',sector:'業種別',currency:'評価通貨別',name:'銘柄別'}
function breakdown(key){
 const sums=new Map()
 for(const x of pricedHoldings()){
  const label=key==='currency'?(x.type==='米国株'?'米ドル':'円'):x[key]||'未分類'
  sums.set(label,(sums.get(label)||0)+Number(x.value))
 }
 const amount=total()
 return [...sums].sort((a,b)=>b[1]-a[1]).map(([label,val])=>({label,val,ratio:amount?val/amount:0}))
}
const risk=createRisk({U,main,card,line,stat,yen,pct,gain,today,render,call})
const charts=createPortfolioCharts({U,main,breakdown,yen,pct,gain,known})
function bars(key){
 return breakdown(key).map(({label,val,ratio},i)=>{
 return line(`<b>${e(label)}</b><span>${yen(val)}　${pct(ratio)}</span>`)+`<div class="track"><div style="width:${100*ratio}%;background:${['var(--accent)','#29988c','#ad83db','#dd9844'][i%4]}"></div></div>`
 }).join('')||'<small>保有資産を登録すると構成比が出ます。</small>'
}
const prompts={reference:'保有銘柄の1株配当と支払月、決算と投資指標、投信の組入上位を公開情報で調べ、参考データの登録案を出して。',monthly:'毎月の積立設定を照合して。保有資産は変えず、証券口座への入金額・株数指定の概算・持株会・iDeCoを区別して。',hold:'証券会社の保有明細（CSVか画像）を読み、口座別の変更案を確認させて。',news:'保有・注目銘柄の最新ニュースと次の決算日を公式出典つきで調べて。',watch:'ウォッチ銘柄の価格と目標の差、業績とリスクを比較して。',pay:'配当・分配金の明細から受取実績を照合して。',log:'今月の投資判断と見直し期限を振り返って。',analysis:'今週の残高変動を売買・価格・為替に分け、資料不足は明記して。',update:'保有銘柄の最新の株価・基準価額・為替を公開情報で確認し、評価額の更新案を出して。'}
const choose=(id,items,value,change)=>U.pick(document.getElementById(id),{items:Object.entries(items).map(([value,name])=>({value,name})),value,onChange:v=>{change(v);render()}})
const pays=y=>data.pay.filter(x=>x.date.startsWith(y))
function monthlyView(){
 const plan=data.monthlyPlan||{}
 const broker=plan.broker||'証券会社'
 const orders=plan.orders||[]
 const pension=data.ideco?.monthly
 const stock=plan.employee?.amount
 const budget=plan.deposit
 const amounts=[budget,stock,pension]
 const monthly=amounts.every(known)?amounts.reduce((n,v)=>n+Number(v),0):null
 const money=n=>known(n)?yen(n):'未登録'
 const estimate=sum(orders,'estimate')
 const gap=known(budget)?estimate-budget:null
 const header=line('<small>'+e(plan.asOf?plan.asOf+' 確認分':'積立予定')+'</small>'+btn('ai:monthly','設定を照合する'))
 const totals='<div class="ds-card hero stack"><div>毎月の入金・拠出額<div class="big">'+money(monthly)+'</div></div><div class="stats">'+
  stat(broker+'への入金',money(budget))+stat((plan.employee?.name||'自社株')+' 持株会',money(stock))+stat('iDeCo',money(pension))+'</div></div>'
 const detail=orders.map(x=>'<div class="row"><div><b>'+e(x.name)+'</b><br><small>'+e(x.account+' · 毎月'+x.day+'日 · '+(x.next?'確認時の次回発注 '+x.next:'発注日未確認'))+'</small></div><div class="right"><b>'+e(x.qty+x.unit)+'</b><br><small>'+yen(x.estimate)+'</small></div></div>').join('')
 const info=orders.length?line(stat('月間の設定金額（概算）',yen(estimate))+stat('入金額との差',known(gap)?(gap>0?'+':'')+yen(gap):'—'))+
 '<p class="hint">株数・口数指定のため、実際の買付額は価格で変わります。入金額との二重計上はしていません。</p>'+detail:'<small>チャットから積立設定の画像を送ってください。</small>'
 return header+totals+card(broker+' · 毎月の買付予定（'+orders.length+'件）',info)
}
const showProjection=createProjection({U,main,stat,card,btn,line,yen,gain})
const showDividends=createDividends({U,main,card,line,btn,stat,yen,call})
const showCalendar=createPaymentCalendar({U,main,card,line,btn,stat,yen,rows,call,today,edit})
let dividendMode='calendar'
const paymentNav=document.createElement('div')
main.before(paymentNav)
U.seg(paymentNav,{value:dividendMode,items:[{value:'calendar',label:'入金カレンダー'},{value:'forecast',label:'将来予測'},{value:'actual',label:'実績・予定'}],onChange:v=>{dividendMode=v;render()}})
const showDisclosures=createDisclosurePanel({main,U,call})
function dashboard(amount){
 const goal=10000000
 const {monthly}=investmentPace(data)
 const start=U.date.today()
 const rates=[0,3,5]
 const progressBar=(value,color)=>'<div class="track"><div style="width:'+Math.min(100,value*100)+'%;background:'+color+'"></div></div>'
 const progress=card('資産目標 ・ 1,000万円',
  line('<strong>'+pct(amount/goal)+'</strong><span>'+(amount>=goal?'達成済み':'あと '+yen(goal-amount))+'</span>')+
  progressBar(amount/goal,'#4585ce')+line('<small>毎月の積立額</small><b>'+yen(monthly)+'</b>'))
 const five=card('1,000万円への到達時期と必要月額',
  '<small>毎月 '+yen(monthly)+' を翌月末から積み立てた場合</small>'+
  rates.map(rate=>{
   const {hit}=projectAssets({initial:amount,monthly,years:50,target:goal},rate)
   const needed=requiredMonthly(amount,goal,rate,60)
   return '<div class="scenario">'+line('<b>年率 '+rate+'%</b><b>'+(hit===null?'50年以内に未達':arrival(hit,start))+'</b>')+
    line('<small>5年で達成するには</small><span>月 '+yen(needed)+'（'+(needed>monthly?'月＋'+yen(needed-monthly):'増額不要')+'）</span>')+'</div>'
  }).join('')+'<small>配当再投資、税・費用なし。持株会は今後の積立のみ含みます。</small>')
 const milestones=card('今の積立での到達時期',
  [[30000000,'3,000万円'],[50000000,'5,000万円'],[100000000,'1億円']].map(([target,label])=>{
   const dates=rates.map(rate=>{
    const {hit}=projectAssets({initial:amount,monthly,years:100,target},rate)
    return hit===null?'100年以内に未達':arrival(hit,start)
   })
   return '<details><summary>'+label+' · 年率3% '+dates[1]+'</summary>'+dates.map((date,i)=>line('年率 '+rates[i]+'%<b>'+date+'</b>')).join('')+'</details>'
  }).join('')+'<small>目標を開くと年率別に比較できます。積立は到達まで継続、配当再投資、税・費用なし。</small>')
 const list=dividendPositions(data,new Map())
 const positions=list.filter(x=>x.held>0)
 const income=dividendSeries(list,{years:30,months:360,growth:0,goal:10000})
 const incomeDate=income.hit<0?'30年以内に未達':arrival(income.hit,start)
 const covered=positions.filter(x=>Number.isFinite(x.unit))
 const annual=income.base
 const coverage=covered.length<positions.length?'<small>単価確認済み '+covered.length+'／'+positions.length+'銘柄のみ集計</small>':''
 const forecast=card('NISA 年間配当・分配金予測（税引前）',
  line('<strong>'+(covered.length?yen(annual):'—')+'</strong><span>月平均 '+(covered.length?yen(annual/12):'—')+'</span>')+
  progressBar(annual/120000,'#21a397')+line('<small>月平均1万円への到達見込み</small><b>'+(list.some(x=>Number.isFinite(x.unit))?incomeDate:'—')+'</b>')+coverage)
 const assumptions='<p class="hint">配当は国内株・ETF '+covered.length+'/'+positions.length+'銘柄の現在の数量と'+(referenceDate?referenceLabel()+'時点':'登録した')+'の単価で年換算。月平均は年額の12分の1です。到達時期は翌月から設定株数を毎月購入し、単価一定・再投資なしで年12万円に届く時期です。単価不明分は除外します。</p>'
 const scenarios='<details class="ds-card fold"><summary>年率別の試算と配当の計算条件</summary><div class="duo">'+five+milestones+'</div>'+assumptions+'</details>'
 const m=prices.morning()
 let body=''
 if(m?.date){
  const changes=Object.entries(m.changes||{}).map(([code,v])=>e(code)+' '+(v>0?'+':'')+Number(v)+'%')
  body=line('<b>'+e(m.date)+' '+e(m.time)+'　'+yen(m.amount)+'</b><span>前日自動記録比 '+(m.previous==null?'—':gain(m.amount-m.previous))+'</span>')+
   '<div>'+Object.entries(m.accounts).map(([k,v])=>e(k)+' '+yen(v)).join('　')+'</div>'+
   '<small>東証 '+e(m.trade||'未取得')+'　前取引日比±5%以上　'+(m.changes?changes.join('、')||'該当なし':'比較待ち')+
   (m.stale?'　取得失敗あり':'')+'。評価額には登録額や前回取得額を含みます。</small>'
 }
 const morning=!body?'':'<details class="ds-card fold"><summary>朝の投資レポート'+(m?.date?'　<small>'+e(m.date)+' '+e(m.time)+'</small>':'')+'</summary>'+body+'</details>'
 return '<div class="goals">'+progress+forecast+'</div>'+scenarios+morning
}
function render(){
 prices.show(tab==='home'||tab==='hold',data.hold)
 showDisclosures(tab==='pay')
 paymentNav.classList.add('pay-switch')
 paymentNav.style.display=tab==='pay'?'inline-flex':'none'
 paymentNav.style.marginTop='12px'
 releases.show(data,tab==='news')
 if(tab==='news')return
 if(tab==='pay'&&dividendMode==='calendar'){showCalendar(data);return}
 if(tab==='pay'&&dividendMode==='forecast'){showDividends(data);return}
 if(tab==='future'){showProjection(data,total());return}
 if(tab==='monthly'){main.innerHTML=monthlyView();return}
 const h=pricedHoldings(),t=total(),dates=ordered(h),cost=sum(h,'cost')
 const previous=prices.history(data.history).find(x=>x.date===U.date.addDays(today,-1))
 const dateRange=h.length?e(dates.at(-1).date)+(dates[0].date!==dates.at(-1).date?' 〜 '+e(dates[0].date)+'（評価日混在）':' 時点'):''
 const profit=!h.length?'—':h.some(x=>!known(x.cost))?'取得額未入力':gain(t-cost)+(cost?' <small>'+pct((t-cost)/cost)+'</small>':'')
 const summary=`<div class="ds-card hero balance">${line(`<b>保有商品の評価額</b><small>${h.length}件　${dateRange}</small>`)}
 <div class="big">${h.length?yen(t):'未登録'}</div><div class="stats">${stat('評価損益',profit)}
 ${stat('前日記録比',previous&&h.length?gain(t-previous.amount):'—')}
 ${stat(year+'年 受取配当・分配金',yen(sum(pays(year).filter(x=>x.state==='受取済'),'amount')))}</div></div>`
 if(tab==='home'){
 const events=[...data.news.filter(x=>x.date>=today),...data.pay.filter(x=>x.state==='予定'&&x.date>=today),...data.log.filter(x=>x.review).map(x=>({...x,date:x.review,title:'判断の見直し'}))].sort((a,b)=>a.date.localeCompare(b.date))
 const actions='<div class="actions">'+btn('ai:hold','明細を取り込む',true)+btn('add:hold','銘柄を追加')+btn('ai:update','時価を調べる')+btn('ai:news','朝のニュースを調べる')+'</div>'
 const news=ordered(data.news.filter(x=>x.date<=today)).slice(0,3)
 const activity=[
  events.length?card('予定と見直し',events.slice(0,6).map(x=>`<div class="row"><small>${e(x.date)}</small><div>${e(x.name)}　${e(x.title||'配当予定')}</div></div>`).join('')):'',
  news.length?card('最近のニュース',rows('news',news)):''
 ].filter(Boolean)
 main.innerHTML=(h.length?'<div class="duo overview">'+summary+'<section class="ds-card" id="allocation"></section>'+'</div>':summary)+prices.notice()+
  (h.length||prices.history(data.history).length?'<div class="market"><section class="ds-card" id="performance"></section>'+(h.length?charts.ranking(h):'')+'</div>':'')+actions+
  (h.length?dashboard(t):'<small>明細を取り込むか、銘柄を追加すると、資産構成と目標の進み具合を確認できます。</small>')+
  (activity.length?'<div class="activity">'+activity.join('')+'</div>':'')
 charts.draw(data,t,prices.history(data.history),true)
 return
 }
 if(tab==='analysis'){
 const usd=sum(h.filter(x=>x.type==='米国株'),'value')
 main.innerHTML=summary+risk.html(h,prices.history(data.history),investmentPace(data).monthly,prices.profiles(),prices.quote)+line('<div id="dim"></div>'+btn('ai:analysis','今週の増減を調べる'))+
 '<div class="duo">'+card(dims[dimension],bars(dimension))+card('為替だけを変えた場合（独立試算）','<div id="fx"></div><br>'+stat('米国株の評価額への影響',gain(usd*shock/100))+stat('変動後の全体評価額',yen(t+usd*shock/100))+'<p class="hint">米国株の現地価格を固定。円建て投信の中の外貨資産は対象外です。</p>')+'</div>'
 risk.bind(h)
 choose('dim',dims,dimension,v=>dimension=v)
 choose('fx',{'-10':'10% 円高','-5':'5% 円高','5':'5% 円安','10':'10% 円安'},String(shock),v=>shock=Number(v));return
 }
 if(tab==='hold')return holdings.draw(h,prices.notice())
 let a=ordered(tab==='history'?prices.history(data.history):data[tab]),top='',options
 if(tab==='pay'){
 options=[...new Set([year,period,...a.map(x=>x.date.slice(0,4))])]
 a=ordered(pays(period))
 top=overviewStrip(['受取済','予定'].map(state=>[state,yen(sum(a.filter(x=>x.state===state),'amount'))]))
 }
 if(tab==='history')top=overviewStrip([['直近の記録',a.length?yen(a[0].amount):'—'],['前回記録比',a.length>1?gain(a[0].amount-a[1].amount):'—'],['記録日',e(a[0]?.date||'—')]])+'<section class="ds-card" id="performance"></section>'
 if(tab==='watch')top=overviewStrip([['ウォッチ中',a.length+'件'],['目標設定済み',a.filter(x=>known(x.target)).length+'件'],['登録値で条件到達',a.filter(reached).length+'件']])
 if(tab==='log')top=overviewStrip([['投資日記',a.length+'件'],['今月の記録',a.filter(x=>x.date.startsWith(today.slice(0,7))).length+'件'],['次の見直し',e(a.map(x=>x.review).filter(x=>x>=today).sort()[0]||'—')]])+'<small>日記の記入だけでは保有数量は変わりません。</small>'
 main.innerHTML=line((options?'<div id="pick"></div>':'')+(prompts[tab]?btn('ai:'+tab,({hold:'明細を取り込む',pay:'配当を照合',watch:'銘柄を比較',news:'最新情報を調べる',log:'月次レビュー'})[tab]):'')+btn('add:'+tab,tab==='history'?'今の合計を記録':'＋ 追加',true))+top+card(({watch:'ウォッチ銘柄',log:'記録一覧',history:'評価額の記録',pay:'入金明細'})[tab]+' ・ '+a.length+'件',rows(tab,a))
 if(tab==='history')charts.draw(data,t,a,false)
 if(options)choose('pick',Object.fromEntries(options.map(x=>[x,x])),period,v=>period=v)
}
main.onclick=async ev=>{
 const action=ev.target.closest('[data-action]')?.dataset.action
 if(!action)return
 const [cmd,k,id]=action.split(':')
 if(cmd==='prices')return prices.open()
 if(cmd==='cal'||cmd==='model'||cmd==='div')return
 if(cmd==='ai')return U.chat('資産管理・投資分析パックで、'+prompts[k]+' 保存前に差分を見せて。')
 if(cmd==='source'){
 const target=data.news.find(x=>x.id===k)?.url
 if(validURL(target))await call('ui.openReference',{target}).catch(()=>U.toast('リンクを開けませんでした'))
 return
 }
 edit(k,id)
}
await read()
const prices=createPrices({main,U,call,render})
function selectPage(v){tab=v;holdings.reset();render()}
const portfolioTabs=U.tabs(document.querySelector('nav'),{
 items:Object.entries(labels).map(([value,label])=>({value,label,icon:tabIcon(value)})),
 groups:[
  {label:'資産',values:['home','hold','monthly','pay']},
  {label:'分析・計画',values:['analysis','history','future']},
  {label:'情報・記録',values:['watch','news','log']}
 ],onChange:selectPage
})
render()
})().catch(err=>document.querySelector('main').textContent='読み込みエラー '+err.message)
