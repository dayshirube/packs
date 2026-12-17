// 「分析」は記帳済みの収入と支出だけを読み、当月途中の比較は前月も同じ日までにそろえる。
function monthLabel(key) {
  const [year, number] = key.split("-").map(Number);
  return year + "年" + number + "月";
}

function monthOffset(key, offset) {
  const [year, number] = key.split("-").map(Number);
  const date = new Date(year, number - 1 + offset, 1);
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}

function daysInMonth(key) {
  const [year, number] = key.split("-").map(Number);
  return new Date(year, number, 0).getDate();
}

function periodLabel(key, day) {
  return Number(key.slice(5)) + "月1日〜" + day + "日";
}

function summarizeMonth(entries, key, day) {
  const end = key + "-" + String(day).padStart(2, "0");
  const result = { key, day, count: 0, income: 0, expense: 0, categories: new Map() };
  for (const item of entries) {
    if (!item.d.startsWith(key + "-") || item.d > end) continue;
    result.count++;
    if (item.k === "in") result.income += item.amt;
    else {
      result.expense += item.amt;
      const category = item.cat || "未分類";
      if (!result.categories.has(category)) result.categories.set(category, { total: 0, items: [] });
      const group = result.categories.get(category);
      group.total += item.amt;
      group.items.push(item);
    }
  }
  result.net = result.income - result.expense;
  return result;
}

function signedYen(value) {
  return value > 0 ? "+" + yen(value) : yen(value);
}

function drawMonthlyChart(series) {
  const chart = $("#monthlyChart");
  if (!series.some(m => m.count)) {
    chart.innerHTML = '<p class="trend-empty">この6か月に記録された収入・支出はありません。</p>';
    chart.onclick = null;
    $("#chartDetail").textContent = "";
    return;
  }
  const peak = Math.max(1, ...series.map(m => Math.max(m.income, m.expense)));
  const tick = Math.max(1, 10 ** Math.floor(Math.log10(peak)) / 2);
  const scale = Math.ceil(peak / (2 * tick)) * 2 * tick;
  const axisAmount = n => n >= 10000 ? (n / 10000) + "万" : n.toLocaleString("ja-JP");
  const axis = [scale, scale / 2, 0].map(value => '<span>' + axisAmount(value) + '</span>').join("");
  const groups = series.map((m, index) => {
    const label = monthLabel(m.key);
    const amounts = m.count ? "収入 " + yen(m.income) + "、支出 " + yen(m.expense) : (m.day ? "記録なし" : "集計期間前");
    const bar = (kind, value) => '<i class="trend-bar ' + kind + '" style="height:' + (100 * value / scale) + '%"></i>';
    const partial = m.day > 0 && m.day < daysInMonth(m.key);
    return '<button type="button" class="trend-month" data-index="' + index + '" aria-pressed="false" aria-label="' + label + '、' + amounts + '">' +
      '<span class="trend-bars">' + (m.count ? bar("income", m.income) + bar("expense", m.expense) : '<span class="missing-mark">—</span>') + '</span>' +
      '<strong>' + Number(m.key.slice(5)) + '月</strong><small>' + (partial ? m.day + '日まで' : '') + '</small></button>';
  }).join("");
  chart.innerHTML = '<div class="trend-axis" aria-hidden="true">' + axis + '</div><div class="trend-groups">' + groups + '</div>';
  function inspect(index) {
    for (const button of chart.querySelectorAll("button")) button.setAttribute("aria-pressed", String(Number(button.dataset.index) === index));
    const m = series[index];
    const label = monthLabel(m.key);
    $("#chartDetail").textContent = label + (m.count ? "　収入 " + yen(m.income) + "　支出 " + yen(m.expense) : (m.day ? "　記録なし" : "　集計期間前"));
  }
  inspect(series.length - 1);
  chart.onclick = event => {
    const button = event.target.closest("button[data-index]");
    if (button) inspect(Number(button.dataset.index));
  };
}

function drawCategories(current, previous, comparable) {
  const names = new Set([...current.categories.keys(), ...(comparable ? previous.categories.keys() : [])]);
  const rows = Array.from(names, name => {
    const amount = current.categories.get(name)?.total ?? 0;
    return { name, amount, change: amount - (previous.categories.get(name)?.total ?? 0) };
  }).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "ja"));
  const finding = $("#categoryFinding");
  const chart = $("#categoryChart");
  if (!rows.length) {
    finding.textContent = current.day ? "この期間に記録された支出はありません。" : "この月の集計はこれからです。";
    chart.replaceChildren();
    chart.onclick = null;
    return;
  }
  const largest = rows.reduce((a, b) => Math.abs(b.change) > Math.abs(a.change) ? b : a);
  if (comparable && largest.change) {
    finding.textContent = "前月との金額差が最も大きいのは" + largest.name + "で、" + Math.abs(largest.change).toLocaleString("ja-JP") + "円" + (largest.change > 0 ? "増えました。" : "減りました。");
  } else if (comparable) {
    finding.textContent = "各カテゴリの記帳額は前月と同じです。";
  } else {
    finding.textContent = "比較期間の記録がそろうと、前月差が表示されます。";
  }
  chart.innerHTML = '<table class="category-table"><thead><tr><th scope="col">カテゴリ・構成比</th><th scope="col">支出額</th><th scope="col">前月差</th></tr></thead><tbody>' + rows.map(r => {
    const share = current.expense ? r.amount / current.expense * 100 : 0;
    const percent = current.expense ? share.toLocaleString("ja-JP", { maximumFractionDigits: 1 }) + "%" : "—";
    return '<tr><th scope="row"><button type="button" class="category-open" aria-haspopup="dialog" aria-controls="categoryDetail" aria-label="' + esc(r.name) + 'の詳細" data-category="' + esc(r.name) + '">' + esc(r.name) + '</button> <small>' + percent + '</small>' +
      '<span class="category-track" aria-hidden="true"><i style="width:' + share + '%"></i></span></th>' +
      '<td>' + yen(r.amount) + '</td><td>' + (comparable ? signedYen(r.change) : "—") + '</td></tr>';
  }).join("") + '</tbody></table>';
  chart.onclick = event => {
    const button = event.target.closest("tbody tr")?.querySelector(".category-open");
    if (!button) return;
    button.focus();
    openCategoryDetail(button.dataset.category, current, previous);
  };
}

function drawRecurringPayments(series) {
  const full = series.filter(m => m.day === daysInMonth(m.key));
  const history = new Map();
  const schedules = new Map((db.recurring || []).map(r => [r.id, r.name]));
  for (const month of full) {
    for (const [category, group] of month.categories) {
      for (const item of group.items) {
        const memo = (item.memo || "").normalize("NFKC").trim().replace(/\s+/g, " ");
        const name = schedules.get(item.repeatId) || memo;
        if (!name) continue;
        const key = JSON.stringify(item.repeatId ? ["schedule", item.repeatId] : [category, memo]);
        if (!history.has(key)) history.set(key, {name, category, months:new Map()});
        const byMonth = history.get(key).months;
        if (!byMonth.has(month.key)) byMonth.set(month.key, []);
        byMonth.get(month.key).push(item.amt);
      }
    }
  }
  const patterns = [];
  for (const source of history.values()) {
    const amounts = [];
    for (let i = full.length - 1; i >= 0; i--) {
      const values = source.months.get(full[i].key);
      if (values?.length !== 1) break;
      amounts.push(values[0]);
    }
    if (amounts.length < 3) continue;
    const min = Math.min(...amounts), max = Math.max(...amounts);
    const start = monthLabel(full[full.length - amounts.length].key);
    const end = monthLabel(full[full.length - 1].key);
    patterns.push({ ...source, min, max, count:amounts.length, label:start + "〜" + end });
  }
  patterns.sort((a,b) => b.count - a.count || b.max - a.max || a.name.localeCompare(b.name,"ja"));
  $("#observedRecurring").hidden = !patterns.length;
  $("#observedRows").innerHTML = patterns.map(p => {
    const amount = p.min === p.max ? "毎月 " + yen(p.min) : yen(p.min) + "〜" + yen(p.max);
    return '<li><span><strong>' + esc(p.name) + '</strong><small>' + esc(p.category) + ' · ' + p.label + '（' +
      p.count + '回）</small></span><b>' + amount + '</b></li>';
  }).join("");
}

function renderAnalysis() {
  const key = month.value;
  const today = DSUI.today(), thisMonth = today.slice(0, 7);
  const entries = db.items.filter(item => (item.k === "in" || item.k === "out") && inScope(item));
  const series = Array.from({ length: 6 }, (_, i) => {
    const m = monthOffset(key, i - 5);
    const day = m < thisMonth ? daysInMonth(m) : m === thisMonth ? Number(today.slice(8)) : 0;
    return summarizeMonth(entries, m, day);
  });
  const current = series[5];
  const prior = series[4];
  const partial = current.day > 0 && current.day < daysInMonth(key);
  const previous = partial ? summarizeMonth(entries, prior.key, Math.min(current.day, prior.day)) : prior;
  const comparable = current.count > 0 && previous.count > 0;
  $("#analysisTitle").textContent = monthLabel(key) + "の収支";
  $("#analysisPeriod").textContent = current.day
    ? "集計 " + periodLabel(key, current.day) + "　比較 " + periodLabel(previous.key, previous.day)
    : "集計開始前";
  let comparisonNote = "集計開始前";
  if (current.day) comparisonNote = current.count ? "比較期間の記録なし" : "記録なし";
  $("#analysisTotals").innerHTML = [["収入", "income"], ["支出", "expense"], ["収支差額", "net"]].map(([label, field]) => {
    const value = current.count ? yen(current[field]) : "—";
    const change = comparable ? "前月差 " + signedYen(current[field] - previous[field]) : comparisonNote;
    return `<div class="ds-card analysis-total ${field}"><h2>${label}</h2><b>${value}</b><small>${change}</small></div>`;
  }).join("");
  function showTrend() {
    const stacked = trendMode.value === "category";
    $("#flowTrend").hidden = stacked;
    $("#categoryTrend").hidden = !stacked;
    if (!stacked) return drawMonthlyChart(series);
    const names = new Set(series.flatMap(m => [...m.categories.keys()]));
    const groups = [...names].sort((a, b) => a.localeCompare(b, "ja")).map(name => ({ name }));
    const months = series.map(m => ({
      short: Number(m.key.slice(5)) + "月", label: monthLabel(m.key),
      note: m.day > 0 && m.day < daysInMonth(m.key) ? m.day + "日まで" : "",
      available: m.count > 0,
      values: new Map([...m.categories].map(([name, group]) => [name, group.total]))
    }));
    renderCategoryStack($("#categoryTrend"), { months, groups, onGroup: (i, g) => {
      const chosen = series[i];
      const priorKey = monthOffset(chosen.key, -1);
      const day = chosen.day < daysInMonth(chosen.key) ? Math.min(chosen.day, daysInMonth(priorKey)) : daysInMonth(priorKey);
      openCategoryDetail(g.name, chosen, summarizeMonth(entries, priorKey, day));
    }});
  }
  showTrend();
  drawCategories(current, previous, comparable);
  drawRecurringPayments(series);
}
