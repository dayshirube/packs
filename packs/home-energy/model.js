// Pure calculations for the screens and the CSV import. No DOM here, so Node can test this file.
const PARTS = { base: "基本料金", energy: "電力量料金", fuel: "燃料費等調整額", levy: "再エネ賦課金", other: "その他" };
const FIXED = ["base", "other"];   // does not follow the amount used
const pad2 = (n) => String(n).padStart(2, "0");
const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || "");

function shiftMonth(m, n) {
  const [y, mo] = m.split("-").map(Number), i = y * 12 + mo - 1 + n;
  return Math.floor(i / 12) + "-" + pad2(i % 12 + 1);
}
const daysInMonth = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo, 0).getDate(); };

function normalize(raw) {
  const d = raw && typeof raw === "object" ? JSON.parse(JSON.stringify(raw)) : {};
  const list = (v) => Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
  const map = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
  return { ...d, v: 1, bills: list(d.bills).filter((b) => isMonth(b.m) && Number.isFinite(b.yen)),
    days: map(d.days), hours: map(d.hours), appliances: list(d.appliances), notes: list(d.notes),
    plans: list(d.plans).filter((p) => Number.isFinite(p.base) && Array.isArray(p.tiers) && p.tiers.length) };
}

// One month. Two bills in a month (moving house) are added up; the parts are kept only when every bill has them.
function monthOf(data, m) {
  const own = data.bills.filter((b) => b.m === m);
  if (!own.length) return null;
  const sum = (f) => own.reduce((a, b) => a + f(b), 0), every = (f) => own.every(f);
  const yen = sum((b) => b.yen), use = every((b) => Number.isFinite(b.use)) ? sum((b) => b.use) : null;
  const days = every((b) => b.from && b.to) ? sum((b) => Math.round((Date.parse(b.to) - Date.parse(b.from)) / 864e5) + 1) : null;
  let parts = null;
  if (every((b) => b.parts && Number.isFinite(b.parts.energy))) {
    parts = Object.fromEntries(Object.keys(PARTS).map((p) => [p, sum((b) => b.parts[p] || 0)]));
    parts.other += yen - Object.values(parts).reduce((a, v) => a + v, 0);   // rounding, and lines the bill did not name
  }
  return { yen, use, days, parts, price: use > 0 ? yen / use : null };
}

// Splits a difference in yen into the amount used, the price of each part, and the fixed charges. The rows add up to the total.
function explain(cur, prev) {
  if (!cur || !prev) return null;
  const total = cur.yen - prev.yen;
  if (!(cur.use > 0) || !(prev.use > 0)) return { total, rows: [] };
  const more = cur.use - prev.use;
  if (!cur.parts || !prev.parts) return { total, rows: [{ id: "use", v: more * prev.price }, { id: "price", v: (cur.price - prev.price) * cur.use, a: prev.price, b: cur.price }] };
  const moving = Object.keys(PARTS).filter((p) => !FIXED.includes(p)), unit = (x, p) => x.parts[p] / x.use;
  return { total, rows: [{ id: "use", v: more * moving.reduce((a, p) => a + unit(prev, p), 0) },
    ...moving.map((p) => ({ id: p, v: (unit(cur, p) - unit(prev, p)) * cur.use, a: unit(prev, p), b: unit(cur, p) })),
    ...FIXED.map((p) => ({ id: p, v: cur.parts[p] - prev.parts[p], fixed: true, a: prev.parts[p], b: cur.parts[p] }))] };
}

// ---------- Plans ----------
// Rates in force for a month: the newest change that has started, or the plan's own numbers.
function ratesOf(plan, m) {
  const on = (plan.changes || []).filter((c) => c.from <= m).sort((a, z) => z.from.localeCompare(a.from))[0];
  return { base: on?.base ?? plan.base, tiers: on?.tiers ?? plan.tiers, fuel: plan.fuel?.[m] ?? null };
}
// The bill for a month under a plan, or null when that month's adjustment is not known.
function planCost(plan, m, use, levy, extra = 0) {
  const r = ratesOf(plan, m);
  if (!Number.isFinite(r.fuel) || !(use >= 0)) return null;
  let left = use, from = 0, energy = 0;
  for (const t of r.tiers) {
    const n = Math.min(left, (t.upto ?? Infinity) - from);
    if (n <= 0) break;
    energy += n * t.yen; left -= n; from = t.upto;
  }
  return Math.floor(r.base + energy + r.fuel * use + levy + extra + 1e-6);
}
// The latest 12 months with a bill whose parts are known, priced under the plan.
function comparePlan(data, plan) {
  const rows = [...new Set(data.bills.map((b) => b.m))].sort().map((m) => {
    const x = monthOf(data, m), cost = x.use > 0 && x.parts ? planCost(plan, m, x.use, x.parts.levy) : null;
    return cost == null ? null : { m, use: x.use, actual: x.yen, cost };
  }).filter(Boolean).slice(-12);
  return { rows, actual: rows.reduce((a, r) => a + r.actual, 0), cost: rows.reduce((a, r) => a + r.cost, 0) };
}
// The next bill: the month after the newest one, with the levy and fixed extras carried over from it.
function nextBill(data, use) {
  const last = data.bills.map((b) => b.m).sort().at(-1), x = last && monthOf(data, last);
  if (!x?.parts || !(x.use > 0)) return null;
  const m = shiftMonth(last, 1), levy = Math.floor(x.parts.levy / x.use * use);
  return { m, rows: data.plans.map((p) => ({ plan: p, cost: planCost(p, m, use, levy, p.current ? x.parts.other : 0) })).filter((r) => r.cost != null) };
}

function latestPrice(data, upTo) {
  const own = data.bills.filter((b) => b.use > 0);
  const b = own.filter((x) => !upTo || x.m <= upTo).sort((a, z) => z.m.localeCompare(a.m))[0] || own.sort((a, z) => a.m.localeCompare(z.m))[0];
  return b ? { m: b.m, price: b.yen / b.use, use: b.use } : null;
}

function dayStats(list) {
  const days = (list || []).map((v, i) => ({ d: i + 1, v })).filter((x) => Number.isFinite(x.v));
  if (!days.length) return null;
  const total = days.reduce((a, x) => a + x.v, 0);
  return { n: days.length, total, avg: total / days.length, max: days.reduce((a, x) => x.v > a.v ? x : a) };
}

// Always-on power: the mean of 2:00-5:00, when people are usually asleep. Returns kWh per hour.
function standby(h) {
  if (!h) return null;
  const rows = [[h.wd, 5], [h.we, 2]].filter(([r]) => Array.isArray(r) && r.length === 24);
  if (!rows.length) return null;
  const weight = rows.reduce((a, [, w]) => a + w, 0);
  return rows.reduce((a, [r, w]) => a + (r[2] + r[3] + r[4]) / 3 * w, 0) / weight;
}

const applianceUse = (a) => (a.w || 0) * (a.h || 0) * (a.d ?? 30) / 1000;

function niceScale(max) {
  if (!(max > 0)) return { top: 1, step: 1 };
  const raw = max / 3, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw);
  return { top: Math.ceil(max / step - 1e-9) * step, step };
}

// ---------- CSV ----------
function csvRows(text) {
  const first = text.slice(0, 2000), sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? "\t" : ",";
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}
function csvDate(s) {
  const m = /^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?/.exec(s) || /^(\d{4})(\d{2})(\d{2})(?=$|\D)/.exec(s);
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return null;
  return m[1] + "-" + pad2(m[2]) + "-" + pad2(m[3]);
}
// Minutes from midnight. Takes "0:30", "00:30:00", "0時30分", "0:00-0:30" (the start counts).
function csvTime(s) {
  const m = /(?:^|\s|T|日|\()(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分)?)/.exec(s);
  return m && +m[1] <= 24 ? +m[1] * 60 + +(m[2] || m[3] || 0) : null;
}
const csvNumber = (s) => { const t = (s || "").replace(/,/g, "").replace(/\s*kWh$/i, ""); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
const GOOD_HEAD = /使用量|使用電力|消費|買電|kwh/i, BAD_HEAD = /売電|発電|料金|金額|円|気温|前年|昨年|累計|co2/i;

// Reads the usage CSV of a power company: one row a day with 24/48 columns, one row per time slot, or one row a day.
// Returns { days: {YYYY-MM-DD: kWh}, hours: {YYYY-MM-DD: [24]}, partial: [dates] }. Throws when it cannot tell the columns.
function parseUsage(text) {
  const rows = csvRows(text.replace(/^\uFEFF/, ""));
  const startAt = rows.findIndex((r) => r.some((c) => csvDate(c)));
  if (startAt < 0) throw Error("日付の列が見つかりませんでした");
  const dateCol = rows[startAt].findIndex((c) => csvDate(c));
  const body = rows.slice(startAt).filter((r) => csvDate(r[dateCol] || ""));
  const head = startAt ? rows[startAt - 1] : [];
  const slotCols = head.map((c, i) => [csvTime(c), i]).filter(([t, i]) => t !== null && i !== dateCol).map(([, i]) => i);
  let wide = slotCols.length === 24 || slotCols.length === 48 ? slotCols : null;
  if (!wide) {
    const nums = body[0].map((c, i) => i).filter((i) => i !== dateCol && csvNumber(body[0][i]) !== null && !BAD_HEAD.test(head[i] || ""));
    if (nums.length === 24 || nums.length === 48) wide = nums;
    else if (nums.length === 25 || nums.length === 49) {   // a daily total sits before or after the slots
      const v = nums.map((i) => csvNumber(body[0][i])), sum = (a) => a.reduce((x, y) => x + y, 0), close = (a, b) => Math.abs(a - b) < 0.11;
      if (close(v[0], sum(v.slice(1)))) wide = nums.slice(1);
      else if (close(v.at(-1), sum(v.slice(0, -1)))) wide = nums.slice(0, -1);
    }
  }
  const slots = {}, days = {}, hours = {}, partial = [];
  if (wide) {
    const per = wide.length / 24;
    for (const r of body) {
      const d = csvDate(r[dateCol]), v = wide.map((i) => csvNumber(r[i]));
      if (v.some((x) => x === null || x < 0)) { partial.push(d); continue; }
      hours[d] = Array.from({ length: 24 }, (_, h) => v.slice(h * per, h * per + per).reduce((a, x) => a + x, 0));
      days[d] = hours[d].reduce((a, x) => a + x, 0);
    }
    return { days, hours, partial };
  }
  const one = body[0];
  const timeCol = csvTime(one[dateCol]) !== null ? dateCol : one.findIndex((c, i) => i !== dateCol && csvTime(c) !== null);
  const numeric = one.map((c, i) => i).filter((i) => i !== dateCol && i !== timeCol && body.slice(0, 5).some((r) => csvNumber(r[i]) !== null));
  const named = numeric.filter((i) => GOOD_HEAD.test(head[i] || "") && !BAD_HEAD.test(head[i] || ""));
  const valueCol = named.length ? named[0] : numeric.length === 1 && !BAD_HEAD.test(head[numeric[0]] || "") ? numeric[0] : -1;
  if (valueCol < 0) throw Error("使用量の列が分かりませんでした");
  if (timeCol < 0) {
    for (const r of body) {
      const d = csvDate(r[dateCol]), v = csvNumber(r[valueCol]);
      if (v === null || v < 0) partial.push(d); else days[d] = v;
    }
    return { days, hours, partial };
  }
  const times = body.map((r) => csvTime(r[timeCol])), kinds = [...new Set(times.filter((t) => t !== null).map((t) => t % 1440))].sort((a, b) => a - b);
  const step = kinds.length > 1 ? Math.min(...kinds.slice(1).map((t, i) => t - kinds[i])) : 60;
  const atEnd = times.includes(1440);   // "24:00" appears, so each time is the end of its slot
  body.forEach((r, i) => {
    let d = csvDate(r[dateCol]), t = times[i]; const v = csvNumber(r[valueCol]);
    if (t === null) return;
    if (atEnd) t -= step;
    if (t < 0) return;
    (slots[d] ||= new Map()).set(t, v);   // a repeated slot counts once
  });
  for (const [d, seen] of Object.entries(slots)) {
    const v = [...seen];
    if (v.length < 1440 / step || v.some(([, x]) => x === null || x < 0)) { partial.push(d); continue; }
    hours[d] = Array(24).fill(0);
    for (const [t, x] of v) hours[d][Math.floor(t / 60)] += x;
    days[d] = v.reduce((a, [, x]) => a + x, 0);
  }
  return { days, hours, partial };
}

const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;
// Puts parsed days into the saved shape: days per month, and the mean per hour for weekdays and weekends.
function mergeUsage(data, got) {
  const months = {};
  for (const [d, v] of Object.entries(got.days)) {
    const m = d.slice(0, 7);
    const row = data.days[m] ||= Array(daysInMonth(m)).fill(null);
    row[Number(d.slice(8)) - 1] = round(v);
    (months[m] ||= []).push(d);
  }
  for (const [m, list] of Object.entries(months)) {
    const withHours = list.filter((d) => got.hours[d]);
    if (!withHours.length || withHours.length < (data.hours[m]?.n || 0)) continue;   // keep the fuller month
    const mean = (pick) => {
      const own = withHours.filter((d) => pick([0, 6].includes(new Date(d + "T00:00:00").getDay())));
      return own.length ? Array.from({ length: 24 }, (_, h) => round(own.reduce((a, d) => a + got.hours[d][h], 0) / own.length, 3)) : null;
    };
    data.hours[m] = { n: withHours.length, wd: mean((w) => !w), we: mean((w) => w) };
  }
  return data;
}

if (typeof module !== "undefined") module.exports = { PARTS, shiftMonth, daysInMonth, normalize, monthOf, explain, planCost, comparePlan, nextBill, latestPrice, dayStats, standby, applianceUse, niceScale, parseUsage, mergeUsage };
