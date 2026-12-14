"use strict";

let drawingTeamId = null;

function boardFits(team, board) {
  const candidate = board.discussionId ? packDiscussion(board) : { ...db, teams: db.teams.map(t => t === team ? { ...t, board } : t) };
  return new Blob([JSON.stringify(candidate, null, 1)]).size <= 256 * 1024;
}

function strokePoints(points) {
  return points.map(([x, y]) => `${Number(x)},${Number(y)}`).join(" ");
}

function installBoardPen(stage, team, board) {
  stage.classList.add("drawing");
  const svg = stage.querySelector("svg");
  stage.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    const pointer = e.pointerId, startCard = e.target.closest("[data-card]")?.dataset.card;
    const point = event => {
      const rect = stage.getBoundingClientRect();
      return [Math.max(0, Math.round(event.clientX - rect.left)), Math.max(0, Math.round(event.clientY - rect.top))];
    };
    const points = [point(e)], line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    svg.append(line); stage.setPointerCapture(pointer);
    function extend(event) {
      const next = point(event), last = points.at(-1);
      if (Math.hypot(next[0] - last[0], next[1] - last[1]) < 3) return;
      if (points.length >= 400) points.splice(0, points.length, ...points.filter((_, i) => i % 2 === 0));
      points.push(next); line.setAttribute("points", strokePoints(points));
    }
    stage.onpointermove = event => { if (event.pointerId === pointer) extend(event); };
    function finish() {
      stage.onpointermove = stage.onpointerup = stage.onlostpointercapture = null;
      line.remove();
    }
    stage.onlostpointercapture = finish;
    stage.onpointerup = event => {
      if (event.pointerId !== pointer) return;
      extend(event); finish();
      if (points.length < 2) return;
      const end = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-card]")?.dataset.card;
      let draft;
      if (startCard && end && startCard !== end) {
        if (board.links.some(pair => pair.includes(startCard) && pair.includes(end))) return;
        draft = {...board, links:[...board.links, [startCard, end]]};
      } else {
        draft = {...board, strokes:[...(board.strokes || []), points]};
      }
      if (!boardFits(team, draft)) { DSUI.toast("保存容量に収まりません。手描き線や画像を減らしてください。"); return; }
      Object.assign(board, draft); saveDiscussion(team,board); renderBoard();
    };
  };
}

