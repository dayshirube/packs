// 月ごとの分類額は呼び出し側で集計する。未記録の月は available=false で区別する。
function renderCategoryStack(root, { months, groups, selected = months.length - 1, onSelect, onGroup }) {
  const colors = ["#246c76", "#d58b43", "#658447", "#7474ad", "#ab637e", "#5083a2", "#997548", "#7b8085"];
  const element = (tag, cls, value) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value !== undefined) el.textContent = value;
    return el;
  };
  const yenText = n => n.toLocaleString("ja-JP") + "円";
  const sums = months.map(m => groups.reduce((sum, g) => sum + (m.values.get(g.name) || 0), 0));
  root.replaceChildren();
  if (!months.some(m => m.available)) {
    root.append(element("p", "stack-note", "この期間の記録はありません。"));
    return;
  }
  const peak = Math.max(1, ...sums);
  const unit = 10 ** Math.floor(Math.log10(peak));
  const scale = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(v => v * unit).find(v => v >= peak);
  const color = i => groups[i].color || colors[i % colors.length];
  const legend = element("div", "stack-legend");
  function swatch(g, i) {
    const item = element("span", "stack-key", g.name);
    item.style.setProperty("--swatch", color(i));
    return item;
  }
  groups.forEach((g, i) => legend.append(swatch(g, i)));
  const plot = element("div", "stack-plot");
  const axis = element("div", "stack-axis");
  axis.setAttribute("aria-hidden", "true");
  for (const v of [scale, scale / 2, 0]) axis.append(element("span", "", v >= 10000 ? v / 10000 + "万" : v.toLocaleString("ja-JP")));
  const columns = element("div", "stack-columns");
  const detail = element("div", "stack-detail");
  detail.setAttribute("aria-live", "polite");
  function inspect(i) {
    const m = months[i];
    [...columns.children].forEach((button, j) => button.setAttribute("aria-pressed", String(j === i)));
    detail.replaceChildren(element("strong", "", m.label + "　" + (m.available ? yenText(sums[i]) : "記録なし")));
    if (m.available) {
      const list = element("ul", "stack-values");
      groups.forEach((g, j) => {
        const amount = m.values.get(g.name) || 0;
        if (!amount) return;
        const row = element("li");
        const label = swatch(g, j);
        const value = element("b", "", yenText(amount));
        if (onGroup) {
          const button = element("button", "stack-group");
          button.type = "button";
          button.setAttribute("aria-label", m.label + "の" + g.name + "の明細");
          button.append(label, value);
          button.addEventListener("click", () => onGroup(i, g));
          row.append(button);
        } else row.append(label, value);
        list.append(row);
      });
      detail.append(list);
    }
    if (onSelect) onSelect(i);
  }
  months.forEach((m, i) => {
    const button = element("button", "stack-month");
    button.type = "button";
    button.setAttribute("aria-label", m.label + "、" + (m.available ? yenText(sums[i]) : "記録なし"));
    const area = element("span", "stack-area");
    area.setAttribute("aria-hidden", "true");
    if (m.available) {
      groups.forEach((g, j) => {
        const amount = m.values.get(g.name) || 0;
        if (!amount) return;
        const bar = element("i", "stack-segment");
        bar.style.height = 100 * amount / scale + "%";
        bar.style.background = color(j);
        area.append(bar);
      });
    } else area.append(element("small", "", "—"));
    button.append(area, element("b", "", m.short), element("small", "", m.note || ""));
    button.addEventListener("click", () => inspect(i));
    columns.append(button);
  });
  plot.append(axis, columns);
  root.append(legend, plot, detail);
  inspect(selected);
}
