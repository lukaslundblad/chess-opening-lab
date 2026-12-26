// Tests for the search on the My openings page.
import test from "node:test";
import assert from "node:assert/strict";
import {
  findGames,
  findKnown,
  frequentLines,
  parseKnownLines,
  readQuery,
  splitName,
} from "../../src/chess_opening_lab/web/openings-search.mjs";

const KNOWN = parseKnownLines(
  "eco\tname\tpgn\n" +
    "E00\tCatalan Opening\t1. d4 Nf6 2. c4 e6 3. g3\n" +
    "E04\tCatalan Opening: Open Defense\t1. d4 Nf6 2. c4 e6 3. g3 d5 4. Bg2 dxc4\n" +
    "D70\tGrünfeld Defense\t1. d4 Nf6 2. c4 g6 3. g3 d5\n",
);
const game = (moves, extra = {}) => ({
  time: 1,
  colour: "white",
  outcome: "win",
  opponent: "Magnus",
  opening: "Catalan Opening",
  moves: moves.split(" "),
  ...extra,
});
const names = (query) => findKnown(KNOWN, readQuery(query)).map((l) => l.name);

test("named lines are read without move numbers", () => {
  assert.deepEqual(KNOWN[0], { eco: "E00", name: "Catalan Opening", moves: ["d4", "Nf6", "c4", "e6", "g3"] });
  assert.deepEqual(splitName("A: B, C: D"), { opening: "A", line: "B, C: D" });
});

test("words match names, whole words first, and accents don't matter", () => {
  assert.deepEqual(names("catalan open"), ["Catalan Opening: Open Defense", "Catalan Opening"]);
  assert.deepEqual(names("grunfeld"), ["Grünfeld Defense"]);
  assert.deepEqual(names("E04"), ["Catalan Opening: Open Defense"]);
  assert.deepEqual(names(""), []);
});

test("moves match lines that start with them", () => {
  assert.deepEqual(readQuery("1.d4 Nf6 2.c4").moves, ["d4", "Nf6", "c4"]);
  assert.deepEqual(names("1.d4 Nf6 2.c4 g6"), ["Grünfeld Defense"]);
  assert.equal(names("d4").length, 3);
});

test("Games are found by opponent, opening or moves, the newest first", () => {
  const games = [game("d4 d5"), game("d4 Nf6", { time: 2 }), game("e4 c5", { opponent: "Hikaru", opening: "Sicilian" })];
  assert.deepEqual(findGames(games, readQuery("magnus")).map((g) => g.time), [2, 1]);
  assert.equal(findGames(games, readQuery("sicilian hikaru")).length, 1);
  assert.equal(findGames(games, readQuery("1.d4 d5")).length, 1);
});

test("the most played lines go on while at least half of their Games agree", () => {
  const start = "e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7";
  const games = [
    game(`${start} f4 c5 Nf3`),
    game(`${start} f4 c5 Nf3`, { outcome: "loss" }),
    game(`${start} f4 c5 dxc5`, { outcome: "draw" }),
    game(`${start} Nf3 c5`, { outcome: "loss" }),
    game(`${start} f4 c5 Nf3`, { colour: "black" }),
    game("e4 e6"),
  ];
  const lines = frequentLines(games);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].moves.join(" "), `${start} f4 c5`);
  assert.equal(lines[0].games, 4);
  assert.equal(lines[0].score, 0.375);
  assert.equal(lines[0].colour, "white");
});
