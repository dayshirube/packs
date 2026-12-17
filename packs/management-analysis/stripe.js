// Display only aggregates from the optional desktop extension.
const StripeSales = (() => {
  let active;
  const yen = value => value.toLocaleString('ja-JP')+'円';
  const messages = {
    auth:'Stripeの接続権限を確認してください。', account:'登録した接続先と異なります。',
    outside:'集計の対象外の月です。',
    busy:'別の画面で集計中です。', disabled:'連携拡張の設定を確認してください。',
    timeout:'応答待ちです。次回の確認時に再試行します。'
  };
  function readSales(month,result) {
    const t=result.totals;
    const valid=month===result.month && t && ['plans','topup','refunds','charges','returned','excluded']
      .every(k=>Number.isSafeInteger(t[k]) && t[k]>=0) && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(result.checked);
    const fresh=valid && result.state==='ok';
    const net=valid?t.plans+t.topup-t.refunds:null;
    const complete=valid && t.feePending===0 && t.feeInvalid===0 && Number.isSafeInteger(t.fees);
    return {fresh,valid,complete,net,t,point:fresh ?
      {sales:net,fees:complete?t.fees:null,checked:result.checked} : null};
  }
  function show(view,result) {
    const {panel,month,edit,sales}=view;
    const {fresh,valid,complete,net,t,point}=readSales(month,result);
    showMembers(document.getElementById("bizMembers"),month,result,messages);
    const history={};
    for(const [key,entry] of Object.entries(result.history||{})) {
      if(entry) history[key]=readSales(key,entry).point;
    }
    view.trend(point,history);
    const status=fresh?'':Object.hasOwn(messages,result.state)?messages[result.state]:'取得できませんでした。';
    const feeStatus=valid && Number.isSafeInteger(t.feePending) && t.feePending>0 && t.feeInvalid===0
      ? t.feePending+'件の明細待ち' : '明細を確認できません';
    const canCopy=fresh && net>=0 && net<=1e12 && net!==sales;
    const tile=(title,n,detail)=>`<div><span>${title}</span><strong>${n==null?'未集計':yen(n)}</strong><small>${detail}</small></div>`;
    const html=`<div class="mg-row"><h2>Stripe の売上</h2>
      <button class="ds-btn sm" data-refresh>再読込</button></div>
      ${status?`<p role="status">${status}${valid?' 前回取得分を表示しています。':''}</p>`:''}
      ${valid?`<div class="biz-costs">
        ${tile('差引売上',net,'決済額 − 返金額')}
        ${tile('決済額',t.plans+t.topup,t.charges+'件・税込')}
        ${tile('返金額',t.refunds,t.returned+'件・返金月に集計')}
        ${tile('決済手数料',complete?t.fees:null,complete?'返金時の調整を含む':feeStatus)}
        ${tile('手数料差引後',complete?net-t.fees:null,complete?'差引売上 − 手数料':'手数料の確定後に表示')}
      </div>
      <p class="mg-note">本番・日本時間 ${result.checked} 確認。毎時更新。決済の内訳は月額 ${yen(t.plans)}、追加購入 ${yen(t.topup)}。異議申立ては対象外です。${t.excluded?'対象外の取引 '+t.excluded+'件。':''}</p>
      <div class="mg-row"><span>${sales==null?'実績の売上は未入力です。':'実績の売上は '+yen(sales)+' です。'}${net<0?'返金超過のため転記できません。':'転記する売上は手数料を引く前の金額です。'}</span>
      ${canCopy?'<button class="ds-btn sm" data-copy>差引売上を実績に転記…</button>':''}</div>`:''}`;
    if (view.html!==html) {
      panel.innerHTML=html;
      view.html=html;
      panel.onclick=e=>{
        if (e.target.closest('[data-refresh]')) refresh();
        if (canCopy && e.target.closest('[data-copy]')) edit(net);
      };
    }
    panel.hidden=false;
    view.publish(fresh ? {sales:net,fees:complete?t.fees:null,checked:result.checked,
      reason:complete?'':'手数料の'+feeStatus+'。'} : {reason:'Stripe の売上を確認してください。'});
  }
  function refresh() {
    const view=active;
    if (!view || view.pending || document.hidden || !view.panel.isConnected ||
        view.panel.closest('[hidden]:not(#bizStripe)')) return;
    const {port1,port2}=new MessageChannel();
    view.pending=true;
    const finish=result=>{
      clearTimeout(timer);
      port1.close();
      view.pending=false;
      if (view===active && view.panel.isConnected) show(view,result||{state:'timeout'});
    };
    const timer=setTimeout(()=>finish(null),100000);
    port1.onmessage=e=>finish(e.data);
    parent.postMessage({type:'management.stripe.month.v1',month:view.month,history:true},'*',[port2]);
  }
  document.addEventListener('visibilitychange',refresh);
  setInterval(refresh,60000);
  return {connect(panel,month,sales,edit,publish,trend) {active={panel,month,sales,edit,publish,trend};refresh();}};
})();
