// Tests for adding the Frequent Openings to the Saved Openings on My openings.
import test from "node:test";
import assert from "node:assert/strict";
import { isFrequent, removedLines, withFrequent } from "../../src/chess_opening_lab/web/openings-frequent.mjs";

const line = (id, text, name = "") => ({ id, name, moves: text.split(" ") });
const opening = (id, lines, more = {}) => ({
  id, version: 3, name: id, colour: "black", lines, names: {}, notes: {}, ...more,
});
const FRENCH = {
  id: "games-french", name: "French Defense", colour: "black", games: 20, notes: {},
  lines: [
    line("games-a", "e4 e6 d4 d5 exd5 exd5 Nf3 Nf6"),
    line("games-b", "e4 e6 d4 d5 exd5 exd5 Nc3 Nf6"),
    line("games-c", "e4 e6 d4 d5 Nc3 Nf6", "Classical Variation"),
  ],
  names: { "e4 e6 d4 d5 exd5": "Exchange Variation" },
};
const ids = (o) => o.lines.map((l) => l.id);

test("Frequent Openings come after the Saved Openings, ready for a first save", () => {
  const own = opening("caro", [line("1", "e4 c6")]);
  const all = withFrequent([own], [FRENCH], []);
  assert.equal(all[0], own);
  assert.deepEqual(all[1], { ...FRENCH, version: 0 });
  assert.deepEqual(all.map(isFrequent), [false, true]);
});

test("a line the Player already saved isn't added again, and their opening isn't changed", () => {
  const own = opening("attack", [line("1", "e4 e6 d4 d5 Nc3 Nf6 e5 Ng8")]);
  const [same, french] = withFrequent([own], [FRENCH], []);
  assert.equal(same, own);
  assert.deepEqual(ids(french), ["games-a", "games-b"]);
  // The same moves saved for the other colour are something else.
  const white = { ...own, colour: "white" };
  assert.equal(withFrequent([white], [FRENCH], [])[1].lines.length, 3);
  // Nothing left to add is no opening.
  const all = opening("all", FRENCH.lines);
  assert.deepEqual(withFrequent([all], [FRENCH], []), [all]);
});

test("one the Player has changed keeps their changes and still gets new lines", () => {
  const stored = opening("games-french", [line("games-c", "e4 e6 d4 d5 Nc3 Nf6", "Mine")], {
    name: "My French",
    notes: { "e4 e6": "Solid" },
  });
  const [french] = withFrequent([stored], [FRENCH], []);
  assert.equal(french.name, "My French");
  assert.equal(french.version, 3);
  assert.equal(french.games, 20);
  assert.deepEqual(french.notes, { "e4 e6": "Solid" });
  assert.deepEqual(french.lines.map((l) => l.moves.length), [6, 8, 8]);
  assert.equal(french.lines[0].name, "Mine");
  assert.deepEqual(french.names, FRENCH.names);
});

test("deleted lines stay deleted, also when they get longer or shorter", () => {
  const removed = removedLines([FRENCH], "black", [FRENCH.lines[0]]);
  assert.deepEqual(removed, ["black:e4 e6 d4 d5 exd5 exd5 Nf3 Nf6"]);
  assert.deepEqual(ids(withFrequent([], [FRENCH], removed)[0]), ["games-b", "games-c"]);
  for (const moves of ["e4 e6 d4 d5 exd5 exd5 Nf3 Nf6 Bd3 Bd6", "e4 e6 d4 d5 exd5 exd5"]) {
    assert.deepEqual(withFrequent([], [{ ...FRENCH, lines: [line("x", moves)] }], removed), []);
  }
  assert.deepEqual(withFrequent([], [FRENCH], ["games-french"]), []);
});

test("deleting a line of the Player's own only removes the frequent lines it covers", () => {
  const long = line("1", "e4 e6 d4 d5 Nc3 Nf6 e5 Ng8");
  assert.deepEqual(removedLines([FRENCH], "black", [long]), ["black:e4 e6 d4 d5 Nc3 Nf6"]);
  assert.deepEqual(removedLines([FRENCH], "black", [line("1", "e4 e6")]), []);
  assert.deepEqual(removedLines([FRENCH], "white", [long]), []);
});
