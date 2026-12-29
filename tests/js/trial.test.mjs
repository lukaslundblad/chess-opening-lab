// Tests for the Trial: trying moves in a position of Practice.
import test from "node:test";
import assert from "node:assert/strict";
import { LinePractice } from "../../src/chess_opening_lab/web/line-practice.mjs";
import { Trial } from "../../src/chess_opening_lab/web/trial.mjs";

const split = (text) => text.split(" ");
const BEFORE = split("d4 d5 c4 Bf5 cxd5 Nf6");
const NF3 = { value: 90, line: split("f6d5 b1d2 d5f6") };
const QB3 = { value: 0, line: split("d8d5 b3d5 f6d5") };
const verdicts = { Nf3: { good: true, cost: 0, best: NF3, own: NF3 }, Qb3: { good: false, cost: 90, best: NF3, own: QB3 } };
const settle = async () => { for (let i = 0; i < 20; i += 1) await new Promise((resolve) => { setImmediate(resolve); }); };
const input = { marks: () => ({}), promotionHtml: () => "" };

function open(options = {}) {
  const asked = [];
  const trial = new Trial({
    spots: [{ before: split("d4 d5 c4 Bf5"), wanted: "cxd5" }, { before: BEFORE, wanted: "Nf3" }],
    colour: "white",
    compare: async (fen, wanted, san) => { asked.push([wanted, san]); return verdicts[san] ?? null; },
    look: async () => ({ value: 90, line: ["b1c3"] }),
    redraw: () => {},
    ...options,
  });
  return { trial, asked, html: () => trial.html(input, "Back") };
}

test("a worse move is answered on the board and explained", async () => {
  const { trial, html } = open();
  trial.play("Qb3");
  assert.equal(trial.playable, false);
  assert.match(trial.status.text, /Checking Qb3/);
  await settle();
  assert.deepEqual(trial.moves.slice(-2), ["Qb3", "Qxd5"]);
  assert.equal(trial.status.text, "4.Qb3 is 0.9 pawns worse.");
  assert.match(html(), /But Black answers 4\.\.\.Qxd5/);
  assert.match(html(), /After 4\.Nf3 you meet the same 4\.\.\.Qxd5 with 5\.Nc3/);
  // The line can be stepped through, and stays there.
  trial.actions["trial-on"]();
  assert.equal(trial.moves.at(-1), "Qxd5");
  assert.equal(trial.moves.length, BEFORE.length + 3);
  for (let i = 0; i < 9; i += 1) trial.actions["trial-back"]();
  assert.deepEqual(trial.moves, BEFORE);
  trial.actions["trial-again"]();
  assert.doesNotMatch(html(), /But Black answers/);
});

test("the Player can go on, against Stockfish's best move there", async () => {
  const { trial, asked } = open();
  trial.play("Qb3");
  await settle();
  trial.play("Nc3");
  await settle();
  assert.deepEqual(asked.at(-1), ["Nc3", "Nc3"]);
});

test("another answer can be played for the opponent", async () => {
  const { trial, html } = open();
  trial.play("Nf3");
  await settle();
  trial.actions["trial-back"]();
  trial.play("Qxd5");
  await settle();
  assert.equal(trial.status.text, "What if Black plays 4...Qxd5?");
  assert.match(html(), /Your best answer is 5\.Nc3/);
  assert.equal(trial.moves.at(-1), "Nc3");
});

test("the position to try moves in can be changed", () => {
  const { trial, html } = open();
  assert.match(html(), /Instead of 4\.Nf3/);
  trial.actions["trial-spot"]({ index: "0" });
  assert.match(html(), /Instead of 3\.cxd5/);
  assert.deepEqual(trial.moves, split("d4 d5 c4 Bf5"));
});

test("without Stockfish the move is taken back", async () => {
  const { trial } = open({ compare: async () => null });
  trial.play("Qb3");
  await settle();
  assert.deepEqual(trial.moves, BEFORE);
  assert.match(trial.status.text, /couldn't check Qb3/);
});

const line = { id: "a", name: "", moves: [...BEFORE, "Nf3"], start: 6 };
const opening = { id: "o", name: "Test", colour: "white", notes: {}, lines: [line] };

function practise(own = line) {
  const results = [];
  const practice = new LinePractice([{ opening: { ...opening, lines: [own] }, line: own }], {
    redraw: () => {},
    compare: async (fen, wanted, san) => verdicts[san] ?? null,
    look: async (fen) => (fen.includes(" w ") ? { value: 90, line: ["b1c3"] } : { value: -90, line: NF3.line }),
    onResult: (item, misses) => results.push(misses),
  });
  return { practice, results, html: () => practice.html(input, () => "THE END") };
}

test("after a miss, Practice shows why without giving the move away, and goes on", async () => {
  const { practice, results, html } = practise();
  practice.play("Qb3");
  await settle();
  assert.equal(practice.status.text, "Qb3 is 0.9 pawns worse than the move to find. Black answers 4...Qxd5. Try again.");
  assert.match(html(), /See why Qb3 is worse/);
  practice.actions["see-why"]();
  await settle();
  assert.equal(practice.position().history().at(-1), "Qxd5");
  assert.match(html(), /But Black answers 4\.\.\.Qxd5/);
  assert.doesNotMatch(html(), /Nf3|Moves to look at/);
  practice.actions["trial-leave"]();
  assert.deepEqual(practice.moves, BEFORE);
  assert.equal(practice.playable, true);
  practice.play("Nf3");
  assert.deepEqual(results, [1]); // the Trial wasn't a second mistake
});

test("a finished line says what is good about the position, and lets the Player try moves", async () => {
  const { practice, results, html } = practise();
  assert.doesNotMatch(html(), /Try other moves/); // nothing has been found yet
  practice.play("Nf3");
  assert.match(html(), /Stockfish is looking at it/);
  await settle();
  assert.match(html(), /You are clearly better \(\+0\.9\).*Your pawn on d4 holds the centre.*What to do next.*5\.Nbd2/s);
  assert.match(html(), /THE END/);
  practice.actions["try-moves"]();
  practice.play("Qb3");
  await settle();
  assert.match(html(), /4\.Qb3 is 0\.9 pawns worse\..*Moves to look at.*data-san="Qb3"/s);
  practice.actions["trial-leave"]();
  assert.equal(practice.finished, true);
  assert.deepEqual(results, [0]);
});

test("the opponent's reply waits while the Player tries moves", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { practice } = practise({ ...line, moves: split("d4 d5 c4"), start: 0 });
  practice.play("d4");
  practice.actions["try-moves"]();
  t.mock.timers.tick(5000);
  assert.deepEqual(practice.moves, ["d4"]);
  practice.actions["trial-leave"]();
  t.mock.timers.tick(500);
  assert.deepEqual(practice.moves, ["d4", "d5"]);
  assert.equal(practice.playable, true);
});
