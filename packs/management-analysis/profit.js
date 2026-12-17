// One view per month. Providers publish validated amounts after each refresh.
const MonthlyProfit = (() => {
  const money=n=>n.toLocaleString('ja-JP',{minimumFractionDigits:2,maximumFractionDigits:2})+'円';
  const cents=n=>Math.round(n*100);
  function calculate(stripe,cloud,other=0) {
    const parts=[
      ['決済手数料',stripe?.fees],['Azure',cloud?.azure],['AI API',cloud?.ai],
      ['固定費（月額）',cloud?.fixed],['その他の費用',other]
    ];
    const missing=[['Stripe 差引売上',stripe?.sales],...parts]
      .filter(([,n])=>!Number.isFinite(n) || !Number.isSafeInteger(cents(n))).map(([label])=>label);
    if (missing.length) return {missing};
    // Sum the displayed two-decimal components, without intermediate FX rounding.
    const total=parts.reduce((sum,[,n])=>sum+cents(n),0);
    const sales=cents(stripe.sales);
    const profit=sales-total;
    if (![total,profit].every(Number.isSafeInteger)) return {missing:['金額の範囲']};
    return {parts,sales:sales/100,total:total/100,profit:profit/100,
      margin:sales>0?profit/sales*100:null};
  }

  const groups=['prod','dev','shared','unknown'];
  function expenseBreakdown(stripe,cloud,other=0) {
    const budget=cloud?.allocationCents;
    if (!budget) return null;
    const checked=(key,keys)=>{
      const split=budget[key];
      const sum=keys.reduce((n,k)=>n+split?.[k],0);
      return Number.isFinite(cloud[key]) && Number.isSafeInteger(sum) &&
        sum===cents(cloud[key]) && keys.every(k=>Number.isSafeInteger(split[k])) ? split : null;
    };
    const azure=checked('azure',groups),ai=checked('ai',groups);
    const fixed=checked('fixed',['domain','unknown']);
    const fees=Number.isFinite(stripe?.fees)?cents(stripe.fees):null;
    const plus=(...items)=>items.every(Number.isSafeInteger)?items.reduce((a,b)=>a+b,0):null;
    const extra={prod:plus(fixed?.domain,fees),dev:0,shared:0,unknown:plus(fixed?.unknown,cents(other))};
    return groups.map(key=>{
      const usage=plus(azure?.[key],ai?.[key]);
      return {key,azure:azure?.[key],ai:ai?.[key],usage,extra:extra[key],total:plus(usage,extra[key])};
    });
  }

  function breakdownHtml(stripe,cloud,other) {
    const rows=expenseBreakdown(stripe,cloud,other);
    if (!rows) return '';
    const fmt=n=>Number.isSafeInteger(n)?money(n/100):'未集計';
    const fixed=cloud.allocationCents.fixed;
    const fees=Number.isFinite(stripe?.fees)?cents(stripe.fees):null;
    const total=rows.reduce((s,r)=>s+(r.total??NaN),0);
    const titles=['サービス運営費','開発費','共通費','未分類'];
    const notes=['本番環境 '+fmt(rows[0].usage),'開発環境','共通の環境','環境不明・その他'];
    const bar=total>0 && rows.every(r=>r.total>=0)
      ? `<div class="ops-bar" aria-hidden="true">${rows.map(r=>
          `<i class="ops-${r.key}" style="width:${r.total/total*100}%"></i>`).join('')}</div>` : '';
    return `<div class="ops-block">
      <div class="mg-row"><h3>用途別の費用</h3><small>費用合計の内訳</small></div>
      ${bar}
      <div class="ops-grid">${rows.map((r,i)=>`<section class="ops-${r.key}" data-group="${r.key}">
        <h4>${titles[i]}</h4><b data-subtotal>${fmt(r.total)}</b>
        <small>${notes[i]}</small>
        <div>Azure <b>${fmt(r.azure)}</b></div>
        <div>AI API <b>${fmt(r.ai)}</b></div>
        ${r.key==='prod'?`<div>ドメイン <b>${fmt(fixed?.domain)}</b></div><div>決済手数料 <b>${fmt(fees)}</b></div>`:''}
        ${r.key==='unknown'?`<div>その他の固定費 <b>${fmt(fixed?.unknown)}</b></div><div>その他の費用 <b>${money(other)}</b></div>`:''}
      </section>`).join('')}</div>
      <p class="mg-note">運営費は本番の利用料にドメイン代と決済手数料を加算。共通費と未分類は配分していません。各費目の合計に合わせて0.01円単位で端数を調整します。</p>
      ${!Number.isFinite(total)?`<p class="mg-note">Azure ${DSUI.esc(cloud.azureDate||'未集計')} ／ AI API ${DSUI.esc(cloud.aiDate||'未集計')} ／ 固定費は現在の月額換算${cloud.unverified?'（要確認）':''}</p>`:''}
    </div>`;
  }

  function connect(panel,month,other,edit) {
    let stripe,cloud,previous;
    const update=()=>{
      if (!panel.isConnected) return;
      const result=calculate(stripe,cloud,other);
      const {sales,total,profit,margin,parts,missing}=result;
      const title=DSUI.esc(month.replace('-','年')+'月');
      const head=`<div class="mg-row"><h2>${title}の利益 <small>自動計算・概算</small></h2>
        <button class="ds-btn sm" data-extra>その他の費用を入力</button></div>`;
      let html=head;
      if (missing) {
        const reason=[stripe?.reason,cloud?.reason].filter(Boolean).join(' ');
        html+=`<p role="status">利益は未集計です。${DSUI.esc(reason || '連携データを確認しています。')}</p>
          <p class="mg-note">必要な項目　${missing.join('、')}</p>`;
      } else {
        const rate=margin===null?'売上が0円以下のため利益率は算出対象外':
          '利益率 '+margin.toLocaleString('ja-JP',{maximumFractionDigits:1})+'%';
        const costs=parts.map(([label,n])=>`<div><dt>${label}</dt><dd>${money(n)}</dd></div>`).join('');
        html+=`<div class="profit-grid">
          <div><strong class="${profit<0?'shortfall':profit>0?'positive':''}" data-profit>${money(profit)}</strong>
          <small>${rate}</small></div>
          <div class="profit-equation"><div><span>差引売上</span><b>${money(sales)}</b></div>
          <span>−</span><div><span>費用合計</span><b data-expenses>${money(total)}</b></div></div>
        </div><dl>${costs}</dl>
        <p class="mg-note">Stripe ${DSUI.esc(stripe.checked)} 確認 ／ Azure ${DSUI.esc(cloud.azureDate)} まで ／ AI API ${DSUI.esc(cloud.aiDate)} まで</p>
        <p class="mg-note">現在の固定費を1か月分計上（年払いは12分の1）。${cloud.unverified?'固定費に要確認の金額があります。':''}手入力の売上・固定費・変動費は合算しません。</p>`;
      }
      html+=breakdownHtml(stripe,cloud,other);
      if (html!==previous) {
        panel.innerHTML=html;
        previous=html;
      }
      panel.hidden=false;
    };
    panel.onclick=e=>{if (e.target.closest('[data-extra]')) edit();};
    return {stripe:value=>{stripe=value;update();},cloud:value=>{cloud=value;update();}};
  }
  return {connect,calculate,expenseBreakdown};
})();
if (typeof module!=='undefined') {
  module.exports=MonthlyProfit.calculate;
  module.exports.expenseBreakdown=MonthlyProfit.expenseBreakdown;
}
