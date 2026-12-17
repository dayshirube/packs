// Both series end at the selected month. Never fill gaps from the other source.
const MonthlyTrend = (() => {
  let length=6, manual=false;
  const finite=Number.isFinite;
  const fmt=n=>finite(n)?n.toLocaleString('ja-JP',{maximumFractionDigits:2})+'円':'未集計';
  const label=m=>m.slice(0,4)+'年'+Number(m.slice(5))+'月';
  function range(end,count) {
    const [year,month]=end.split('-').map(Number);
    return Array.from({length:count},(_,i)=>
      new Date(Date.UTC(year,month-count+i,1)).toISOString().slice(0,7));
  }
  function point(month,row,stripe,cloud,useManual,calculate) {
    if (useManual) {
      const sales=row?.sales;
      const total=finite(row?.fixed)&&finite(row.variable)?row.fixed+row.variable:null;
      return {month,sales,total,profit:finite(sales)&&finite(total)?sales-total:null};
    }
    const result=calculate(stripe,cloud,row?.otherCost??0);
    return {month,sales:stripe?.sales,total:result.total,profit:result.profit,
      checked:stripe?.checked,azure:cloud?.azureDate,ai:cloud?.aiDate};
  }
  function scale(rows) {
    const values=rows.flatMap(r=>[r.sales,r.total,r.profit]).filter(finite);
    const min=Math.min(0,...values),max=Math.max(0,...values);
    const raw=(max-min||4)/4;
    const unit=10**Math.floor(Math.log10(raw));
    const step=Math.max(0.01,[1,2,2.5,5,10].find(n=>n*unit>=raw)*unit);
    const low=Math.floor(min/step),high=Math.max(1,Math.ceil(max/step));
    const y=n=>100*(high-n/step)/(high-low);
    return {y,ticks:Array.from({length:high-low+1},(_,i)=>+(step*(high-i)).toFixed(3))};
  }
  function plot(rows,index) {
    const {y,ticks}=scale(rows);
    const zero=y(0);
    const max=Math.max(...ticks.map(Math.abs));
    const divisor=max>=1e8?1e8:max>=10000?10000:1;
    const unit=divisor===1e8?'億円':divisor===10000?'万円':'円';
    const axis=ticks.map(n=>`<div class="mt-grid${n===0?' mt-zero':''}" style="top:${y(n)}%">
      <span>${(n/divisor).toLocaleString('ja-JP',{maximumFractionDigits:3})}</span></div>`).join('');
    const grid=ticks.map(n=>`<div class="mt-grid${n===0?' mt-zero':''}" style="top:${y(n)}%"></div>`).join('');
    const bar=(n,kind)=>finite(n)?`<i class="mt-bar mt-${kind}" style="top:${Math.min(zero,y(n))}%;height:${Math.abs(zero-y(n))}%"></i>`:'';
    const buttons=rows.map((r,i)=>{
      const x=100*i/rows.length;
      const text=label(r.month)+'　売上 '+fmt(r.sales)+'　費用 '+fmt(r.total)+'　利益 '+fmt(r.profit);
      const dot=finite(r.profit)?`<i class="mt-dot" style="top:${y(r.profit)}%"></i>`:'';
      const empty=![r.sales,r.total,r.profit].some(finite);
      return `<button type="button" data-month-index="${i}" aria-label="${text}" aria-pressed="${i===index}"
        style="left:${x}%;width:${100/rows.length}%">
        ${bar(r.sales,'sales')}${bar(r.total,'cost')}${dot}
        ${empty?'<span class="mt-none">—</span>':''}
        <span class="mt-month">${Number(r.month.slice(5))}月</span></button>`;
    }).join('');
    const x=i=>100*(i+0.5)/rows.length;
    const lines=rows.map((r,i)=>i && finite(r.profit) && finite(rows[i-1].profit)?
      `<line x1="${x(i-1)}%" x2="${x(i)}%" y1="${y(rows[i-1].profit)}%" y2="${y(r.profit)}%"/>`:'').join('');
    return `<div class="mt-graph"><div class="mt-axis"><span class="mt-unit">${unit}</span>${axis}</div>
      <div class="mt-scroll"><div class="mt-canvas" style="min-width:${rows.length*35+4}px">
      <div class="mt-plot">${grid}
      <svg aria-hidden="true" width="100%" height="100%">${lines}</svg>${buttons}</div></div></div></div>`;
  }

  function connect(panel,end,months,projectPoint) {
    let stripe={},cloud={},cursor=end,rows,previous;
    const pick=i=>{
      const row=rows[i];
      cursor=row.month;
      panel.querySelectorAll('[data-month-index]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.monthIndex===i)));
      const dates=!projectPoint && !manual && [row.checked&&'Stripe '+row.checked,row.azure&&'Azure '+row.azure,row.ai&&'AI API '+row.ai].filter(Boolean);
      panel.querySelector('.mt-detail').innerHTML=`<b>${label(cursor)}</b>
        <div>売上 <strong>${fmt(row.sales)}</strong></div>
        <div>費用 <strong>${fmt(row.total)}</strong></div>
        <div>利益 <strong class="${row.profit<0?'shortfall':''}">${fmt(row.profit)}</strong></div>`;
      panel.querySelector('.mt-dates').textContent=dates?.length?'集計時点　'+dates.join(' ／ '):'';
    };
    const draw=()=>{
      if (!panel.isConnected) return;
      rows=range(end,length).map(m=>projectPoint?projectPoint(m,months[m]):point(m,months[m],stripe[m],cloud[m],manual,MonthlyProfit.calculate));
      const signature=JSON.stringify([manual,rows]);
      if (previous===signature) return;
      previous=signature;
      const index=rows.findIndex(r=>r.month===cursor);
      const selected=index<0?rows.length-1:index;
      const count=rows.filter(r=>finite(r.profit)).length;
      const button=(key,name,pressed)=>`<button type="button" data-mode="${key}" aria-pressed="${pressed}">${name}</button>`;
      const focused=panel.contains(document.activeElement)?document.activeElement.dataset.mode:null;
      panel.innerHTML=`<div class="mg-row"><h2>売上・費用・利益の推移</h2>
        <div class="mt-options">
        ${projectPoint?'':`<div role="group" aria-label="集計元">${button('link','自動計算',!manual)}${button('manual','手入力',manual)}</div>`}
        <div role="group" aria-label="表示期間">${button('6','6か月',length===6)}${button('12','12か月',length===12)}</div></div></div>
        <div class="mg-row mt-meta"><span>${label(rows[0].month)} 〜 ${label(end)}　集計済み ${count}/${length}</span>
        <div class="mt-key"><span class="mt-sales">売上</span><span class="mt-cost">費用</span><span class="mt-gain">利益</span></div></div>
        ${plot(rows,selected)}
        <div class="mt-detail" aria-live="polite"></div>
        <p class="mt-dates"></p>
        <p class="mg-note">${projectPoint?'入力した売上と費用を使用。':manual?'手入力の売上と固定費・変動費を使用。':'保存済みの連携データを使用。現在の固定費を各月に適用します。'}月を選ぶと金額が分かります。未集計は「—」で、0円と区別します。</p>`;
      pick(selected);
      const scroll=panel.querySelector('.mt-scroll');
      scroll.scrollLeft=scroll.scrollWidth*(selected+0.5)/length-scroll.clientWidth/2;
      if (focused) panel.querySelector('[data-mode="'+focused+'"]')?.focus({preventScroll:true});
    };
    panel.onclick=e=>{
      const b=e.target.closest('button');
      if (!b) return;
      if (b.dataset.monthIndex!=null) return pick(+b.dataset.monthIndex);
      if (['6','12'].includes(b.dataset.mode)) length=+b.dataset.mode;
      else manual=b.dataset.mode==='manual';
      draw();
    };
    const inspect=e=>{
      const button=e.target.closest('[data-month-index]');
      if(button && (e.type==='focusin'||e.pointerType==='mouse')) pick(+button.dataset.monthIndex);
    };
    panel.addEventListener('pointerover',inspect); panel.addEventListener('focusin',inspect);
    draw();
    return {
      stripe:(value,history)=>{stripe={...history,[end]:value};draw();},
      cloud:(value,history)=>{cloud={...history,[end]:value};draw();}
    };
  }
  return {connect,range,scale,point};
})();
if (typeof module!=='undefined') module.exports=MonthlyTrend;
