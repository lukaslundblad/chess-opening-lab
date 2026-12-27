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

// The position in words, for those who don't see the board: "White: king e1, pawns a2 and b2."
export function positionText(chess) {
  const sides = { w: new Map(), b: new Map() };
  for (const type of "kqrbnp") for (const color of "wb") sides[color].set(type, []);
  for (const piece of chess.board().flat()) if (piece) sides[piece.color].get(piece.type).push(piece.square);
  const listed = (squares) => (squares.length > 1 ? `${squares.slice(0, -1).join(", ")} and ${squares.at(-1)}` : squares[0]);
  const side = (types) =>
    [...types].filter(([, squares]) => squares.length)
      .map(([type, squares]) => `${PIECES[type]}${squares.length > 1 ? "s" : ""} ${listed(squares)}`).join(", ");
  return `Chess board. White: ${side(sides.w)}. Black: ${side(sides.b)}.`;
}

// `chess` is a chess.js game; its last move is marked. A `playable` board has buttons for
// squares, with the `targets` of the `selected` piece marked. With a `cursor`, it has the
// buttons also while it isn't playable, so that the keyboard keeps its place on the board: Tab
// goes to that square, and the arrow keys from there. `arrows` are drawn on top.
export function boardHtml(chess, options = {}) {
  const { flipped, playable, cursor, selected, targets, hint, coordinates = true, kind = "", arrows } = options;
  const last = chess.history({ verbose: true }).at(-1);
  const buttons = playable || cursor;
  const start = cursor ?? (flipped ? "h8" : "a1");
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
    const name = [
      `${square}${piece ? ` ${pieceName(piece).replace("-", " ")}` : ""}`,
      targets?.has(square) ? "can move here" : "",
      hint === square ? "hint" : "",
    ].filter(Boolean).join(", ");
    const inside =
      (piece ? `<svg viewBox="0 0 45 45" aria-hidden="true"><use href="pieces.svg#${pieceName(piece)}"/></svg>` : "") +
      (coordinates && row === 7 ? `<i class="file" data-text="${file}"></i>` : "") +
      (coordinates && column === 0 ? `<i class="rank" data-text="${rank}"></i>` : "");
    out += buttons
      ? `<button type="button" class="${classes.join(" ")}" data-square="${square}" aria-label="${name}" tabindex="${square === start ? 0 : -1}"${selected === square ? ' aria-pressed="true"' : ""}${playable ? "" : ' aria-disabled="true"'}>${inside}</button>`
      : `<div class="${classes.join(" ")}">${inside}</div>`;
  }
  const names = ["board", playable ? "playable" : "", kind].filter(Boolean).join(" ");
  const label = buttons
    ? 'role="group" aria-label="Chess board. The arrow keys move between the squares."'
    : `role="img" aria-label="${positionText(chess)}"`;
  const played = last ? ` data-last="${last.color === "w" ? "White" : "Black"} played ${last.san}"` : "";
  return `<div class="${names}" ${kind ? 'aria-hidden="true"' : `${label}${played}`}>${out}${arrows ? arrowsHtml(arrows, flipped) : ""}</div>`;
}
