// AI cost by purpose from the workspace's own extension. The message name and the purposes come from the saved data.
const AiUsage=(()=>{
  const messages={connection:'集計元に接続できません',account:'連携先の契約を確認してください',
    runtime:'集計用のプログラムを確認してください',auth:'連携先の認証を確認してください',
    throttle:'照会回数の制限',busy:'別の画面で集計中です',pending:'集計期間外です',
    disabled:'連携拡張の有効化を確認してください',query:'集計条件を確認してください'};
  const fmt=n=>n.toLocaleString('ja-JP',{maximumFractionDigits:2});
  const dollars=n=>n>0 && n<0.01?'0.01 USD未満':n.toFixed(2)+' USD';
  const valid=r=>Number.isSafeInteger(r?.count) && Number.isSafeInteger(r.unknown) &&
    r.unknown>=0 && r.count>=r.unknown && Number.isFinite(r.usd) && r.usd>=0;
  const heading=link=>'<h2>'+DSUI.esc(link.title||'AI費用')+'</h2>';
  let current;
  function show({panel,month,link},result){
    const esc=DSUI.esc,scopes=link.scopes.map(s=>[s.key,s.label,s.note]);
    const title=heading(link);
    const msg=Object.hasOwn(messages,result?.state)?messages[result.state]:'連携状況を確認してください';
    if(result?.month!==month || !Number.isFinite(Date.parse(result?.checked)) ||
       !scopes.every(([key])=>valid(result.rows?.[key]))){
      panel.innerHTML=title+'<p role="status">未取得　'+msg+'</p>';
      return;
    }
    const rows=scopes.map(([k])=>result.rows[k]);
    const sum=k=>rows.reduce((v,r)=>v+r[k],0);
    const usd=sum('usd'), unknown=sum('unknown'), count=sum('count');
    const fx=Number.isFinite(result.fx)&&result.fx>0?result.fx:null;
    const known=count>unknown || usd>0;
    const yen=fx && known?'約'+(usd>0&&usd*fx<0.01?'0.01円未満':fmt(usd*fx)+'円'):'';
    const date=new Date(result.checked).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',hour12:false,
      year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    const stale=result.state!=='ready';
    panel.innerHTML=`
      <div class="mg-row">${title}<small>${month}　${stale?'前回取得分':'取得'}　${date} JST</small></div>
      ${stale?`<p class="shortfall" role="status">更新できませんでした。<span>${msg}</span></p>`:''}
      <div class="ya-total"><div>判明分の推計 <strong>${!count?'記録なし':known?dollars(usd):'未確定'}</strong> <span>${yen}</span></div>
        ${count?`<b class="${unknown?'shortfall':''}">費用不明・未確定 ${fmt(unknown)}件</b>`:''}</div>
      <div class="ya-rows">${scopes.map(([k,label,zone],i)=>{
        const r=rows[i];
        return `<div data-scope="${k}"><b>${esc(label)}</b> <small>${esc(zone)}</small>
          <strong>${!r.count?'記録なし':r.unknown===r.count && !r.usd?'未確定':dollars(r.usd)}</strong>
          <small>${r.count?fmt(r.count)+'件中 '+fmt(r.unknown)+'件が不明・未確定':''}</small></div>`;
      }).join('')}</div>
      <p class="mg-note">連携先の月別記録を集計。${fx?'1ドル＝'+fmt(fx)+'円で換算。':''}予約額を除いた参考値です。請求額と異なるため、利益には加算しません。</p>`;
  }
  function refresh(){
    const view=current;
    if(!view || !view.panel.isConnected || view.panel.closest('[hidden]') || document.hidden ||
       view.pending || Date.now()<view.next) return;
    const {port1,port2}=new MessageChannel();
    view.pending=true;
    const finish=r=>{
      port1.close();
      clearTimeout(timer);
      view.pending=false;
      if(view!==current || !view.panel.isConnected) return;
      if(r?.state==='ready'&&r.month===view.month) view.last=r;
      if(!r?.rows && view.last) r={...view.last,state:r?.state||'error'};
      view.next=r?.state==='ready'?Date.parse(r.checked)+3600000:Date.now()+(r?.state==='busy'?15000:600000);
      show(view,r);
    };
    const timer=setTimeout(()=>finish(null),100000);
    port1.onmessage=e=>finish(e.data);
    parent.postMessage({type:view.link.type,month:view.month},'*',[port2]);
  }
  setInterval(refresh,30000);
  document.addEventListener('visibilitychange',refresh);
  return {checkedRows(result,link){
    const rows=link.scopes.map(s=>result.rows?.[s.key]);
    return rows.every(valid)?rows:[];
  },connect(panel,month,link){
    current={panel,month,link,next:0};
    panel.innerHTML=heading(link)+'<p role="status">集計を確認中…</p>';
    refresh();
  }};
})();
