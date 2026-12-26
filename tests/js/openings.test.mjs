// Tests for the rules behind the My openings page.
import test from "node:test";
import assert from "node:assert/strict";
import {
  addLine,
  commonMoves,
  isPlayersTurn,
  judgeMove,
  fullLabel,
  lineLabel,
  lineTree,
  mergeImport,
  openingTree,
  nodeLabel,
  parsePgn,
  pruneNotes,
  removeLine,
  shuffled,
  toPgn,
  typicalMoves,
} from "../../src/chess_opening_lab/web/openings-model.mjs";

const moves = (text) => text.split(" ");
const line = (id, text, name = "") => ({ id, name, moves: moves(text) });
const parsed = (text) => parsePgn(text).lines.map((l) => l.moves.join(" "));

test("plain moves are one line, with or without move numbers and spaces", () => {
  for (const text of ["1.e4 c6 2.d4 d5", "1. e4 c6 2. d4 d5 *", "e4 c6 d4 d5", "1 e4 c6 2 d4 d5"]) {
    assert.deepEqual(parsed(text), ["e4 c6 d4 d5"]);
  }
});

test("each variation becomes a line, also nested ones", () => {
  assert.deepEqual(parsed("1.e4 c6 (1...e5 2.Nf3 (2.f4 exf4) 2...Nc6) 2.d4 d5"), [
    "e4 c6 d4 d5",
    "e4 e5 Nf3 Nc6",
    "e4 e5 f4 exf4",
  ]);
});

test("comments become Notes, without Lichess's arrows and clocks", () => {
  const { notes } = parsePgn(
    "{Start} 1.e4 {[%cal Ge2e4] Take\nspace} c6 $1 ({Open game} 1...e5) 2.d4! {[%clk 0:01:00]} d5 ; solid\n",
  );
  assert.deepEqual(notes, { "": "Start", e4: "Take space", "e4 e5": "Open game", "e4 c6 d4 d5": "solid" });
});

test("every chapter of a study is read, with its name on its first line", () => {
  const { lines } = parsePgn(
    '[Event "Study"]\n[ChapterName "Advance"]\n\n1.e4 c6 2.d4 d5 3.e5 (3.exd5 cxd5) *\n\n[ChapterName "Fantasy"]\n\n1.e4 c6 2.d4 d5 3.f3 *',
  );
  assert.deepEqual(
    lines.map((l) => [l.name, l.moves.at(-1)]),
    [["Advance", "e5"], ["", "cxd5"], ["Fantasy", "f3"]],
  );
});

test("text that isn't playable says what is wrong", () => {
  assert.throws(() => parsePgn("1.e4 e5 2.Nf6"), /“Nf6” can't be played after 1\.\.\.e5/);
  assert.throws(() => parsePgn("hello"), /as the first move/);
  assert.throws(() => parsePgn("1.e4 (1.d4"), /without a “\)”/);
  assert.throws(() => parsePgn("  "), /no moves/);
  assert.throws(() => parsePgn('[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]\n\n1.Ka2'), /middle of a game/);
});

test("imports stay within what the Worker stores", () => {
  const shuffle = Array(31).fill("Nf3 Nf6 Ng1 Ng8").join(" ");
  assert.equal(parsePgn(shuffle).lines[0].moves.length, 120);
  assert.equal(parsePgn(`1.e4 {${"x".repeat(2000)}}`).notes.e4.length, 1000);
});

test("a downloaded PGN gives the same lines and Notes back", () => {
  const opening = {
    id: "a",
    version: 1,
    name: 'My "Caro"',
    colour: "black",
    lines: [line("1", "e4 c6 d4 d5 e5 Bf5", "Advance"), line("2", "e4 c6 Nc3 d5", "Two Knights")],
    notes: { "": "Solid", "e4 c6": "Prepares d5", "e4 c6 d4 d5 e5 Bf5": "Outside the chain" },
  };
  const back = parsePgn(toPgn(opening));
  assert.deepEqual(back.lines, opening.lines.map(({ name, moves: m }) => ({ name, moves: m })));
  assert.deepEqual(back.notes, opening.notes);
});

test("a longer line extends the one it continues, and a covered one adds nothing", () => {
  const lines = [line("1", "e4 c6 d4", "Caro")];
  const opening = { lines, names: {}, notes: {} };
  const longer = addLine(opening, moves("e4 c6 d4 d5"), "Advance");
  assert.deepEqual(longer.opening.lines, [line("1", "e4 c6 d4 d5", "Advance")]);
  assert.deepEqual(longer.opening.names, { "e4 c6 d4": "Caro" });
  assert.equal(longer.id, "1");
  assert.equal(addLine(opening, moves("e4 c6")).added, false);
  assert.equal(addLine(opening, moves("e4 e5")).opening.lines.length, 2);
  const named = addLine(longer.opening, moves("e4 c6"), "Main");
  assert.equal(named.added, true);
  assert.deepEqual(named.opening.names, { "e4 c6 d4": "Caro", "e4 c6": "Main" });
});

// Two lines that share six moves, and one that goes on from the end of the first.
const KINDER = "e4 e6 d4 d5 Nc3 Nf6 e5 Ng8 f4 c5 Nf3 Nh6";
const FRENCH = {
  lines: [line("a", `${KINDER} Be3 Nf5 Bf2 Nc6 Bb5`), line("b", `${KINDER} Bd3 Nc6`, "Long"), line("c", `${KINDER} Be3 Nf5 Bf2 Nc6 Be2`)],
  names: { [`${KINDER} Be3 Nf5 Bf2 Nc6`]: "Kinder Surprise" },
  notes: {},
};
const outline = (opening, nodes = lineTree(opening)) =>
  nodes.map((n) => [nodeLabel(opening, n), n.from, n.to, ...outline(opening, n.children)]);

test("lines that start with the same moves are grouped, so the moves appear once", () => {
  assert.deepEqual(outline(FRENCH), [
    ["Shared moves", 0, 12, ["Kinder Surprise", 12, 16, ["Line with 9.Bb5", 16, 17], ["Line with 9.Be2", 16, 17]], ["Long", 12, 14]],
  ]);
  assert.equal(fullLabel(FRENCH, "c"), "Kinder Surprise: Line with 9.Be2");
  assert.equal(fullLabel(FRENCH, "b"), "Long");
  assert.deepEqual(outline({ lines: [line("1", "e4 c6")] }), [["Main line", 0, 2]]);
  const two = { lines: [line("1", "e4 c6"), line("2", "d4 d5"), line("3", "d4 Nf6")] };
  assert.deepEqual(outline(two), [
    ["Line with 1.e4", 0, 2],
    ["Lines with 1.d4", 0, 1, ["Line with 1...d5", 1, 2], ["Line with 1...Nf6", 1, 2]],
  ]);
});

test("named Variations are listed first with all their moves, and the rest after them", () => {
  const shown = (lines, names) => outline({ lines, names }, openingTree({ lines, names }));
  const kinder = { [`${KINDER} Be3 Nf5 Bf2 Nc6`]: "Kinder Surprise" };
  const inside = ["Kinder Surprise", 0, 16, ["Line with 9.Bb5", 16, 17], ["Line with 9.Be2", 16, 17]];
  assert.deepEqual(shown(FRENCH.lines, kinder), [inside, ["Long", 0, 14]]);
  const unnamed = { ...FRENCH.lines[1], name: "" };
  assert.deepEqual(shown([FRENCH.lines[0], unnamed, FRENCH.lines[2]], kinder), [inside, ["Line with 7.Bd3", 0, 14]]);
  assert.deepEqual(shown([...FRENCH.lines, line("d", "e4 c5")], kinder), [
    inside,
    ["Other lines", 0, 1, ["Long", 1, 14], ["Line with 1...c5", 1, 2]],
  ]);
  assert.deepEqual(openingTree({ ...FRENCH, names: {} }), lineTree({ ...FRENCH, names: {} }));
});

test("a named Variation is a step of its own, also with a single line in it", () => {
  const opening = addLine({ lines: [line("1", KINDER, "Kinder")], notes: {} }, moves(`${KINDER} Be3`)).opening;
  assert.deepEqual(outline(opening), [["Kinder", 0, 12, ["Line with 7.Be3", 12, 13]]]);
});

test("removing the last line of a named Variation keeps the Variation's own moves", () => {
  const one = removeLine(FRENCH, "a");
  assert.deepEqual(one.lines.map((l) => l.id), ["b", "c"]);
  assert.deepEqual(one.names, FRENCH.names);
  const none = removeLine(one, "c");
  assert.deepEqual(none.lines[1], line("c", `${KINDER} Be3 Nf5 Bf2 Nc6`, "Kinder Surprise"));
  assert.deepEqual(none.names, {});
  assert.deepEqual(removeLine(none, "c").lines.map((l) => l.id), ["b"]);
});

test("importing keeps the Notes already written", () => {
  const opening = { id: "a", lines: [line("1", "e4 c6")], notes: { e4: "mine" } };
  const merged = mergeImport(opening, parsePgn("1.e4 {theirs} e5 {new}"));
  assert.equal(merged.lines.length, 2);
  assert.deepEqual(merged.notes, { e4: "mine", "e4 e5": "new" });
});

test("Notes go when no line reaches their position", () => {
  const notes = { "": "a", e4: "b", "e4 e5": "c" };
  assert.deepEqual(pruneNotes([line("1", "e4 c6")], notes), { "": "a", e4: "b" });
});

test("unnamed lines are called after the move where they branch off", () => {
  const lines = [line("1", "e4 c6 d4 d5 e5"), line("2", "e4 c6 d4 d5 exd5"), line("3", "e4 e5", "Open")];
  assert.deepEqual(lines.map((_, i) => lineLabel(lines, i)), ["Main line", "Line with 3.exd5", "Open"]);
  assert.deepEqual(commonMoves(lines), ["e4"]);
  assert.deepEqual(commonMoves([]), []);
});

test("Practice asks for the Player's moves and knows moves from their other lines", () => {
  const lines = [line("1", "e4 c6 d4 d5"), line("2", "e4 e5"), line("3", "d4 g6")];
  assert.equal(isPlayersTurn("white", 0), true);
  assert.equal(isPlayersTurn("black", 0), false);
  assert.equal(judgeMove(lines, lines[0], 1, "c6"), "right");
  assert.equal(judgeMove(lines, lines[0], 1, "e5"), "other-line");
  assert.equal(judgeMove(lines, lines[0], 1, "g6"), "wrong");
  assert.deepEqual(shuffled([1, 2, 3], () => 0).sort(), [1, 2, 3]);
});

test("an opening is shown where most of its lines still agree, whatever the others do", () => {
  const lines = [line("1", "d4 e6 e4 d5"), line("2", "e4 e6 d4"), line("3", "e4 e6 Nf3")];
  assert.deepEqual(typicalMoves({ lines }), ["e4", "e6"]);
  assert.deepEqual(typicalMoves({ lines: [] }), []);
});
