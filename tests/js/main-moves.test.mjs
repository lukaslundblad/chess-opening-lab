// Tests for the positions with more than one answer, and the Main Move in them.
import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "../../src/chess_opening_lab/web/chess.mjs";
import { findChoices, isSurprise, positionsOf, withOwnMoves, allMains, loadMains } from "../../src/chess_opening_lab/web/main-moves.mjs";

const opening = (colour, ...lines) => ({
  id: colour,
  colour,
  lines: lines.map((moves, i) => ({ id: `${i}`, name: "", moves: moves.split(" ") })),
});
const game = (time, colour, outcome, moves) => [time, colour, outcome, "X", "", moves];

test("only the Player's own answers are a choice", () => {
  assert.deepEqual(findChoices([opening("white", "d4 d5 c4", "d4 Nf6 c4")], [], 0), []);
  const [choice, ...others] = findChoices([opening("black", "d4 d5 c4 e6"), opening("black", "d4 Nf6")], [], 0);
  assert.equal(others.length, 0);
  assert.deepEqual(choice.moves, ["d4"]);
  assert.deepEqual(choice.options.map((o) => [o.san, o.lines, o.score]), [["d5", 1, null], ["Nf6", 1, null]]);
});

test("a position is the same by another move order, and its Games are counted together", () => {
  const openings = [opening("black", "d4 e6 c4 d5 Nc3 Nf6", "c4 e6 d4 f5")];
  const games = [
    game(9, "b", "win", "d4 e6 c4 f5 Nc3"),
    game(9, "b", "loss", "c4 e6 d4 f5"),
    game(9, "b", "draw", "d4 e6 c4 d5"),
    game(9, "w", "win", "d4 e6 c4 d5"),
    game(1, "b", "win", "d4 e6 c4 d5"),
    game(9, "b", "win", "d4 e6 c4"),
  ];
  const [choice] = findChoices(openings, games, 5);
  assert.deepEqual(choice.options, [
    { san: "f5", lines: 1, games: 2, score: 0.5 },
    { san: "d5", lines: 1, games: 1, score: 0.5 },
  ]);
});

test("the positions met most come first", () => {
  const openings = [opening("white", "d4 d5 c4", "d4 d5 Nf3", "e4 e5 Nf3", "e4 e5 f4")];
  const games = [game(9, "w", "win", "e4 e5 Nf3"), game(9, "w", "win", "e4 e5 d4"), game(9, "w", "win", "d4 d5 c4")];
  assert.deepEqual(findChoices(openings, games, 0).map((c) => c.moves.join(" ")), ["", "e4 e5", "d4 d5"]);
});

test("a line is a Surprise when it leaves the Main Move, but not in the opponent's positions", () => {
  const mains = { [positionsOf(["d4", "d5"])[1]]: "Nf6" };
  assert.equal(isSurprise("black", ["d4", "d5"], mains), true);
  assert.equal(isSurprise("black", ["d4", "Nf6"], mains), false);
  assert.equal(isSurprise("black", ["e4", "e6"], mains), false);
  assert.equal(isSurprise("white", ["d4", "d5"], mains), false);
  assert.equal(isSurprise("black", ["d4", "d5"], {}), false);
});

test("a Main Move that no line has gets a line that ends with it", () => {
  const lines = opening("white", "d4 d5 c4 e6", "d4 d5 c4 c6");
  const mains = { [positionsOf(["d4", "d5", "Nf3"])[2]]: "Nf3" };
  const [own] = withOwnMoves([lines], mains);
  assert.deepEqual(own.lines.map((l) => l.moves.join(" ")), ["d4 d5 c4 e6", "d4 d5 c4 c6", "d4 d5 Nf3"]);
  assert.equal(own.lines[2].own, true);
  assert.equal(lines.lines.length, 2);
  const has = opening("white", "d4 d5 c4", "d4 d5 Nf3 Nf6");
  assert.equal(withOwnMoves([has], mains)[0], has);
  // A line of another opening is enough.
  assert.equal(withOwnMoves([lines, has], mains)[0], lines);
  // It is a choice like any other, so it can be undone.
  assert.deepEqual(findChoices([own], [], 0)[0].options.map((o) => o.san), ["c4", "Nf3"]);
});

test("a choice comes before a habit, and both can be missing", async (t) => {
  const answers = { "api/main-moves": { mains: { a: "Ng8" } }, "usual-moves.json": { a: "Nfd7", b: "c5" } };
  const mock = t.mock.method(globalThis, "fetch", async (url) => ({ ok: true, json: async () => answers[url] }));
  assert.deepEqual(allMains(await loadMains()), { a: "Ng8", b: "c5" });
  mock.mock.mockImplementation(async () => { throw new TypeError("offline"); });
  assert.deepEqual(await loadMains(), { chosen: {}, usual: {} });
});

test("lines that share their first moves have the same positions as when each is played alone", () => {
  const lines = ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O", "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6", "e4 e5 Nf3", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7"];
  for (const line of lines) {
    const moves = line.split(" ");
    const chess = new Chess();
    const alone = moves.map((san) => {
      const position = chess.fen().split(" ").slice(0, 3).join(" ");
      chess.move(san);
      return position;
    });
    assert.deepEqual(positionsOf(moves), alone);
  }
  assert.deepEqual(positionsOf([]), []);
  assert.throws(() => positionsOf(["e4", "e4"]));
});
