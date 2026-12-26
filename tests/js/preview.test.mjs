// Tests for the Previews: reading the marked moves and placing the small board.
import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "../../src/chess_opening_lab/web/chess.mjs";
import { boardHtml } from "../../src/chess_opening_lab/web/board.mjs";
import { bareMove, floatingPlace, previewPosition } from "../../src/chess_opening_lab/web/preview.mjs";

test("a word's move number is left out", () => {
  assert.deepEqual(["2.d5", "1...c5", "e6", "10.O-O+"].map(bareMove), ["d5", "c5", "e6", "O-O+"]);
});

test("the position is the one after the moves before it and those up to the move", () => {
  const start = (fen) => fen.split(" ")[0];
  const after = previewPosition(Chess, { before: "d4 c5" }, ["d5", "e6"]);
  assert.equal(start(after.fen()), "rnbqkbnr/pp1p1ppp/4p3/2pP4/8/8/PPP1PPPP/RNBQKBNR");
  const endgame = previewPosition(Chess, { before: "", fen: "8/8/4k3/8/8/4K3/4P3/8 w - - 0 1" }, ["Kd4"]);
  assert.equal(start(endgame.fen()), "8/8/4k3/8/3K4/8/4P3/8");
});

test("moves that can't be played show nothing", () => {
  assert.equal(previewPosition(Chess, { before: "d4" }, ["Checkmate"]), null);
});

test("the small board goes under the move, above it near the bottom, and stays on screen", () => {
  const view = { width: 1000, height: 800 };
  assert.deepEqual(floatingPlace({ left: 300, top: 100, bottom: 120 }, 240, view), { top: 130, left: 300 });
  assert.deepEqual(floatingPlace({ left: 300, top: 700, bottom: 720 }, 240, view), { top: 450, left: 300 });
  assert.equal(floatingPlace({ left: 950, top: 100, bottom: 120 }, 240, view).left, 750);
});

test("a board marks its last move and turns for Black", () => {
  const chess = previewPosition(Chess, { before: "" }, ["e4"]);
  const squares = (html) => html.match(/<div class="square[^>]*>/g);
  const white = squares(boardHtml(chess, { kind: "preview" }));
  const black = squares(boardHtml(chess, { kind: "preview", flipped: true }));
  assert.equal(white.length, 64);
  assert.match(white[36], /last/); // e4: the fifth square of the fifth row
  assert.match(white[52], /last/); // e2
  assert.deepEqual(black.map((s) => s.includes("last")), white.map((s) => s.includes("last")).reverse());
});
