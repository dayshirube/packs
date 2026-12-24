// Small SVG charts. Text comes from this pack's own labels and numbers; anything free-form goes through DSUI.esc.
const chartTip = (() => {
  let el;
  return {
    show(html, x, y) {
      el ||= document.body.appendChild(Object.assign(document.createElement("div"), { className: "tip" }));
      el.innerHTML = html; el.hidden = false;
      const w = el.offsetWidth, h = el.offsetHeight;
      el.style.left = Math.max(6, Math.min(innerWidth - w - 6, x - w / 2)) + "px";
      el.style.top = (y - h - 10 < 4 ? y + 14 : y - h - 10) + "px";
    },
    hide() { if (el) el.hidden = true; },
  };
})();
const chartWatch = new ResizeObserver((list) => { for (const { target, contentRect } of list) if (target._draw && Math.abs(contentRect.width - target._w) > 1) target._draw(); });
const tipRows = (title, rows) => `<b>${DSUI.esc(title)}</b>` + rows.map((r) => `<div><i style="background:${r.color}"></i><strong>${DSUI.esc(r.value)}</strong><span>${DSUI.esc(r.name)}</span></div>`).join("");

function frameOf(el, height, top, step, fmt, low = 0) {
  const w = Math.max(240, el.clientWidth), left = low < 0 ? 54 : 46, bottom = 22, up = 12, plot = height - bottom - up;
  const y = (v) => up + plot - (v - low) / (top - low) * plot;
  let grid = "";
  for (let v = low; v <= top + 1e-9; v += step) grid += `<line x1="${left}" x2="${w}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  return { w, left, y, grid, base: y(0), up };
}

// Columns, stacked when there is more than one series. `mark` draws a short line per column (last year).
function columns(el, o) {
  el.classList.add("chart"); el._draw = draw; chartWatch.observe(el); draw();
  function draw() {
    el._w = el.clientWidth;
    const n = o.labels.length, part = (i, sign) => o.series.reduce((a, s) => a + Math.max(0, sign * (s.values[i] || 0)), 0), sums = o.labels.map((_, i) => part(i, 1));
    const { top, step } = niceScale(Math.max(...sums, ...(o.mark?.values || []).map((v) => v || 0)));
    const under = Math.max(0, ...o.labels.map((_, i) => part(i, -1))), low = -Math.ceil(under / step - 1e-9) * step || 0;
    const height = o.height || 220, f = frameOf(el, height, top, step, o.axis, low), band = (f.w - f.left) / n, bw = Math.min(24, band * .62);
    let marks = "", hits = "";
    const every = Math.ceil(26 / band);
    o.labels.forEach((label, i) => {
      const x = f.left + band * i + (band - bw) / 2; let acc = 0;
      const live = o.series.filter((s) => s.values[i] > 0);
      live.forEach((s, j) => {
        const y0 = f.y(acc), y1 = f.y(acc += s.values[i]), last = j === live.length - 1, gap = last ? 0 : 2, h = Math.max(1, y0 - y1 - gap), r = last ? Math.min(4, h, bw / 2) : 0;
        marks += `<path class="bar${o.selected === i ? " on" : o.selected == null ? "" : " off"}" style="--c:${s.color}" d="M${x} ${y0}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`;
      });
      let dip = 0;
      for (const s of o.series.filter((s) => s.values[i] < 0)) {   // a discount hangs below the baseline
        const y0 = f.y(dip), y1 = f.y(dip += s.values[i]);
        marks += `<rect class="bar${o.selected === i ? " on" : o.selected == null ? "" : " off"}" style="--c:${s.color}" x="${x}" y="${y0 + 2}" width="${bw}" height="${Math.max(1, y1 - y0 - 2)}"/>`;
      }
      const was = o.mark?.values[i];
      if (was > 0) marks += `<line class="was" x1="${x - 3}" x2="${x + bw + 3}" y1="${f.y(was)}" y2="${f.y(was)}"/>`;
      if (i % every === 0 || o.selected === i && every === 1) marks += `<text class="x${o.selected === i ? " on" : ""}" x="${x + bw / 2}" y="${height - 5}" text-anchor="middle">${DSUI.esc(label)}</text>`;
      hits += `<rect class="hit" data-i="${i}" x="${f.left + band * i}" y="${f.up}" width="${band}" height="${height - f.up}" tabindex="0" role="${o.onSelect ? "button" : "img"}" aria-label="${DSUI.esc(o.titles[i] + " " + rows(i).map((r) => r.name + " " + r.value).join("、"))}"/>`;
    });
    el.innerHTML = `<svg width="${f.w}" height="${height}" viewBox="0 0 ${f.w} ${height}">${f.grid}${marks}${hits}</svg>`;
  }
  function rows(i) {
    const out = o.series.filter((s) => Number.isFinite(s.values[i])).map((s) => ({ name: s.name, value: o.fmt(s.values[i]), color: s.color }));
    if (o.series.length > 1 && out.length) out.reverse();   // top of the stack first
    if (Number.isFinite(o.mark?.values[i])) out.push({ name: o.mark.name, value: o.fmt(o.mark.values[i]), color: "var(--ink-3)" });
    return out.length ? out : [{ name: "記録なし", value: "—", color: "var(--line)" }];
  }
  const show = (e) => { const t = e.target.closest?.("[data-i]"); if (!t) return chartTip.hide(); const b = t.getBoundingClientRect(); chartTip.show(tipRows(o.titles[t.dataset.i], rows(+t.dataset.i)), b.left + b.width / 2, b.top + 20); };
  el.onpointermove = el.onfocusin = show;
  el.onpointerleave = el.onfocusout = chartTip.hide;
  const go = (e) => { const t = e.target.closest("[data-i]"); if (t && o.onSelect) { chartTip.hide(); o.onSelect(+t.dataset.i); } };
  el.onclick = go;
  el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } };
}

// Lines over the 24 hours with one readout for every series.
function hourLines(el, o) {
  el.classList.add("chart"); el._draw = draw; chartWatch.observe(el); let f, band; draw();
  function draw() {
    el._w = el.clientWidth;
    const { top, step } = niceScale(Math.max(...o.series.flatMap((s) => s.values))), height = 220;
    f = frameOf(el, height, top, step, o.axis); band = (f.w - f.left) / 24;
    const x = (i) => f.left + band * (i + .5);
    const lines = o.series.map((s) => `<polyline class="line" style="stroke:${s.color}" points="${s.values.map((v, i) => x(i) + "," + f.y(v)).join(" ")}"/>`).join("");
    const ticks = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<text class="x" x="${x(h)}" y="${height - 5}" text-anchor="middle">${h}時</text>`).join("");
    el.innerHTML = `<svg width="${f.w}" height="${height}" viewBox="0 0 ${f.w} ${height}" tabindex="0" role="img" aria-label="${DSUI.esc(o.label)}">${f.grid}${ticks}<line class="cross" y1="${f.up}" y2="${f.base}" visibility="hidden"/>${lines}<g class="dots"></g></svg>`;
    el._x = x;
  }
  let at = -1;
  function mark(i) {
    at = i; const cross = el.querySelector(".cross"), x = el._x(i);
    cross.setAttribute("x1", x); cross.setAttribute("x2", x); cross.setAttribute("visibility", "visible");
    el.querySelector(".dots").innerHTML = o.series.map((s) => `<circle cx="${x}" cy="${f.y(s.values[i])}" r="4.5" style="fill:${s.color}"/>`).join("");
    const b = el.getBoundingClientRect();
    chartTip.show(tipRows(`${i}時台`, o.series.map((s) => ({ name: s.name, value: o.fmt(s.values[i]), color: s.color }))), b.left + x, b.top + 24);
  }
  const clear = () => { chartTip.hide(); el.querySelector(".cross")?.setAttribute("visibility", "hidden"); const g = el.querySelector(".dots"); if (g) g.innerHTML = ""; };
  el.onpointermove = (e) => mark(Math.max(0, Math.min(23, Math.floor((e.clientX - el.getBoundingClientRect().left - f.left) / band))));
  el.onpointerleave = el.onfocusout = clear;
  el.onkeydown = (e) => { if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return; e.preventDefault(); mark((at + (e.key === "ArrowRight" ? 1 : -1) + 24) % 24); };
}
