// Motion only. Every screen is complete without it, so stopping at any moment is safe.
(function (root) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const off = () => calm.matches || document.hidden;
  const RACE = 4200;

  function ripple(plot, x, y, kind, big) {
    for (let i = 0; i < (big ? 3 : 2); i++) {
      const r = document.createElement("i");
      r.className = `nm-ripple k-${kind}`;
      r.style.cssText = `left:${x}%;top:${y * 100}%;animation-delay:${i * 130}ms`;
      r.addEventListener("animationend", () => r.remove());
      plot.append(r);
    }
    if (!big) return;
    for (let i = 0; i < 14; i++) {
      const p = document.createElement("i"), a = Math.PI * (1 + i / 13), d = 34 + (i * 37) % 46;
      p.className = `nm-spark k-${kind}`;
      p.style.cssText = `left:${x}%;top:${y * 100}%;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px`;
      p.addEventListener("animationend", () => p.remove());
      plot.append(p);
    }
  }
  function head(plot, kind, icon) {
    const h = document.createElement("span");
    h.className = `nm-head k-${kind}`;
    h.dataset.kind = kind;
    h.innerHTML = icon(kind);
    plot.append(h);
    return h;
  }
  function place(h, at, left, icon) {
    h.style.left = left + "%";
    h.style.top = at.y * 100 + "%";
    if (h.dataset.kind === at.kind) return;
    h.className = `nm-head k-${at.kind} is-changed`;
    h.dataset.kind = at.kind;
    h.innerHTML = icon(at.kind);
  }

  // All options leave on the same clock: x is time, so one sweep uncovers every line at its true moment.
  // runs: [{ id, start, total, at(t) -> { y, kind } }], start and width in minutes.
  let stop = null;
  function race(dia, runs, { width, clock, icon }) {
    stop?.();
    if (off() || !runs.length) return;
    const field = dia.querySelector(".nm-field"), svg = field.querySelector("svg");
    const hand = document.createElement("div");
    hand.className = "nm-hand";
    hand.innerHTML = "<b></b>";
    field.append(hand);
    const labels = (id) => ["", ".is-arrive"].map((c) => dia.querySelector(`.nm-ends${c || ":not(.is-arrive)"} [data-line="${CSS.escape(id)}"]`));
    const cars = runs.map((r) => ({ ...r, head: null, done: false, labels: labels(r.id) }));
    dia.classList.add("is-racing");
    cars.forEach((c) => c.labels.forEach((l) => l?.classList.add("is-waiting")));
    const from = Math.max(0, Math.min(...runs.map((r) => r.start)) - width * .02);
    const to = Math.min(width, Math.max(...runs.map((r) => r.start + r.total)));
    let begun = 0, frame = 0, won = false;
    const end = () => {
      cancelAnimationFrame(frame);
      stop = null;
      svg.style.clipPath = "";
      dia.classList.remove("is-racing", "is-won");
      cars.forEach((c) => { c.head?.remove(); c.labels.forEach((l) => l?.classList.remove("is-waiting")); });
      hand.classList.add("is-gone");
      setTimeout(() => hand.remove(), 400);
    };
    stop = end;
    const step = (now) => {
      if (!dia.isConnected || off()) { end(); return; }
      begun ||= now;
      const p = Math.min(1, (now - begun) / RACE), t = from + (to - from) * p, x = t / width * 100;
      svg.style.clipPath = `inset(-12px ${100 - x}% -12px -12px)`;
      hand.style.left = x + "%";
      hand.firstChild.textContent = clock(t);
      for (const c of cars) {
        if (c.done || t < c.start) continue;
        if (!c.head) {
          c.head = head(field, c.at(0).kind, icon);
          c.labels[0]?.classList.remove("is-waiting");
          ripple(field, c.start / width * 100, 0, c.at(0).kind, false);
        }
        const run = Math.min(c.total, t - c.start);
        place(c.head, c.at(run), (c.start + run) / width * 100, icon);
        if (run >= c.total - 1e-6) {
          c.done = true;
          c.labels[1]?.classList.remove("is-waiting");
          c.head.classList.add("is-in");
          ripple(field, (c.start + c.total) / width * 100, 1, c.kind, !won);
          if (!won) { won = true; dia.classList.add("is-won"); }
        }
      }
      if (p < 1) frame = requestAnimationFrame(step); else { stop = null; frame = 0; setTimeout(() => { if (dia.isConnected && !stop) end(); }, 700); }
    };
    frame = requestAnimationFrame(step);
  }
  // One vehicle runs along its line again when the person opens it.
  function ride(dia, r, { width, icon }) {
    if (off() || stop || !dia) return;
    const field = dia.querySelector(".nm-field");
    field.querySelectorAll(".nm-head").forEach((h) => h.remove());
    const h = head(field, r.at(0).kind, icon);
    let begun = 0;
    const step = (now) => {
      if (!h.isConnected) return;
      begun ||= now;
      const p = Math.min(1, (now - begun) / 1300), e = p < .5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2, t = r.total * e;
      place(h, r.at(t), (r.start + t) / width * 100, icon);
      if (p < 1) { requestAnimationFrame(step); return; }
      h.classList.add("is-in");
      ripple(field, (r.start + r.total) / width * 100, 1, r.kind, false);
      h.addEventListener("animationend", () => h.remove());
    };
    requestAnimationFrame(step);
  }

  // Split-flap digits, as on a station departure board.
  function flap(el, delay = 0) {
    if (off()) return;
    const nodes = [...el.childNodes].filter((n) => n.nodeType === 3 && /\d/.test(n.data));
    nodes.forEach((node) => {
      const text = node.data, box = document.createElement("span");
      box.className = "nm-flap";
      box.setAttribute("aria-label", text);
      box.innerHTML = [...text].map((c) => `<span aria-hidden="true">${/\d/.test(c) ? "0" : c === "〜" || c === "," || c === ":" || c === "¥" || c === "￥" ? c : ""}</span>`).join("");
      node.replaceWith(box);
      const cells = [...box.children];
      [...text].forEach((c, i) => {
        const turns = /\d/.test(c) ? 5 + i * 2 : 0;
        if (!turns) { cells[i].textContent = c; return; }
        for (let n = 1; n <= turns; n++) setTimeout(() => {
          if (!box.isConnected) return;
          cells[i].textContent = n === turns ? c : (+c + 10 - (turns - n) % 10) % 10;
          cells[i].animate([{ transform: "rotateX(-80deg)", opacity: .35 }, { transform: "none", opacity: 1 }], { duration: 70 });
        }, delay + n * 62);
      });
      setTimeout(() => { if (box.isConnected) box.replaceWith(text); }, delay + (6 + text.length * 2) * 62 + 120);
    });
  }
  // Move rows from where they were to their new places.
  function reorder(list, render) {
    const key = (e) => e.dataset.option, old = new Map([...list.children].map((e) => [key(e), e.getBoundingClientRect().top]));
    render();
    if (off()) return;
    [...list.children].forEach((e, i) => {
      const was = old.get(key(e)), dy = was === undefined ? 0 : was - e.getBoundingClientRect().top;
      if (!dy) return;
      // Opaque while moving, so crossing rows do not show through each other.
      e.style.background = "var(--surface)";
      const a = e.animate([{ transform: `translateY(${dy}px) scale(1)` }, { transform: `translateY(${dy * .4}px) scale(1.015)`, offset: .4 }, { transform: "none" }], { duration: 620, delay: i * 40, easing: "cubic-bezier(.2, 1.25, .35, 1)", fill: "backwards" });
      a.onfinish = a.oncancel = () => { e.style.background = ""; };
    });
  }
  root.NorimonoShow = { race, ride, flap, reorder, finish: () => stop?.(), calm: () => calm.matches };
})(globalThis);
