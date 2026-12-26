// Tests for the Practice Log, and for what Today picks from it.
import test from "node:test";
import assert from "node:assert/strict";
import { afterResult, daysLeft, isDue, knowledge, lineKeyOf, PracticeLog } from "../../src/chess_opening_lab/web/practice-log.mjs";
import { positionsOf } from "../../src/chess_opening_lab/web/main-moves.mjs";
import { lessonBook } from "../../src/chess_opening_lab/web/lessons.mjs";
import { BISHOP_LESSON, SLAV } from "./lesson-data.mjs";
import { nextUp, ownItem, planLines, progress, scoresAround, timesMet } from "../../src/chess_opening_lab/web/today.mjs";

const DAY = 86_400_000;
const EVENING = new Date(2026, 11, 24, 23, 30).getTime();
const MORNING = new Date(2026, 11, 25, 7, 0).getTime();

test("a missed line comes back the next morning", () => {
  const entry = afterResult(undefined, false, EVENING);
  assert.deepEqual(entry, { level: 0, at: EVENING, right: 0, wrong: 1, first: EVENING });
  assert.equal(isDue(entry, EVENING), false);
  assert.equal(isDue(entry, MORNING), true);
});

test("a line that stays right comes back later and later, and is known after a while", () => {
  let entry;
  let now = EVENING;
  const waits = [];
  for (let i = 0; i < 6; i += 1) {
    entry = afterResult(entry, true, now);
    waits.push(daysLeft(entry, now));
    now += waits.at(-1) * DAY;
  }
  assert.deepEqual(waits, [3, 7, 16, 35, 80, 80]);
  assert.equal(knowledge(undefined), "new");
  assert.equal(knowledge(afterResult(undefined, true, now)), "learning");
  assert.equal(knowledge(entry), "known");
});

test("doing it again on the same day doesn't count as knowing it better", () => {
  const first = afterResult(undefined, true, EVENING);
  assert.deepEqual(afterResult(first, true, EVENING), { ...first, right: 2 });
  const missed = afterResult({ level: 4, at: EVENING, right: 5, wrong: 0 }, false, EVENING);
  assert.equal(missed.level, 2);
  assert.equal(afterResult(missed, true, EVENING).level, 2);
});

test("a result is only sent once the earlier ones are known", async () => {
  const sent = [];
  let online = false;
  globalThis.fetch = async (url, init = {}) => {
    if (!online) throw new Error("offline");
    if (init.method !== "POST") return Response.json({ log: { a: { level: 3, at: 0, right: 3, wrong: 0 } } });
    sent.push(JSON.parse(init.body));
    return Response.json({});
  };
  const log = new PracticeLog();
  assert.equal(await log.record("a", true, EVENING), false);
  online = true;
  assert.equal(await log.record("a", true, EVENING), true);
  assert.deepEqual(sent, [{ a: { level: 4, at: EVENING, right: 4, wrong: 0, first: 0 } }]);
});

const opening = (id, colour, ...lines) => ({
  id,
  colour,
  lines: lines.map((moves, i) => ({ id: `${id}${i}`, name: "", moves: moves.split(" ") })),
});
const FRENCH = opening("f", "black", "e4 e6 d4 d5", "e4 e6 Nf3 d5", "e4 e6 f4 d5");
const GAMBIT = opening("g", "white", "d4 d5 c4 e6", "d4 d5 c4 c6");
const key = (o, i) => lineKeyOf(o.colour, o.lines[i].moves);
const game = (time, colour, moves) => [time, colour, "win", "X", "", moves];

test("a line is met by the Games that went along with half of it, as the same colour", () => {
  const met = timesMet(
    [FRENCH, opening("s", "black", "e4 e6 d4 d5 e5 c5")],
    [game(9, "b", "e4 e6 d4 c5"), game(9, "b", "e4 e6 Nf3 d5"), game(1, "b", "e4 e6 d4 d5"), game(9, "w", "e4 e6 d4 d5")],
    5,
  );
  assert.equal(met.get("line:black:e4 e6 d4 d5"), 2);
  assert.equal(met.get("line:black:e4 e6 d4 d5 e5 c5"), 1);
});

test("Today takes what is due, the least known first, and then new lines met often", () => {
  const due = (level) => ({ level, at: EVENING - 100 * DAY, right: 1, wrong: 0 });
  const met = new Map([[key(GAMBIT, 1), 9]]);
  const lines = (log) => planLines([FRENCH, GAMBIT], log, met, EVENING).map((item) => item.line.id);
  assert.deepEqual(lines({}), ["g1", "f0"]);
  const log = { [key(FRENCH, 0)]: due(4), [key(FRENCH, 1)]: due(1), [key(FRENCH, 2)]: { ...due(3), at: EVENING } };
  assert.deepEqual(lines(log), ["f1", "f0", "g1", "g0"]);
  // The same line in two openings is asked for once.
  assert.equal(planLines([GAMBIT, { ...GAMBIT, id: "h" }], {}, met, EVENING).length, 2);
});

test("Today leaves out lines with a Surprise", () => {
  const afterD5 = positionsOf(["d4", "d5", "c4"])[2];
  const both = [opening("g", "white", "d4 d5 c4 e6", "d4 d5 Nf3 Nf6")];
  const picked = (mains) => planLines(both, {}, new Map(), EVENING, mains).map((item) => item.line.id);
  assert.deepEqual(picked({}), ["g0", "g1"]);
  assert.deepEqual(picked({ [afterD5]: "Nf3" }), ["g1"]);
});

test("an exercise that is due comes before a new one", () => {
  const old = { level: 0, at: 0, right: 0, wrong: 1 };
  assert.equal(nextUp(["a", "b", "c"], { a: { ...old, at: EVENING }, c: old }, EVENING)[0], "c");
  assert.equal(nextUp(["a", "b"], { a: { ...old, at: EVENING } }, EVENING)[0], "b");
  assert.deepEqual(nextUp(["a"], { a: { ...old, at: EVENING } }, EVENING), []);
  assert.deepEqual(nextUp(["a", "b", "c", "d"], { a: old, c: old }, EVENING, 3), ["a", "c", "b"]);
});

test("an opening's progress counts its lines", () => {
  const log = { [key(FRENCH, 0)]: { level: 3, at: 0 }, [key(FRENCH, 1)]: { level: 0, at: 0 } };
  assert.deepEqual(progress(FRENCH, log), { known: 1, learning: 1, new: 1 });
});

test("the score before and after the first practice is compared once there are 5 Games each", () => {
  const opening = { colour: "black", lines: [{ moves: ["d4", "e6", "c4", "f5"] }, { moves: ["e4", "e6"] }] };
  const log = { "line:black:d4 e6 c4 f5": { level: 1, at: 9000, right: 1, wrong: 0, first: 5000 } };
  const games = (time, outcome, n) => Array.from({ length: n }, () => [time, "b", outcome, "X", "", "d4 e6 Nf3"]);
  const before = [...games(4, "loss", 4), ...games(4, "win", 1)];
  const others = [[4, "b", "win", "X", "", "e4 e6"], [4, "w", "win", "X", "", "d4 e6"]];
  assert.equal(scoresAround(opening, log, [...before, ...games(6, "win", 4)]), null);
  assert.deepEqual(scoresAround(opening, log, [...before, ...others, ...games(6, "win", 5)]), {
    before: { games: 5, score: 0.2 }, after: { games: 5, score: 1 },
  });
  assert.equal(scoresAround(opening, {}, before), null);
});

test("Today only takes frequent lines that teach something, the costliest first", () => {
  const cheap = { ...BISHOP_LESSON, line: "d4 d5 c4 e6 Nf3", key: "lesson:cheap", met: 90, steps: [{ ...BISHOP_LESSON.steps[1] }] };
  const frequent = {
    ...SLAV,
    lines: [
      ...SLAV.lines,
      { id: "b", name: "", moves: cheap.line.split(" ") },
      { id: "stub", name: "", moves: ["d4", "d6", "c4"] },
      // Another move order that ends up in the same Lesson.
      { id: "c", name: "", moves: ["d4", "c6", "c4", "d5", "Nc3"] },
    ],
  };
  const book = lessonBook([cheap, BISHOP_LESSON, { ...BISHOP_LESSON, line: "d4 c6 c4 d5 Nc3" }]);
  const picked = planLines([frequent], {}, new Map(), EVENING, {}, book);
  assert.deepEqual(picked.map(({ key, learn }) => [key, learn]), [[BISHOP_LESSON.key, true], ["lesson:cheap", true]]);
  const log = { [BISHOP_LESSON.key]: { level: 3, at: 0, first: 5000 } };
  assert.deepEqual(progress(frequent, log, book), { known: 1, learning: 0, new: 2 });
  const games = (time, n) => Array.from({ length: n }, () => [time, "w", "win", "X", "", "d4 d5 c4"]);
  assert.equal(scoresAround(SLAV, log, [...games(4, 5), ...games(6, 5)], book).after.games, 5);
});

test("after choosing a move, Practice goes on with the shortest line that has it", () => {
  const line = (id, moves) => ({ id, name: "", moves: moves.split(" ") });
  const french = { id: "f", name: "French", colour: "black", notes: {}, names: {}, lines: [
    line("other", "e4 e6 d4 d5 e5 Ne7"),
    line("long", "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6"),
    line("short", "e4 e6 d4 d5 e5 c5 c3 Nc6"),
    line("end", "e4 e6 d4 d5 e5 c5"),
  ] };
  const position = positionsOf(["e4", "e6", "d4", "d5", "e5", "c5"])[5];
  const mains = { [position]: "c5" };
  const all = { log: {}, mains, book: new Map() };
  const item = ownItem([french], "black", position, "c5", all);
  assert.deepEqual([item.line.id, item.line.start], ["short", 5]);
  // Nothing goes on after a move that no line has.
  assert.equal(ownItem([french], "black", position, "b6", { ...all, mains: { [position]: "b6" } }), null);
  assert.equal(ownItem([french], "white", position, "c5", all), null);
});

test("a Lesson that teaches another move than the Player's is left out of Today", () => {
  const book = lessonBook([BISHOP_LESSON]);
  const mains = { [positionsOf(BISHOP_LESSON.moves)[6]]: "Nf3" };
  assert.equal(planLines([SLAV], {}, new Map(), EVENING, {}, book).length, 1);
  assert.equal(planLines([SLAV], {}, new Map(), EVENING, mains, book).length, 0);
});
