// Tests for the Line Finder on My openings: which Saved Lines fit the moves played.
import test from "node:test";
import assert from "node:assert/strict";
import { findLine, linesWith, nameFinder, nextMoves, sharedLabel } from "../../src/chess_opening_lab/web/line-finder.mjs";

const moves = (text) => text.split(" ").filter(Boolean);
const line = (id, text, name = "") => ({ id, name, moves: moves(text) });
const FRENCH = {
  lines: [
    line("exchange", "e4 e6 d4 d5 exd5 exd5", "Exchange"),
    line("winawer", "e4 e6 d4 d5 Nc3 Bb4", "Winawer"),
    line("steinitz", "e4 e6 d4 d5 Nc3 Nf6 e5", "Steinitz"),
    line("bg5", "e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7"),
  ],
  names: { "e4 e6 d4 d5 Nc3 Nf6": "Classical" },
};
const found = (text, lineId) => {
  const { line: { id }, ply, reordered } = findLine(FRENCH, moves(text), lineId);
  return [id, ply, reordered];
};

test("a played move goes to the line that has it, and stays in the one on the board", () => {
  assert.deepEqual(found("e4 e6 d4 d5 Nc3 Bb4"), ["winawer", 6, false]);
  assert.deepEqual(found("e4 e6 d4 d5 Nc3"), ["winawer", 5, false]);
  assert.deepEqual(found("e4 e6 d4 d5 Nc3", "bg5"), ["bg5", 5, false]);
  assert.deepEqual(found("e4 e6 d4 d5 Nc3", "exchange"), ["winawer", 5, false]);
});

test("a line is also found by another move order, and nothing when no line has the position", () => {
  assert.deepEqual(found("e4 e6 Nc3 d5 d4 Nf6 e5"), ["steinitz", 7, true]);
  assert.equal(findLine(FRENCH, moves("e4 e6 Nc3")), null);
  assert.equal(findLine(FRENCH, moves("e4 e6 d4 d5 Nc3 Bb4 e5")), null);
});

test("lines are called by what they share", () => {
  const label = (text) => sharedLabel(FRENCH, linesWith(FRENCH, moves(text)));
  assert.equal(label("e4 e6 d4 d5"), "");
  assert.equal(label("e4 e6 d4 d5 Nc3 Nf6"), "Classical");
  assert.equal(label("e4 e6 d4 d5 Nc3 Bb4"), "Winawer");
  assert.equal(label("e4 e6 d4 d5 Nc3 Nf6 e5"), "Classical: Steinitz");
});

test("the next moves say which lines they lead to", () => {
  const next = (text) => nextMoves(FRENCH, moves(text)).map(({ move, lines, label }) => [move, lines, label]);
  assert.deepEqual(next("e4 e6 d4 d5"), [["3.Nc3", 3, ""], ["3.exd5", 1, "Exchange"]]);
  assert.deepEqual(next("e4 e6 d4 d5 Nc3"), [["3...Nf6", 2, "Classical"], ["3...Bb4", 1, "Winawer"]]);
  assert.deepEqual(next("e4 e6 d4 d5 Nc3 Nf6"), [["4.e5", 1, "Steinitz"], ["4.Bg5", 1, ""]]);
  assert.deepEqual(next("e4 e6 d4 d5 exd5"), [["3...exd5", 1, ""]]);
  assert.deepEqual(next("e4 e6 d4 d5 Nc3 Bb4"), []);
});

test("Lichess's name is that of the last position with one, in any move order", () => {
  const nameOf = nameFinder([
    { name: "French Defense", moves: moves("e4 e6") },
    { name: "French Defense: Paulsen Variation", moves: moves("e4 e6 d4 d5 Nc3") },
  ]);
  assert.equal(nameOf([]), "");
  assert.equal(nameOf(moves("e4 e6 Nc3")), "French Defense");
  assert.equal(nameOf(moves("e4 e6 Nc3 d5 d4 Be7")), "French Defense: Paulsen Variation");
  assert.equal(nameOf(moves("d4 d5")), "");
});
