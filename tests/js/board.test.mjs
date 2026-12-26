// Tests for the numbered arrows on a board.
import test from "node:test";
import assert from "node:assert/strict";
import { boardHtml } from "../../src/chess_opening_lab/web/board.mjs";
import { Chess } from "../../src/chess_opening_lab/web/chess.mjs";

test("arrows are numbered in their order, and turn with the board", () => {
  const arrows = [{ from: "e2", to: "e4" }, { from: "g1", to: "f3" }];
  const white = boardHtml(new Chess(), { arrows });
  assert.match(white, /<line x1="4.5" y1="6.5"/);
  assert.match(white, /<text x="4.5" y="4.64">1<\/text>.*<text x="5.5" y="5.64">2<\/text>/s);
  assert.match(boardHtml(new Chess(), { arrows, flipped: true }), /<line x1="3.5" y1="1.5"/);
  assert.doesNotMatch(boardHtml(new Chess()), /arrows/);
});
