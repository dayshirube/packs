(() => {
  const J = Journey,
    M = Norimono,
    { esc, yen, date: D } = DSUI;
  let year = "",
    region = "jp";
  const number = (name, label, max = 100000000) => ({ name, label, type: "number", min: 0, max });
  const time = (name, label) => ({
    name,
    label,
    pattern: "([0-9]|[0-3][0-9]|4[0-7]):[0-5][0-9]",
    hint: "例 9:30、翌日は25:00",
  });
  async function record(t, replace) {
    const a = t.actual || {};
    return DSUI.dialog({
      title: "実際に乗った区間を記録",
      ok: "記録する",
      values: {
        ...a,
        depart: a.depart ?? t.depart,
        arrive: a.arrive ?? t.arrive,
        cost: a.cost ?? null,
        km: a.km ?? null,
      },
      fields: [
        { row: [time("depart", "実際の出発"), time("arrive", "実際の到着")] },
        { row: [number("cost", "支払額（円）"), number("km", "移動距離（km）"), number("work", "作業（分）", 2880)] },
        { name: "places", label: "訪れた都道府県・都市", hint: "読点で区切る", maxlength: 240 },
        { name: "reason", label: "この経路を選んだ理由", maxlength: 100 },
        { name: "review", label: "次回のためのメモ", maxlength: 300 },
        { name: "same", type: "check", label: "予定の経路どおりに乗った（地図・CO₂に利用）" },
        { name: "confirm", type: "check", label: "時刻と金額を確認済み（不明な値は空欄）" },
      ],
      onSave: async (v) => {
        if (!v.confirm) throw Error("実績の内容を確認してください");
        if (M.total(v) !== null && v.work > M.total(v)) throw Error("作業時間が移動時間を超えています");
        const { confirm, ...actual } = v;
        await replace("trips", t, { actual: { ...a, ...actual }, delay: 0 });
        year = t.date.slice(0, 4);
        return true;
      },
      ...(t.actual
        ? {
            more: { label: "記録を取り消す", danger: true, confirm: "実績だけを取り消し、旅程は残しますか？" },
            onMore: async () => {
              await replace("trips", t, { actual: null });
              return true;
            },
          }
        : {}),
    });
  }
  function plot(entries) {
    const routes = entries.filter(
      (t) =>
        t.actual.same &&
        Array.isArray(t.line) &&
        t.line.length > 1 &&
        t.line.every(
          (v) =>
            Array.isArray(v) &&
            Number.isFinite(v[0]) &&
            Math.abs(v[0]) <= 180 &&
            Number.isFinite(v[1]) &&
            Math.abs(v[1]) <= 90,
        ),
    );
    const japan = region === "jp";
    const [west, north, w, h] = japan ? [122, 47, 27, 24] : [-180, 90, 360, 180];
    const visible = ([x, y]) => x >= west && x <= west + w && y <= north && y >= north - h;
    const shown = routes.filter((t) => t.line.some(visible));
    const path = (points) =>
      points.map(([x, y], i) => `${!i || Math.abs(points[i - 1][0] - x) > 180 ? "M" : "L"}${x} ${-y}`).join("");
    const scale = w / 400;
    return `<div class="nj-map"><svg role="img" aria-label="記録地点を結ぶ地図" viewBox="${west} ${-north} ${w} ${h}">
      <path class="nj-land" d="${NoriLand.filter((a) => !japan || a.some(visible))
        .map((p) => path(p) + "Z")
        .join("")}"/>
      ${shown.map((t) => `<g><title>${esc(t.from)} → ${esc(t.to)}</title><path d="${path(t.line)}" style="stroke-width:${scale * 2}"/>${t.line.map(([x, y]) => `<circle cx="${x}" cy="${-y}" r="${scale * 3}" style="stroke-width:${scale}"/>`).join("")}</g>`).join("")}</svg></div>
      <small>Natural Earth　地点間を直線で表示 ・ ${shown.length}件表示 / 座標あり ${routes.length}件</small>`;
  }
  function draw(app, d) {
    const all = d.trips.filter((t) => t.actual && t.date);
    if (!all.length) {
      app.innerHTML = DSUI.empty({
        title: "まだ乗車記録がありません",
        body: "旅程で「乗車を記録」を選ぶと、実際に乗った便だけを集計します。",
        button: { label: "旅程を見る", data: { act: "trips" } },
      });
      return;
    }
    const years = [...new Set(all.map((t) => t.date.slice(0, 4)))].sort().reverse();
    if (!years.includes(year)) year = years[0];
    const s = J.stats(all, year),
      entries = s.entries.sort((a, b) => b.date.localeCompare(a.date));
    const unique = (arr) => [...new Set(arr.filter(Boolean))];
    const names = unique(
      entries.flatMap((t) =>
        t.actual.same
          ? [
              t.from,
              t.to,
              ...J.legs(t)
                .filter(J.ride)
                .flatMap((l) => [l.from, l.to]),
            ]
          : [t.from, t.to],
      ),
    );
    const vehicles = unique(
      entries
        .filter((t) => t.actual.same)
        .flatMap((t) =>
          J.legs(t)
            .filter(J.ride)
            .map((l) => l.name),
        ),
    );
    const places = unique(
      entries.flatMap((t) =>
        String(t.actual.places || "")
          .split(/[,、]/)
          .map((x) => x.trim()),
      ),
    );
    const stat = (label, n, fmt) =>
      `<div><small>${label}</small><b>${n.count ? esc(fmt(n.value)) : "未確認"}</b><small>${n.count} / ${entries.length}件</small></div>`;
    const months = Array.from(
      { length: 12 },
      (_, i) =>
        J.stats(
          entries.filter((t) => Number(t.date.slice(5, 7)) === i + 1),
          year,
        ).cost,
    );
    const max = Math.max(...months.map((x) => x.value), 1);
    const compare = entries.filter((t) => J.impact(t).kg !== null && t.actual.same && J.impact(t).km !== null);
    const diff = compare.reduce((n, t) => n + J.impact(t).km * 0.125 - J.impact(t).kg, 0);
    app.innerHTML = `<div class="ds-bar"><div id="nj-year"></div><b>${entries.length}件の移動</b><span class="ds-spacer"></span><button class="ds-btn sm" data-act="enrich">距離・地図を補う</button></div>
      <section class="nj-stats">${stat("交通費", s.cost, yen)}${stat("移動距離", s.distance, (n) => n.toFixed(1) + " km")}${stat("移動時間", s.time, M.duration)}${stat("作業時間", s.work, M.duration)}${stat("推定CO₂", s.carbon, (n) => n.toFixed(2) + " kg")}</section>
      <div class="nj-report"><section class="ds-card"><div class="ds-bar"><h3>移動した場所</h3><div id="nj-region"></div></div><div id="nj-chart"></div></section>
      <section class="ds-card"><h3>月別交通費</h3><div class="nj-bars">${months.map((m, i) => `<button data-month="${i}" aria-label="${i + 1}月 ${m.count ? yen(m.value) : "未記録"}"><i style="height:${m.count ? Math.max(2, (m.value / max) * 85) : 0}%"></i>${i + 1}</button>`).join("")}</div>
      <p id="nj-month" aria-live="polite">月を選ぶと金額が分かります</p>
      <p class="nm-note">${compare.length ? `同距離の自家用車と比べて推定CO₂が ${Math.abs(diff).toFixed(2)} kg ${diff < 0 ? "多い" : "少ない"}（${compare.length}件）` : "区間距離がそろうと自家用車との比較が出ます"}</p>
      <button class="ds-btn sm" data-ref="${J.source}">排出係数の出典</button></section></div>
      ${[
        ["都道府県・都市", places],
        ["駅・空港など", names],
        ["乗った便", vehicles],
      ]
        .map(
          ([label, values]) =>
            `<details class="nj-fold"><summary>${label}　${values.length}</summary>${esc(values.join(" ・ ") || "未登録")}</details>`,
        )
        .join("")}
      ${NoriHistory.map(d)}
      ${entries
        .map((t) => {
          const expected = M.span(t).end,
            actual = M.span(t.actual).end;
          const delta = expected === null || actual === null ? null : actual - expected;
          return `<article class="nj-record" data-trip="${esc(t.id)}"><small>${esc(D.mdw(t.date))}</small>
        <b>${esc(t.from)} → ${esc(t.to)}</b><span>${esc(t.name)} ・ ${M.showClock(t.actual.arrive) || "到着不明"}${delta === null ? "" : delta === 0 ? " 予定どおり" : `　${Math.abs(delta)}分${delta > 0 ? "遅れ" : "早着"}`}</span>
        <small>${esc(t.actual.review || "")}</small>${DSUI.iconButton("edit", "実績を直す", { data: { act: "record" } })}${NoriHistory.actions(t,d)}</article>`;
        })
        .join("")}`;
    DSUI.pick(app.querySelector("#nj-year"), {
      value: year,
      label: "年",
      items: years.map((value) => ({ value, name: value + "年" })),
      onChange: (v) => {
        year = v;
        draw(app, d);
      },
    });
    const map = () => {
      app.querySelector("#nj-chart").innerHTML = plot(entries);
    };
    DSUI.pick(app.querySelector("#nj-region"), {
      value: region,
      label: "範囲",
      items: [
        { name: "日本", value: "jp" },
        { name: "世界", value: "world" },
      ],
      onChange: (v) => {
        region = v;
        map();
      },
    });
    map();
    app.querySelectorAll("[data-month]").forEach(
      (b) =>
        (b.onclick = () => {
          const i = Number(b.dataset.month),
            m = months[i];
          app.querySelector("#nj-month").textContent =
            i + 1 + "月　" + (m.count ? yen(m.value) + " ・ " + m.count + "件" : "金額の記録なし");
        }),
    );
  }
  window.NoriRecords = { draw, record };
})();
