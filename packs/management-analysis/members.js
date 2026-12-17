// Display only monthly aggregates, never individual subscription records.
function showMembers(panel,month,result,messages) {
  if (!panel) return;
  const same = result.month===month;
  const snapshot = same && result.membership;
  const t = snapshot?.totals;
  const valid = t && ['mrr','members','scheduled','opening','lost'].every(k=>Number.isSafeInteger(t[k]) && t[k]>=0)
    && t.lost<=t.opening && t.scheduled<=t.members && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(snapshot.checked)
    && snapshot.checked.startsWith(month);
  const state = snapshot?.state || result.state;
  const past = same && result.current===false;
  const msg = !snapshot && past ? 'この月の契約記録はありません。'
    : valid && state==='ok' ? ''
    : Object.hasOwn(messages,state) ? messages[state] : '契約情報を取得できませんでした。';
  const fmt = n=>n.toLocaleString('ja-JP');
  const rate = valid && t.opening ? (100*t.lost/t.opening).toFixed(1)+'%' : '—';
  const html = `<div class="mg-row"><h2>月額契約</h2><small>Stripe${valid?' ・ '+(past?'月内の最終記録':msg?'前回取得':'毎時更新')+' ・ '+snapshot.checked+' JST':''}</small></div>
    ${msg?`<p role="status">${msg}${valid?' 前回の値を表示しています。':''}</p>`:''}
    ${valid?`<dl>
      <div><dt>MRR</dt><dd>${fmt(t.mrr)}円</dd><small>月額の合計・割引前</small></div>
      <div><dt>有料会員数</dt><dd>${fmt(t.members)}人</dd><small>うち解約予約 ${fmt(t.scheduled)}人</small></div>
      <div><dt>月間解約率（推定）</dt><dd>${rate}</dd><small>${t.opening?'月初 '+fmt(t.opening)+'人のうち '+fmt(t.lost)+'人が解約':'月初の有料会員が0人のため'}</small></div>
    </dl>
    <details><summary>集計方法</summary>
      <p>支払い再試行中を含む月額プランが対象です。無料体験と追加購入は除きます。MRRは契約単価の合計で、決済売上には加算しません。</p>
      <p>同じ会員の複数契約は1人と数えます。月初（日本時間）の人数を契約の開始・終了日と体験終了日から推定し、そのうち取得時に有料契約がない人の割合を示します。解約予約中や再契約済みの人は解約に含めません。</p>
    </details>`:''}`;
  if (panel.membersHtml!==html) {
    const open = panel.querySelector('details')?.open;
    panel.innerHTML=html;
    if (valid && open) panel.querySelector('details').open=true;
    panel.membersHtml=html;
  }
  panel.hidden=false;
}
