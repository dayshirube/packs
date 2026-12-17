/* 今日の画面の欄: 今日の集中・目標・続けた日数と、動いているタイマーの残り。押すと集中タイマーの画面を開く。 */
"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const label = (min) => min >= 60 ? `${Math.floor(min / 60)}時間${min % 60 ? `${min % 60}分` : ""}` : `${min}分`;
  const mmss = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${FT.pad(s % 60)}`; };
  let data = null;

  function paint() {
    if (!data) return;
    const today = DSUI.date.today(), x = FT.byDay(data).get(today) || { n: 0, min: 0 };
    const goal = data.settings.goal, run = data.run, now = Date.now();
    $("todayMin").textContent = label(x.min);
    $("todayN").textContent = `${x.n} / ${goal}回`;
    $("goalBar").style.width = `${Math.min(100, 100 * x.n / Math.max(1, goal))}%`;
    const streak = FT.streak(data, today);
    const plan = data.plan.date === today ? data.plan.items : [];
    const left = plan.filter((it) => FT.planDone(data, it, today) < it.rounds);
    $("note").textContent = plan.length ? (left.length ? `段取り ${plan.length - left.length}/${plan.length} · 次は「${left[0].intent || left[0].title}」` : "今日の段取りを終えました")
      : x.n >= goal ? "今日の目標を達成しました" : streak ? `${streak}日つづけて集中しています` : "1回25分から。タスクを選んで始めます";
    const live = FT.running(run) && run.end > now;
    const state = $("state");
    state.classList.toggle("on", live);
    state.textContent = live ? `${run.phase === "focus" ? "集中中" : "休憩中"} 残り ${mmss(run.end - now)}${run.intent || run.title ? `・${run.intent || run.title}` : ""}`
      : FT.paused(run) ? "一時停止中" : "";
    $("open").textContent = live || FT.paused(run) ? "タイマーを開く" : "集中をはじめる";
  }

  async function load() {
    try { data = FT.normalize(await DayShirube.call("store.get")); } catch { data = data || FT.normalize(null); }
    paint();
    $("card").setAttribute("aria-busy", "false");
  }

  addEventListener("DOMContentLoaded", async () => {
    DSUI.theme();   // 本体の色・明暗・文字の大きさを受け取る
    $("open").onclick = () => DayShirube.call("ui.openScreen", { route: "focus-timer" }).catch(() => {});
    await load();
    DayShirube.call("ui.resize", { height: document.documentElement.scrollHeight }).catch(() => {});
    setInterval(paint, 1000);
    setInterval(load, 30000);   // 集中タイマーの画面で始めた・終えたものを拾う
  });
})();
