function openCategoryDetail(name, current, previous) {
  const dialog = $("#categoryDetail");
  const periods = [current, previous].map(month => {
    const group = month.categories.get(name);
    const items = (group?.items ?? []).slice().sort((a, b) => b.amt - a.amt || b.d.localeCompare(a.d));
    const total = group?.total ?? 0;
    return {
      month, items,
      total: month.count ? yen(total) : "—",
      count: month.count ? items.length + "件" : "—",
      average: items.length ? yen(total / items.length) : "—",
    };
  });
  $("#detailScope").textContent = { all: "全部の支出", home: "私用の支出", biz: "事業の支出" }[scope.value];
  $("#detailTitle").textContent = name + "の詳細";
  const dates = periods.map(({month}) => month.key.slice(0, 4) + "年" + periodLabel(month.key, month.day));
  const metrics = [["支出合計", "total"], ["件数", "count"], ["1件平均", "average"]];
  $("#detailComparison").innerHTML = `<table class="detail-metrics" aria-label="カテゴリの期間比較">
    <thead><tr><td></td><th scope="col">選択月<small>${dates[0]}</small></th>
    <th scope="col">前月<small>${dates[1]}</small></th></tr></thead><tbody>
    ${metrics.map(([label, key]) => `<tr><th scope="row">${label}</th><td>${periods[0][key]}</td><td>${periods[1][key]}</td></tr>`).join("")}
    </tbody></table>`;
  $("#detailLists").innerHTML = periods.map(({ month, items }) => {
    const heading = `<h3>${Number(month.key.slice(5))}月の明細</h3>`;
    if (!items.length) {
      const message = month.count ? "このカテゴリの支出は0件です。" : "この期間の収入・支出は未記録です。";
      return `<section>${heading}<p class="detail-empty">${message}</p></section>`;
    }
    const list = entries => `<ul>${entries.map(item => `<li>
      <div><strong>${esc(item.memo || "メモなし")}</strong><small>${dayLabel(item.d)} · ${esc(accName(item.acc))}</small></div>
      <b>${yen(item.amt)}</b></li>`).join("")}</ul>`;
    const rest = items.length > 3 ? `<details><summary>残り${items.length - 3}件</summary>${list(items.slice(3))}</details>` : "";
    return `<section>${heading}<small class="detail-order">金額の大きい順</small>${list(items.slice(0, 3))}${rest}</section>`;
  }).join("");
  $("#closeCategory").outerHTML = DSUI.closeButton({ id: "closeCategory", attrs: "autofocus" });
  $("#closeCategory").onclick = () => dialog.close();
  dialog.showModal();
  dialog.scrollTop = 0;
}
