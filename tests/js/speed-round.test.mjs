// Tests for the Speed Round.
import test from "node:test";
import assert from "node:assert/strict";
import { SpeedRound } from "../../src/chess_opening_lab/web/speed-round.mjs";

const line = { id: "1", name: "Main", moves: ["d4", "f5", "c4", "Nf6", "Nc3"] };
const opening = { id: "o", name: "Dutch", colour: "black", notes: {}, lines: [line] };
const input = { marks: () => ({}), promotionHtml: () => "" };

const VERDICTS = { d5: { good: false, cost: 40 }, Nc6: { good: true, cost: 10 }, a6: null };
const compare = async (fen, wanted, san) => VERDICTS[san];
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function round() {
  let time = 0;
  const results = [];
  const played = new SpeedRound({ opening, line }, {
    redraw: () => {}, compare, now: () => time, onResult: (_, misses) => results.push(misses),
  });
  return { played, results, pass: (ms) => { time += ms; } };
}

test("only the Player's own moves are timed, from Start", async () => {
  const { played, results, pass } = round();
  assert.match(played.html(input), /2 moves, as fast/);
  played.play("f5");
  assert.equal(played.times.length, 0);
  pass(9000);
  played.actions.start();
  pass(1500);
  played.play("f5");
  assert.equal(played.ply, 3);
  pass(4000);
  played.play("Nf6");
  await settle();
  // The line ends on a move of White's, which plays by itself.
  assert.deepEqual([played.done, results], [true, [0]]);
  assert.deepEqual(played.times.map((t) => t.seconds), [1.5, 4]);
  assert.match(played.html(input), /5\.5 seconds for 2 moves.*No mistakes\. The slowest was 2\.\.\.Nf6/s);
});

test("the line is shown before Start, so the Player knows which one to play", () => {
  assert.match(round().played.html(input), /Play this line: .*1\.d4 f5 2\.c4 Nf6 3\.Nc3/s);
});

test("a worse move is counted, once the right one is played", async () => {
  const { played, results } = round();
  played.actions.start();
  played.play("d5");
  assert.match(played.html(input), /This line goes on with 1\.\.\.f5, not d5/);
  played.play("f5");
  played.play("Nf6");
  assert.match(played.html(input), /Checking your other moves/);
  await settle();
  assert.deepEqual(results, [1]);
  assert.match(played.html(input), /1 move wrong.*d5 first, which is worse/s);
  played.actions.start();
  assert.deepEqual([played.times, played.running], [[], true]);
});

test("another good move isn't wrong, and costs only the time until it was played", async () => {
  const { played, results, pass } = round();
  played.actions.start();
  pass(1000);
  played.play("Nc6");
  pass(5000);
  played.play("f5");
  pass(2000);
  played.play("a6");
  played.play("Nf6");
  await settle();
  assert.deepEqual(results, [0]);
  assert.deepEqual(played.times.map((t) => t.seconds), [1, 2]);
  assert.match(played.html(input), /No mistakes.*1\.0 s<\/span><small>Nc6 first, which is good too/s);
});

test("a round that was left while Stockfish was checking isn't stored", async () => {
  const { played, results } = round();
  played.actions.start();
  played.play("f5");
  played.play("Nf6");
  played.stop();
  await settle();
  assert.deepEqual(results, []);
});
