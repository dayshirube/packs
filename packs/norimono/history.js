(() => {
  const { esc: e } = DSUI,
    M = Norimono,
    T = Travel;
  const idOf = (line, a, b) => JSON.stringify([line, ...[a, b].sort()]);
  const recorded = (d) => d.trips.filter((t) => t.actual);
  function coverage(d) {
    const passed = new Set(),
      visited = new Set(),
      segments = new Map();
    for (const t of recorded(d)) {
      if (!t.actual.same) continue;
      for (const l of M.list(t.legs).filter(Journey.ride)) {
        if (l.from) visited.add(l.from);
        if (l.to) visited.add(l.to);
        if (
          !["train", "shinkansen"].includes(l.kind) ||
          !l.lineId ||
          !Array.isArray(l.stations) ||
          l.stations[0] !== l.from ||
          l.stations.at(-1) !== l.to
        )
          continue;
        l.stations.slice(1).forEach((to, i) => {
          const from = l.stations[i],
            key = idOf(l.lineId, from, to);
          if (i) passed.add(from);
          segments.set(key, (segments.get(key) || 0) + 1);
        });
      }
    }
    return { visited, passed: new Set([...passed].filter((s) => !visited.has(s))), segments };
  }
  function map(d) {
    const { segments, visited, passed } = coverage(d),
      { fold, btn, ref } = Companion;
    const lines = M.list(d.railways).filter((l) => l.id && M.safeUrl(l.source) && l.license);
    const sections = lines.map((line) => {
      const keys = new Set(),
        parts = M.list(line.sections).filter((s) => {
          const key = idOf(line.id, s.a, s.b);
          if (!s.a || !s.b || keys.has(key)) return false;
          keys.add(key);
          return true;
        });
      const used = parts.filter((s) => segments.has(idOf(line.id, s.a, s.b)));
      const km = (rows) => rows.reduce((v, s) => v + s.km, 0);
      const known = parts.length > 0 && parts.every((s) => M.num(s.km) > 0);
      const rate = known && line.complete ? ` ・ ${((100 * km(used)) / km(parts)).toFixed(1)}%` : "";
      const mark = (s) => (visited.has(s) ? "●" : passed.has(s) ? "○" : "・");
      return fold(
        line.name + "　" + used.length + "区間" + (known ? " ・ " + km(used).toFixed(1) + " km" : "") + rate,
        `<small>● 乗降　○ 通過　・ 未記録</small>${parts
          .map((s) => {
            const n = segments.get(idOf(line.id, s.a, s.b));
            return `<div class="nt-track ${n ? "ridden" : ""}"><span>${mark(s.a)} ${e(s.a)} ━ ${mark(s.b)} ${e(s.b)}</span><b>${n ? n + "回" : "未乗"}</b></div>`;
          })
          .join("")}${ref(line.source, "路線資料")}${e(line.license)}`,
      );
    });
    return fold(
      `乗りつぶし路線図 ・ 全期間 ${segments.size}区間`,
      `<p>乗降 ${visited.size}地点 ・ 通過のみ ${passed.size}地点。同じ区間の往復は1区間です。</p>${sections.join("") || "路線と隣接駅を照合すると、未乗区間も表示できます。"}${btn("rail", "路線を照合・未乗区間を調べる")}`,
    );
  }
  function lessons(d) {
    const rows = new Map();
    for (const t of recorded(d)) {
      if (!t.actual.same) continue;
      for (const c of T.links(t)) {
        const x = t.actual.walked?.[c.index];
        if (x?.key !== c.key || M.num(x.minutes) === null) continue;
        if (!rows.has(c.key))
          rows.set(c.key, {
            label: `${t.purpose || "旅行"} ・ ${c.prior.to} → ${c.at}${t.prep?.heavy ? "（荷物多め）" : ""}`,
            key: c.key,
            values: [],
          });
        rows.get(c.key).values.push(x.minutes);
      }
    }
    for (const [key, value] of Object.entries(d.walks || {}))
      if (!rows.has(key)) rows.set(key, { key, label: value.label, values: [] });
    return [...rows.values()].map((x) => {
      const a = x.values.sort((l, r) => l - r),
        n = a.length;
      return { ...x, median: n >= 3 ? Math.ceil((a[(n - 1) >> 1] + a[n >> 1]) / 2) : null, selected: d.walks?.[x.key] };
    });
  }
  function preferences(d) {
    const { btn, fold } = Companion;
    const reasons = recorded(d)
      .filter((t) => t.actual.reason)
      .slice(-5)
      .map((t) => e((t.purpose || "旅行") + " ・ " + t.actual.reason));
    return fold(
      "乗換時間の提案と選んだ理由",
      `<p>同じ方向・目的・荷物の実測3件から、中央値を提案します。</p>${lessons(d)
        .map(
          (r, i) => `<p>${e(r.label)}　${r.values.length}件 ・ 現在 ${r.selected?.value ?? "未設定"}分
      ${r.median !== null ? `<br>提案 ${r.median}分 ${r.selected ? "（余裕の変化 " + (r.selected.value - r.median) + "分）" : ""}${btn("adopt", "次回から使う", i)}` : ""}
      ${r.selected ? btn("undoWalk", "設定を戻す", i) : ""}${btn("clearWalk", "履歴を消す", i)}</p>`,
        )
        .join("")}
      ${reasons.join("<br>")}`,
    );
  }
  function bill(t, d) {
    const p = t.actual.payment;
    if (!p) return { error: "支払いの確認が必要です" };
    const group = recorded(d).filter((x) => x.actual.payment?.id === p.id);
    const locked = group.some((x) => x.actual.payment.hold);
    const settled = group.some((x) => x.actual.payment.settled);
    if (
      group.some(
        (x) =>
          M.num(x.actual.cost) === null ||
          ["gross", "refund", "method", "date", "vendor", "category"].some((k) => x.actual.payment[k] !== p[k]),
      )
    )
      return { locked, settled, error: "同じ支払IDの内容が一致しません" };
    const total = group.reduce((s, x) => s + x.actual.cost, 0);
    if (total !== p.gross - p.refund) return { locked, settled, error: "配分合計と返金後の額が一致しません" };
    const duplicate = recorded(d).some((x) => {
      const q = x.actual.payment;
      return (
        q &&
        p.id !== q.id &&
        p.date === q.date &&
        p.gross === q.gross &&
        (p.vendor === q.vendor || p.method === q.method)
      );
    });
    return { total, duplicate, locked, settled, ids: group.map((t) => t.id) };
  }
  function actions(t, d) {
    const { btn, fold } = Companion,
      p = t.actual.payment,
      b = bill(t, d);
    return fold(
      "精算・乗換の実測",
      `${btn("payment", "支払いを確認")}
      ${
        p
          ? `<p>${e(p.category)} ・ ${e(p.id)}　${e(b.error || (b.settled ? "登録済み" : b.locked ? "照合待ち・再送停止" : b.duplicate ? "重複の可能性・要照合" : b.total + "円"))}</p>
      ${!b.error && !b.locked ? btn("handoff", "明細との照合を依頼") : ""}${b.locked ? btn("release", b.settled ? "登録状況を訂正" : "照合結果を確認") : ""}`
          : ""
      }
      ${
        t.actual.same
          ? T.links(t)
              .map((c) =>
                btn("measured", `${c.at} ・ 徒歩${t.actual.walked?.[c.index]?.minutes ?? "未入力"}分`, c.index),
              )
              .join("")
          : ""
      }`,
    );
  }
  function learn({ d, i, change, draw }, action) {
    const row = lessons(d)[i];
    return change((next) => {
      const updated = lessons(next).find((r) => r.key === row.key);
      if (JSON.stringify(row) !== JSON.stringify(updated)) throw Error("履歴が変更されました。再度確認してください");
      next.walks = { ...next.walks };
      if (action === "adopt" && row.median !== null)
        next.walks[row.key] = { value: row.median, label: row.label, previous: row.selected?.value ?? null };
      else if (action === "undo" && row.selected?.previous != null)
        next.walks[row.key] = { value: row.selected.previous, label: row.label };
      else delete next.walks[row.key];
      if (action === "clear")
        for (const t of recorded(next))
          for (const [k, x] of Object.entries(t.actual.walked || {})) if (x.key === row.key) delete t.actual.walked[k];
    }).then(draw);
  }
  const handlers = {
    rail: ({ ask }) =>
      ask(
        "のりものの確認済み乗車実績を路線別に照合して。再利用可能で根拠のある隣接駅と区間だけをrailwaysに記録し、未乗区間から次の旅の候補を出して。",
      ),
    adopt: (ctx) => learn(ctx, "adopt"),
    undoWalk: (ctx) => learn(ctx, "undo"),
    clearWalk: (ctx) =>
      DSUI.dialog({
        title: "この乗換の履歴を削除",
        fields: [{ name: "ok", type: "check", label: "実測値と採用した設定を消します" }],
        onSave: async (v) => {
          if (!v.ok) throw Error("削除する場合はチェックしてください");
          await learn(ctx, "clear");
          return true;
        },
      }),
    measured: ({ t, c, save }) =>
      DSUI.dialog({
        title: c.at + "での実測",
        values: t.actual.walked?.[c.index] || {},
        fields: [{ ...Companion.number("minutes", "待ち時間を除く徒歩（分）", 360), required: true }],
        onSave: async (v) => {
          await save({
            actual: { ...t.actual, walked: { ...t.actual.walked, [c.index]: { minutes: v.minutes, key: c.key } } },
          });
          return true;
        },
      }),
    payment: ({ t, save, d }) => {
      const a = t.actual;
      if (M.num(a.cost) === null) throw Error("先に実績で支払額を確認してください");
      if (a.payment && bill(t, d).locked) throw Error("照合結果を先に確認してください");
      const text = (name, label) => ({ name, label, maxlength: 60, required: true });
      return DSUI.dialog({
        title: "支払いを確認",
        values: { id: t.id, date: t.date, gross: a.cost, refund: 0, ...a.payment },
        fields: [
          text("id", "支払ID（一括購入だけ同じID）"),
          { type: "date", name: "date", label: "支払日", required: true },
          text("vendor", "利用先"),
          text("method", "支払方法（番号不要）"),
          Companion.opt("category", "用途", ["私用", "業務", "立替"]),
          { ...Companion.number("gross", "購入総額（円）", 1e8), required: true },
          { ...Companion.number("refund", "返金額（円）", 1e8), required: true },
        ],
        onSave: async (v) => {
          if (v.refund > v.gross || !v.id.trim()) throw Error("返金額と支払IDを確認してください");
          await save({ actual: { ...a, payment: { ...v, id: v.id.trim() } } });
          return true;
        },
      });
    },
    handoff: async ({ t, d, ask, change, draw }) => {
      const b = bill(t, d),
        p = t.actual.payment;
      if (b.error || b.locked) throw Error("照合状態を確認してください");
      await change((next) => {
        if (JSON.stringify(next.trips) !== JSON.stringify(d.trips)) throw Error("実績が更新されました");
        for (const a of recorded(next)) if (b.ids.includes(a.id)) a.actual.payment.hold = true;
      });
      draw();
      await ask(
        `のりもの精算候補 ${p.id} ・ ${p.category} ${p.date} ${p.vendor} ${p.method} ${b.total}円（返金${p.refund}円反映済み）。${b.duplicate ? "重複の可能性あり。" : ""}${p.category === "私用" ? "家計簿" : "経費・立替"}の既存の支払いやカード明細と照合し、重複があれば表示。候補の提示まで。登録しないで。`,
      );
    },
    release: ({ t, d, change, draw }) =>
      DSUI.dialog({
        title: "照合結果",
        fields: [Companion.opt("state", "確認結果", ["未確認", "登録済み", "未登録・処理なし"])],
        onSave: async (v) => {
          if (v.state === "未確認") return true;
          await change((next) => {
            if (JSON.stringify(d.trips) !== JSON.stringify(next.trips)) throw Error("実績が更新されました");
            for (const x of recorded(next))
              if (x.actual.payment?.id === t.actual.payment.id)
                Object.assign(x.actual.payment, { hold: v.state === "登録済み", settled: v.state === "登録済み" });
          });
          draw();
          return true;
        },
      }),
  };
  window.NoriHistory = { handlers, map, actions, preferences, coverage, lessons, bill };
})();
