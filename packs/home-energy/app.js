// The screens: overview, daily use, plans, appliances and bills. The AI writes the same JSON through the pack's skill.
const $ = (s) => document.querySelector(s), esc = DSUI.esc;
const num = (v, n = 0) => Number(v).toLocaleString("ja-JP", { minimumFractionDigits: n, maximumFractionDigits: n });
const yen = (v) => "¥" + num(Math.round(v)).replace("-0", "0");
const diffYen = (v) => (Math.round(v) > 0 ? "+" : Math.round(v) < 0 ? "−" : "±") + "¥" + num(Math.abs(Math.round(v)));
const monthName = (m, year = true) => (year ? m.slice(0, 4) + "年" : "") + Number(m.slice(5)) + "月";
const useText = (v) => v == null ? "—" : num(v) + " kWh";
const rate = (v) => num(v, 1);
const state = { tab: "home", month: null, metric: "yen", base: null, plan: null, use: null };
let data = normalize(null), raw = null, monthPick;

// ---------- Saving ----------
async function load() { raw = await DayShirube.call("store.get"); data = normalize(raw); }
// Always starts from the newest file, so what the AI added while this screen was open survives.
async function save(change) {
  await load();
  const next = normalize(raw);
  change(next);
  await DayShirube.call("store.set", { value: next, expected: raw });
  raw = next; data = normalize(next); draw();
}
const newId = (p) => p + "-" + Array.from(crypto.getRandomValues(new Uint8Array(5)), (x) => x.toString(36).padStart(2, "0")).join("");
// Finds the record being edited, and refuses when someone changed it after the dialog opened.
function locate(list, id, before) {
  const i = list.findIndex((x) => x.id === id);
  if (i < 0 || JSON.stringify(list[i]) !== before) throw Error("開いている間に内容が変わりました。閉じて開き直してください。");
  return i;
}

// ---------- Frame ----------
function paintMode() {
  const c = getComputedStyle(document.documentElement).getPropertyValue("--surface").trim(), probe = document.createElement("canvas").getContext("2d");
  probe.fillStyle = c; const hex = /^#(..)(..)(..)/.exec(probe.fillStyle); if (!hex) return;
  const dark = (parseInt(hex[1], 16) * 3 + parseInt(hex[2], 16) * 6 + parseInt(hex[3], 16)) / 10 < 110;
  if (dark !== document.documentElement.hasAttribute("data-dark")) document.documentElement.toggleAttribute("data-dark", dark);
}
const newestMonth = () => [...data.bills.map((b) => b.m), ...Object.keys(data.days)].filter(Boolean).sort().at(-1) || DSUI.date.today().slice(0, 7);

function draw() {
  const any = data.bills.length || Object.keys(data.days).length || data.appliances.length, tab = state.tab;
  $("#bar").hidden = tab === "plans" || !any && tab !== "apps";
  $("#month").hidden = !["home", "days"].includes(tab);
  $("[data-act=csv]").hidden = tab !== "days";
  $("#add").hidden = tab === "days";
  $("#add").textContent = tab === "apps" ? "家電を足す" : "請求を足す";
  monthPick.set(state.month);
  chartTip.hide();
  ({ home: drawHome, days: drawDays, plans: drawPlans, apps: drawApps, bills: drawBills })[tab]($("#app"));
}

// ---------- Overview ----------
const emptyBills = () => DSUI.empty({ title: "まだ請求がありません", body: "検針票の写真や請求書の PDF をチャットに貼ると、AI が読み取って記録します。", button: { label: "AI に渡す", data: { act: "ask" } } })
  + '<p style="text-align:center"><button type="button" class="ds-btn ghost" data-act="add-bill">手で足す</button></p>';

function drawHome(el) {
  if (!data.bills.length) { el.innerHTML = emptyBills(); return; }
  const m = state.month, cur = monthOf(data, m), months = Array.from({ length: 12 }, (_, i) => shiftMonth(m, i - 11)), seen = months.map((x) => monthOf(data, x));
  if (state.metric === "parts" && !seen.some((x) => x?.parts)) state.metric = "yen";
  const metric = state.metric, split = metric === "parts", value = (x) => x ? x[metric] ?? null : null;
  const before = split ? [] : months.map((x) => value(monthOf(data, shiftMonth(x, -12)))), hasLast = before.some((v) => v != null);
  const shown = split ? Object.keys(PARTS).filter((p) => seen.some((x) => x?.parts && Math.abs(x.parts[p]) >= 1)) : [];
  el.innerHTML = `<div class="stack">
    <section class="ds-card">${cur ? leadHtml(cur, m) : `<div class="lead"><span class="say">${monthName(m)}の請求はまだありません。</span></div>`}</section>
    <section class="ds-card"><div class="head"><h2>1年の推移</h2><div id="metric"></div><span class="ds-spacer"></span>
      <div class="legend">${shown.map((p) => `<span><i class="dot" style="background:var(--${p})"></i>${PARTS[p]}</span>`).join("")}${hasLast ? '<span><i class="bar-key"></i>1年前</span>' : ""}</div></div>
      <div id="year"></div></section>
    <div class="pair" id="pair"></div></div>`;
  DSUI.seg($("#metric"), { value: metric, items: [{ value: "yen", label: "金額" }, ...(seen.some((x) => x?.parts) ? [{ value: "parts", label: "内訳" }] : []), { value: "use", label: "使用量" }, { value: "price", label: "単価" }], onChange: (v) => { state.metric = v; draw(); } });
  columns($("#year"), {
    labels: months.map((x) => Number(x.slice(5)) + "月"), titles: months.map((x, i) => monthName(x) + (split && seen[i] ? " " + yen(seen[i].yen) : "")), selected: 11,
    series: split ? shown.map((p) => ({ name: PARTS[p], color: `var(--${p})`, values: seen.map((x) => x?.parts ? x.parts[p] : null) })) : [{ name: { yen: "請求額", use: "使用量", price: "単価" }[metric], color: "var(--energy)", values: seen.map(value) }],
    mark: hasLast ? { name: "1年前", values: before } : null,
    fmt: metric === "use" ? useText : metric === "price" ? (v) => `${rate(v)}円/kWh` : (v) => yen(v).replace("¥-", "−¥"),
    axis: (v) => num(v, v % 1 ? 1 : 0), onSelect: (i) => { state.month = months[i]; draw(); },
  });
  if (cur) drawPair($("#pair"), cur, m);
}

function leadHtml(cur, m) {
  const prev = monthOf(data, shiftMonth(m, -1)), last = monthOf(data, shiftMonth(m, -12));
  const say = [["1年前", last], ["前の月", prev]].filter(([, x]) => x).map(([n, x]) => `${n}より <b>${diffYen(cur.yen - x.yen)}</b>`).join("　");
  const ref = last ? ["1年前", last] : ["前の月", prev], was = (v, f) => ref[1] && ref[1][v] != null ? `${ref[0]} ${f(ref[1][v])}` : "";
  const facts = [["使用量", cur.use == null ? "—" : num(cur.use), "kWh", was("use", useText)],
    ["単価", cur.price == null ? "—" : rate(cur.price), "円/kWh", was("price", (v) => rate(v) + "円") || "請求額 ÷ 使用量"],
    ["1日あたり", cur.days ? yen(cur.yen / cur.days) : "—", "", cur.days ? (cur.use != null ? num(cur.use / cur.days, 1) + " kWh" : "") : "検針の期間が未記入"]];
  return `<div class="lead"><span class="big">${yen(cur.yen)}</span><span class="say">${say}</span></div><div class="facts">${facts.map(([n, v, u, sub]) => `<div class="fact"><span>${n}</span><b>${v}${v === "—" || !u ? "" : `<small>${u}</small>`}</b><em>${sub}</em></div>`).join("")}</div>`;
}

const WHY = { use: "使った量", price: "単価", base: "基本料金", energy: "電力量料金", fuel: "燃料費等調整", levy: "再エネ賦課金", other: "その他" };
function drawPair(el, cur, m) {
  const cards = [], others = [...new Set(data.bills.map((b) => b.m))].filter((x) => x !== m).sort().reverse();
  const last = shiftMonth(m, -12), prev = shiftMonth(m, -1), first = [last, prev].find((x) => others.includes(x)) || others[0];
  const base = others.includes(state.base) ? state.base : first;
  if (base) {
    const before = monthOf(data, base), e = explain(cur, before), rows = e.rows.filter((x) => Math.abs(x.v) >= 1 || x.id === "use"), name = monthName(base, base.slice(0, 4) !== m.slice(0, 4));
    const main = rows.length ? rows.reduce((a, x) => Math.sign(x.v) === Math.sign(e.total) && Math.abs(x.v) > Math.abs(a?.v || 0) ? x : a, null) : null, peak = Math.max(1, ...rows.map((x) => Math.abs(x.v)));
    const said = Math.abs(e.total) < 1 ? `${name}と同じ金額です。` : `${name}より${yen(Math.abs(e.total))}${e.total > 0 ? "高く" : "安く"}なりました。${main ? `いちばん効いたのは「${WHY[main.id]}」です。` : ""}`;
    const sub = (x) => x.id === "use" ? `${useText(before.use)} → ${useText(cur.use)}` : x.fixed ? `${yen(x.a)} → ${yen(x.b)}` : `${rate(x.a)} → ${rate(x.b)} 円/kWh`;
    cards.push(`<section class="ds-card"><div class="head"><h2>差の理由</h2><span class="ds-spacer"></span><div id="base"></div></div><p class="said">${said}</p>
      <div class="why">${rows.map((x) => `<div class="why-row"><span>${WHY[x.id]}</span><span class="swing"><i class="${x.v >= 0 ? "up" : "down"}" style="width:${Math.abs(x.v) / peak * 50}%"></i></span><b>${diffYen(x.v)}</b><small>${sub(x)}</small></div>`).join("")}</div>
      ${rows.length ? "" : '<p class="note">使用量を入れると、理由を分けて表示します。</p>'}</section>`);
  }
  if (cur.parts) cards.push(`<section class="ds-card"><div class="head"><h2>請求の内訳</h2></div><table class="parts"><tbody>${Object.entries(PARTS).filter(([p]) => Math.abs(cur.parts[p]) >= 1).map(([p, n]) => `<tr><td><i class="dot" style="background:var(--${p})"></i> ${n}</td><td>${yen(cur.parts[p]).replace("¥-", "−¥")}</td></tr>`).join("")}<tr><td>請求額</td><td>${yen(cur.yen)}</td></tr></tbody></table></section>`);
  const notes = data.notes.filter((n) => n.m === m && n.text);
  if (notes.length) cards.push(`<section class="ds-card"><div class="head"><h2>AI のメモ</h2></div><ul class="memo">${notes.map((n) => `<li>${esc(n.text)}</li>`).join("")}</ul></section>`);
  el.innerHTML = cards.join("");
  if (base) DSUI.pick($("#base"), { value: base, label: "比べる月", right: true, items: others.map((x) => ({ value: x, name: monthName(x), note: x === last ? "1年前" : x === prev ? "前の月" : "" })), onChange: (v) => { state.base = v; draw(); } });
}

// ---------- Plans ----------
function drawPlans(el) {
  const other = data.plans.filter((p) => !p.current);
  if (!data.bills.length) { el.innerHTML = emptyBills(); return; }
  if (!other.length) {
    el.innerHTML = DSUI.empty({ title: "ほかのプランだといくらか試せます", body: "比べたいプランの名前を AI に伝えると、公式の料金を調べて登録します。記録した請求の使用量で計算し直します。", button: { label: "AI に調べてもらう", data: { act: "ask-plan" } } });
    return;
  }
  const plan = other.find((p) => p.id === state.plan) || other[0], got = comparePlan(data, plan), diff = got.actual - got.cost;
  const latest = data.bills.map((b) => b.m).sort().slice(-3).map((m) => monthOf(data, m)?.use).filter((v) => v > 0);
  state.use ??= latest.length ? Math.round(latest.reduce((a, v) => a + v, 0) / latest.length) : 200;
  const missing = Math.min(12, new Set(data.bills.map((b) => b.m)).size) - got.rows.length, changes = (plan.changes || []).map((c) => monthName(c.from)).join("・");
  el.innerHTML = `<div class="stack"><div class="ds-bar" style="margin:0"><div id="plan"></div><span class="ds-spacer"></span><button type="button" class="ds-btn" data-act="ask-plan">プランを足す</button></div>
    ${got.rows.length ? `<section class="ds-card"><div class="lead"><span class="big">${yen(Math.abs(diff))}</span><span class="say">${monthName(got.rows[0].m)}〜${monthName(got.rows.at(-1).m)}の${got.rows.length}か月で、<b>${esc(plan.name)}のほうが${diff >= 0 ? "安い" : "高い"}</b>計算です</span></div>
      <div class="facts"><div class="fact"><span><i class="dot" style="background:var(--energy)"></i>実際の請求</span><b>${yen(got.actual)}</b><em>1か月の平均 ${yen(got.actual / got.rows.length)}</em></div><div class="fact"><span><i class="bar-key"></i>${esc(plan.name)}</span><b>${yen(got.cost)}</b><em>1か月の平均 ${yen(got.cost / got.rows.length)}</em></div></div></section>
    <section class="ds-card"><div class="head"><h2>月ごとの比較</h2><span class="ds-spacer"></span><div class="legend"><span><i class="dot" style="background:var(--energy)"></i>実際の請求</span><span><i class="bar-key"></i>${esc(plan.name)}</span></div></div><div id="cmp"></div></section>` : `<section class="ds-card"><p class="said" style="margin:0">このプランと比べられる月がありません。内訳つきの請求と、同じ月の燃料費等調整単価が要ります。</p></section>`}
    <div class="pair"><section class="ds-card" id="next"></section>
    <section class="ds-card"><div class="head"><h2>計算の条件</h2></div><ul class="terms">${[plan.note && esc(plan.note), "使用量と再エネ賦課金は、実際の請求と同じものを使います。", changes && `${changes}分から、改定後の料金で計算しています。`, missing > 0 && `単価か内訳が無い${missing}か月分は除いています。`, plan.checked && `${esc(plan.checked)} に公式の料金を確認。`].filter(Boolean).map((x) => `<li>${x}</li>`).join("")}</ul>
      ${/^https:\/\//.test(plan.src || "") ? '<button type="button" class="ds-btn sm" data-act="source">料金のページを開く</button>' : ""}</section></div></div>`;
  DSUI.pick($("#plan"), { cap: "比べるプラン", value: plan.id, items: other.map((p) => ({ value: p.id, name: p.name })), onChange: (v) => { state.plan = v; draw(); } });
  if (got.rows.length) columns($("#cmp"), { labels: got.rows.map((x) => Number(x.m.slice(5)) + "月"), titles: got.rows.map((x) => `${monthName(x.m)} ${useText(x.use)}`), series: [{ name: "実際の請求", color: "var(--energy)", values: got.rows.map((x) => x.actual) }], mark: { name: plan.name, values: got.rows.map((x) => x.cost) }, fmt: yen, axis: (v) => num(v) });
  drawNext();
}
function drawNext() {
  const el = $("#next"), first = nextBill(data, state.use);
  if (!first?.rows.length) { el.innerHTML = '<div class="head"><h2>次の請求の見込み</h2></div><p class="said" style="margin:0">次の月の燃料費等調整単価が出たら、AI に伝えると見込みを計算します。</p>'; return; }
  el.innerHTML = `<div class="head"><h2>${monthName(first.m, false)}分の見込み</h2><span class="ds-spacer"></span>${DSUI.stepper({ value: state.use, min: 0, max: 3000, step: 10, unit: "kWh", label: "使用量", data: { use: "1" } })}</div><table class="parts even"><tbody></tbody></table><p class="note">最初の使用量は直近3か月の平均です。今の契約の「その他」は、前の月と同じ額で計算しています。</p>`;
  const paint = () => { el.querySelector("tbody").innerHTML = nextBill(data, state.use).rows.map((x) => `<tr><td>${esc(x.plan.name)}${x.plan.current ? ' <span class="ds-tag">今の契約</span>' : ""}</td><td>${yen(x.cost)}</td></tr>`).join(""); };
  paint();
  el.onchange = el.oninput = (e) => { const v = Number(e.target.value); if (e.target.matches("input") && v >= 0) { state.use = v; paint(); } };
}

// ---------- Daily use (electricity) ----------
function drawDays(el) {
  const m = state.month, days = data.days[m], s = dayStats(days), h = data.hours[m];
  if (!s) {
    const other = Object.keys(data.days).filter((x) => dayStats(data.days[x])).sort().at(-1);
    el.innerHTML = DSUI.empty({ title: other ? `${monthName(m)}の使用量はまだありません` : "日ごとの電気の使用量を見られます", body: "電力会社の会員ページから使用量の CSV を保存できる場合は、そのまま読み込めます。30分ごと・1時間ごと・1日ごとの形に対応しています。", button: { label: "CSV を読む", data: { act: "csv" } } })
      + (other ? `<p style="text-align:center"><button type="button" class="ds-btn ghost" data-act="to-month" data-m="${esc(other)}">${monthName(other)}を見る</button></p>` : "");
    return;
  }
  const base = standby(h), price = latestPrice(data, m), n = daysInMonth(m), dow = (d) => DSUI.date.weekday(`${m}-${String(d).padStart(2, "0")}`);
  const baseMonth = base == null ? null : base * 24 * n;
  const cards = [["合計", num(s.total, 1), "kWh", s.n < n ? `${s.n}日分の記録` : `${n}日分`], ["1日の平均", num(s.avg, 1), "kWh", price ? `約${yen(s.avg * price.price)}` : ""],
    ["いちばん多い日", num(s.max.v, 1), "kWh", `${Number(m.slice(5))}/${s.max.d}（${dow(s.max.d)}）`]];
  if (base != null) cards.push(["つねに使う分の目安", num(baseMonth, 0), "kWh/月", price ? `約${yen(baseMonth * price.price)}` : ""]);
  el.innerHTML = `<div class="stack"><section class="ds-card"><div class="facts" style="margin-top:0">${cards.map(([a, b, u, c]) => `<div class="fact"><span>${a}</span><b>${b}<small>${u}</small></b><em>${c}</em></div>`).join("")}</div>
      ${base != null || price ? `<p class="note">${[base != null ? "「つねに使う分」は、夜中2〜5時の平均が1日続くとした目安です。" : "", price ? `金額は${monthName(price.m)}の請求の単価（${rate(price.price)}円/kWh）で計算しています。` : ""].join("")}</p>` : ""}</section>
    <section class="ds-card"><div class="head"><h2>日ごとの使用量</h2></div><div id="daily"></div></section>
    ${h ? `<section class="ds-card"><div class="head"><h2>時間帯ごとの平均</h2><span class="ds-spacer"></span><div class="legend">${h.wd ? '<span><i class="dot" style="background:var(--energy)"></i>平日</span>' : ""}${h.we ? '<span><i class="dot" style="background:var(--ink-2)"></i>土日</span>' : ""}</div></div><div id="hourly"></div></section>` : ""}</div>`;
  const list = Array.from({ length: n }, (_, i) => days[i] ?? null);
  columns($("#daily"), { labels: list.map((_, i) => String(i + 1)), titles: list.map((_, i) => `${Number(m.slice(5))}/${i + 1}（${dow(i + 1)}）`), series: [{ name: "電気", color: "var(--energy)", values: list }], fmt: (v) => num(v, 1) + " kWh", axis: (v) => num(v, v % 1 ? 1 : 0) });
  if (h) hourLines($("#hourly"), { label: "時間帯ごとの平均の使用量", series: [h.wd && { name: "平日", color: "var(--energy)", values: h.wd }, h.we && { name: "土日", color: "var(--ink-2)", values: h.we }].filter(Boolean), fmt: (v) => num(v, 2) + " kWh", axis: (v) => num(v, v % 1 ? 1 : 0) });
}

// ---------- Appliances ----------
function drawApps(el) {
  if (!data.appliances.length) {
    el.innerHTML = DSUI.empty({ title: "家電ごとの電気代の目安を出します", body: "消費電力と使う時間から計算します。型番を AI に伝えると、消費電力を調べて登録します。", button: { label: "家電を足す", data: { act: "add-app" } } });
    return;
  }
  const price = latestPrice(data), rows = data.appliances.map((a) => ({ a, use: applianceUse(a) })).sort((x, y) => y.use - x.use);
  const sum = rows.reduce((a, r) => a + r.use, 0), peak = Math.max(...rows.map((r) => r.use), .001);
  el.innerHTML = `<div class="stack"><section class="ds-card"><div class="lead"><span class="big">${price ? yen(sum * price.price) : num(sum, 1) + " kWh"}</span><span class="say">登録した家電の1か月の目安${price ? `（${num(sum, 0)} kWh）` : ""}</span></div>
    <p class="note">${price ? `${monthName(price.m)}の請求は ${num(price.use, 0)} kWh。${sum > price.use * 1.02 ? "家電の合計が請求を超えています。使う時間か消費電力を見直してください。" : `登録した家電でその ${num(sum / price.use * 100)}% を説明できます。`}単価は ${rate(price.price)}円/kWh で計算しています。` : "電気の請求を1件入れると、金額でも出ます。"}</p></section>
    <section class="ds-card">${rows.map(({ a, use }) => `<button type="button" class="app" data-app="${esc(a.id)}"><span>${esc(a.name)}<small>${num(a.w)} W・1日${num(a.h, a.h % 1 ? 1 : 0)}時間${(a.d ?? 30) !== 30 ? `・月${num(a.d)}日` : ""}</small></span><span class="track"><i style="width:${use / peak * 100}%"></i></span><b>${price ? yen(use * price.price) : num(use, 1) + " kWh"}${price ? `<small>${num(use, 1)} kWh</small>` : ""}</b></button>`).join("")}</section></div>`;
}
async function editApp(id) {
  const old = data.appliances.find((a) => a.id === id), before = JSON.stringify(old);
  await DSUI.dialog({ title: old ? "家電を直す" : "家電を足す", ok: old ? "保存" : "足す", values: old ? { ...old, d: old.d ?? 30 } : { d: 30 }, fields: [
    { name: "name", label: "名前", required: true, maxlength: 40, placeholder: "冷蔵庫" },
    { row: [{ name: "w", label: "消費電力（W）", type: "number", min: 0, step: "any", required: true }, { name: "h", label: "1日に使う時間", type: "number", min: 0, max: 24, step: "any", required: true }, { name: "d", label: "月に使う日数", type: "number", min: 0, max: 31, step: "any" }] },
    { name: "note", label: "メモ", maxlength: 200, hint: "冷蔵庫やエアコンは運転中に電力が変わります。年間消費電力量 ÷ 8.76 を W に、24時間・30日で入れると実際に近くなります。" }],
    onSave: (v) => save((d) => {
      const rec = { ...old, id: old?.id || newId("app"), name: v.name.trim(), w: v.w, h: v.h, d: v.d ?? 30, note: v.note || "" };
      if (old) d.appliances[locate(d.appliances, id, before)] = rec; else d.appliances.push(rec);
    }),
    ...(old ? { more: { label: "削除", danger: true, confirm: `「${old.name}」を削除しますか？` }, onMore: () => save((d) => d.appliances.splice(locate(d.appliances, id, before), 1)) } : {}) });
}

// ---------- Bills ----------
function drawBills(el) {
  const list = [...data.bills].sort((a, b) => b.m.localeCompare(a.m)), day = (s) => s ? DSUI.date.md(s) : "";
  if (!list.length) { el.innerHTML = emptyBills(); return; }
  el.innerHTML = `<section class="ds-card"><div class="scroll"><table class="ds-table"><thead><tr><th>月</th><th class="wide">検針の期間</th><th class="ds-num">使用量</th><th class="ds-num">請求額</th><th class="ds-num wide">単価</th><th class="ds-num wide">燃料費等調整</th></tr></thead><tbody>${list.map((b) =>
    `<tr data-id="${esc(b.id)}" tabindex="0"><td>${monthName(b.m)}</td><td class="wide">${b.from && b.to ? `${day(b.from)}〜${day(b.to)}` : "—"}</td><td class="ds-num">${useText(b.use)}</td><td class="ds-num"><b>${yen(b.yen)}</b></td><td class="ds-num wide">${b.use > 0 ? rate(b.yen / b.use) + "円" : "—"}</td><td class="ds-num wide">${Number.isFinite(b.parts?.fuel) ? yen(b.parts.fuel).replace("¥-", "−¥") : "—"}</td></tr>`).join("")}</tbody></table></div></section>`;
}
async function editBill(id) {
  const old = data.bills.find((b) => b.id === id), before = JSON.stringify(old);
  const part = (n, hint) => ({ name: "p_" + n, label: PARTS[n], type: "number", step: "any", hint });
  await DSUI.dialog({ title: old ? "請求を直す" : "請求を足す", ok: old ? "保存" : "足す",
    values: old ? { ...old, ...Object.fromEntries(Object.entries(old.parts || {}).map(([n, v]) => ["p_" + n, v])) } : { m: DSUI.date.today().slice(0, 7) },
    fields: [
      { row: [{ name: "m", label: "何月分", type: "month", required: true }, { name: "yen", label: "請求額（円）", type: "number", min: 0, step: 1, required: true }, { name: "use", label: "使用量（kWh）", type: "number", min: 0, step: "any" }] },
      { row: [{ name: "from", label: "検針の始まり", type: "date" }, { name: "to", label: "検針の終わり", type: "date" }] },
      { group: "内訳（円）", open: !!old?.parts, fields: [{ row: [part("base"), part("energy")] }, { row: [part("fuel"), part("levy")] }, part("other", "容量拠出金などの、ほかの行の合計。引かれた額はマイナスで入れます。")] },
      { name: "memo", label: "メモ", maxlength: 200 }],
    onSave: (v) => {
      if (!isMonth(v.m)) throw Error("月は 2026-12 の形で入れてください。");
      if (v.from && v.to && v.from > v.to) throw Error("検針の終わりが、始まりより前になっています。");
      const parts = Object.fromEntries(Object.keys(PARTS).filter((n) => Number.isFinite(v["p_" + n])).map((n) => [n, v["p_" + n]]));
      const rec = { ...old, id: old?.id || "bill-" + v.m, m: v.m, yen: v.yen, use: v.use ?? null, from: v.from || "", to: v.to || "", memo: v.memo || "" };
      if (Object.keys(parts).length) rec.parts = parts; else delete rec.parts;
      return save((d) => {
        if (d.bills.some((b) => b.id !== old?.id && b.m === rec.m)) throw Error(`${monthName(rec.m)}の請求はもう記録されています。「請求」の一覧から直してください。`);
        if (old) d.bills[locate(d.bills, id, before)] = rec;
        else { if (d.bills.some((b) => b.id === rec.id)) rec.id = newId("bill"); d.bills.push(rec); state.month = rec.m; }   // the id can be taken by a bill moved to another month
        state.use = null;
      });
    },
    ...(old ? { more: { label: "削除", danger: true, confirm: `${monthName(old.m)}の請求を削除しますか？` }, onMore: () => save((d) => d.bills.splice(locate(d.bills, id, before), 1)) } : {}) });
}

// ---------- CSV ----------
async function readCsv(files) {
  const got = { days: {}, hours: {}, partial: [] };
  try {
    for (const file of files) {
      if (file.size > 20e6) throw Error("ファイルが大きすぎます（20MB まで）");
      const bytes = await file.arrayBuffer(); let text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("shift_jis").decode(bytes); }
      const one = parseUsage(text);
      Object.assign(got.days, one.days); Object.assign(got.hours, one.hours); got.partial.push(...one.partial);
    }
  } catch (e) {
    if (await DSUI.confirm(`この CSV は読み取れませんでした。\n${e.message}`, { ok: "AI に頼む" })) await DSUI.chat("「電気代」に入れたい使用量の CSV があります。このあと貼るファイルの列を確かめて、日ごとと時間帯ごとの使用量に直して取り込んでください。", { title: "使用量の CSV を取り込む" });
    return;
  }
  const dates = Object.keys(got.days).sort();
  if (!dates.length) return DSUI.toast("1日分そろった記録がありませんでした", { kind: "warn" });
  const sum = dates.reduce((a, d) => a + got.days[d], 0), again = dates.filter((d) => Number.isFinite(data.days[d.slice(0, 7)]?.[Number(d.slice(8)) - 1])).length;
  const lines = [`${DSUI.date.format(dates[0], { year: "numeric", month: "numeric", day: "numeric" })}〜${DSUI.date.format(dates.at(-1), { year: "numeric", month: "numeric", day: "numeric" })}の${dates.length}日分、合計 ${num(sum, 1)} kWh を取り込みます。`];
  if (again) lines.push(`記録済みの${again}日分は置き換えます。`);
  if (got.partial.length) lines.push(`時間が欠けている${got.partial.length}日分は入れません。`);
  if (!await DSUI.confirm(lines.join("\n"), { ok: "取り込む" })) return;
  try {
    state.tab = "days"; state.month = dates.at(-1).slice(0, 7); tabs.set("days");
    await save((d) => mergeUsage(d, got));
    DSUI.toast("使用量を取り込みました");
  } catch (e) { DSUI.toast(e.message, { kind: "err" }); }
}

// ---------- Start ----------
let tabs;
const acts = {
  csv: () => $("#file").click(), "add-bill": () => editBill(), "add-app": () => editApp(),
  "to-month": (b) => { state.month = b.dataset.m; draw(); }, retry: () => start(),
  "ask-plan": () => DSUI.chat("「電気代」で、ほかの電気料金プランと比べたいです。比べたいプラン：（会社とプラン名）。契約アンペア：（分かれば）。公式の料金と月ごとの燃料費等調整単価を確かめて、比較に足してください。", { title: "電気のプランを比べる" }),
  source: () => { const p = data.plans.filter((x) => !x.current), x = p.find((y) => y.id === state.plan) || p[0]; DayShirube.call("ui.openReference", { target: x.src }).catch((e) => DSUI.toast(e.message, { kind: "warn" })); },
  ask: () => DSUI.chat("「電気代」に請求を記録したいです。このあと貼る検針票や会員ページの画面から、月・金額・使用量・検針の期間・内訳を読み取って、確認のあとに記録してください。", { title: "電気代を記録" }),
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"); if (b) return acts[b.dataset.act]?.(b);
  const app = e.target.closest("[data-app]"); if (app) return editApp(app.dataset.app);
  const row = e.target.closest("tr[data-id]"); if (row) editBill(row.dataset.id);
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches?.("tr[data-id]")) editBill(e.target.dataset.id); });
$("#add").onclick = () => state.tab === "apps" ? editApp() : editBill();
$("#file").onchange = async (e) => { const files = [...e.target.files]; e.target.value = ""; if (files.length) await readCsv(files); };
// Coming back from the chat: show what the AI wrote, unless a dialog is open.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !state.month || document.querySelector(".ds-modal")) return;
  const was = JSON.stringify(raw);
  try { await load(); if (JSON.stringify(raw) !== was) draw(); } catch {}
});
new MutationObserver(paintMode).observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });

async function start() {
  $("#app").innerHTML = DSUI.loading("stats");
  await DSUI.theme(); paintMode();
  tabs = DSUI.tabs($("#tabs"), { value: state.tab, items: [{ value: "home", label: "まとめ" }, { value: "days", label: "使い方" }, { value: "plans", label: "プラン比較" }, { value: "apps", label: "家電" }, { value: "bills", label: "請求" }], onChange: (v) => { state.tab = v; if (state.month) draw(); } });
  monthPick ||= DSUI.month($("#month"), { onChange: (v) => { state.month = v; draw(); } });
  try { await load(); state.month = newestMonth(); draw(); }
  catch (e) { state.month = null; $("#app").innerHTML = DSUI.empty({ title: "読み込めませんでした", body: e.message, button: { label: "再試行", data: { act: "retry" } } }); }
}
start();
