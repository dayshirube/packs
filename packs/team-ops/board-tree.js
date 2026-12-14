"use strict";

// 配置用の親を1つ選ぶ。別の枝へのつながりは関連線として残す。
function boardTree(board) {
  const cards = new Map(board.cards.map(c => [c.id, c]));
  const adjacent = new Map(board.cards.map(c => [c.id, []]));
  for (const [a, b] of board.links) {
    if (!cards.has(a) || !cards.has(b) || a === b) continue;
    adjacent.get(a).push(b); adjacent.get(b).push(a);
  }
  const children = new Map(), parent = new Map(), positions = new Map(), roots = [];
  const first = cards.get(board.rootId) || board.cards.find(c => c.kind === "chat") || board.cards[0];
  for (const c of [first, ...board.cards]) {
    if (!c || parent.has(c.id)) continue;
    roots.push(c.id);
    const queue = [c.id];
    parent.set(c.id, null);
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i], next = [];
      for (const child of adjacent.get(id)) {
        if (parent.has(child)) continue;
        parent.set(child, id); next.push(child); queue.push(child);
      }
      children.set(id, next);
    }
  }
  let row = 0;
  function place(id, depth) {
    const childRows = children.get(id).map(child => place(child, depth + 1));
    const center = childRows.length ? (childRows[0] + childRows.at(-1)) / 2 : row++;
    positions.set(id, { x: 24 + depth * (cardWidth + 48), y: 32 + center * (cardHeight + 36) });
    return center;
  }
  for (const id of roots) { place(id, 0); row += 0.35; }
  return { positions, parent, first: first?.id };
}
