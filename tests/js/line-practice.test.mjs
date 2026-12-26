// Tests for Practice: the order of play, the verdicts and the hints.
import test from "node:test";
import assert from "node:assert/strict";
import { LinePractice } from "../../src/chess_opening_lab/web/line-practice.mjs";
import { lessonBook, practiceItem } from "../../src/chess_opening_lab/web/lessons.mjs";
import { BISHOP_LESSON, SLAV } from "./lesson-data.mjs";

const line = (id, moves) => ({ id, name: "", moves: moves.split(" ") });
const OPENING = {
  id: "o",
  name: "Test",
  colour: "white",
  notes: {},
  lines: [line("a", "d4 d5 c4 e6"), line("b", "d4 d5 Nf3")],
};

// Stockfish's answers in these tests, by the move that was played.
const VERDICTS = { e4: { good: false, cost: 40 }, a4: { good: false, cost: 90 }, Nc3: { good: true, cost: 10 }, h4: null, g4: { good: false, cost: 300 } };
const compare = async (fen, wanted, san) => VERDICTS[san];
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function practise(t, opening = OPENING) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const results = [];
  const practice = new LinePractice(
    opening.lines.map((l) => ({ opening, line: l })),
    { redraw: () => {}, compare, onResult: (item, misses) => results.push([item.line.id, misses]) },
  );
  return { practice, results, reply: () => t.mock.timers.tick(500) };
}

test("the opponent's moves are played, and each line's result is reported once", (t) => {
  const { practice, results, reply } = practise(t);
  practice.play("d4");
  assert.equal(practice.playable, false);
  reply();
  assert.deepEqual(practice.moves, ["d4", "d5"]);
  practice.play("c4");
  assert.equal(practice.done, false);
  reply();
  assert.equal(practice.done, true);
  assert.equal(practice.finished, false);
  assert.deepEqual(results, [["a", 0]]);
  practice.nextLine();
  practice.play("d4");
  reply();
  practice.play("Nf3");
  assert.equal(practice.finished, true);
  assert.deepEqual(results, [["a", 0], ["b", 0]]);
});

test("a worse move is a miss, and a move of another line is not", async (t) => {
  const { practice, reply } = practise(t);
  practice.play("e4");
  assert.match(practice.status.text, /Checking e4/);
  assert.equal(practice.playable, false);
  await settle();
  assert.equal(practice.misses, 1);
  assert.equal(practice.status.text, "e4 is 0.4 pawns worse than the move to find. Try again.");
  practice.play("d4");
  reply();
  practice.play("Nf3");
  assert.equal(practice.misses, 1);
  assert.equal(practice.status.text, "Nf3 belongs to another of your lines. This line goes on with 2.c4, so play that now.");
  assert.deepEqual(practice.moves, ["d4", "d5"]);
});

test("another good move is no mistake, and the Player is told which one the line has", async (t) => {
  const { practice, results, reply } = practise(t);
  const html = () => practice.html({ marks: () => ({}), promotionHtml: () => "" }, () => "");
  practice.play("Nc3");
  await settle();
  assert.equal(practice.status.text, "Nc3 is good too. This line goes on with 1.d4, so play that now.");
  assert.equal(practice.status.kind, "");
  assert.match(html(), /class="arrows"/);
  practice.play("d4");
  assert.doesNotMatch(html(), /class="arrows"/);
  reply();
  practice.play("c4");
  reply();
  assert.deepEqual(results, [["a", 0]]);
});

test("nothing is a mistake when Stockfish can't say", async (t) => {
  const { practice } = practise(t);
  practice.play("h4");
  await settle();
  assert.equal(practice.misses, 0);
  assert.match(practice.status.text, /couldn't check h4\. This line goes on with 1\.d4/);
});

test("the second worse move is answered with the right one", async (t) => {
  const { practice } = practise(t);
  for (const san of ["e4", "a4"]) {
    practice.play(san);
    await settle();
  }
  assert.equal(practice.misses, 2);
  assert.equal(practice.status.text, "a4 is 0.9 pawns worse than the move to find. Play 1.d4.");
});

test("an answer that comes after the Player has left is ignored", async (t) => {
  const { practice } = practise(t);
  practice.play("e4");
  practice.stop();
  await settle();
  assert.equal(practice.misses, 0);
});

test("a Rule says what to look for, and what is wrong with the usual move", (t) => {
  const why = "Black can only take back with a piece.";
  const lines = [{ ...line("a", "d4 d5 c4 Nf6 cxd5"), start: 4, instead: { ply: 4, usual: "Nf3", cost: 43 } }];
  const { practice } = practise(t, { ...OPENING, why, lines });
  const html = () => practice.html({ marks: () => ({}), promotionHtml: () => "" }, () => "");
  assert.equal(practice.status.text, "Play the move of the rule, not your usual Nf3.");
  assert.match(html(), /Black can only take back with a piece\.<.*Your usual Nf3 is 0\.4 pawns worse here\./s);
  practice.play("Nf3");
  assert.equal(practice.misses, 1);
  assert.equal(practice.status.text, "Nf3 is 0.4 pawns worse than the move to find. Try again.");
});

test("a hint shows the piece first and then the move", (t) => {
  const { practice } = practise(t);
  practice.showHint();
  assert.equal(practice.hint, "d2");
  practice.showHint();
  assert.equal(practice.status.text, "Your move is 1.d4.");
  practice.play("d4");
  assert.equal(practice.hint, null);
  // It is the opponent's turn now, so there is nothing to hint at.
  practice.showHint();
  assert.equal(practice.misses, 2);
});

test("as Black the opponent starts", (t) => {
  const { practice, reply } = practise(t, { ...OPENING, colour: "black", lines: [line("a", "e4 e6")] });
  assert.equal(practice.playable, false);
  reply();
  assert.equal(practice.playable, true);
});

test("a line can start at the position to play better", (t) => {
  const lines = [{ ...line("a", "d4 d5 c4 e6 Nc3"), start: 4 }, line("b", "d4 d5 Nf3")];
  const { practice, results } = practise(t, { ...OPENING, lines });
  assert.deepEqual(practice.moves, ["d4", "d5", "c4", "e6"]);
  assert.equal(practice.status.text, "Find the best move.");
  practice.play("Nc3");
  assert.deepEqual(results, [["a", 0]]);
  practice.nextLine();
  assert.deepEqual(practice.moves, []);
  assert.equal(practice.status.text, "");
});

function learn(t, log = {}, keepMove = null) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const results = [];
  const item = practiceItem(SLAV, SLAV.lines[0], lessonBook([BISHOP_LESSON]), log);
  const practice = new LinePractice([item], { redraw: () => {}, compare, keepMove, onResult: ({ key }, misses) => results.push([key, misses]) });
  const html = () => practice.html({ marks: () => ({}), promotionHtml: () => "" }, () => "THE END");
  return { practice, results, html, reply: () => t.mock.timers.tick(500) };
}

test("a new Lesson shows each move and why, and then asks for them from memory", (t) => {
  const { practice, results, html, reply } = learn(t);
  // The moves the Player already knows are on the board from the start.
  assert.deepEqual(practice.moves, ["d4", "d5", "c4", "c6", "Nc3"]);
  assert.match(html(), /You play White\. You got this far in 40 games in the last year\./);
  reply();
  assert.equal(practice.status.text, "Play 4.Qb3. It attacks the pawn on b7.");
  assert.match(html(), /class="arrows"/);
  assert.match(html(), /Black played 3\.\.\.Bf5 in 12 of 40 games/);
  assert.match(html(), /You played Nf3 here in 7 of 13 games, and it is 0\.8 pawns worse/);
  practice.play("Nf3");
  assert.equal(practice.misses, 0);
  assert.match(practice.status.text, /Follow the arrow/);
  practice.play("Qb3");
  reply();
  practice.play("Qxb6");
  // From here on nothing is given away.
  assert.equal(practice.status.text, "Now play the same moves from memory.");
  reply();
  assert.doesNotMatch(html(), /class="arrows"|You played Nf3/);
  practice.play("Qb3");
  assert.equal(practice.status.text, "Right. Qb3 attacks the pawn on b7.");
  assert.deepEqual(results, []);
  reply();
  practice.play("Qxb6");
  assert.deepEqual(results, [[BISHOP_LESSON.key, 0]]);
  assert.match(html(), /What to remember/);
  assert.match(html(), /<b>5\.Qxb6<\/b> is Stockfish&#39;s choice\./);
  assert.match(html(), /Stockfish's next moves for you: <b>cxd5<\/b> \(trades pawns on d5\)/);
  assert.match(html(), /THE END/);
});

test("a Lesson says why a wrong move is wrong, and accepts that others are good", (t) => {
  const { practice, reply } = learn(t, { [BISHOP_LESSON.key]: { level: 2, at: 0 } });
  reply();
  practice.play("cxd5");
  assert.equal(practice.misses, 0);
  assert.match(practice.status.text, /cxd5 is good too/);
  practice.play("Nf3");
  assert.equal(practice.misses, 1);
  assert.match(practice.status.text, /You played Nf3 here in 7 of 13 games, and it is 0\.8 pawns worse/);
  practice.showHint();
  practice.showHint();
  assert.equal(practice.status.text, "Your move is 4.Qb3. It attacks the pawn on b7.");
});

test("a move that the Player tries can become their own, and Practice goes on with it", async (t) => {
  const kept = [];
  const own = { key: "own", opening: OPENING, line: { ...line("x", "d4 d5 c4 c6 Nc3 Bf5 Nf3 e6 e3"), start: 6 } };
  const { practice, html, reply } = learn(t, {}, async (item, ply, san) => { kept.push([item.key, ply, san]); return own; });
  reply();
  assert.doesNotMatch(html(), /keep-move/); // their usual move is worse, so it isn't suggested
  practice.play("Nf3");
  assert.equal(practice.status.text, "Nf3 is 0.8 pawns worse than 4.Qb3. Follow the arrow, or keep Nf3 as your move.");
  assert.match(html(), /Always play Nf3 here/);
  await practice.keep();
  assert.deepEqual(kept, [[BISHOP_LESSON.key, 6, "Nf3"]]);
  assert.equal(practice.item, own);
  assert.equal(practice.status.text, "Nf3 is your move here from now on. Play it.");
  practice.play("Nf3");
  assert.equal(practice.misses, 0);
  assert.equal(practice.ply, 7);
});

test("without a line that has the move, Practice ends there without a result", async (t) => {
  const { practice, results, html, reply } = learn(t, {}, async () => null);
  reply();
  practice.play("Nf3");
  await practice.keep();
  assert.equal(practice.finished, true);
  assert.deepEqual(results, []);
  assert.deepEqual(practice.moves.slice(-1), ["Nf3"]);
  assert.match(html(), /ready after the next nightly report.*THE END/s);
});

test("a choice that couldn't be stored can be tried again", async (t) => {
  const { practice, html, reply } = learn(t, {}, async () => { throw new Error("offline"); });
  reply();
  practice.play("Nf3");
  await practice.keep();
  assert.match(practice.status.text, /couldn't be stored/);
  assert.match(html(), /Always play Nf3 here/);
});

test("a usual move that is as good is offered at once, and a slip never", async (t) => {
  const { practice, html, reply } = learn(t, {}, async () => null);
  practice.item.lesson = { ...BISHOP_LESSON, steps: BISHOP_LESSON.steps.map((s) => ({ ...s, cost: 10 })) };
  reply();
  assert.match(html(), /Always play Nf3 here/);
  practice.play("g4");
  await settle();
  assert.equal(practice.status.text, "g4 is 3.0 pawns worse than 4.Qb3. Follow the arrow.");
  assert.doesNotMatch(html(), /Always play g4/);
});
