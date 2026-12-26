// Draws a position as a board, for My openings and for the Previews on every page.
// The look is in board.css.

export const PIECES = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const pieceName = (piece) => `${piece.color === "w" ? "white" : "black"}-${PIECES[piece.type]}`;

// Arrows: { from, to, kind }. Without a kind, such as "bad", several of them are numbered in
// the order of the list. The board is 8 by 8 units.
function arrowsHtml(arrows, flipped) {
  const centre = (square) => {
    const x = square.charCodeAt(0) - 97;
    const y = 8 - Number(square[1]);
    return flipped ? [7.5 - x, 7.5 - y] : [x + 0.5, y + 0.5];
  };
  const lines = arrows.map(({ from, to, kind }) => {
    const [x, y] = centre(from);
    const [u, v] = centre(to);
    const length = Math.hypot(u - x, v - y);
    const [dx, dy] = [(u - x) / length, (v - y) / length];
    const [hx, hy] = [u - dx * 0.4, v - dy * 0.4];
    return `<g class="${kind ?? ""}"><line x1="${x}" y1="${y}" x2="${hx}" y2="${hy}"/>
      <polygon points="${u},${v} ${hx - dy * 0.25},${hy + dx * 0.25} ${hx + dy * 0.25},${hy - dx * 0.25}"/></g>`;
  });
  const numbers = (arrows.length > 1 && arrows.every((a) => !a.kind) ? arrows : []).map(({ to }, i) => {
    const [x, y] = centre(to);
    return `<circle cx="${x}" cy="${y}" r=".25"/><text x="${x}" y="${y + 0.14}">${i + 1}</text>`;
  });
  return `<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">${lines.join("")}${numbers.join("")}</svg>`;
}

// `chess` is a chess.js game; its last move is marked. A `playable` board has buttons for
// squares, with the `targets` of the `selected` piece marked. `arrows` are drawn on top.
export function boardHtml(chess, options = {}) {
  const { flipped, playable, selected, targets, hint, coordinates = true, kind = "", arrows } = options;
  const last = chess.history({ verbose: true }).at(-1);
  let out = "";
  for (let i = 0; i < 64; i++) {
    const row = Math.floor(i / 8);
    const column = i % 8;
    const file = "abcdefgh"[flipped ? 7 - column : column];
    const rank = flipped ? row + 1 : 8 - row;
    const square = `${file}${rank}`;
    const piece = chess.get(square);
    const classes = ["square"];
    if ((row + column) % 2) classes.push("dark");
    if (last && (last.from === square || last.to === square)) classes.push("last");
    if (selected === square) classes.push("selected");
    if (targets?.has(square)) classes.push("target");
    if (hint === square) classes.push("hint");
    const inside =
      (piece ? `<svg viewBox="0 0 45 45" aria-hidden="true"><use href="pieces.svg#${pieceName(piece)}"/></svg>` : "") +
      (coordinates && row === 7 ? `<i class="file">${file}</i>` : "") +
      (coordinates && column === 0 ? `<i class="rank">${rank}</i>` : "");
    out += playable
      ? `<button type="button" class="${classes.join(" ")}" data-square="${square}" aria-label="${square}${piece ? ` ${pieceName(piece).replace("-", " ")}` : ""}">${inside}</button>`
      : `<div class="${classes.join(" ")}">${inside}</div>`;
  }
  const names = ["board", playable ? "playable" : "", kind].filter(Boolean).join(" ");
  return `<div class="${names}" ${kind ? 'aria-hidden="true"' : ""}>${out}${arrows ? arrowsHtml(arrows, flipped) : ""}</div>`;
}
