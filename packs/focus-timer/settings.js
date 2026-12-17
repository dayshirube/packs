/* 「設定」タブ: 時間の組み合わせ・1日の目標・自動で始めるか・音。変えるとすぐ保存する。 */
"use strict";
(() => {
  const { esc } = DSUI;
  const root = () => document.getElementById("view-settings");
  const PRESETS = [
    { value: "pomodoro", label: "ポモドーロ", note: "25分 · 休み5分 · 4回ごとに15分", s: { focus: 25, short: 5, long: 15, every: 4 } },
    { value: "deep", label: "じっくり", note: "50分 · 休み10分 · 3回ごとに20分", s: { focus: 50, short: 10, long: 20, every: 3 } },
    { value: "ultra", label: "ディープワーク", note: "90分 · 休み20分 · 2回ごとに30分", s: { focus: 90, short: 20, long: 30, every: 2 } },
    { value: "sprint", label: "短く区切る", note: "15分 · 休み3分 · 4回ごとに10分", s: { focus: 15, short: 3, long: 10, every: 4 } },
  ];
  const NUMS = [
    { key: "focus", label: "集中", unit: "分", min: 1, max: 180 },
    { key: "short", label: "短い休み", unit: "分", min: 1, max: 60 },
    { key: "long", label: "長い休み", unit: "分", min: 1, max: 90 },
    { key: "every", label: "長い休みまで", unit: "回", min: 1, max: 12 },
    { key: "goal", label: "1日の目標", unit: "回", min: 1, max: 24 },
    { key: "ambientVol", label: "音量", unit: "%", min: 0, max: 100, hidden: true },
  ];
  const CHECKS = [
    { key: "autoBreak", label: "集中が終わったら、休みを自動で始める" },
    { key: "autoFocus", label: "休みが終わったら、次の集中を自動で始める" },
    { key: "sound", label: "区切りで音を鳴らす" },
  ];
  let chips, amb, built = false;
  const presetOf = (S) => PRESETS.find((p) => Object.entries(p.s).every(([k, v]) => S[k] === v))?.value ?? null;

  function build() {
    root().innerHTML = `<div class="ds-card ft-set">
        <div class="ds-h">時間の組み合わせ</div>
        <div id="setPresets"></div>
        <p class="ft-cap" id="setPresetNote"></p>
        <div class="ft-set-nums">${NUMS.filter((n) => !n.hidden).map((n) => `<div class="ft-set-num"><div>${esc(n.label)}</div>${DSUI.stepper({ value: "", min: n.min, max: n.max, unit: n.unit, label: n.label, data: { set: n.key } })}</div>`).join("")}</div>
      </div>
      <div class="ds-card ft-set">
        <div class="ds-h">動き</div>
        <div class="ft-set-checks">${CHECKS.map((c) => `<label class="ds-check"><input type="checkbox" data-set="${c.key}">${esc(c.label)}</label>`).join("")}</div>
        <div class="ds-bar"><button type="button" class="ds-btn sm" id="setTry"><svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>音を試す</button>
          <span class="ds-muted ft-cap">音と時間の進みは、この画面を開いているあいだ。閉じても、開き直すと続きから数えます。</span></div>
      </div>
      <div class="ds-card ft-set">
        <div class="ds-h">環境音</div>
        <div id="setAmbient"></div>
        <div class="ds-bar ft-set-amb"><div class="ft-set-num"><div>音量</div>${DSUI.stepper({ value: "", min: 0, max: 100, step: 10, unit: "%", label: "音量", data: { set: "ambientVol" } })}</div>
          <button type="button" class="ds-btn sm" id="setAmbTry"><svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z"/></svg>3秒きく</button></div>
        <p class="ft-cap">集中の区切りが動いているあいだだけ流れ、休みに入ると静かに消えます。音はその場で作るので通信しません。</p>
      </div>
      <div class="ds-card ft-set">
        <div class="ds-h">AI に頼めること</div>
        <ul class="ft-ai">
          <li><b>「今日の段取りを組んで」</b><span>今日のフォーカスから、集中して進める順番と、1件ごとの最初の一歩を並べます</span></li>
          <li><b>「浮かんだことを振り分けて」</b><span>集中中に書き留めたことを、タスク・メモ・やらないに分けて反映します</span></li>
          <li><b>「今日の集中を作業ログに残して」</b><span>タスクごとの回数と、終わったあとの一言をまとめて記録します</span></li>
          <li><b>「今週の集中をふりかえって」</b><span>時間帯・タスク別の傾向と、来週の目標の案を出します</span></li>
          <li><b>「午前に2時間集中した、と記録して」</b><span>タイマーを使わなかった集中を足します</span></li>
        </ul>
      </div>`;
    chips = DSUI.chips(document.getElementById("setPresets"), { items: PRESETS.map((p) => ({ value: p.value, label: p.label })),
      onChange: (v) => { const p = PRESETS.find((x) => x.value === v); if (p) save(p.s); else draw(); } });
    root().addEventListener("change", (e) => {
      const el = e.target.closest("[data-set]"); if (!el) return;
      const k = el.dataset.set;
      if (el.type === "checkbox") return save({ [k]: el.checked });
      const n = NUMS.find((x) => x.key === k), v = Math.round(Number(el.value));
      if (!Number.isFinite(v) || v < n.min || v > n.max) { DSUI.toast(`${n.label}は ${n.min}〜${n.max}${n.unit}です`, { kind: "warn" }); return draw(); }
      save({ [k]: v });
    });
    document.getElementById("setTry").onclick = () => FA.chime("focus");
    amb = DSUI.chips(document.getElementById("setAmbient"), { items: FT.AMBIENTS.map((v) => ({ value: v, label: FAmb.NAMES[v] })),
      onChange: (v) => { if (v) { save({ ambient: v }); window.FW?.syncAmbient(true); } else draw(); } });
    document.getElementById("setAmbTry").onclick = () => {
      const S = FA.data.settings;
      if (S.ambient === "none") { DSUI.toast("環境音を選んでから試します", { kind: "warn" }); return; }
      FAmb.preview(FA.audio, S.ambient, S.ambientVol / 100);
    };
    built = true;
  }
  function save(s) {
    const running = FA.data.run.started != null;
    FA.commit((d) => FT.applySettings(d, s));
    DSUI.toast(running && ["focus", "short", "long"].some((k) => k in s) ? "保存しました。今の区切りが終わってから反映します" : "保存しました");
  }
  function draw() {
    if (!built) build();
    const S = FA.data.settings, p = presetOf(S);
    chips.set(p);
    amb.set(S.ambient);
    document.getElementById("setPresetNote").textContent = p ? PRESETS.find((x) => x.value === p).note : `自分の組み合わせ: ${S.focus}分 · 休み${S.short}分 · ${S.every}回ごとに${S.long}分`;
    for (const el of root().querySelectorAll("[data-set]")) {
      if (document.activeElement === el) continue;
      if (el.type === "checkbox") el.checked = !!S[el.dataset.set]; else el.value = S[el.dataset.set];
    }
  }

  window.FTViews = Object.assign(window.FTViews || {}, { settings: { draw: () => draw() } });
})();
