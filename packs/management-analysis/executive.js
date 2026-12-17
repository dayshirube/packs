"use strict";
const Executive=(()=>{
  const e=x=>DSUI.esc(x),valid=Number.isFinite;
  const fmt=x=>valid(x)?Math.round(x).toLocaleString("ja-JP")+"円":"—";
  const pct=x=>valid(x)?x.toFixed(1)+"%":"—";
  const people=x=>Number.isSafeInteger(x)&&x>=0?x.toLocaleString("ja-JP")+"人":"—";
  const sum=xs=>xs.length&&xs.every(valid)?xs.reduce((a,b)=>a+Math.round(b*100),0)/100:null;
  const ratio=(a,b)=>valid(a)&&valid(b)&&b>0?a/b:null;
  const margin=(a,b)=>valid(ratio(a,b))?100*a/b:null;
  const tone=x=>valid(x)?x<0?"negative":x>0?"positive":"":"";
  function point(sales,cost,users){
    const profit=valid(sales)&&valid(cost)?sum([sales,-cost]):null;
    return {sales,cost,profit,users,margin:margin(profit,sales),unit:ratio(cost,users)};
  }
  // One month of one business, from the figures entered in its ledger.
  function manual(item,key){
    const row=item.months?.[key]||{},{total}=Businesses.pointOf(item)(key,row);
    return point(row.sales,total,row.users);
  }
  const cloud=(data,key)=>data.months?.[key]||{};
  function request(type,month){
    return new Promise(resolve=>{
      const {port1,port2}=new MessageChannel();
      const finish=r=>{clearTimeout(timer);port1.close();resolve(r||{});};
      const timer=setTimeout(()=>finish({state:"timeout"}),type==="management.cloud.plan.v1"?6000:100000);
      port1.onmessage=ev=>finish(ev.data);
      parent.postMessage({type,month},"*",[port2]);
    });
  }
  const cache=new Map();
  let month,metric;
  const state={picked:new Set(), sim: { cloud: 20, ai: 10, plus: 3, rate: 1, dev: true, planned: false } };
  function mount(view,saved){
    const {esc,yen}=DSUI;
    const sim=state.sim;
    const list=saved?.businesses||[];
    if(!list.length){
      view.innerHTML=DSUI.empty({title:'比べる事業がまだありません',body:'「月別実績」で事業を追加し、売上と費用を入力すると、ここで合計と推移を見られます。'});
      return;
    }
    const linked=list.map(b=>({item:b,link:Businesses.links(b)}));
    const hub=linked.find(x=>x.link.cloud||x.link.stripe), withCloud=linked.find(x=>x.link.cloud);
    const feeds=linked.filter(x=>x.link.cost||x.link.ai), hasUsage=!!withCloud||feeds.some(x=>x.link.cost);
    const single=list.length===1;

    month ||=DSUI.date.today().slice(0,7);
    const key=month,[year,m]=key.split("-").map(Number);
    const keys=Array.from({length:6},(_,i)=>new Date(Date.UTC(year,m-6+i,1)).toISOString().slice(0,7));
    const change=k=>{month=k;mount(view,saved);};
    let data={},base={};
    const external=cache.get(key)||{feeds:{}};
    cache.set(key,external);

    view.innerHTML=`<div class="exec"><div class="ex-title"><div><strong>経営ダッシュボード</strong><small>${single?'月次の実績':list.length+'事業の月次比較'}</small></div><div id="execMonth"></div></div>
      <div class="ex-results" aria-live="polite"></div><div class="ex-plan"></div></div>`;
    const root=view.querySelector(".exec"),body=root.querySelector(".ex-results");
    DSUI.month(root.querySelector("#execMonth"),{value:key,onChange:change});
    const stat=(label,value,cls="")=>`<div><small>${label}</small><b class="${cls}">${value}</b></div>`;
  const fx = () => Number(data.fx) || 155;
  const toYen = (f) => f.currency === "USD" ? f.amount * fx() : f.amount;
  const fixedMonthly = (f) => f.cycle === "year" ? toYen(f) / 12 : f.cycle === "month" ? toYen(f) : 0;
  const fixedTotal = (planned) => (data.fixed || [])
    .filter((f) => f.status === "active" || (planned && f.status === "planned"))
    .reduce((s, f) => s + fixedMonthly(f), 0);
  function runRate() {
    const daily=data.daily;
    const last = daily.slice(-3), n = last.length || 1, r = { prod: 0, dev: 0, shared: 0 };
    last.forEach((d) => { for (const k in r) r[k] += (d[k] || 0) / n; });
    return r;
  }
  function bizModel(s=state.sim) {
    const plans = data.plans || [], unit = data.unit || {};
    const counts = { cloud: s.cloud, ai: s.ai, plus: s.plus }, paid = plans.reduce((a, p) => a + (counts[p.id] || 0), 0);
    const per = plans.map((p) => {
      const fee = p.price * (unit.fee_rate || 0), ai = (p.ai_usd||0) * fx() * s.rate, login = unit.login_yen || 0;
      return { ...p, fee, ai, login, left: p.price - fee - ai - login, n: counts[p.id] || 0 };
    });
    const rate = runRate(), replicaCost = data.scale?.replica_yen_month || 0;
    const replica2 = (data.triggers || []).find((t) => t.id === "replica2");
    const picked = (data.scenarios || []).filter((x) => state.picked.has(x.id));
    // Picking the 2-replica proposal already adds that cost; don't add it twice.
    const pickedReplica = picked.some((x) => /2台|replica/i.test(x.id + x.title) && x.delta_yen_month > 0);
    const extra = replica2 && paid >= replica2.value && !pickedReplica ? replicaCost : 0;
    const azure = (rate.prod + rate.shared + (s.dev ? rate.dev : 0)) * 30.4 + extra;
    const delta = picked.reduce((a, x) => a + (x.delta_yen_month || 0), 0);
    const base = fixedTotal(s.planned) + azure, fixed = Math.max(0, base + delta);
    const revenue = per.reduce((a, p) => a + p.price * p.n, 0), variable = per.reduce((a, p) => a + (p.fee + p.ai + p.login) * p.n, 0);
    const avgLeft = Math.max(1, paid ? (revenue - variable) / paid : (per[0]?.left || 1));
    return { s, per, paid, azure, extra, replica2, picked, delta, base, fixed, revenue, variable,
      profit: revenue - variable - fixed, need: (f) => Math.ceil(Math.max(0, f) / avgLeft) };
  }
    function calculate(k){
      const rows=list.map(b=>manual(b,k));
      return {rows,total:point(sum(rows.map(r=>r.sales)),sum(rows.map(r=>r.cost)),sum(rows.map(r=>r.users)))};
    }
    const usageOf=(x,k)=>x.link.cloud?cloud(data,k).azure:cache.get(k)?.feeds?.[x.item.id]?.azure;
    function trend(){
      const values=keys.map(k=>calculate(k));
      const picked=metric==="azure"&&!hasUsage?null:metric;
      const selected=picked||(hasUsage&&!values.some(v=>v.rows.some(r=>valid(r.sales)))?"azure":"sales");
      const rows=values.map((v,i)=>selected==="azure"?linked.map(x=>usageOf(x,keys[i])):v.rows.map(r=>r[selected]));
      const max=Math.max(1,...rows.flat().filter(valid).map(Math.abs));
      const signed=selected==="profit",format=selected==="users"?people:fmt;
      const metrics={sales:"売上",cost:"費用",profit:"利益",users:"有料人数",...(hasUsage&&{azure:"クラウド費"})};
      const figures=(set,i)=>list.length<=2?set.map((x,j)=>`<span class="c${j}">${format(x)}</span>`).join(""):`<span>${format(sum(set))}</span>`;
      return `<section><div class="ex-title"><strong>6か月の推移</strong><div class="ex-metrics">${Object.entries(metrics).map(([k,n])=>
        `<button data-metric="${k}" aria-pressed="${k===selected}">${n}</button>`).join("")}</div></div>
        <div class="ex-legend">${list.map((b,j)=>`<span class="c${j}">${e(b.name)}</span>`).join("")}<small>${selected==="azure"?"税前 ・ 連携で取得済みの分だけ":list.length>2?"棒は事業ごと、数字は合計":"月を選ぶと集計月を変更"}</small></div>
        <div class="ex-chart ${signed?"signed":""}">${rows.map((set,i)=>`<button data-period="${keys[i]}" aria-pressed="${i===5}" title="${keys[i]}　${list.map((b,j)=>e(b.name)+" "+format(set[j])).join(" ／ ")}">
          <div class="ex-bars">${set.map((x,j)=>`<div><i class="c${j}${x<0?" minus":""}" style="height:${valid(x)?Math.abs(x)/max*(signed?50:100):0}%"></i></div>`).join("")}</div>
          <b>${Number(keys[i].slice(5))}月</b>${figures(set,i)}</button>`).join("")}</div></section>`;
    }
    function draw(){
      if(!root.isConnected)return;
      const {rows,total}=calculate(key);
      const compare=calculate(keys[4]).total.profit;
      const diff=valid(total.profit)&&valid(compare)?total.profit-compare:null;
      const cards=(b,row,j)=>`<section class="ex-project c${j}"><div class="ex-title"><strong>${e(b.name)}</strong></div>
        <div class="ex-grid">${stat("売上",fmt(row.sales))}${stat("費用",fmt(row.cost))}${stat("利益",fmt(row.profit),tone(row.profit))}
        ${stat("有料人数",people(row.users))}${stat("1人あたり費用",fmt(row.unit))}${stat("利益率",pct(row.margin))}</div></section>`;
      const waiting=list.filter((b,j)=>!valid(rows[j].profit)).map(b=>b.name);
      const prompt=waiting.length?`${waiting.map(e).join("・")}の売上か費用が未入力です。「月別実績」で入力すると合計が出ます（該当なしは0）。`:"前月との比較には集計途中の月も含みます。";
      body.innerHTML=`<section class="ex-head"><div class="ex-title"><strong>${single?e(list[0].name):list.length+"事業合計"}</strong><small>${e(key)} ・ 入力済みの実績</small></div>
        <div class="ex-grid">${stat("売上",fmt(total.sales))}${stat("費用",fmt(total.cost))}${stat("利益",fmt(total.profit),tone(total.profit))}${stat("利益率",pct(total.margin))}${stat("利益の前月差",(diff>0?"+":"")+fmt(diff),tone(diff))}</div>
        <small>${prompt}</small></section>
        ${single?"":`<div class="ex-pair">${list.map((b,j)=>cards(b,rows[j],j)).join("")}</div>`}
        ${trend()}${checks()}`;
    }
    // Reference figures from the workspace's own extensions. Shown only for connected businesses.
    function checks(){
      if(!hub&&!feeds.length)return "";
      const stripe=external.stripe;
      const main=()=>{
        const {item,link}=hub;
        const budget=data?.budget_month,used=sum([base.azure,base.ai,base.fixed]),rate=margin(used,budget);
        const cost=sum([used,stripe?.fee,item.months?.[key]?.otherCost??0]);
        const balance=point(stripe?.sales,cost,stripe?.users);
        return `<section><div class="ex-title"><strong>${e(item.name)}</strong>${link.stripe?`<button class="ds-btn sm" data-read="stripe" ${external.stripeBusy?"disabled":""}>${external.stripeBusy?"取得中…":"Stripeを確認"}</button>`:""}</div>
        ${link.cloud?`<div class="ex-grid">${stat("Azure 税前",fmt(base.azure))}${stat("AI API",fmt(base.ai))}${stat("現在の固定費",fmt(base.fixed))}</div>
        <small>Azure ${e(base.through||"未取得")} ／ AI ${e(base.aiDate||"未取得")} まで</small>
        ${valid(rate)?`<p>月予算 ${fmt(budget)} の ${pct(rate)}　${rate>100?"超過":"残り"} ${fmt(Math.abs(budget-used))}</p><div class="ex-track"><i style="width:${Math.max(0,Math.min(rate,100))}%"></i></div>`:""}`:""}
        ${link.stripe?`<div class="ex-grid">${stat("返金後売上",fmt(stripe?.sales))}${stat("決済手数料",fmt(stripe?.fee))}${link.cloud?stat("概算収支",fmt(balance.profit),tone(balance.profit)):""}
        ${stat("月額合計 MRR",fmt(stripe?.mrr))}${stat("有料人数",people(stripe?.users??base.paid))}${link.cloud?stat("1人あたり費用",fmt(balance.unit)):""}</div>
        <small>${e(stripe?.note||"Stripeの月次集計を取得できます。")}${link.cloud?" 概算収支は返金後売上から上記費用とその他の入力費用（未入力は0円）を差し引きます。":""}MRRは割引前の当月値です。</small>`:""}</section>`;
      };
      const feed=({item,link})=>{
        const r=external.feeds[item.id],busy=external[item.id+"Busy"];
        return `<section><div class="ex-title"><strong>${e(item.name)}</strong><button class="ds-btn sm" data-read="${e(item.id)}" ${busy?"disabled":""}>${busy?"取得中…":"費用を確認"}</button></div>
        <div class="ex-grid">${link.cost?stat(e(link.cost.title||"費用"),fmt(r?.azure)):""}${link.ai?stat(e(link.ai.title||"AI費用")+"・判明分",fmt(r?.ai)):""}${link.cost&&link.ai?stat("参考額の合計",fmt(sum([r?.azure,r?.ai]))):""}</div>
        <small>${e(r?.note||"連携先の利用料を取得できます。実績の費用と照合してください。")}</small></section>`;
      };
      return `<div class="ex-title"><strong>連携データとの照合</strong><small>参考値 ・ 上の実績には加算しません</small></div>
        <div class="ex-pair">${hub?main():""}${feeds.map(feed).join("")}</div>`;
    }
    body.onclick=async ev=>{
      const b=ev.target.closest("button");if(!b)return;
      if(b.dataset.period)return change(b.dataset.period);
      if(b.dataset.metric){metric=b.dataset.metric;draw();body.querySelector('[data-metric="'+metric+'"]').focus({preventScroll:true});return;}
      const k=b.dataset.read;
      if(!k||external[k+"Busy"])return;
      external[k+"Busy"]=true;draw();
      if(k==="stripe"){
        const r=await request("management.stripe.month.v1",key),t=r.totals;
        const ok=r.state==="ok"&&r.month===key&&[t?.plans,t?.topup,t?.refunds].every(Number.isSafeInteger);
        const members=r.month===key&&r.current&&r.membership?.state==="ok"?r.membership.totals:null;
        external.stripe={sales:ok?t.plans+t.topup-t.refunds:null,fee:ok&&t.feeInvalid===0&&t.feePending===0?t.fees:null,
          users:members?.members,mrr:members?.mrr,note:ok?"Stripe "+r.checked+" 確認。":"Stripe未取得。対象月と連携状態を確認してください。"};
      }else{
        const x=feeds.find(f=>f.item.id===k);
        const {cost,ai:usage}=x.link;
        const [a,i]=await Promise.all([cost?request(cost.type,key):{},usage?request(usage.type,key):{}]);
        const rows=usage&&i.state==="ready"&&i.month===key?AiUsage.checkedRows(i,usage):[];
        const ai=rows.some(r=>r.count>r.unknown||r.usd>0)&&i.fx>0?rows.reduce((n,r)=>n+r.usd,0)*i.fx:null;
        const azure=a.month===key&&a.state==="ready"?a.yen:null;
        external.feeds[k]={azure,ai,note:[cost&&"費用 "+(valid(azure)?a.through+" まで":"未取得"),usage&&"AI "+(valid(ai)?i.checked+" 確認・未確定 "+rows.reduce((n,r)=>n+r.unknown,0)+"件を除外":"未取得")].filter(Boolean).join(" ／ ")};
      }
      external[k+"Busy"]=false;draw();
    };
    draw();
    if(!withCloud){root.querySelector(".ex-plan").remove();return;}
    request("management.cloud.plan.v1",key).then(r=>{
      if(!root.isConnected)return;
      data=r;base=cloud(data,key);
      draw();
      if(!data.plans?.length||!data.daily?.length){
        root.querySelector(".ex-plan").textContent="採算試算にはクラウド運用室の料金プランと日別費用、費用連携拡張が必要です。";
        return;
      }
      const plan=root.querySelector(".ex-plan");
      const start=bizModel();
      let scenario;
      plan.innerHTML=`<section><div class="ex-title"><strong>${e(withCloud.item.name)} ・ 月間の採算試算</strong><button class="ds-btn sm" data-detail>プラン別に調整 →</button></div>
        <small>現在の料金と直近のAzure利用ペースを使用。集計月の実績には影響しません。</small>
        <label>有料人数 <output></output><input type="range" min="0" max="${Math.max(500,start.paid*2)}" value="${start.paid}"></label><div class="ex-grid"></div>
        <small class="ex-mix"></small></section>`;
      const slider=plan.querySelector("input");
      slider.oninput=()=>{
        const n=Number(slider.value),s={...sim};
        let assigned=0,weight=0;
        start.per.forEach((p,j)=>{
          weight+=start.paid?p.n/start.paid:Number(j===0);
          const end=Math.round(n*weight);s[p.id]=end-assigned;assigned=end;
        });
        scenario=s;
        const x=bizModel(s),cost=x.fixed+x.variable;
        plan.querySelector("output").textContent=people(n);
        plan.querySelector(".ex-grid").innerHTML=stat("月商",fmt(x.revenue))+stat("費用",fmt(cost))+stat("利益",fmt(x.profit),tone(x.profit))+stat("利益率",pct(margin(x.profit,x.revenue)))+stat("1人あたり費用",fmt(ratio(cost,n)));
        plan.querySelector(".ex-mix").textContent=x.per.map(p=>p.name+" "+people(p.n)).join(" ／ ")+" ・ AI枠 "+pct(x.s.rate*100);
      };
      slider.oninput();
      plan.querySelector("[data-detail]").onclick=()=>{
        state.sim=scenario;
        drawBiz();
        plan.scrollIntoView({block:"start"});
      };
      function drawBiz(){
        const view=plan,m=bizModel();
        const open=new Set([...view.querySelectorAll("details[open]")].map(n=>n.dataset.k));
        view.innerHTML=`      <section class="ds-card"><div class="ds-h">試算<small>人数と変更案を動かすと下の数字が変わります</small></div>
        <div class="cc-steppers">${m.per.map((p) => `<div><div>${esc(p.name)}（${esc(yen(p.price))}）</div>${DSUI.stepper({ value: p.n, min: 0, max: 5000, step: 1, unit: "人", data: { plan: p.id }, label: p.name })}</div>`).join("")}</div>
        <div class="cc-opts"><span class="ds-muted">AI 枠の使用率</span><div id="exRate"></div>
          <label class="ds-switch"><input type="checkbox" id="exDev"${m.s.dev ? " checked" : ""}><span class="ds-switch-track" aria-hidden="true"></span>開発環境も含める</label>
          <label class="ds-switch"><input type="checkbox" id="exPlanned"${m.s.planned ? " checked" : ""}><span class="ds-switch-track" aria-hidden="true"></span>予定の固定費も含める</label></div>
        <div class="ds-kpis cc-biz-kpis">
          <div class="ds-kpi"><span>月の売上（${m.paid}人）</span><b>${esc(yen(m.revenue))}</b></div>
          <div class="ds-kpi"><span>変動費合計</span><b>${esc(yen(m.variable))}</b></div>
          <div class="ds-kpi"><span>固定費${m.picked.length ? `（変更案 ${m.picked.length} 件 ${m.delta > 0 ? "+" : ""}${esc(yen(m.delta))}）` : `（Azure ${esc(yen(m.azure))}）`}</span><b>${esc(yen(m.fixed))}</b></div>
          <div class="ds-kpi"><span>利益</span><b class="${m.profit < 0 ? "cc-neg" : "cc-pos"}">${esc(yen(m.profit))}</b></div>
        </div>
        <p class="cc-biz-need">固定費をまかなうには、今の構成比で <b>${m.need(m.fixed)} 人</b>${m.picked.length ? `<span class="ds-muted">（変更案なしなら ${m.need(m.base)} 人）</span>` : ""}</p>
        <p class="cc-note">${m.extra ? `有料 ${esc(m.replica2.value)} 人以上なので入口を2台で計算しています（＋${esc(yen(m.extra))}）。` : ""}${esc(data.free_trial?.note || "")}</p>
        <details class="cc-sub" data-k="per"${open.has("per") ? " open" : ""}><summary>1人あたりの内訳（1ドル ${esc(fx())} 円）</summary><div class="cc-scroll"><table class="ds-table">
          <thead><tr><th>プラン</th><th class="ds-num">月額</th><th class="ds-num">決済</th><th class="ds-num">AI API</th><th class="ds-num">ログイン</th><th class="ds-num">残り</th></tr></thead><tbody>
          ${m.per.map((p) => `<tr><td>${esc(p.name)}</td><td class="cc-num">${esc(yen(p.price))}</td><td class="cc-num">${esc(yen(p.fee))}</td><td class="cc-num">${p.ai_usd ? esc(yen(p.ai)) : "—"}</td><td class="cc-num">${esc(yen(p.login))}</td><td class="cc-num"><b>${esc(yen(p.left))}</b></td></tr>`).join("")}
        </tbody></table></div></details>
      </section>

          <section><strong>構成変更を試算に反映</strong>
          ${data.scenarios.map(x=>`<label><input type="checkbox" data-choice="${esc(x.id)}" ${state.picked.has(x.id)?"checked":""}>${esc(x.title)}　${esc(yen(x.delta_yen_month))}／月</label>`).join("")||"変更案はありません。"}
          <button class="ds-btn" data-return>人数スライダーに戻る</button></section>`;
        view.querySelector("[data-return]").onclick=()=>mount(root.parentElement,saved);
        view.querySelectorAll("[data-choice]").forEach(el=>el.onchange=()=>{
          state.picked[el.checked?"add":"delete"](el.dataset.choice);
          drawBiz();
        });
    view.querySelectorAll(".ds-stepper input").forEach((el) => el.addEventListener("change", () => { m.s[el.dataset.plan] = Math.max(0, Number(el.value) || 0); drawBiz(); }));
    DSUI.seg(document.getElementById("exRate"), { value: m.s.rate, items: [0.25, 0.5, 1].map((r) => ({ value: r, label: r * 100 + "%" })),
      onChange: (v) => { m.s.rate = v; drawBiz(); } });
    document.getElementById("exDev").onchange = (e) => { m.s.dev = e.target.checked; drawBiz(); };
    document.getElementById("exPlanned").onchange = (e) => { m.s.planned = e.target.checked; drawBiz(); };
  }

    });
  }
  return {mount,manual,point,cloud};
})();
