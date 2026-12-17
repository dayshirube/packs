/* 環境音（雨・波・ブラウンノイズ・ホワイトノイズ）。音のファイルは使わず、その場でノイズから作る。
 * 集中の区切りが動いているあいだだけ鳴らし、止めたり休みに入ったりしたら静かに消す。 */
"use strict";
window.FAmb = (() => {
  const NAMES = { none: "環境音なし", rain: "雨", waves: "波", brown: "ブラウンノイズ", white: "ホワイトノイズ" };
  let ctx = null, out = null, nodes = [], timers = [], kind = "none", vol = 0.4, playing = false;

  // 2秒ぶんのノイズを作ってくり返す（white・pink・brown）
  function noise(color) {
    const n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (color === "white") d[i] = w * 0.35;
      else if (color === "brown") { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
      else { // pink（Paul Kellet の近似）
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09; b6 = w * 0.115926;
      }
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; return src;
  }
  const filter = (type, f, q = 0.7) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
  const chain = (...xs) => { for (let i = 0; i < xs.length - 1; i++) xs[i].connect(xs[i + 1]); return xs.at(-1); };

  function build() {
    stopNodes();
    out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
    if (kind === "rain") {
      const bed = noise("pink"); chain(bed, filter("highpass", 350), filter("lowpass", 7000), out); bed.start(); nodes.push(bed);
      // ぱらぱらと落ちる粒
      const drop = () => {
        if (!out) return;
        const t = ctx.currentTime, s = noise("white"), g = ctx.createGain(), f = filter("bandpass", 1800 + Math.random() * 3500, 3);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25 + Math.random() * 0.35, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        chain(s, f, g, out); s.start(t); s.stop(t + 0.07);
      };
      timers.push(setInterval(() => { if (Math.random() < 0.7) drop(); }, 45));
    } else if (kind === "waves") {
      const s = noise("brown"), lp = filter("lowpass", 700), g = ctx.createGain(); g.gain.value = 0.55;
      const lfo = ctx.createOscillator(), depth = ctx.createGain(); lfo.frequency.value = 0.085; depth.gain.value = 0.45;
      lfo.connect(depth).connect(g.gain);
      const lfo2 = ctx.createOscillator(), fdepth = ctx.createGain(); lfo2.frequency.value = 0.085; fdepth.gain.value = 450;
      lfo2.connect(fdepth).connect(lp.frequency);
      chain(s, lp, g, out); s.start(); lfo.start(); lfo2.start(); nodes.push(s, lfo, lfo2);
    } else if (kind === "brown") {
      const s = noise("brown"); chain(s, filter("lowpass", 1200), out); s.start(); nodes.push(s);
    } else if (kind === "white") {
      const s = noise("white"); chain(s, filter("lowpass", 7500), out); s.start(); nodes.push(s);
    }
  }
  function stopNodes() {
    for (const t of timers) clearInterval(t);
    for (const n of nodes) { try { n.stop(); } catch {} }
    nodes = []; timers = [];
    if (out) { try { out.disconnect(); } catch {} out = null; }
  }
  function fade(to, sec = 1.2) {
    if (!out) return;
    const t = ctx.currentTime; out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(to, t + sec);
  }
  const level = () => Math.pow(vol, 1.6) * 0.9;

  // on: 今鳴らすか。kind・volume が変わったら作り直す
  function update({ audio, on, type, volume }) {
    if (!audio) return;
    ctx = audio;
    const want = on && type !== "none";
    if (type !== kind) { const was = playing; kind = type; if (out) { stopNodes(); playing = false; } if (was && want) { build(); playing = true; fade(level()); } }
    if (volume != null && Math.abs(volume - vol) > 0.001) { vol = volume; if (playing) fade(level(), 0.3); }
    if (want && !playing) { build(); playing = true; fade(level(), 2); }
    else if (!want && playing) { playing = false; fade(0, 1.2); const o = out; setTimeout(() => { if (!playing && out === o) stopNodes(); }, 1400); }
  }
  // 設定の「試す」: 3秒だけ鳴らす
  function preview(audio, type, volume) {
    update({ audio, on: true, type, volume });
    clearTimeout(preview.t); preview.t = setTimeout(() => window.FW?.syncAmbient(true), 3500);
  }

  return Object.freeze({ NAMES, update, preview, get playing() { return playing; } });
})();
