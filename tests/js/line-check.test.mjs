// Tests for comparing Games with the Player's lines.
import test from "node:test";
import assert from "node:assert/strict";
import { checkGame, lineBook, missingAnswers } from "../../src/chess_opening_lab/web/line-check.mjs";

const opening = (colour, ...lines) => ({
  id: colour,
  name: colour,
  colour,
  lines: lines.map((moves, i) => ({ id: `${i}`, name: "", moves: moves.split(" ") })),
});
const check = (colour, lines, moves) => checkGame(lineBook([opening(colour, ...lines)], colour), colour, moves.split(" "));

test("a Game that leaves the line on the Player's move says what the line has", () => {
  const { kind, ply, expected } = check("white", ["d4 d5 c4 e6 Nc3"], "d4 d5 c4 e6 Nf3 Nf6");
  assert.deepEqual([kind, ply, expected.map((e) => e.san)], ["left", 4, ["Nc3"]]);
  assert.equal(expected[0].opening.name, "white");
});

test("a reply that no line has is new, also when the Player's answer is odd", () => {
  const { kind, ply } = check("white", ["d4 d5 c4 e6 Nc3"], "d4 d5 c4 c6 Nc3");
  assert.deepEqual([kind, ply], ["new", 3]);
});

test("a Game can go along to the end of a line", () => {
  const { kind, ply } = check("black", ["e4 e6 d4 d5"], "e4 e6 d4 d5 e5 c5");
  assert.deepEqual([kind, ply], ["end", 4]);
  assert.equal(check("black", ["e4 e6 d4 d5"], "e4 e6").kind, "end");
});

test("another move order that comes back into a line is followed", () => {
  const { kind, ply } = check("white", ["d4 d5 c4 e6 Nc3"], "d4 e6 c4 d5 Nc3 Nf6");
  assert.deepEqual([kind, ply], ["end", 5]);
});

test("a Game that starts another way than every line is not compared, nor one without lines", () => {
  assert.equal(checkGame(new Map(), "white", ["d4", "d5"]), null);
  assert.equal(check("black", ["e4 e6 d4 d5"], "Nf3 d5"), null);
  assert.equal(check("black", ["e4 e6 d4 d5"], "e4 e5").kind, "left");
});

test("replies without an answer are counted, with what the Player usually plays", () => {
  const game = (time, outcome, moves) => [time, "w", outcome, "X", "", moves];
  const games = [
    game(9, "win", "d4 d5 c4 c6 Nc3"),
    game(9, "loss", "d4 d5 c4 c6 Nc3"),
    game(9, "win", "d4 d5 c4 c6 Nf3"),
    game(9, "win", "d4 d5 c4 dxc4 e4"),
    game(1, "win", "d4 d5 c4 dxc4 e4"),
    game(9, "win", "d4 d5 c4 e6 Nc3"),
  ];
  const missing = missingAnswers([opening("white", "d4 d5 c4 e6 Nc3")], games, 5);
  assert.deepEqual(missing, [
    { colour: "white", moves: ["d4", "d5", "c4", "c6"], games: 3, usual: { san: "Nc3", games: 2, score: 0.5 } },
  ]);
});
