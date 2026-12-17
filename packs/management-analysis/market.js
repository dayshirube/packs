// Competitor comparison drawn from report.market. Evidence and hypotheses stay separate.
const Market=(()=>{
  const object=o=>!!o && typeof o==='object' && !Array.isArray(o);
  const text=(v,n=600)=>typeof v==='string'?v.slice(0,n):'';
  const list=(v,n)=>(Array.isArray(v)?v:[]).filter(object).slice(0,n);
  const https=u=>{ try { return typeof u==='string' && new URL(u).protocol==='https:'; } catch { return false; } };
  const e=v=>DSUI.esc(v);
  const yen=n=>n.toLocaleString('ja-JP',{maximumFractionDigits:0})+'円';
  const unitYen=n=>n.toLocaleString('ja-JP',{maximumFractionDigits:1})+'円';

  function read(m){
    if(!object(m)) return null;
    const features=(Array.isArray(m.features)?m.features:[]).filter(f=>typeof f==='string' && f.trim()).slice(0,10).map(f=>f.slice(0,30));
    const products=list(m.products,12).filter(p=>text(p.name).trim()).map(p=>{
      const q=object(p.position)?p.position:{};
      const at=n=>Number.isFinite(n)?Math.min(96,Math.max(4,n)):null;
      const placed=at(q.x)!=null && at(q.y)!=null;
      return {name:text(p.name,40),own:p.own===true,group:text(p.group,20),focus:text(p.focus,60),
        ...Object.fromEntries(['facts','overlap','bet','test','note','basis'].map(k=>[k,text(p[k])])),
        ...Object.fromEntries(['plan','entry','monthly','yearly'].map(k=>[k,text(p[k],40)])),
        features:features.map((_,i)=>text(Array.isArray(p.features)?p.features[i]:'',60)),
        sources:list(p.sources,8).filter(s=>https(s.url)).map(s=>({label:text(s.label,40)||'公式資料',url:s.url})),
        position:placed?{x:at(q.x),y:at(q.y),theme:text(q.theme,60),reason:text(q.reason),question:text(q.question)}:null};
    });
    // Exactly one product is "ours" at most, and it always comes first.
    const own=products.findIndex(p=>p.own);
    products.forEach((p,i)=>{p.own=i===own;});
    if(own>0) products.unshift(...products.splice(own,1));
    if(!products.length) return null;
    const axes=object(m.axes)?m.axes:{},d=object(m.decision)?m.decision:null,tip=object(m.priceTip)?m.priceTip:null;
    return {date:text(m.date,10),features,products,
      fx:Number.isFinite(m.fx) && m.fx>=50 && m.fx<=500?Math.round(m.fx):150,
      axes:Object.fromEntries(['label','top','bottom','left','right','note'].map(k=>[k,text(axes[k],k==='note'?300:24)])),
      priceNote:text(m.priceNote),priceTip:tip && {title:text(tip.title,60),text:text(tip.text)},
      decision:d && {title:text(d.title,80),text:text(d.text),source:text(d.source),
        steps:list(d.steps,8).map(s=>({title:text(s.title,80),text:text(s.text)})),
        rule:object(d.rule)?{title:text(d.rule.title,60),text:text(d.rule.text)}:null}};
  }

  // Monthly prices are kept as published ("$22", "1,480円"). Anything else counts as unconfirmed.
  function priceOf(p,fx){
    const usd=/^\$\s?(\d+(?:,\d{3})*(?:\.\d+)?)$/.exec(p.monthly), jpy=/^[¥￥]?\s?(\d+(?:,\d{3})*)\s?円?$/.exec(p.monthly);
    const n=usd?Number(usd[1].replace(/,/g,''))*fx:jpy?Number(jpy[1].replace(/,/g,'')):null;
    return Number.isFinite(n)?n:null;
  }
  const rowsOf=(m,fx)=>m.products.map((p,i)=>({...p,i,price:priceOf(p,fx),count:p.features.filter(Boolean).length}));
  // Rank by the unrounded ratio. Equal ratios share the same rank.
  function ranking(m,fx){
    const rows=rowsOf(m,fx),ranked=rows.filter(r=>r.price!==null && r.count).map(r=>({...r,unit:r.price/r.count})).sort((a,b)=>a.unit-b.unit);
    ranked.forEach((r,j)=>{r.rank=j && ranked[j-1].unit===r.unit?ranked[j-1].rank:j+1;});
    return {ranked,missing:rows.filter(r=>r.price===null || !r.count)};
  }

  function mount(root,m){
    const ours=m.products[0].own?m.products[0]:null, others=m.products.length-(ours?1:0);
    const source=(i,j)=>`<button type="button" class="rv-source" data-ref="${i}" data-link="${j}" aria-label="出典：${e(m.products[i].name)}・${e(m.products[i].sources[j].label)}">${e(m.products[i].sources[j].label)} ↗</button>`;
    const refs=(i,only)=>{
      const p=m.products[i];
      if(p.sources.length) return `<div class="rv-links">出典　${p.sources.map((_,j)=>only==null||j===only?source(i,j):'').join('')}</div>`;
      return p.basis?`<small>根拠　${e(p.basis)}</small>`:'';
    };
    const more=p=>p.own||!(p.facts||p.test)?'':'<button type="button" class="rv-source" data-profile>この製品の比較を見る →</button>';
    const caption=(p,side)=>`<div class="rv-caption"><strong>${e(p.name)}</strong>${side?`<small>${e(side)}</small>`:''}</div>`;
    const priceText=r=>r.price===null?'月払い未確認':yen(r.price)+(r.monthly.startsWith('$')?'（'+e(r.monthly)+'）':'');
    const long=n=>n.length>12?' data-long':'';

    const placed=m.products.some(p=>p.position), priced=m.features.length>0;
    const lenses=[...(priced?[{value:'price',label:'価格と機能'},{value:'unit',label:'コストパフォーマンス'}]:[]),
      ...(placed?[{value:'position',label:m.axes.label||'ポジション'}]:[])];
    const rivals=m.products.map((p,i)=>i).filter(i=>!m.products[i].own);
    const modes=[...(lenses.length?[{value:'map',label:'マップ'}]:[]),
      ...(rivals.length?[{value:'profiles',label:others+'製品の比較'}]:[]),{value:'cost',label:'料金一覧'},
      ...(m.decision?[{value:'decision',label:'検証の順序'}]:[])];
    let point=0,selected=rivals[0]??0,lens=lenses[0]?.value,fx=m.fx,mode=modes[0].value;

    function positionDetail(i){
      const p=m.products[i],q=p.position;
      if(!q) return '';
      return `${caption(p,p.own?'自社':p.group)}<h3>${e(q.theme)}</h3><p>${e(q.reason)}</p>${refs(i,0)}
        ${q.question?`<div class="rv-insight"><h3>比較で確かめたいこと</h3><p>${e(q.question)}</p></div>`:''}${more(p)}`;
    }
    function priceDetail(i){
      const r=rowsOf(m,fx)[i];
      return `${caption(r,r.count+' / '+m.features.length+' 項目')}<p><b>${priceText(r)}</b>　${e(r.plan)}</p>
        <dl class="pc-list">${m.features.map((f,j)=>`<div><dt>${e(f)}</dt><dd>${r.features[j]?e(r.features[j]):'未確認'}</dd></div>`).join('')}</dl>
        ${r.note?`<p class="day-source">${e(r.note)}</p>`:''}${refs(i)}${more(r)}`;
    }
    const detail=i=>lens==='position'?positionDetail(i):priceDetail(i);

    function positionView(){
      if(!m.products[point].position) point=m.products.findIndex(p=>p.position);
      const pins=m.products.map((p,i)=>p.position?`<button type="button" data-point="${i}"${p.own?' data-own':''}${long(p.name)} aria-pressed="${i===point}"
        style="left:${p.position.x}%;top:${p.position.y}%" aria-label="${e(p.name)}、${e(p.position.theme)}"><b>${e(p.name)}</b></button>`:'').join('');
      return `<div class="pm-layout"><div><h3>ポジショニングマップ</h3><div class="pm-axis">↑ ${e(m.axes.top)}</div>
        <div class="pm-plot" role="group" aria-label="製品を選んで配置の理由を表示"><div class="pm-x"><b>← ${e(m.axes.left)}</b><b>${e(m.axes.right)} →</b></div>${pins}</div>
        <div class="pm-axis">↓ ${e(m.axes.bottom)}</div><p class="day-source">${e(m.axes.note||'配置は仮説です。点の距離は性能差を表しません。')}</p></div>
        <div class="pm-side"><small>製品を選ぶと配置の理由が変わります</small><div class="pm-info" aria-live="polite" aria-atomic="true">${detail(point)}</div></div></div>`;
    }
    function unitView(){
      const {ranked,missing}=ranking(m,fx),max=ranked.at(-1)?.unit||1,own=ranked.find(r=>r.own);
      const summary=own?`<div class="cv-summary" role="status"><div><small>${e(own.name)}　1分野あたり</small><strong>${unitYen(own.unit)}</strong></div>
        <div><small>単価の安い順</small><strong>${ranked.filter(r=>r.rank===own.rank).length>1?'同率':''}${own.rank}位 <small>／ ${ranked.length}製品</small></strong></div>
        <div><small>最安との差</small><strong>${unitYen(own.unit-ranked[0].unit)}</strong></div></div>`:'';
      return `<div class="pm-layout pc-map cv-map"><div>${summary}
        <div class="cv-ranking" role="group" aria-label="1分野あたりの月額が安い順。製品を選ぶと内訳を表示">${ranked.map(r=>`<button type="button" class="cv-row" data-unit="${r.i}" aria-pressed="${point===r.i}">
          <small>${r.rank}位</small><b>${e(r.name)}</b><small>${yen(r.price)} ÷ ${r.count}分野</small>
          <i aria-hidden="true"><u style="width:${100*r.unit/max}%"></u></i><strong>${unitYen(r.unit)}</strong></button>`).join('')}</div>
        ${missing.map(r=>`<button type="button" class="cv-missing" data-unit="${r.i}" aria-pressed="${point===r.i}">${e(r.name)}　${r.price===null?'月払い未確認':'確認分野なし'}のため順位外　›</button>`).join('')}
        <p class="day-source">月払いの代表プランと、製品全体で確認できた${m.features.length}分野を使った目安です。機能の品質、プランごとの提供範囲、税の違いは評価に含みません。為替は試算用です。</p>
        </div><div class="pm-info" aria-live="polite" aria-atomic="true">${detail(point)}</div></div>`;
    }
    function priceView(){
      const rows=rowsOf(m,fx),plotted=rows.filter(r=>r.price!==null),total=m.features.length;
      const top=Math.max(1,...plotted.map(r=>r.price)),unit=10**Math.floor(Math.log10(top/3));
      const step=[1,2,2.5,5,10].find(k=>k*unit*3>=top)*unit,ceiling=step*3;
      const floor=Math.max(0,Math.min(total-1,...plotted.map(r=>r.count)));
      const y=n=>12+(total-n)*74/(total-floor);
      const pin=r=>{
        const attrs=`type="button" data-point="${r.i}"${r.own?' data-own':''} aria-pressed="${r.i===point}" aria-label="${e(r.name)}、${priceText(r)}、${r.count}項目確認"`;
        if(r.price===null) return `<button ${attrs}>${e(r.name)}　${r.count}項目・月払い未確認　›</button>`;
        const x=r.price/ceiling*100,align=x>70?'end':x<36?'start':'middle';
        return `<button ${attrs} class="pc-dot" style="left:${x}%;top:${y(r.count)}%"><b data-align="${align}">${e(r.name)}<em>${yen(r.price)}</em></b></button>`;
      };
      return `<div class="pm-layout pc-map"><div><h3>確認できた機能数 ↑</h3>
        <div class="pc-frame"><div class="pc-grid" role="group" aria-label="月払いの価格と機能数。製品を選ぶと内訳を表示">
        ${Array.from({length:total-floor+1},(_,j)=>`<div class="pc-h" style="top:${y(j+floor)}%"><i>${j+floor}</i></div>`).join('')}
        ${[0,1,2,3].map(j=>`<div class="pc-v" style="left:${100*j/3}%"><i>${(step*j).toLocaleString('ja-JP')}</i></div>`).join('')}
        ${plotted.map(pin).join('')}</div></div><div class="pc-axis">月払いの料金（円・月）→</div>
        <div class="pc-unknown">${rows.filter(r=>r.price===null).map(pin).join('')}</div>
        <p class="day-source">月払いの代表プランを比較。年払いの月換算は除外。税の扱いは各社の条件のままです。為替は比較用の仮定で、実績には反映しません。</p>
        </div><div class="pm-info" aria-live="polite" aria-atomic="true">${detail(point)}</div></div>`;
    }
    function profile(i){
      const p=m.products[i];
      const part=(title,value)=>value?`<h3>${title}</h3><p>${e(value)}</p>`:'';
      return `${caption(p,p.group)}<p>${e(p.facts)}</p>${refs(i)}
        <div class="rv-insight">${part('相手が選ばれる場面',p.overlap)}${part(e(ours?.name||'自社')+'の仮説',p.bet)}</div>
        ${p.test?`<div class="rv-test"><b>比較テスト案</b><p>${e(p.test)}</p></div>`:''}`;
    }
    const matrix=()=>`<div class="rv-matrix"><div class="rv-rail" role="group" aria-label="競合を選択">${rivals.map(i=>`<button data-company="${i}" type="button" aria-pressed="${selected===i}">
      <b>${e(m.products[i].name)}</b><small>${e(m.products[i].focus)}</small></button>`).join('')}</div><div class="rv-detail" aria-live="polite">${profile(selected)}</div></div>
      <p class="day-source">分類・選ばれる理由は仮説です。公開資料から確認できない機能は、有無を判定していません。</p>`;
    const prices=()=>`<p>金額は公式の表示通貨のままです。税や利用枠が異なるため、価格順には並べていません。</p>
      <div class="rv-price">${m.products.map((p,i)=>`<div class="rv-row"><div><b>${e(p.name)}</b><small>${e(p.entry)}</small></div><div>${e(p.plan)}</div>
        <div><small>月払い</small><b>${e(p.monthly||'要確認')}</b></div><div><small>年払いの月換算</small><b>${e(p.yearly||'要確認')}</b></div>
        <div>${e(p.note)} ${p.sources.length?source(i,p.sources.length-1):''}</div></div>`).join('')}</div>
      ${m.priceNote?`<p class="day-source">${e(m.priceNote)}</p>`:''}
      ${m.priceTip?`<div class="rv-test"><b>${e(m.priceTip.title)}</b><p>${e(m.priceTip.text)}</p></div>`:''}`;
    const decision=()=>{
      const d=m.decision;
      return `<h3>${e(d.title)}</h3><p>${e(d.text)}</p><ol class="rv-tests">${d.steps.map(s=>`<li><b>${e(s.title)}</b><p>${e(s.text)}</p></li>`).join('')}</ol>
        ${d.rule?`<div class="rv-test"><b>${e(d.rule.title)}</b><p>${e(d.rule.text)}</p></div>`:''}${d.source?`<p class="day-source">出典　${e(d.source)}</p>`:''}`;
    };

    root.innerHTML=`<div class="rv-head"><div>${m.date?`<small>競合調査　／　${e(m.date)}</small>`:''}<h2>${ours?e(ours.name)+'と競合':'競合'}${others}製品</h2></div><div class="rv-mode"></div></div>
      <div class="pm-controls"><div class="pm-lens"></div><div data-rate></div><p></p></div><div class="rv-content"></div>`;
    const controls=root.querySelector('.pm-controls'),rate=controls.querySelector('[data-rate]'),panel=root.querySelector('.rv-content');
    const dollars=m.products.some(p=>p.monthly.startsWith('$'));
    const draw=next=>{
      mode=next;
      controls.hidden=mode!=='map';
      if(mode==='map'){
        rate.hidden=lens==='position'||!dollars;
        controls.querySelector('p').textContent=lens==='unit'?'月額 ÷ 確認できた分野数です。棒が短いほど割安です。':
          lens==='price'?'公式資料で確認できた分野を各1点で数えます。未確認は加点しません。':'製品を選ぶと、配置の理由が分かります。';
        panel.innerHTML=lens==='unit'?unitView():lens==='price'?priceView():positionView();
      } else panel.innerHTML=mode==='cost'?prices():mode==='decision'?decision():matrix();
    };
    if(lenses.length) DSUI.seg(root.querySelector('.pm-lens'),{items:lenses,value:lens,onChange:v=>{lens=v;draw('map');}});
    if(dollars){
      const rates=[...new Set([-20,-10,0,10,20].map(d=>m.fx+d))];
      DSUI.pick(rate,{label:'試算用の為替レート',right:true,value:fx,items:rates.map(value=>({value,name:'1ドル '+value+'円'})),onChange:v=>{fx=v;draw('map');}});
    }
    const switcher=DSUI.seg(root.querySelector('.rv-mode'),{items:modes,value:mode,onChange:draw});
    draw(mode);
    panel.onclick=async event=>{
      const pin=event.target.closest('[data-point],[data-unit]');
      if(pin){
        point=Number(pin.dataset.point??pin.dataset.unit);
        if(!m.products[point].own) selected=point;
        panel.querySelectorAll('[data-point],[data-unit]').forEach(b=>b.setAttribute('aria-pressed',b===pin));
        panel.querySelector('.pm-info').innerHTML=detail(point);
        return;
      }
      if(event.target.closest('[data-profile]')){
        switcher.set('profiles');
        draw('profiles');
        panel.querySelector('[data-company][aria-pressed=true]').focus();
        return;
      }
      const item=event.target.closest('[data-company]');
      if(item){
        point=selected=Number(item.dataset.company);
        panel.querySelectorAll('[data-company]').forEach(b=>b.setAttribute('aria-pressed',b===item));
        panel.querySelector('.rv-detail').innerHTML=profile(selected);
        return;
      }
      const ref=event.target.closest('[data-ref]');
      if(ref){
        const {url}=m.products[ref.dataset.ref].sources[ref.dataset.link];
        try { await DSUI.openDoc(url); }
        catch { DSUI.toast('参照先を開けませんでした。'+url,{kind:'warn'}); }
      }
    };
  }
  return {read,mount,priceOf,ranking};
})();
if(typeof module!=='undefined') module.exports=Market;
