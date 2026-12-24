(() => {
  const J = Journey,
    M = Norimono,
    { esc, yen } = DSUI;
  const titles = { pick: "総合", ...J.axes };
  const when = (n) => (n === null ? "未確認" : M.showClock(M.hhmm(n)));
  const units = (k, v) =>
    v === null
      ? "未確認"
      : {
          arrival: when,
          depart: when,
          fast: M.duration,
          cheap: yen,
          changes: (x) => x + "回",
          eco: (x) => x.toFixed(2) + " kg",
          comfort: (x) => x + "/5",
          work: M.duration,
          margin: M.duration,
        }[k](v);
  const modes = ["鉄道", "飛行機", "高速・夜行バス", "車", "船", "自転車・徒歩", "タクシー併用"];
  const items = (obj) => Object.entries(obj).map(([value, name]) => ({ value, name }));
  function line(r, mode) {
    const { o, m } = r;
    const keys = Array.from(new Set([mode, "margin", "eco", "work", "comfort"])).filter((k) => k !== "pick");
    return `<div class="nj-metrics">${keys
      .filter((k) => m[k] !== null)
      .map((k) => `<span>${k === "margin" ? "最短乗換" : J.axes[k]} <b>${esc(units(k, m[k]))}</b></span>`)
      .join("")}
      ${m.long ? `<span>最長乗車 <b>${M.duration(m.long)}</b></span>` : ""}</div>`;
  }
  function simulation(s, o, d, container, ask) {
    const links = J.connections(o),
      walk = s.from === d.home?.name ? M.num(d.home.walk) : null;
    let index = links.findIndex((c) => J.fallback(o, c));
    if (index < 0) index = 0;
    const initial = M.clock(o.depart),
      seed = initial === null ? null : Math.max(0, initial - (walk ?? 0));
    const deadline = M.clock(s.event?.start);
    const time = seed === null || seed >= 1440 ? "" : M.hhmm(seed).padStart(5, "0");
    container.innerHTML = `<summary>移動を試算する</summary>
      <div class="nj-controls">
      <label>家を出る時刻<input name="start" type="time" value="${time}"></label>
      <label>駅まで（分）<input name="walk" type="number" min="0" max="720" placeholder="未設定" value="${walk ?? ""}"></label>
      <label>到着期限<input name="limit" type="time" value="${deadline === null ? "" : M.hhmm(deadline % 1440).padStart(5, "0")}"></label>
      <label>予算（円）<input name="budget" type="number" min="0" placeholder="上限なし"></label></div>
      <label><input type="checkbox" name="tomorrow" ${deadline >= 1440 ? "checked" : ""}> 到着期限は翌日</label>
      <div class="nj-slider"><span>出発をずらす</span><input type="range" name="shift" min="-90" max="90" step="5" value="0" aria-label="出発をずらす"><output></output></div>
      <small>駅までが空欄なら出発駅の時刻として試算。登録済みの候補だけを使います。</small>
      ${
        links.length
          ? `<div class="ds-bar"><div class="nj-connection"></div><label><input name="miss" type="checkbox"> 乗り遅れ</label></div>
        <div class="nj-slider"><span>必要な乗換時間</span><input name="buffer" aria-label="必要な乗換時間" type="range" min="0" max="90" step="1" value="0"><output></output></div>`
          : ""
      }
      ${o.kind === "shinkansen" ? '<label><input name="green" type="checkbox"> グリーン車に変更</label>' : ""}
      <div class="nj-results" aria-live="polite"></div><button class="ds-btn sm" type="button">この条件で別の便も調べる</button>`;
    const input = (k) => container.querySelector("[name=" + k + "]");
    let request = "";
    function run() {
      const start = M.clock(input("start").value),
        shift = Number(input("shift").value);
      const base = start === null ? null : Math.max(0, start + shift);
      const buffer = Number(input("buffer")?.value || 0),
        miss = !!input("miss")?.checked;
      const budget = input("budget").value === "" ? null : Math.max(0, Number(input("budget").value));
      const walkMin = Math.max(0, Number(input("walk").value));
      const at = M.clock(input("limit").value);
      const limit = at === null ? null : at + (input("tomorrow").checked ? 1440 : 0);
      container.querySelector("output").textContent = when(base);
      if (links.length) container.querySelectorAll("output")[1].textContent = buffer + "分";
      const green = !!input("green")?.checked;
      const c = links[index];
      request = [
        `のりもののパックで、${s.date} ${s.from}から${s.to}。${base === null ? "" : when(base + walkMin) + "以降に出発"}`,
        limit !== null && when(limit) + "までに到着",
        budget !== null && yen(budget) + "以内",
        c && `${c.at}で乗換に${buffer}分以上${miss ? "、" + c.depart + "を逃した場合" : ""}`,
        green && "グリーン車との差額も確認",
        "前後の便と代替接続を調べ、新しい条件で比較して。予約や予定は変更しないで。",
      ]
        .filter(Boolean)
        .join("。");
      container.querySelector(".nj-results").innerHTML = M.list(s.options)
        .map((x) => {
          const selected = x === o;
          const r = J.simulate(x, {
            start: base,
            walk: walkMin,
            limit,
            budget,
            connection: selected ? index : -1,
            buffer,
            miss,
            green: selected && green,
          });
          const details = [
            selected && c && `${c.at}の乗換枠 ${c.gap}分（徒歩込み）`,
            r.backup && `代替 ${r.backup.depart}発 ${r.backup.note || ""}（料金は要確認）`,
            selected &&
              green &&
              (r.amount === null
                ? "グリーン料金未確認"
                : M.num(o.priceYen) !== null
                  ? "差額 " + yen(r.amount - o.priceYen)
                  : "グリーン車"),
            ...r.issues,
            ...r.unknown.map((k) => k + "未確認"),
          ]
            .filter(Boolean)
            .join(" ・ ");
          return `<div class="${r.issues.length ? "nj-warn" : ""}"><b>${esc(x.name)}</b>　${r.end === null ? "到着未確認" : when(r.end) + "着"}　${r.amount === null || r.backup ? "" : yen(r.amount) + (J.fare(x).exact || (selected && green) ? "" : "〜")}<br><small>${esc(details)}</small></div>`;
        })
        .join("");
    }
    if (links.length)
      DSUI.pick(container.querySelector(".nj-connection"), {
        label: "乗換駅",
        value: String(index),
        items: links.map((c, i) => ({ value: String(i), name: c.at + " " + c.depart + "発", note: c.name })),
        onChange: (v) => {
          index = Number(v);
          run();
        },
      });
    container.oninput = run;
    container.querySelector(".nj-results + button").onclick = () => ask(request);
    run();
  }
  const labels = {
    ...J.axes,
    arrival: "到着",
    depart: "出発",
    fast: "所要",
    changes: "乗換",
    eco: "CO₂",
    margin: "最短乗換",
  };
  const fareText = (o) => {
    const f = J.fare(o);
    return f.amount === null ? "—" : yen(f.amount) + (f.exact ? "" : "〜");
  };
  function comparisonTable(rows, mode, winner) {
    if (!rows.length) return "";
    const keys = ["depart", "arrival", "fast", "cheap", "changes", "eco"];
    if (mode !== "pick" && !keys.includes(mode)) keys.push(mode);
    const head = rows
      .map(
        (r) => `<th scope="col" class="k-${M.kindOf(r.o.kind)}">
      <button type="button" data-compare="${esc(r.o.id)}" aria-label="${esc(r.o.name)}の詳細へ">
      <small>${r === winner ? "おすすめ · " : ""}${M.KINDS[M.kindOf(r.o.kind)]}</small>${esc(r.o.name)} <span aria-hidden="true">↓</span></button></th>`,
      )
      .join("");
    const body = keys
      .map((k) => {
        const cells = rows
          .map((r) => {
            const value =
              k === "cheap"
                ? fareText(r.o)
                : k === "margin" && r.m.changes === 0
                  ? "乗換なし"
                  : r.m[k] === null
                    ? "—"
                    : units(k, r.m[k]);
            return `<td${r === winner ? ' class="nj-best"' : ""}>${esc(value)}</td>`;
          })
          .join("");
        return `<tr class="${k === mode ? "nj-focus" : ""}"><th scope="row">${labels[k]}</th>${cells}</tr>`;
      })
      .join("");
    return `<div class="nj-table" tabindex="0" role="region" aria-label="経路の比較">
      <table style="--cols:${rows.length}"><thead><tr><th scope="col">${rows.length}案</th>${head}</tr></thead>
      <tbody>${body}</tbody></table></div>`;
  }

  // Explain the largest weighted differences between the top two options.
  function differences(a, b, used) {
    const delta = (k) => b.m[k] - a.m[k];
    const amount = (n) => Math.round(n).toLocaleString("ja-JP") + "円";
    const wording = {
      arrival: (n, win) => n + "分" + (win ? "早く到着" : "遅く到着"),
      depart: (n, win) => n + "分" + (win ? "遅く出発できる" : "早い出発が必要"),
      fast: (n, win) => "所要時間が" + n + "分" + (win ? "短い" : "長い"),
      cheap: (n, win) => amount(n) + (win ? "安い" : "高い"),
      changes: (n, win) => "乗換が" + n + "回" + (win ? "少ない" : "多い"),
      work: (n, win) => "作業時間が" + M.duration(n) + (win ? "長い" : "短い"),
      eco: (n, win) => "CO₂が" + (n < 0.01 ? "0.01 kg未満" : n.toFixed(2) + " kg") + (win ? "少ない" : "多い"),
      comfort: (n, win) => "快適さが" + n + "段階" + (win ? "高い" : "低い"),
      margin: (n, win) => "乗換の余裕が" + n + "分" + (win ? "長い" : "短い"),
    };
    const facts = used.filter((k) => delta(k)).map((k) => ({ k, impact: a.contributions[k] - b.contributions[k] }));
    // With identical departure times, earlier arrival and shorter duration are the same fact.
    const sameTime = used.includes("arrival") && used.includes("fast") && delta("arrival") !== 0 && delta("arrival") === delta("fast");
    if (sameTime) facts.find(f=>f.k==="arrival").impact += facts.find(f=>f.k==="fast").impact;
    const sorted = facts.filter((f) => !sameTime || f.k !== "fast").sort((x, y) => y.impact - x.impact);
    const format = ({ k, impact }) => wording[k](Math.abs(delta(k)), impact > 0);
    const main = sorted
      .filter((f) => f.impact > 0)
      .slice(0, 2)
      .map(format);
    const limit = sorted.at(-1);
    if (limit?.impact < 0) main.push(format(limit));
    const f = J.fare(a.o),
      g = J.fare(b.o);
    if (f.amount !== null && g.amount !== null && f.exact !== g.exact) {
      const diff = (f.exact ? g.amount : f.amount) - (f.exact ? f.amount : g.amount);
      if (diff > 0) main.push(f.exact ? "最低額より" + amount(diff) + "安い" : "最低額でも" + amount(diff) + "高い");
    }
    return main;
  }

  function overview(s, ranking, mode, profile, summary, w, ask) {
    const { winner, rows, shared, used } = ranking;
    const [a, b] = rows;
    const table = document.getElementById("nj-overview");
    table.innerHTML = comparisonTable(rows, mode, winner);
    if (!a) {
      summary.hidden = true;
      return;
    }
    let title,
      detail = "";
    if (!b) title = "候補は1件です";
    else if (mode !== "pick") {
      if (a.m[mode] === null || b.m[mode] === null) title = J.axes[mode] + "を比較する情報が不足しています";
      else if (a.m[mode] === b.m[mode]) title = "上位の候補は同じ値です";
      else title = a.o.name + "　" + units(mode, a.m[mode]);
    } else if (winner) {
      title = profile + "のおすすめ　" + winner.o.name;
      const diff = differences(a, b, used);
      const event = M.clock(s.event?.start) !== null ? "予定に間に合います。" : "";
      detail =
        event +
        (diff.length
          ? `<span>${esc(b.o.name)}との比較</span><ul>${diff.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>`
          : "");
    } else if (
      M.clock(s.event?.start) !== null &&
      !rows.some((r) => r.m.arrival !== null && r.m.arrival <= M.clock(s.event.start))
    ) {
      title = "予定に間に合う候補を確認できません";
    } else title = used.length ? "総合では上位が同点です" : "総合で差がつく項目はありません";
    const missing = Object.keys(labels).filter((k) =>
      rows.some((r) => r.m[k] === null && !(k === "margin" && r.m.changes === 0)),
    );
    const hints = [];
    if (table.querySelector("td") && [...table.querySelectorAll("td")].some((el) => el.textContent === "—"))
      hints.push("— 未確認");
    if (rows.some((r) => fareText(r.o).endsWith("〜"))) hints.push("〜 日別最安を使った参考額");
    if (table.firstElementChild.scrollWidth > table.firstElementChild.clientWidth) hints.push("横にスクロールで全候補");
    summary.innerHTML = `<div class="nj-note">${esc(hints.join("　"))}</div>
      <section class="nj-reason"><strong>${esc(title)}</strong>${detail}</section>
      <div class="nj-extras"></div>
      <details><summary>総合の根拠　比較に使用 ${used.length} / ${Object.keys(labels).length} 項目</summary>
      <p>全候補で確認でき、差がある項目の優劣を目的別の重みで集計します。日別最安は評価に含めません。予定がある場合は間に合う候補を優先します。</p>
      <div class="nj-score">${Object.keys(J.axes)
        .map(
          (k, i) =>
            `<span>${J.axes[k]}　${!w[i] ? "対象外" : used.includes(k) ? w[i] + " / 5" : shared.includes(k) ? "差なし" : "情報不足"}</span>`,
        )
        .join("")}</div>
      <p>乗換は徒歩込みの最短接続時間。作業時間は連続乗車のうち作業できる見込みです。CO₂は距離と国内の輸送機関別平均からの概算です。</p>
      <button class="ds-btn sm" data-ref="${J.source}">国交省の排出係数</button>
      ${s.summary ? `<p>検索時の所見　${esc(s.summary)}</p>` : ""}</details>`;
    if (missing.length) supplement(summary.querySelector(".nj-extras"), s, missing, ask);
  }
  function supplement(el, s, keys, ask) {
    const names = keys.map((k) => (k === "cheap" ? "確定総額" : labels[k])).join("・");
    el.innerHTML = `<small>未確認　${esc(names)}</small><button type="button" class="ds-btn sm" id="nj-extra">不足情報を調べる</button>`;
    const button = el.querySelector("button");
    button.onclick = async () => {
      button.disabled = true;
      try {
        await ask(
          `のりものの検索ID ${s.id}（${s.date} ${s.from} → ${s.to}）で、未確認の${names}を確認元付きで補ってください。確認済みの値・時刻・旅程は変えず、分からない項目は未確認のままにしてください。` +
            (keys.includes("eco") ? "CO₂計算用に各区間の実距離を確認してください。" : "") +
            (keys.includes("cheap") ? "日別最安と便の確定額を区別し、前後の交通費も含めてください。" : "") +
            (keys.includes("comfort") ? "快適さは本人の評価基準がなければ数値を推測しないでください。" : ""),
        );
      } catch (error) {
        DSUI.toast(error.message, { kind: "err" });
      } finally {
        button.disabled = false;
      }
    };
  }

  // Use the shared dialog for cancel, validation and saving. Presets only change the open draft.
  function weightControls(profile) {
    const form = document.querySelector(".ds-modal .ds-form:has(input[type=range][name=arrival])");
    if (!form) return;
    form.classList.add("nj-weights-form");
    const ranges = [...form.querySelectorAll('input[type="range"]')];
    for (const input of ranges) {
      const output = document.createElement("output");
      output.htmlFor.add(input.id);
      input.after(output);
      input.oninput = () => {
        output.value = input.value;
        input.setAttribute("aria-valuetext", input.value === "0" ? "対象外" : input.value + " / 5");
      };
      input.oninput();
    }
    const reset = document.createElement("button");
    reset.className = "ds-btn sm";
    reset.type = "button";
    reset.textContent = profile + "のおすすめに戻す";
    reset.onclick = () =>
      ranges.forEach((input, i) => {
        input.value = J.presets[profile][i];
        input.oninput();
      });
    form.prepend(reset);
  }
  function render({ s, d, mode, profile, orderBy, setProfile, change, redraw, ask }) {
    const w = J.weights(d, profile),
      ranking = J.rank(M.list(s.options), w, mode, s.event);
    DSUI.pick(document.getElementById("order"), {
      label: "比較の観点",
      items: items(titles),
      value: mode,
      onChange: orderBy,
    });
    DSUI.pick(document.getElementById("purpose"), {
      label: "目的",
      items: Object.keys(J.presets).map((value) => ({ value, name: value })),
      value: profile,
      onChange: setProfile,
    });
    const summary = document.querySelector("#nj-insight");
    overview(s, ranking, mode, profile, summary, w, ask);
    document.querySelector("#nj-weights").onclick = async () => {
      const original = d.weights?.[profile];
      const dialog = DSUI.dialog({
        title: profile + "で重視すること",
        body: "0は評価から外し、5を最も重視します。",
        ok: "保存",
        values: Object.fromEntries(Object.keys(J.axes).map((k, i) => [k, w[i]])),
        fields: Object.entries(J.axes).map(([name, label]) => ({
          name,
          label,
          type: "range",
          min: 0,
          max: 5,
          step: 1,
        })),
        onSave: async (v) => {
          const next = Object.keys(J.axes).map((k) => Number(v[k]));
          if (!next.some(Boolean)) throw Error("1つ以上選んでください");
          await change((data) => {
            if (JSON.stringify(original) !== JSON.stringify(data.weights?.[profile]))
              throw Error("先に変更されました。開き直してください");
            data.weights = { ...data.weights, [profile]: next };
          });
          return true;
        },
      });
      weightControls(profile);
      if (await dialog) redraw();
    };
    return ranking;
  }
  window.NoriCompare = { render, line, simulation, modes };
})();
