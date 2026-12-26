// Tests for the Lessons: which line has one, and what Practice makes of it.
import test from "node:test";
import assert from "node:assert/strict";
import {
  beforeText, costOf, reasonOf, lessonBook, lessonTitle, loadLessons, practiceItem, practiceKey, teaches,
} from "../../src/chess_opening_lab/web/lessons.mjs";
import { BISHOP_LESSON, SLAV } from "./lesson-data.mjs";

const BOOK = lessonBook([BISHOP_LESSON]);
const [LINE] = SLAV.lines;

test("a line with a Lesson is practised from the Lesson's start, and shown first when it is new", () => {
  const item = practiceItem(SLAV, LINE, BOOK, {});
  assert.deepEqual([item.key, item.line.start, item.line.moves.length, item.learn], [BISHOP_LESSON.key, 5, 9, true]);
  assert.equal(item.line.id, "a");
  assert.equal(practiceItem(SLAV, LINE, BOOK, { [item.key]: { level: 0 } }).learn, false);
  // A known move that went wrong in a Game is asked for again.
  assert.equal(practiceItem(SLAV, LINE, BOOK, {}, 3).line.start, 3);
  assert.equal(lessonTitle(item), "Slav Defense: after 3...Bf5");
});

test("a line without a Lesson is practised as it is", () => {
  const item = practiceItem(SLAV, LINE, new Map(), {});
  assert.deepEqual([item.key, item.line, item.learn], ["line:white:d4 d5 c4 c6 Nc3", LINE, undefined]);
  assert.equal(practiceKey("black", LINE, BOOK), "line:black:d4 d5 c4 c6 Nc3");
  assert.equal(lessonTitle(item), "Slav Defense");
});

test("a frequent line without a Lesson teaches nothing, but a Saved Line does", () => {
  const other = { id: "b", name: "", moves: ["d4", "d5", "c4", "e6", "Nf3"] };
  assert.equal(teaches(SLAV, LINE, BOOK), true);
  assert.equal(teaches(SLAV, other, BOOK), false);
  assert.equal(teaches({ ...SLAV, id: "mine" }, other, BOOK), true);
  // Nothing is hidden when the Lessons couldn't be loaded.
  assert.equal(teaches(SLAV, other, new Map()), true);
});

test("a step says why, who chose it, and what the Player did before", () => {
  const [first, second] = BISHOP_LESSON.steps;
  assert.equal(reasonOf(first), "attacks the pawn on b7");
  assert.equal(reasonOf(second), "is Stockfish's choice");
  assert.equal(beforeText(first), "You played Nf3 here in 7 of 13 games, and it is 0.8 pawns worse.");
  assert.equal(beforeText({ ...first, cost: 10 }), "You played Nf3 here in 7 of 13 games.");
  assert.equal(beforeText(second), "");
  assert.equal(costOf(BISHOP_LESSON), 525);
  assert.equal(costOf(undefined), 0);
});

test("without a connection there are no Lessons, and Practice goes on", async () => {
  globalThis.fetch = async () => { throw new Error("offline"); };
  assert.equal((await loadLessons()).size, 0);
  globalThis.fetch = async () => Response.json([BISHOP_LESSON]);
  assert.equal((await loadLessons()).get("white:d4 d5 c4 c6 Nc3").met, 40);
});
