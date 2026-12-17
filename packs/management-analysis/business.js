// The "basic" ledger. Real figures never fall back to the fictional planning model.
const Business = (() => {
  const labels={sales:'売上',fixed:'固定費',variable:'変動費',cash:'月末現金残高',users:'有料ユーザー数'};
  const keys=Object.keys(labels);
  const fields=keys.map(name=>({name,type:'number',min:0,max:1e12,step:1,
    label:labels[name]+(name==='users'?'（人）':'（円）')}));
  const amount=(n,unit='円')=>n==null?'—':Math.round(n).toLocaleString('ja-JP')+unit;
  const dateLabel=key=>key.slice(0,4)+'年'+Number(key.slice(5))+'月';

  function valid(months) {
    return !!months && typeof months==='object' && !Array.isArray(months) &&
      Object.entries(months).every(([key,row])=>/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(key) &&
        row && typeof row==='object' && !Array.isArray(row) &&
        (row.note==null || (typeof row.note==='string' && row.note.length<=500)) &&
        [...keys,'otherCost'].every(k=>row[k]==null || (Number.isSafeInteger(row[k]) && row[k]>=0 && row[k]<=1e12)));
  }

  function analyze(months,key) {
    const {sales,fixed,variable,cash}=months[key]||{};
    const [year,month]=key.split('-').map(Number);
    const prev=months[month===1?(year-1)+'-12':year+'-'+String(month-1).padStart(2,'0')];
    const cashChange=cash!=null && prev?.cash!=null ? cash-prev.cash : null;
    if ([sales,fixed,variable].some(n=>n==null))
      return {cashChange,profit:null,threshold:null,safety:null};
    // Use one unit for the entire month's sales mix, independent of user count.
    const {profit,threshold,safety}=BreakEven.analyze({sales,fixed,variable,users:1,count:1});
    return {cashChange,profit,threshold,safety};
  }

  function edit(months,key,save,stripe) {
    const row=months[key];
    DSUI.dialog({title:dateLabel(key)+'の実績',ok:'保存する',
      body:stripe!=null?'Stripeの差引売上 '+amount(stripe)+' を入力しました。保存すると売上を置き換えます。':'分かる項目だけ入力します。費用の一部だけ分かる場合はメモに残してください。',
      fields:[...fields,{name:'note',type:'textarea',label:'メモ・集計範囲',maxlength:500,
        placeholder:'例　月の途中までの利用料。請求確定後に見直す。'}],
      values:stripe==null ? row||{} : {...row,sales:stripe},
      validate:v=>row?.otherCost==null && keys.every(k=>v[k]==null) && !v.note.trim()?'数値かメモを1つ入力してください。':'',
      onSave:v=>save({...months,[key]:{...row,...v,note:v.note.trim()}}),
      more:row?{label:'削除',danger:true,confirm:dateLabel(key)+'の実績とメモを削除しますか？'}:null,
      onMore:()=>{const next={...months};delete next[key];return save(next);}
    });
  }

  function editOther(months,key,save) {
    const row=months[key]||{};
    DSUI.dialog({title:dateLabel(key)+'のその他の費用',ok:'保存する',
      body:'決済手数料・Azure・AI API・契約中の固定費に含まれない費用の合計を入力します。自動計算の利益だけに反映します。',
      fields:[{name:'otherCost',label:'合計（円）',type:'number',min:0,max:1e12,step:1,required:true}],
      values:{otherCost:row.otherCost??0},
      onSave:({otherCost})=>save({...months,[key]:{...row,otherCost}})});
  }

  function render({item,month:selected,link,save,mount,change}) {
    const months=item.months, auto=link.stripe && link.cloud;
    const all=Object.keys(months).sort().reverse();
    const row=months[selected]||{};
    const {cashChange,profit,threshold,safety}=analyze(months,selected);
    const missing=['sales','fixed','variable'].filter(k=>row[k]==null).map(k=>labels[k]);
    const percent=safety==null?'—':safety.toLocaleString('ja-JP',{maximumFractionDigits:1})+'%';
    const root=byId('business');
    const tile=(title,value,sub,n)=>`<div class="card"><span>${title}</span>
      <strong class="${n<0?'shortfall':n>0?'positive':''}">${value}</strong><small>${sub}</small></div>`;
    const guidance=missing.length?'あと「'+missing.join('」「')+'」を入力すると、収支が分かります。':
      threshold==null?'売上が変動費以下のため、今の売上構成では損益分岐点を算出できません。':
      '損益分岐点売上高は約'+amount(threshold)+'。'+(profit===0?'現在は収支が均衡しています。':
        profit>0?'売上に約'+amount(row.sales-threshold)+'の余裕があります。':'赤字解消まで売上が約'+amount(threshold-row.sales)+'不足しています。');
    root.innerHTML=`
      <div class="mg-row biz-actions"><div id="bizMonth"></div>
        <button class="ds-btn primary" id="bizEdit">${months[selected]?'実績を編集':'実績を入力'}</button></div>
      ${auto?'<section id="bizProfit" class="card" hidden></section>':''}
      ${link.stripe?'<section id="bizMembers" class="card" hidden></section>':''}
      ${auto?'<section id="bizTrend" class="card"></section>':''}
      ${link.stripe?'<section id="bizStripe" class="card" hidden></section>':''}
      ${link.cloud?'<section id="bizCloud" class="card" hidden></section>':''}
      <section class="card biz-summary"><h2>${dateLabel(selected)}の実績${auto?'（手入力・任意）':''}</h2>
        <p>${months[selected]?guidance:(auto?'連携データとは別に、':'')+'売上や費用を月ごとに記録します。未入力は「—」で表示します。0円のときは「0」を入力してください。'}</p>
        ${row.note?`<p class="biz-note">${DSUI.esc(row.note)}</p>`:''}</section>
      <div class="mg-kpis">
        ${tile('売上',amount(row.sales),'有料ユーザー　'+amount(row.users,'人'))}
        ${tile('簡易損益',amount(profit),'売上 − 固定費 − 変動費',profit)}
        ${tile('経営安全率',percent,'損益分岐点　'+amount(threshold),safety)}
        ${tile('月末現金残高',amount(row.cash),'前月差　'+(cashChange>0?'+':'')+amount(cashChange),cashChange)}
      </div>
      ${auto?'':'<section id="bizTrend" class="card"></section>'}
      <section id="bizReport" class="card" hidden></section>
      <section class="card biz-history"><h2>月別の履歴</h2>
      ${all.length?all.map(k=>{
        const m=months[k];
        return `<button data-period="${k}" aria-pressed="${k===selected}">
          <b>${dateLabel(k)}${m.otherCost?'<br><small>その他の費用 '+amount(m.otherCost)+'</small>':''}</b>${['sales','fixed','variable'].map(n=>`<span>${labels[n]}<b>${amount(m[n])}</b></span>`).join('')}
          <span>簡易損益<b>${amount(analyze(months,k).profit)}</b></span>${icon('right')}</button>`;
      }).join(''):'<p>保存した月がここに並びます。前月と今月の現金残高がそろうと、増減も確認できます。</p>'}
      </section>
      <p class="mg-note">損益分岐点は変動費率と固定費が一定と仮定した概算です。メモの金額は計算に含めません。</p>
      <p class="mg-note">${window.DayShirube?'実績はこのパックに保存します。'+(link.stripe||link.cloud?'連携先の集計は保存するまで実績に含めません。':'')+'':'プレビューの入力は再読み込みで消えます。'}</p>`;
    mount();
    const trend=MonthlyTrend.connect(byId('bizTrend'),selected,months,auto?undefined:Businesses.basicPoint);
    if (window.DayShirube) {
      const month=selected,none={stripe() {},cloud() {}};
      const summary=auto?MonthlyProfit.connect(byId('bizProfit'),month,row.otherCost??0,
        ()=>editOther(months,month,save)):none;
      if (link.stripe) StripeSales.connect(byId('bizStripe'),month,row.sales,
        net=>edit(months,month,save,net),summary.stripe,auto?trend.stripe:none.stripe);
      if (link.cloud) CloudCosts.connect(byId('bizCloud'),month,profit,summary.cloud,auto?trend.cloud:none.cloud);
    }
    DSUI.month(byId('bizMonth'),{value:selected,onChange:change});
    byId('bizEdit').onclick=()=>edit(months,selected,save);
    root.querySelectorAll('[data-period]').forEach(button=>button.onclick=()=>{
      change(button.dataset.period);
      byId('bizEdit').focus();
    });
  }
  return {valid,render,analyze};
})();
