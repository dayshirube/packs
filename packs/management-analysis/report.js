// A per-business analysis written by the AI into the saved data (businesses[].report).
// Everything here is display data: it is sanitized on read and never touches the ledger.
const Report=(()=>{
  const object=o=>!!o && typeof o==='object' && !Array.isArray(o);
  const text=(v,n=600)=>typeof v==='string'?v.slice(0,n):typeof v==='number'&&Number.isFinite(v)?String(v):'';
  const list=(v,n,f)=>(Array.isArray(v)?v:[]).filter(object).slice(0,n).map(f);
  const e=v=>DSUI.esc(text(v));
  const tabOf={}; // the open tab of each business, kept while the screen is open

  const blocks={
    lead:b=>`<div class="day-lead"><div>${b.small?`<small>${e(b.small)}</small>`:''}<h2>${e(b.title)}</h2><p>${e(b.text)}</p></div>
      ${b.value!=null?`<div class="day-rate"><b>${e(b.value)}</b><small>${e(b.valueNote)}</small></div>`:''}</div>`,
    strip:b=>`<div class="day-strip">${list(b.items,31,x=>`<div><small>${e(x.label)}</small>
      <b class="${x.on===true?'filled':''}">${x.value==null?'—':e(x.value)}</b></div>`).join('')}</div>`,
    heading:b=>`<h2>${e(b.text)}</h2>`,
    text:b=>`<p>${e(b.text)}</p>`,
    cards:b=>`<div class="day-grid">${list(b.items,12,x=>`<article><small>${e(x.label)}</small><h3>${e(x.title)}</h3><p>${e(x.text)}</p></article>`).join('')}</div>`,
    figures:b=>`<div class="day-cases">${list(b.items,6,x=>`<article><small>${e(x.label)}</small><h3>${e(x.value)}</h3><p>${e(x.text)}</p></article>`).join('')}</div>`,
    steps:b=>`${b.title?`<h3>${e(b.title)}</h3>`:''}<ol>${(Array.isArray(b.items)?b.items:[]).slice(0,12).map(x=>`<li>${e(x)}</li>`).join('')}</ol>`,
    source:b=>`<p class="day-source">出典　${e(b.text)}</p>`
  };

  function read(report){
    if(!object(report)) return null;
    const market=Market.read(report.market);
    const tabs=list(report.tabs,8,t=>({label:text(t.label,20)||'分析',
      blocks:list(t.blocks,30,b=>b).filter(b=>b.type==='market'?market:Object.hasOwn(blocks,b.type))})).filter(t=>t.blocks.length);
    if(market && !tabs.some(t=>t.blocks.some(b=>b.type==='market'))) tabs.push({label:'市場・競合',blocks:[{type:'market'}]});
    return tabs.length?{date:text(report.date,10),tabs,market}:null;
  }

  function mount(root,item){
    if(!root) return;
    const report=read(item.report);
    root.hidden=false;
    if(!report){
      root.innerHTML=`<div class="mg-row"><div><h2>競合と戦略を整理する</h2>
        <p>AI が競合の料金や機能を調べ、比較マップと SWOT にまとめます。</p></div>
        <button class="ds-btn sm" data-ask>AI に頼む</button></div>`;
      root.querySelector('[data-ask]').onclick=()=>DSUI.chat('経営分析の「'+item.name+'」について、競合と SWOT を調べて事業分析にまとめて');
      return;
    }
    root.innerHTML=`<div class="mg-row day-title"><h2>事業分析</h2>${report.date?`<small>${e(report.date)} 時点 ・ 実績には加算しません</small>`:''}</div>
      <div class="day-nav"></div><div class="day-body" role="tabpanel"></div>`;
    const body=root.querySelector('.day-body');
    const show=value=>{
      const index=Number(value);
      tabOf[item.id]=index;
      body.innerHTML=report.tabs[index].blocks.map(b=>b.type==='market'?'<div data-market></div>':blocks[b.type](b)).join('');
      const slot=body.querySelector('[data-market]');
      if(slot) Market.mount(slot,report.market);
    };
    const start=Math.min(tabOf[item.id]??0,report.tabs.length-1);
    DSUI.tabs(root.querySelector('.day-nav'),{items:report.tabs.map((t,i)=>({value:String(i),label:t.label})),value:String(start),onChange:show});
    root.querySelector('.ds-tabs')?.setAttribute('aria-label','事業分析');
    show(start);
  }
  return {mount,read};
})();
if(typeof module!=='undefined') module.exports=Report;
