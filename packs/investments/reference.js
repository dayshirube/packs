'use strict'
// Dated figures for the user's own securities, read from the saved "reference" object.
// The pack ships none of them: an AI looks them up in public sources and saves them after review.
let referenceDate='',fundProfiles=[],fundNote='',referenceIssues=[]
const annualDividends={},paymentSchedule={},investorEvents={},financials={},previousPeriod={}
const annualHistory={},fiscalRatios={},comparisonRatios={},annualDpsHistory={},peers={},valuationBase={}
const referenceLinks={},companyLogos={},customIssuers={}
const referenceLabel=()=>referenceDate.replace(/^(\d{4})-0?(\d+)-0?(\d+)$/,'$1年$2月$3日')

function loadReference(reference){
 const tables=[annualDividends,paymentSchedule,investorEvents,financials,previousPeriod,annualHistory,fiscalRatios,
  comparisonRatios,annualDpsHistory,peers,valuationBase,referenceLinks,companyLogos,customIssuers]
 for(const table of tables)for(const key of Object.keys(table))delete table[key]
 referenceDate='';fundProfiles=[];fundNote='';referenceIssues=[]
 if(!reference||typeof reference!=='object')return
 const fail=()=>{throw Error('invalid')}
 const num=v=>typeof v==='number'&&Number.isFinite(v)?v:fail()
 const numOrNull=v=>v==null?null:num(v)
 const text=v=>typeof v==='string'&&v.trim()&&v.length<=300?v.trim():fail()
 const optional=v=>v==null||v===''?'':text(v)
 const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)?v:fail()
 const link=v=>{const url=new URL(text(v));return url.protocol==='https:'?url.href:fail()}
 const optionalLink=v=>v?link(v):''
 const list=(v,length)=>Array.isArray(v)&&(length==null||v.length===length)?v:fail()
 // One malformed item is reported and skipped; the rest stays usable.
 const item=(label,value,read)=>{if(value!=null)try{read(value)}catch{referenceIssues.push(label)}}
 item('確認日',reference.asOf,v=>{referenceDate=day(v)})
 for(const [code,s] of Object.entries(reference.stocks||{})){
  if(!/^[0-9][0-9A-Z]{3}$/.test(code)||!s||typeof s!=='object'){referenceIssues.push(code);continue}
  item(code+' 配当',s.dividend,v=>{annualDividends[code]=[num(v.unit),text(v.basis),...list(v.urls||[]).map(link)]})
  item(code+' 支払月',s.payments,v=>{
   paymentSchedule[code]=list(v).map(p=>({month:Number.isInteger(p.month)&&p.month>=1&&p.month<=12?p.month:fail(),unit:num(p.unit),
    url:optionalLink(p.url),note:optional(p.note),noteMonth:optional(p.noteMonth)}))
  })
  item(code+' 決算日程',s.schedule,v=>{
   const next=v.next?(/^\d{4}-\d{2}(-\d{2})?$/.test(v.next)?v.next:fail()):''
   if(next.length===7&&!v.nextLabel)fail()
   investorEvents[code]=[link(v.url),v.date?day(v.date):'',v.date?text(v.title):'',next,next?text(v.nextTitle):'',optional(v.nextLabel)]
  })
  item(code+' 決算',s.results,v=>{
   const prior=v.prior?list(v.prior,2).map(num):null
   financials[code]=[text(v.label),num(v.sales),numOrNull(v.salesChange),num(v.profit),numOrNull(v.profitChange),link(v.url)]
   if(prior)previousPeriod[code]=prior
  })
  item(code+' 通期業績',s.annual,v=>{
   annualHistory[code]=list(v.rows).map(([end,sales,profit])=>[day(end),num(sales),num(profit)])
   if(v.url)referenceLinks[code+':annual']=link(v.url)
  })
  item(code+' 指標',s.ratios,v=>{
   const rows=[v.per,v.pbr,v.roe].map(r=>list(r,5).map(numOrNull))
   if(rows.some(r=>r.every(n=>n===null)))fail()
   fiscalRatios[code]={rows,first:Number.isInteger(v.firstYear)?v.firstYear:fail(),month:String(num(v.month)).padStart(2,'0')}
   if(v.url)referenceLinks[code+':ratios']=link(v.url)
   if(v.current)comparisonRatios[code]=list(v.current,3).map(num)
  })
  item(code+' 1株配当',s.dps,v=>{
   annualDpsHistory[code]=list(v.values,5).map(num)
   if(v.url)referenceLinks[code+':dps']=link(v.url)
  })
  item(code+' 比較先',s.peer,v=>{
   peers[code]=[text(v.code),text(v.name),text(v.group),list(v.current,3).map(num)]
   if(v.url)referenceLinks[code+':peer']=link(v.url)
  })
  item(code+' 実績',s.basis,v=>{valuationBase[code]=[day(v.end),num(v.eps),num(v.bps),num(v.roe)]})
  item(code+' ロゴ',s.logo,v=>{companyLogos[code]=/^data:image\/(?:svg\+xml|png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v)?v:fail()})
 }
 item('企業の分類',reference.issuers,v=>{
  for(const [id,row] of Object.entries(v))customIssuers[id]=list(row).slice(0,3).map(text)
 })
 for(const f of reference.funds||[])item((f?.name||'投信')+' 組入',f,()=>{
  const weights=Object.entries(f.weights||{})
  if(!/^[0-9A-Za-z_-]{1,20}$/.test(f.id)||!weights.length||weights.some(([,v])=>!(num(v)>0))||weights.reduce((n,[,v])=>n+v,0)>100)fail()
  fundProfiles.push({id:f.id,name:text(f.name),date:day(f.date),weights:f.weights,region:optional(f.region),
   names:list(f.names||[]).map(text),tickers:list(f.tickers||[]).map(text),proxyFor:list(f.proxyFor||[]).map(text),report:optionalLink(f.report)})
 })
 item('投信の注記',reference.fundNote,v=>{fundNote=text(v)})
}
