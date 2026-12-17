// The list of businesses and their monthly ledgers. Two ledger kinds share one shape:
// "basic" (fixed and variable costs, with a break-even point) and "usage" (costs by purpose).
const Businesses=(()=>{
  const MAX=8;
  const titles={sales:'売上',prod:'本番環境・提供原価',running:'その他の運営費',dev:'開発費',shared:'共通費',unknown:'未分類',cash:'月末現金残高',users:'有料ユーザー数'};
  const costKeys=['prod','running','dev','shared','unknown'];
  const ledgers={basic:'固定費・変動費で記録（損益分岐点が分かる）',usage:'用途別の費用で記録（運営・開発・共通）'};
  const MONTH=/^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
  const LINK=/^management(\.[a-z0-9-]{1,30}){1,4}\.v\d{1,2}$/;
  const money=n=>Number.isFinite(n)?n.toLocaleString('ja-JP',{maximumFractionDigits:2})+'円':'未集計';
  const sum=(...values)=>values.every(Number.isFinite)?values.reduce((n,v)=>n+Math.round(v*100),0)/100:null;
  const point=(month,row={})=>{
    const total=sum(...costKeys.map(k=>row[k]));
    return {month,sales:row.sales,total,profit:total==null?null:sum(row.sales,-total)};
  };
  const basicPoint=(month,row={})=>{
    const total=sum(row.fixed,row.variable);
    return {month,sales:row.sales,total,profit:total==null?null:sum(row.sales,-total)};
  };
  const pointOf=item=>item.ledger==='usage'?point:basicPoint;
  const object=o=>!!o && typeof o==='object' && !Array.isArray(o);
  const usageMonths=months=>object(months) && Object.entries(months).every(([key,row])=>
    MONTH.test(key) && object(row) &&
    (row.note==null || typeof row.note==='string' && row.note.length<=500) &&
    Object.keys(titles).every(k=>row[k]==null || (Number.isFinite(row[k]) && row[k]>=0 && row[k]<=1e12 &&
      (k==='users'?Number.isInteger(row[k]):Math.round(row[k]*100)/100===row[k]))));
  function valid(data){
    if(!object(data) || data.v!==3 || !Array.isArray(data.businesses) || data.businesses.length>MAX) return false;
    if(new Set(data.businesses.map(b=>b?.id)).size!==data.businesses.length) return false;
    return data.businesses.every(b=>object(b) && typeof b.id==='string' && /^b-[a-z0-9-]{1,64}$/.test(b.id) &&
      typeof b.name==='string' && !!b.name.trim() && b.name.length<=40 && Object.hasOwn(ledgers,b.ledger) &&
      (b.ledger==='usage'?usageMonths(b.months):Business.valid(b.months)));
  }
  // Optional connections. Only names that the workspace's own extension answers are ever posted.
  function links(item){
    const l=object(item.links)?item.links:{};
    const text=(v,n=200)=>typeof v==='string'?v.slice(0,n):'';
    const feed=x=>object(x) && typeof x.type==='string' && LINK.test(x.type)?{type:x.type,title:text(x.title,60),note:text(x.note)}:null;
    const ai=feed(l.ai);
    if(ai) ai.scopes=(Array.isArray(l.ai.scopes)?l.ai.scopes:[]).filter(s=>object(s) && /^[a-z0-9_]{1,40}$/.test(s.key)).slice(0,8)
      .map(s=>({key:s.key,label:text(s.label,40)||s.key,note:text(s.note,40)}));
    return {stripe:l.stripe===true,cloud:l.cloud===true,cost:feed(l.cost),ai:ai?.scopes.length?ai:null};
  }

  function edit(item,month,save){
    const row=item.months[month];
    DSUI.dialog({title:item.name+'　'+month+'の実績',ok:'保存する',wide:true,
      body:'その他の運営費には決済手数料やドメイン代などを入力します。費用は重複させず、該当なしは0、不明は空欄にします。',
      fields:[...Object.entries(titles).map(([name,label])=>({name,type:'number',min:0,max:1e12,
        step:name==='users'?1:0.01,label:label+(name==='users'?'（人）':'（円）')})),
        {name:'note',label:'メモ・集計範囲',type:'textarea',maxlength:500}],
      values:row||{},
      validate:v=>Object.keys(titles).every(k=>v[k]==null)&&!v.note.trim()?'数値かメモを入力してください。':'',
      onSave:v=>save({...item.months,[month]:{...row,...v,note:v.note.trim()}}),
      more:row?{label:'削除',danger:true,confirm:item.name+'の'+month+'の実績を削除しますか？'}:null,
      onMore:()=>{const months={...item.months};delete months[month];return save(months);}
    });
  }
  function reference(panel,month,type){
    const {port1,port2}=new MessageChannel();
    const finish=result=>{
      port1.close(); clearTimeout(timer);
      if(!panel.isConnected) return;
      const ready=result?.month===month && result.through?.slice(0,7)===month && Number.isFinite(result.yen);
      const status={throttle:'照会回数の制限',busy:'照会中',pending:'集計対象日前',auth:'認証を確認',account:'契約を確認',empty:'対象の記録なし',dates:'期間が不足'};
      panel.textContent=ready?money(result.yen)+'（'+result.through+'まで・税前）'+(result.state==='ready'?'':' 前回取得分'):
        '未取得（'+(Object.hasOwn(status,result?.state)?status[result.state]:'連携状況を確認')+'）';
    };
    const timer=setTimeout(()=>finish(null),75000);
    port1.onmessage=e=>finish(e.data);
    parent.postMessage({type,month},'*',[port2]);
  }

  let active,selected;
  function render(data,persist){
    const root=byId('business'),esc=DSUI.esc;
    const list=data?.businesses||[];
    const write=async next=>{
      const value={plans:{},...data,v:3,businesses:next};
      await persist(value);
      render(value,persist);
    };
    const taken=(name,id)=>list.some(b=>b.id!==id && b.name.toLowerCase()===name.trim().toLowerCase())?'同じ名前の事業があります。':'';
    const add=()=>DSUI.dialog({title:'事業を追加',ok:'追加する',
      fields:[{name:'name',label:'事業の名前',maxlength:40,required:true,placeholder:'例　オンライン講座'},
        {name:'ledger',label:'費用の付け方（あとから変えられません）',type:'select',options:Object.entries(ledgers).map(([value,label])=>({value,label}))}],
      values:{ledger:'basic'},
      validate:v=>taken(v.name,''),
      onSave:async v=>{
        const id='b-'+crypto.randomUUID();
        const before=[active,selected];
        [active,selected]=[id,undefined];
        try { await write([...list,{id,name:v.name.trim(),ledger:v.ledger,months:{}}]); }
        catch(error) { [active,selected]=before; throw error; }
      }});
    const item=list.find(b=>b.id===active)||list[0];
    if(!item){
      root.innerHTML=DSUI.empty({title:'事業を登録すると、月ごとの利益が分かります',
        body:'売上と費用を月ごとに入力します。複数の事業も比べられます。',button:{label:'事業を追加',data:{add:''}}})+
        `<p class="biz-first"><a href="#overview" class="mg-link">架空の会社のデータで全機能を試す ${icon('right')}</a></p>`;
      root.querySelector('[data-add]').onclick=add;
      return;
    }
    if(active!==item.id){ active=item.id; selected=undefined; }
    const link=links(item);
    const save=months=>write(list.map(b=>b.id===item.id?{...b,months}:b));
    const change=key=>{selected=key;render(data,persist);};
    const manage=()=>DSUI.dialog({title:'事業を編集',ok:'保存する',
      fields:[{name:'name',label:'事業の名前',maxlength:40,required:true}],values:{name:item.name},
      validate:v=>taken(v.name,item.id),
      onSave:v=>write(list.map(b=>b.id===item.id?{...b,name:v.name.trim()}:b)),
      more:{label:'削除',danger:true,confirm:item.name+'と、登録した'+Object.keys(item.months).length+'か月分の実績・分析を削除しますか？'},
      onMore:()=>write(list.filter(b=>b.id!==item.id))});
    const mount=()=>{
      root.insertAdjacentHTML('afterbegin',`<div class="mg-row project-tools"><div class="mg-row"><div id="bizProject"></div>
        <button class="ds-btn sm" id="bizManage">編集</button>${list.length<MAX?'<button class="ds-btn sm" id="bizAdd">＋ 事業を追加</button>':''}</div>
        <a href="#overview" class="mg-link">架空データで全機能を試す ${icon('right')}</a></div>`);
      DSUI.pick(byId('bizProject'),{label:'事業',cap:'事業',items:list.map(b=>({value:b.id,name:b.name})),value:item.id,
        onChange:id=>{active=id;selected=undefined;render(data,persist);byId('bizProject').querySelector('button').focus({preventScroll:true});}});
      if(byId('bizAdd')) byId('bizAdd').onclick=add;
      byId('bizManage').onclick=manage;
      Report.mount(byId('bizReport'),item);
    };
    const all=Object.keys(item.months).sort().reverse();
    const month=selected??=all[0]||DSUI.today().slice(0,7);
    if(item.ledger==='basic') return Business.render({item,month,link,save,mount,change});

    const row=item.months[month]||{},result=point(month,row);
    const ops=sum(row.prod,row.running);
    const groups=[['prod','サービス運営費',ops],['dev','開発費',row.dev],['shared','共通費',row.shared],['unknown','未分類',row.unknown]];
    const missing=['sales',...costKeys].filter(k=>row[k]==null).map(k=>titles[k]);
    const pct=n=>result.total>0?n/result.total*100:0;
    const previous=item.months[MonthlyTrend.range(month,2)[0]]?.cash;
    root.innerHTML=`
      <div class="mg-row biz-actions"><div id="bizMonth"></div><button class="ds-btn primary" id="bizEdit">${item.months[month]?'実績を編集':'実績を入力'}</button></div>
      <section id="bizProfit" class="card">
        <h2>${month}の利益</h2>
        <div class="profit-grid"><strong class="${result.profit<0?'shortfall':result.profit>0?'positive':''}" data-profit>${money(result.profit)}</strong>
        <div class="profit-equation"><div>売上<b>${money(row.sales)}</b></div>−<div>費用合計<b data-expenses>${money(result.total)}</b></div></div></div>
        <div class="ops-block"><h3>用途別の費用</h3>
        ${result.total>0?`<div class="ops-bar" aria-hidden="true">${groups.map(([k,,n])=>`<i class="ops-${k}" style="width:${pct(n)}%"></i>`).join('')}</div>`:''}
        <div class="ops-grid">${groups.map(([k,t,n])=>`<section data-group="${k}" class="ops-${k}"><h4>${t}</h4><b data-subtotal>${money(n)}</b>
          ${k==='prod'?`<div>本番環境・提供原価 <b>${money(row.prod)}</b></div><div>その他の運営費 <b>${money(row.running)}</b></div>`:''}</section>`).join('')}</div></div>
        ${missing.length?`<p class="mg-note">未入力　${missing.join('・')}。該当なしは0円を入力してください。</p>`:''}
        <p class="mg-note">有料ユーザー　${row.users==null?'—':row.users.toLocaleString('ja-JP')+'人'}　 月末現金残高　${money(row.cash)}　 前月差　${previous!=null&&row.cash!=null?money(sum(row.cash,-previous)):'—'}</p>
        ${row.note?`<p class="biz-note">${esc(row.note)}</p>`:''}
      </section>
      ${link.ai?'<section id="projectAI" class="card biz-summary"></section>':''}
      ${link.cost?`<section class="card biz-summary"><h2>${esc(link.cost.title||'費用の参考値')} <small>参考・利益には加算しません</small></h2>
        <b id="projectCost" role="status">取得中…</b>${link.cost.note?`<p class="mg-note">${esc(link.cost.note)}</p>`:''}</section>`:''}
      <section id="bizTrend" class="card"></section>
      <section id="bizReport" class="card" hidden></section>
      <section class="card biz-history"><h2>月別の履歴</h2>
      ${all.length?all.map(k=>{const p=point(k,item.months[k]);return `<button data-period="${k}" aria-pressed="${k===month}"><b>${k}</b><span>売上<b>${money(p.sales)}</b></span><span>費用<b>${money(p.total)}</b></span><span>利益<b>${money(p.profit)}</b></span>${icon('right')}</button>`;}).join(''):'<p>保存した実績がここに並びます。</p>'}</section>`;
    mount();
    DSUI.month(byId('bizMonth'),{value:month,onChange:change});
    byId('bizEdit').onclick=()=>edit(item,month,save);
    root.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>change(b.dataset.period));
    MonthlyTrend.connect(byId('bizTrend'),month,item.months,point);
    if(window.DayShirube){
      if(link.ai) AiUsage.connect(byId('projectAI'),month,link.ai);
      if(link.cost) reference(byId('projectCost'),month,link.cost.type);
    }
  }
  return {render,valid,point,basicPoint,pointOf,links,MAX};
})();
if(typeof module!=='undefined') module.exports=Businesses;
