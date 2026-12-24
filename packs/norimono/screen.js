(() => {
  const M = Norimono, Show = NorimonoShow, { esc, date: D } = DSUI;
  const app = document.getElementById("app"), tabsEl = document.getElementById("tabs");
  const ICONS = {
    shinkansen: "M3 15V7h8c5 0 9 4 10 8zM3 11h14M6 19h12",
    train: "M6 4h12v12H6zM6 10h12M9 13h.01M15 13h.01M8 16l-2 4M16 16l2 4",
    air: "M3 13l18-8-6 15-3-6zM12 14l9-9",
    bus: "M4 5h16v11H4zM4 11h16M7 19v-3M17 19v-3",
    ferry: "M4 14h16l-3 5H7zM7 14V9h10v5M12 9V5",
    car: "M3 15v-4l3-5h12l3 5v4zM3 11h18M7 18v-3M17 18v-3",
    bicycle: "M2 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M6 16l4-8h5l-4 8H6M18 16l-4-11h-3",
    taxi: "M3 17V11L6 6H18L21 11V17ZM9 6V4H15V6M4 11H20M7 14H8M16 14H17",
    walk: "M13 4h.01M10 21l2-6-2-3 1-5 4 3 3 1M14 21l-1-5",
    wait: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2",
  };
  const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[M.kindOf(k)] || ICONS.train}"/></svg>`;
  const kindItems = ["shinkansen", "train", "air", "bus", "ferry", "car", "taxi", "bicycle", "walk"].map((value) => ({ value, label: M.KINDS[value] }));
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
  const day = (v) => (isDate(v) ? D.mdw(v) : "日付は未定");
  const newId = (p) => p + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  let revision = 0, raw = null, data = M.normalize(null), tab = "search", current = null, order = "pick", tabs = null, picked = null, drawn = null, issued = null, stamped = null, entering = false, course = null;

  let purpose = "帰省", liveId = null, profileSearch = null;
  const ask = async text => {
    const result = await DSUI.chat(text,{beside:true,draft:true});
    if (result?.error) throw Error(result.error);
    if (result !== false) watch();
  };
  // ---- storage ----
  async function load() {
    const version=++revision;
    const result=await DayShirube.call("store.get");
    if(version!==revision) return false;
    raw = result;
    data = M.normalize(raw);
    return true;
  }
  // Apply a change to the latest saved data, so additions made by the AI meanwhile are kept.
  async function change(edit) {
    for (let i = 0; ; i++) {
      const before = await DayShirube.call("store.get");
      if(before!=null && (typeof before!=="object" || Array.isArray(before) || Number(before.v)>2 ||
        ["trips","routes","searches"].some(k=>before[k]!=null && (!Array.isArray(before[k])||before[k].some(x=>!x||typeof x!=="object")))))
        throw Error("保存形式が異なるため、元の記録を残しました");
      const next = M.normalize(structuredClone(before));
      edit(next);
      try {
        await DayShirube.call("store.set", { value: next, expected: before });
        ++revision;
        raw = next; data = next;
        return;
      } catch (e) { if (i >= 2) throw e; }
    }
  }
  // Save one edited item only if nobody changed it since the dialog was opened.
  const replaceItem = (key, opened, value) => change((d) => {
    const i = d[key].findIndex((x) => x.id === opened.id);
    if (i < 0 || !same(d[key][i], opened)) throw Error("ほかで先に更新されました。閉じて開き直してください");
    if (value) d[key][i] = { ...opened, ...value }; else d[key].splice(i, 1);
  });

  // ---- search ----
  const currentSearch = () => data.searches.find((s) => s.id === current) || data.searches[0] || null;

  // The time-distance diagram used by railway operators: time runs to the right, the journey runs down.
  function diagram(s, options, ax) {
    const width = ax.to - ax.from, shown = options.filter((o) => M.total(o));
    const x = (o, t) => ((ax.timed ? M.span(o).start - ax.from : 0) + t) / width * 100;
    const starts = shown.map((o) => x(o, 0)), ends = shown.map((o) => x(o, M.total(o)));
    // Labels are about 50px wide.
    const gap = 5000 / Math.max(240, app.clientWidth - 96), top = M.lanes(starts, gap), bottom = M.lanes(ends, gap);
    const lines = shown.map((o) => {
      const seg = M.profile(o), n = (v) => v.toFixed(2);
      const path = seg.map((p, i) => `${i ? "" : `M${n(x(o, p.t0))} ${n(p.y0 * 100)}`}L${n(x(o, p.t1))} ${n(p.y1 * 100)}`).join("");
      return `<g class="nm-line" data-line="${esc(o.id)}"><path class="nm-hit" d="${path}"/>${seg.map((p) =>
        `<path class="k-${p.kind}" d="M${n(x(o, p.t0))} ${n(p.y0 * 100)}L${n(x(o, p.t1))} ${n(p.y1 * 100)}"/>`).join("")}</g>`;
    }).join("");
    const label = (o, i, at, lane, text) => `<span class="nm-at k-${M.kindOf(o.kind)}" data-line="${esc(o.id)}" style="left:${at[i].toFixed(2)}%;--lane:${lane[i]}">${esc(text)}</span>`;
    const ticks = M.ticks(ax);
    const hours = ticks.map((t) => `<span style="left:${(t - ax.from) / width * 100}%">${ax.timed ? Math.floor(t / 60) % 24 : t / 60}</span>`).join("");
    const at = ax.timed ? M.clock(s.event?.start) : null;
    const goal = at !== null && at >= ax.from ? `<div class="nm-goal" style="left:${(at - ax.from) / width * 100}%"><b>${esc(M.showClock(s.event.start))}開始</b></div>` : "";
    const rules = ticks.map((t) => `<i style="left:${(t - ax.from) / width * 100}%"></i>`).join("");
    return `<section class="nm-dia" style="--top:${Math.max(0, ...top) + 1};--bottom:${Math.max(0, ...bottom) + 1}">
      <div class="nm-from"><h2>${esc(s.from)}</h2><p><b>${esc(day(s.date))}</b>${s.event ? `<span class="nm-event">${esc([M.showClock(s.event.start), s.event.title].filter(Boolean).join(" "))}に間に合わせる</span>` : ""}${s.conditions ? `<span>${esc(s.conditions)}</span>` : ""}</p></div>
      <div class="nm-plot" aria-hidden="true">
        <div class="nm-hours">${hours}<em>${ax.timed ? "時" : "時間"}</em></div>
        <div class="nm-ends">${ax.timed ? shown.map((o, i) => label(o, i, starts, top, M.showClock(o.depart))).join("") : ""}</div>
        <div class="nm-field">${rules}${goal}<svg viewBox="0 0 100 100" preserveAspectRatio="none">${lines}</svg></div>
        <div class="nm-ends is-arrive">${shown.map((o, i) => label(o, i, ends, bottom, ax.timed ? M.showClock(o.arrive) : M.duration(M.total(o)))).join("")}</div>
      </div>
      <div class="nm-to"><p>線が急なほど速く、横ばいは待ち時間。高さは道のりのめやすです${shown.length && !Show.calm() ? '<button type="button" class="nm-replay" data-act="replay">もう一度走らせる</button>' : ""}</p><h2>${esc(s.to)}</h2></div>
    </section>`;
  }
  const refButton = (url, label) => (M.safeUrl(url) ? `<button type="button" class="ds-btn sm" data-ref="${esc(M.safeUrl(url))}">${esc(label)}</button>` : "");

  function optionRow(o, s, marks, rank) {
    const timed = M.clock(o.depart) !== null && M.clock(o.arrive) !== null;
    const exact = M.num(o.priceYen) !== null, from = !exact && M.num(o.priceFromYen) !== null;
    const fare = Journey.fare(o);
    const price = fare.amount===null ? "総額未確認" : DSUI.yen(fare.amount)+(exact?"":"〜");
    const floor = from ? "日別最安 "+DSUI.yen(o.priceFromYen)+(fare.extra?" ＋ 交通費 "+DSUI.yen(fare.extra):"")+"。便によって異なります" : "";
    const priceNote = [floor, o.priceNote].filter(Boolean).join("。");
    const spare = M.spare(o, s.event), leave = M.leaveAt({ ...o, from: s.from }, data.home);
    const chosen = data.trips.some((t) => t.searchId === s.id && t.optionId === o.id), open = picked === o.id;
    const badge = [marks.pick === o.id && "おすすめ", marks.fast.includes(o.id) && "最短", marks.cheap.includes(o.id) && "最安"]
      .filter(Boolean).map((b) => `<span class="nm-mark ${b === "おすすめ" ? "is-pick" : ""}">${b}</span>`).join("");
    const legs = M.list(o.legs).map((l) => {
      const time = [M.showClock(l.depart), M.showClock(l.arrive)].filter(Boolean).join("–") || M.duration(l.minutes);
      const place = [l.from, l.to].filter(Boolean).join(" → ");
      return `<li class="k-${M.kindOf(l.kind)}"><span class="nm-din">${esc(time)}</span><b>${esc(l.name || M.KINDS[M.kindOf(l.kind)])}</b>${place ? `<small>${esc(place)}</small>` : ""}${l.note ? `<small>${esc(l.note)}</small>` : ""}</li>`;
    }).join("");
    const sources = M.list(o.sources).map((x) => refButton(x.url, x.name || "確認元")).join("");
    return `<article class="nm-opt k-${M.kindOf(o.kind)} ${open ? "is-open" : ""}" data-option="${esc(o.id)}">
      <button type="button" class="nm-row" data-act="pick" aria-expanded="${open}">
        <span class="nm-kind">${icon(o.kind)}</span>
        <span class="nm-name"><b>${esc(o.name)}</b><span>${badge}</span></span>
        <span class="nm-clock nm-din">${timed ? `${esc(M.showClock(o.depart))}<i></i>${esc(M.showClock(o.arrive))}` : "時刻は未確認"}</span>
        <span class="nm-dur"><b>${esc(M.duration(M.total(o)) || "未確認")}</b><small class="${spare !== null && spare < 0 ? "is-late" : ""}">${spare !== null ? (spare < 0 ? `${M.duration(-spare)}遅れ` : `${M.duration(spare)}前に着く`) : M.num(o.transfers) !== null ? (o.transfers ? `乗換${o.transfers}回` : "乗換なし") : ""}</small></span>
        <span class="nm-price ${exact || from ? "nm-din" : "is-none"}">${esc(price)}</span>
      </button>
      ${NoriCompare.line(rank,order)}
      <div class="nm-more" ${open ? "" : "inert"}><div>
        ${M.list(o.legs).length > 1 ? `<ol class="nm-legs">${legs}</ol>` : ""}
        <dl>${leave ? `<dt>家を出る</dt><dd>${esc(M.showClock(leave))}</dd>` : ""}${o.good ? `<dt>良い点</dt><dd>${esc(o.good)}</dd>` : ""}${o.caution ? `<dt>注意</dt><dd>${esc(o.caution)}</dd>` : ""}${priceNote ? `<dt>料金</dt><dd>${esc(priceNote)}</dd>` : ""}</dl>
        ${o.comfortNote?`<p class="nm-note">${esc(o.comfortNote)}</p>`:""}
        <details class="nj-sim"></details>
        <footer>${sources ? `<span class="nm-src">確認元 ${sources}</span>` : ""}<span class="ds-spacer"></span>${refButton(o.bookingUrl, "予約ページ")}<button type="button" class="ds-btn ${chosen ? "" : "primary"}" data-act="choose" ${chosen ? "disabled" : ""}>${chosen ? "旅程に入っています" : "この便にする"}</button></footer>
      </div></div>
    </article>`;
  }
  // Runs for the diagram, in minutes from the left edge.
  const runsOf = (options, ax) => options.filter((o) => M.total(o)).map((o) => {
    const points = M.profile(o);
    return { id: o.id, kind: M.kindOf(o.kind), start: ax.timed ? M.span(o).start - ax.from : 0, total: M.total(o), at: (t) => M.position(points, t) };
  });
  function race() {
    if (!course) return;
    const { runs, ax } = course;
    const clock = (t) => { const n = Math.floor(ax.from + t); return ax.timed ? `${Math.floor(n / 60) % 24}:${String(n % 60).padStart(2, "0")}` : M.duration(n); };
    Show.race(app.querySelector(".nm-dia"), runs, { width: ax.to - ax.from, clock, icon });
  }
  const ride = (id) => {
    const r = course?.runs.find((x) => x.id === id);
    if (r) Show.ride(app.querySelector(".nm-dia"), r, { width: course.ax.to - course.ax.from, icon });
  };
  // Show which option is open without redrawing, so the row can unfold smoothly.
  function mark(id) {
    picked = id;
    app.querySelectorAll("[data-option]").forEach((el) => {
      const on = el.dataset.option === id;
      el.classList.toggle("is-open", on);
      el.querySelector(".nm-row").setAttribute("aria-expanded", on);
      el.querySelector(".nm-more").inert = !on;
    });
    app.querySelectorAll("[data-compare]").forEach(el=>el.setAttribute("aria-expanded", el.dataset.compare === id));
    app.querySelector(".nm-dia")?.classList.toggle("has-on", !!id);
    app.querySelectorAll("[data-line]").forEach((el) => el.classList.toggle("is-on", el.dataset.line === id));
  }

  function drawSearch() {
    const s = currentSearch();
    if (!s) {
      app.innerHTML = `<section class="nm-dia is-empty"><h2>どこへ行きますか</h2><p>出発地と行き先を入れると、AI が電車や飛行機を調べて、ここに並べます。</p><button type="button" class="ds-btn primary" data-act="ask">区間を調べる</button> <button type="button" class="ds-btn nm-ghost" data-act="events">予定から調べる</button></section>`;
      return;
    }
    current = s.id;
    if (profileSearch !== current) {
      profileSearch = current;
      purpose = Object.hasOwn(Journey.presets,s.purpose) ? s.purpose : s.event ? "出張" : "帰省";
      picked = null;
    }
    const options = M.list(s.options), ax = M.axis(options, M.clock(s.event?.start));
    app.innerHTML = `
      <div class="ds-bar"><div id="which" ${data.searches.length < 2 ? "hidden" : ""}></div><span class="ds-spacer"></span>
        <button type="button" class="ds-btn" data-act="events">予定から調べる</button>
        <button type="button" class="ds-btn" data-act="again">調べ直す</button>
        <button type="button" class="ds-btn primary" data-act="ask">区間を調べる</button></div>
      <header class="nj-route"><h2>${esc(s.from)} → ${esc(s.to)}</h2><span>${esc(day(s.date))}</span></header>
      <div class="ds-bar nm-tools"><div id="purpose"></div><div id="order"></div><span class="ds-spacer"></span><button class="ds-btn sm" id="nj-weights">重みを調整</button></div>
      <section id="nj-overview"></section>
      <section id="nj-insight"></section>
      ${diagram(s, options, ax)}
      <div class="nm-options" id="rows"></div>
      <div class="nm-end"><p>${esc(s.checkedAt ? `${s.checkedAt} に確認` : "確認した日時の記録がありません")}。時刻・運賃・空席は、予約の前に公式ページで確かめてください。</p><button type="button" class="ds-btn ghost sm danger" data-act="drop">この結果を消す</button></div>`;
    const redraw=()=>{ picked=null; drawSearch(); };
    const ranking=NoriCompare.render({s,d:data,mode:order,profile:purpose,change,redraw,ask,
      orderBy:v=>{order=v;redraw();},setProfile:v=>{purpose=v;redraw();}});
    const marks={pick:ranking.winner?.o.id,fast:M.best(options,M.total),cheap:options.every(o=>Journey.fare(o).amount!==null) ? M.cheapest(options.map(o=>({...o,priceFromYen:Journey.fare(o).amount}))) : []};
    if (!options.some(o=>o.id===picked)) picked=ranking.rows[0]?.o.id??null;
    const rows=document.getElementById("rows");
    rows.innerHTML=ranking.rows.map(r=>optionRow(r.o,s,marks,r)).join("") || DSUI.empty({title:"候補がありません",body:"条件を変えて調べ直してください"});
    rows.querySelectorAll(".nj-sim").forEach((el,i)=>NoriCompare.simulation(s,ranking.rows[i].o,data,el,ask));
    app.querySelectorAll("[data-compare]").forEach((button,i)=>{
      button.onclick=()=>{
        const item=rows.children[i];
        rows.classList.add("nj-jump");
        mark(button.dataset.compare);
        item.querySelector(".nm-row").focus({preventScroll:true});
        item.scrollIntoView({block:"start",behavior:"instant"});
        rows.classList.remove("nj-jump");
      };
    });
    mark(picked);
    course = { runs: runsOf(options, ax), ax };
    if (drawn !== s.id) {
      drawn = s.id;
      race();
      app.querySelectorAll(".nm-opt").forEach((el, i) => el.querySelectorAll(".nm-clock:has(i), .nm-price.nm-din").forEach((x) => Show.flap(x, 250 + i * 260)));
    }
    DSUI.pick(document.getElementById("which"), {
      label: "調べた区間", value: s.id,
      items: data.searches.map((x) => ({ value: x.id, name: `${x.from} → ${x.to}`, note: day(x.date) })),
      onChange: (v) => { current = v; picked = null; drawSearch(); },
    });

  }

  async function askSearch(init = {}) {
    const v = await DSUI.dialog({
      title: "区間を調べる", ok: "AI に頼む",
      values: { from: String(data.home?.name || ""), date: D.today(), base: "depart", prefer: "balance", modes:"おまかせ", purpose, ...init },
      fields: [
        { row: [{ name: "from", label: "出発地", required: true, maxlength: 60 }, { name: "to", label: "行き先", required: true, maxlength: 60 }] },
        { row: [{ name: "date", label: "日付", type: "date", required: true }, { name: "time", label: "時刻", type: "time" },
          { name: "base", label: "時刻の基準", type: "select", options: [{ value: "depart", label: "以降に出発" }, { value: "arrive", label: "までに到着" }] }] },
        { name: "purpose", label: "目的", type: "select", options: Object.keys(Journey.presets).map(value=>({value,label:value})) },
        { name: "prefer", label: "大事にすること", type: "select", options: [{ value: "balance", label: "時間と料金のバランス" }, { value: "fast", label: "早く着く" }, { value: "cheap", label: "安い" }, { value: "easy", label: "乗換が少ない" }] },
        { name: "modes", label: "移動手段", type:"select", options:["おまかせ",...NoriCompare.modes].map(value=>({value,label:value})) },
        { name: "back", label: "帰りの日付（往復のみ）", type: "date" },
        { name: "note", label: "ほかの条件", maxlength: 300, hint: "例: 飛行機も比べたい、荷物が多い" },
      ],
      validate:v=>v.back && v.back<v.date ? "帰りの日付は出発日以降にしてください" : "",
    });
    if (!v) return;
    const prefer = { balance: "時間と料金のバランス", fast: "早く着くこと", cheap: "安さ", easy: "乗換の少なさ" }[v.prefer];
    const time = v.time ? ` ${v.time}${v.base === "arrive" ? "までに到着" : "以降に出発"}` : "";
    await DSUI.chat(`のりもののパックで、${v.from}${v.from === data.home?.name && data.home.area ? `（${data.home.area}）` : ""}から${v.to}への行き方を調べて比べてください。\n日時: ${v.date}${time}\n用途: ${v.purpose}${init.returnOf?`。旅程ID ${init.returnOf} の帰りとして往復を関連付けて`:""}。${v.modes==="おまかせ"?"複数の移動手段で":v.modes+"を含めて"}、代替便・乗換の余裕・総額・経路距離・作業できる時間も根拠付きで比較。${v.back?`帰りは${v.back}。往復を別の検索にして同じpairIdで結んでください。`:""}\n大事にすること: ${prefer}${v.note ? `\nほかの条件: ${v.note}` : ""}`, { beside: true });
    watch();
  }

  async function choose(id) {
    const s = currentSearch(), o = M.list(s?.options).find((x) => x.id === id);
    if (!o) return;
    const trip = {
      id: newId("trip"), searchId: s.id, optionId: o.id, date: s.date || "", kind: M.kindOf(o.kind), name: o.name, from: s.from, to: s.to,
      depart: o.depart || "", arrive: o.arrive || "", priceYen: M.num(o.priceYen), status: "planned", ref: "", seat: "", note: "", url: M.safeUrl(o.bookingUrl),
      pairId: s.pairId || "", purpose, caution:o.caution||"", advice:o.advice||null, backups:M.list(o.backups), line:o.line||[], workMinutes:M.num(o.workMinutes),
      legs: M.list(o.legs), leave: o.leave || "", ...(s.event ? { event: s.event } : {}),
    };
    await change(d=>{
      if(!same(d.searches.find(x=>x.id===s.id),s)) throw Error("候補が更新されました。開き直してください");
      if(d.trips.some(t=>t.searchId===s.id&&t.optionId===o.id)) throw Error("旅程に登録済みです");
      d.trips.push(trip);
    });
    issued = trip.id; tab = "trips";
    draw();
    DSUI.toast("旅程に入れました。予約はまだです", { undo: async () => { await replaceItem("trips",trip,null); tab = "search"; draw(); } });
  }

  // ---- trips ----
  const tripOrder = (a, b) => ((a.date || "9999") + (a.depart || "").padStart(5, "0")).localeCompare((b.date || "9999") + (b.depart || "").padStart(5, "0"));

  function tripCard(t) {
    const left = isDate(t.date) ? Math.round((D.parse(t.date) - D.parse(D.today())) / 864e5) : null;
    const when = left === 0 ? "今日" : left === 1 ? "明日" : left > 1 ? `あと${left}日` : "";
    const facts = [ ["予定", t.event ? [M.showClock(t.event.start), t.event.title].filter(Boolean).join(" ") : ""], ["座席", t.seat], ["予約番号", t.ref], ["料金", M.num(t.priceYen) !== null ? DSUI.yen(t.priceYen) : ""]].filter(([, v]) => v);
    const end = (clock, place) => `<div>${M.showClock(clock) ? `<b class="nm-din">${esc(M.showClock(clock))}</b>` : ""}<span>${esc(place)}</span></div>`;
    return `<article class="nm-ticket k-${M.kindOf(t.kind)} ${issued === t.id ? "is-issued" : stamped === t.id ? "is-stamped" : ""}" data-trip="${esc(t.id)}"><div class="nm-paper">
      <div class="nm-stub"><b>${esc(isDate(t.date) ? D.md(t.date) : "未定")}</b><span>${esc(isDate(t.date) ? D.weekday(t.date, "long") : "")}</span><em>${esc(when)}</em></div>
      <div class="nm-face">
        <header>${icon(t.kind)}<h3>${esc(t.name)}</h3>${t.status === "booked" ? '<span class="nm-stamp">予約済</span>' : M.unbooked(t) ? '<span class="nm-mark">未予約</span>' : ""}</header>
        <div class="nm-trip">${end(t.depart, t.from)}<i aria-hidden="true"></i>${end(t.arrive, t.to)}</div>
        ${facts.length ? `<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
        ${t.note ? `<p class="nm-note">${esc(t.note)}</p>` : ""}
        ${t.actual?"":Companion.preparation(t,data)+NoriCabin.seats(t)+NoriCabin.cabin(t)+NoriWatch.panel(t)}
        ${NoriTrips.actions(t,data)}<footer>${refButton(t.url, "予約ページ")}${DSUI.iconButton("edit", "直す", { data: { act: "edit-trip" } })}</footer>
      </div></div></article>`;
  }
  function drawTrips() {
    const today = D.today(), all = data.trips.slice().sort(tripOrder);
    const next = all.filter(t=>!t.actual&&(!isDate(t.date)||t.date>=today)), past=all.filter(t=>!next.includes(t)).reverse();
    app.innerHTML = `<div class="ds-bar"><span class="ds-muted">これから ${next.length}件</span><span class="ds-spacer"></span><button class="ds-btn" data-act="inbox">予約メールから</button><button type="button" class="ds-btn primary" data-act="add-trip">便を足す</button></div>
      <div class="nm-trips">${next.map(tripCard).join("") || DSUI.empty({ title: "これから乗る便はありません", body: "「調べる」で候補を選ぶか、予約した便を足してください" })}</div>
      ${past.length ? `<details class="nm-past"><summary>過去・記録済みの便 ${past.length}件</summary><div class="nm-trips">${past.map(tripCard).join("")}</div></details>` : ""}`;
  }
  async function editTrip(t) {
    const clockRule = { pattern: "([0-9]|[0-3][0-9]|4[0-7]):[0-5][0-9]", maxlength: 5 };
    const read = (v) => ({ name: v.name.trim(), kind: v.kind, status: v.status, date: v.date || "", from: v.from.trim(), to: v.to.trim(), depart: v.depart || "", arrive: v.arrive || "",
      priceYen: v.priceYen === "" || v.priceYen == null ? null : Number(v.priceYen), leave: v.leave || "", ref: v.ref || "", seat: v.seat || "", note: v.note || "", url: urlOf(v.url) });
    const done = await DSUI.dialog({
      title: t ? "便を直す" : "便を足す", ok: t ? "保存" : "足す",
      values: t ? { ...t, priceYen: t.priceYen ?? "" } : { kind: "shinkansen", status: "booked", date: D.today() },
      fields: [
        { name: "name", label: "便名", required: true, maxlength: 80, hint: "例: のぞみ1号、ABC 123便" },
        { row: [{ name: "kind", label: "乗り物", type: "select", options: kindItems }, { name: "status", label: "予約", type: "select", options: [{ value: "planned", label: "未予約" }, { value: "booked", label: "予約済み" }] }, { name: "date", label: "日付", type: "date" }] },
        { row: [{ name: "from", label: "出発地", required: true, maxlength: 60 }, { name: "depart", label: "出発", ...clockRule, hint: "例: 9:30" }] },
        { row: [{ name: "to", label: "到着地", required: true, maxlength: 60 }, { name: "arrive", label: "到着", ...clockRule }] },
        { row: [{ name: "ref", label: "予約番号", maxlength: 60 }, { name: "seat", label: "座席", maxlength: 60 }, { name: "leave", label: "家を出る", ...clockRule, hint: "空なら自動" }, { name: "priceYen", label: "料金（円）", type: "number", min: 0 }] },
        { name: "url", label: "予約ページの URL", maxlength: 500 },
        { name: "note", label: "メモ", type: "textarea", rows: 2, maxlength: 500 },
      ],
      onSave: async (v) => { const value = read(v); if (t) { if (value.depart !== (t.depart || "") || value.arrive !== (t.arrive || "") || value.from!==t.from || value.to!==t.to || value.kind!==t.kind || value.date!==(t.date||"")) Object.assign(value,{advice:null,observed:{},original:null,caution:"",legs:[],line:[],backups:[],workMinutes:null,delay:0}); await replaceItem("trips", t, value); if (t.status !== "booked" && value.status === "booked") stamped = t.id; } else await change((d) => d.trips.push({ id: newId("trip"), ...value })); return true; },
      ...(t ? { more: { label: "削除", danger: true, confirm: "この便を削除しますか？" }, onMore: async () => { await NoriWatch.cancel(t); await replaceItem("trips", t, null); return true; } } : {}),
    });
    if (done) draw();
  }
  function urlOf(v) {
    if (!v) return "";
    const u = M.safeUrl(v);
    if (!u) throw Error("URL は https:// から始まるものを入れてください");
    return u;
  }

  // ---- routes ----
  function drawRoutes() {
    app.innerHTML = `<div class="ds-bar"><button type="button" class="ds-btn" data-act="home">${data.home?.name ? `最寄り駅 ${esc(data.home.name)}${M.num(data.home.walk) !== null ? `（家から${data.home.walk}分）` : ""}` : "最寄り駅を決める"}</button><span class="ds-spacer"></span><button type="button" class="ds-btn primary" data-act="add-route">路線を足す</button></div>
      ${NoriHistory.preferences(data)}<div class="nm-routes">${data.routes.map((r) => `<article class="nm-sign k-${M.kindOf(r.kind)}" data-route="${esc(r.id)}">
        <header>${icon(r.kind)}<h3>${esc(r.name)}</h3></header>
        <div class="nm-band"><i aria-hidden="true"></i></div>
        <div class="nm-sides"><b>${esc(r.from)}</b><b>${esc(r.to)}</b></div>
        ${r.note ? `<p class="nm-note">${esc(r.note)}</p>` : ""}
        <footer>${refButton(r.statusUrl, "運行情報")}${refButton(r.bookingUrl, "予約ページ")}<span class="ds-spacer"></span>${DSUI.iconButton("edit", "直す", { data: { act: "edit-route" } })}<button type="button" class="ds-btn sm" data-act="ask-route">調べる</button></footer>
      </article>`).join("") || DSUI.empty({ title: "よく使う路線はまだありません", body: "通勤や帰省の区間を足すと、運行情報をすぐ開けます" })}</div>`;
  }
  async function editRoute(r) {
    const read = (v) => ({ name: v.name.trim(), kind: v.kind, from: v.from.trim(), to: v.to.trim(), statusUrl: urlOf(v.statusUrl), bookingUrl: urlOf(v.bookingUrl), note: v.note || "" });
    const done = await DSUI.dialog({
      title: r ? "路線を直す" : "路線を足す", ok: r ? "保存" : "足す", values: r ? { ...r } : { kind: "train" },
      fields: [
        { row: [{ name: "name", label: "名前", required: true, maxlength: 60, hint: "例: 通勤" }, { name: "kind", label: "乗り物", type: "select", options: kindItems }] },
        { row: [{ name: "from", label: "出発地", required: true, maxlength: 60 }, { name: "to", label: "行き先", required: true, maxlength: 60 }] },
        { name: "statusUrl", label: "運行情報の URL", maxlength: 500, hint: "分からなければ空のまま。チャットで AI に頼めます" },
        { name: "bookingUrl", label: "予約ページの URL", maxlength: 500 },
        { name: "note", label: "メモ", maxlength: 300 },
      ],
      onSave: async (v) => { const value = read(v); if (r) await replaceItem("routes", r, value); else await change((d) => d.routes.push({ id: newId("route"), ...value })); return true; },
      ...(r ? { more: { label: "削除", danger: true, confirm: "この路線を削除しますか？" }, onMore: async () => { await replaceItem("routes", r, null); return true; } } : {}),
    });
    if (done) draw();
  }

  async function editHome() {
    const was = data.home || {};
    const done = await DSUI.dialog({
      title: "最寄り駅", ok: "保存", values: { ...was, walk: was.walk ?? "" },
      fields: [
        { row: [{ name: "name", label: "駅名", required: true, maxlength: 60, hint: "例: みなと駅" }, { name: "walk", label: "家から（分）", type: "number", min: 0, max: 180, hint: "家を出る時刻に使います" }] },
        { name: "area", label: "都道府県と市区", maxlength: 60, hint: "同じ名前の駅と区別します" },
      ],
      onSave: async (v) => {
        await change((d) => { d.home = { ...d.home, name: v.name.trim(), area: (v.area || "").trim(), walk: v.walk === "" || v.walk == null ? null : Number(v.walk) }; });
        return true;
      },
    });
    if (done) draw();
  }
  // The screen cannot read the calendar, so the AI picks the events and works back from them.
  const askEvents = async () => {
    await DSUI.chat("のりもののパックで、これから7日の予定から、出かけるものを選んでください。それぞれに間に合う行き方と、家を出る時刻を調べて並べてください。場所が分からない予定は、まとめて聞いてください。", { beside: true });
    watch();
  };

  // ---- events ----
  const tripOf=el=>data.trips.find(t=>t.id===el.closest("[data-trip]").dataset.trip);
  const openTab=v=>{tab=v; draw();};
  const showLive=id=>{
    NoriTrips.live(app,data,id,showLive,false,currentSearch());
    liveId=app.querySelector(".nj-live")?.dataset.trip;
  };
  const acts = {
    search:()=>openTab("search"),
    trips:()=>openTab("trips"),
    live:el=>{liveId=tripOf(el).id;openTab("live");},
    paired:el=>{const t=tripOf(el);current=data.searches.find(s=>s.id!==t.searchId&&s.pairId===t.pairId)?.id;openTab("search");},
    return:el=>{const t=tripOf(el);return askSearch({from:t.to,to:t.from,date:t.date,returnOf:t.id});},
    plan:el=>ask(NoriTrips.plan(tripOf(el),data.home)),
    reroute:el=>{
      const t=tripOf(el);
      return ask(`のりものの旅程ID ${t.id}（${t.date} ${t.name}）について公式の運行状況を確認して。区間別の遅れがあれば考慮し、今からの乗換と代替経路、時間割への影響を提案して。現在地が必要なら聞いて。旅程・予約は変更しないで。`);
    },
    record:async el=>{if(await NoriRecords.record(tripOf(el),async(k,t,v)=>{if(v.actual&&t.alerts){await NoriWatch.cancel(t);v.alerts=null;}await replaceItem(k,t,v);}))openTab("records");},
    enrich:()=>ask("のりものの乗車記録のうち距離や地図が未登録のものを確認して。旅程から駅の座標と区間距離を出典付きで補う案を出して。実際に乗ったかどうかは変えないで。"),
    inbox:()=>ask("のりものに追加したい予約メールを選べるよう、直近の交通機関の予約確認メールから日付・区間・便名だけを候補にして。予約番号は伏せ、私が選ぶまで保存しないで。"),
    pick: (el) => { const id = el.closest("[data-option]").dataset.option; const on = picked !== id; mark(on ? id : null); if (on) ride(id); },
    replay: () => race(),
    events: askEvents,
    home: editHome,
    ask: () => askSearch(),
    again: () => { const s = currentSearch(); return askSearch({ from: s.from, to: s.to, date: isDate(s.date) ? s.date : D.today(), note: s.conditions || "" }); },
    choose: (el) => choose(el.closest("[data-option]").dataset.option),
    drop: async () => {
      const s = currentSearch();
      if (!await DSUI.confirm(`${s.from} → ${s.to} の調べた結果を消しますか？ 旅程は残ります。`, { ok: "消す", danger: true })) return;
      await replaceItem("searches", s, null);
      current = null; draw();
    },
    "add-trip": () => editTrip(null),
    "edit-trip": (el) => editTrip(data.trips.find((t) => t.id === el.closest("[data-trip]").dataset.trip)),
    "add-route": () => editRoute(null),
    "edit-route": (el) => editRoute(routeOf(el)),
    "ask-route": (el) => { const r = routeOf(el); return askSearch({ from: r.from, to: r.to }); },
    reload: () => start(),
  };
  const routeOf = (el) => data.routes.find((r) => r.id === el.closest("[data-route]").dataset.route);
  app.addEventListener("click", async (e) => {
    const line = e.target.closest(".nm-dia [data-line]");
    if (line) { mark(line.dataset.line); ride(line.dataset.line); return; }
    if (e.target.closest(".nm-dia") && !e.target.closest("button")) Show.finish();
    const el = e.target.closest("[data-ref], [data-act]");
    if (!el || el.disabled) return;
    try {
      if (el.dataset.ref) await DayShirube.call("ui.openReference", { target: el.dataset.ref });
      else await acts[el.dataset.act]?.(el);
    } catch (err) { DSUI.toast(err.message, { kind: "err" }); }
  });

  Companion.mount({app,get:()=>data,replace:replaceItem,draw,change,ask});
  let syncing=false;
  async function syncNotices(){
    if(syncing||document.hidden)return;
    syncing=true;
    try {
      for(const t of data.trips.filter(t=>t.alerts&&!t.actual)){
        await NoriWatch.sync(t,data.home,async patch=>{
          await replaceItem("trips",t,patch);
          if(tab==="trips"&&!app.contains(document.activeElement))body();
        });
      }
    } catch { DSUI.toast("通知の予約状況を確認できません。再度お試しください",{kind:"err"}); }
    finally{syncing=false;}
  }
  function draw() {
    queueMicrotask(syncNotices);
    tabs = DSUI.tabs(tabsEl, {
      value: tab, items: [{ value: "search", label: "調べる" }, { value: "trips", label: "旅程", count: data.trips.filter(t=>!t.actual&&(!isDate(t.date)||t.date>=D.today())).length }, { value:"live",label:"移動中" }, { value: "routes", label: "マイ路線" }, { value:"records",label:"移動記録" }],
      onChange: (v) => { tab = v; entering = true; body(); },
    });
    body();
  }
  const body = () => { ({ search: drawSearch, trips: drawTrips, routes: drawRoutes, live:()=>showLive(liveId),records:()=>NoriRecords.draw(app,data) })[tab](); app.classList.toggle("is-entering", entering); issued = stamped = null; entering = false; };

  async function start() {
    app.innerHTML = DSUI.loading("area");
    try { await load(); draw(); }
    catch (e) { console.error("のりものの読み込みに失敗",e); app.innerHTML = DSUI.empty({ title: "読み込めませんでした", body: "保存したデータを読めません。続くときは、チャットで「のりもののデータを直して」と頼んでください", button: { label: "再試行", data: { act: "reload" } } }); }
  }
  // Pick up what the AI wrote. A newly added search is opened at once.
  async function refresh() {
    if (document.hidden || document.querySelector(".ds-modal, .ds-pick.open")) return;
    const before = raw, known = new Set(data.searches.map((s) => s.id));
    try { if(!await load()) return; } catch { return; /* keep the current view */ }
    if (same(before, raw)) return;
    const added = data.searches.find((s) => !known.has(s.id));
    if (added) { current = added.id; tab = "search"; }
    draw();
  }
  // After a request to the AI, look for its result for a while without waiting for a click.
  let watching = 0;
  function watch() {
    clearInterval(watching);
    const until = Date.now() + 15 * 60e3;
    watching = setInterval(() => { if (Date.now() > until) clearInterval(watching); else refresh(); }, 4000);
  }
  addEventListener("focus", refresh);
  setInterval(syncNotices,60000);
  setInterval(()=>{
    if(document.hidden||tab!=="trips")return;
    for(const el of app.querySelectorAll(".nt-prep > strong")){
      const t=tripOf(el);
      if(t)el.textContent=Companion.departure(t,data);
    }
  },15000);
  setInterval(()=>{if(tab==="live"&&!document.hidden&&!document.querySelector(".ds-modal,.ds-pick.open")&&!app.contains(document.activeElement)){
    const board=app.querySelector(".nj-board");
    if(board){
      const shell=document.createElement("div");
      NoriTrips.live(shell,data,liveId,showLive,true);
      const next=shell.querySelector(".nj-board");
      if(next)board.replaceWith(next);
      const info=app.querySelector(".nt-weather");
      if(info&&!info.querySelector("details[open]"))info.innerHTML=NoriWatch.panel(tripOf(info));
    }
  }},15000);
  DSUI.theme().then(start, start);
})();
