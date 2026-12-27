// Tests for the exercise in quick moves.
import test from "node:test";
import assert from "node:assert/strict";
import { LIMIT_SECONDS, quickKey, QuickRound, ROUND } from "../../src/chess_opening_lab/web/quick-round.mjs";

const decision = (id) => ({
  id, fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", start: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", before: "e5", colour: "white",
  played: "a3", seconds: 12, good: ["Nf3", "Nc3", "Bc4"], opponent: "Someone", url: "made-up",
});
const input = { marks: () => ({ playable: true }), promotionHtml: () => "" };
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function open(count, compare = async () => ({ good: false })) {
  const clock = { time: 0, tick: null };
  const results = [];
  const round = new QuickRound(Array.from({ length: count }, (_, i) => decision(`g-${i}`)), {
    redraw: () => {}, onResult: ({ id }, ok) => results.push([id, ok]), now: () => clock.time, compare,
    every: (tick) => { clock.tick = tick; return () => { clock.tick = null; }; },
  });
  return { round, clock, results, page: () => round.html(input) };
}

test("a good move in time is right, whichever it is", () => {
  const { round, clock, results, page } = open(2);
  assert.match(page(), /class="covered".*A good move in 5 seconds.*Start/s);
  round.play("Nf3"); // the time hasn't started
  assert.deepEqual(results, []);
  round.actions.begin();
  assert.match(page(), /White to move.*Your opponent just played 1\.\.\.e5\./s);
  clock.time = 2300;
  clock.tick();
  round.play("Nc3");
  assert.equal(clock.tick, null);
  assert.match(page(), /2\.Nc3 is good, in 2\.3 seconds\..*Nf3, Bc4 are as good\. In the game you played a3 after 12 seconds/s);
  assert.deepEqual(results, [["g-0", true]]);
});

test("the time runs out", () => {
  const { round, clock, results, page } = open(1);
  round.actions.begin();
  clock.time = LIMIT_SECONDS * 1000;
  clock.tick();
  assert.match(page(), /Time is up\..*See how it went/s);
  round.play("Nf3");
  assert.deepEqual(results, [["g-0", false]]);
  round.actions["next-quick"]();
  assert.match(page(), /0 of 1 good move in time.*5\.0 seconds for each\. In the games it was 12\.0 seconds/s);
  assert.doesNotMatch(page(), /Next round/);
});

test("another move is compared, and isn't called wrong when that fails", async () => {
  const answers = [{ good: true }, { good: false }, null];
  const { round, results, page } = open(3, async () => answers.shift());
  round.actions.begin();
  const titles = [];
  for (let i = 0; i < 3; i += 1) {
    round.play("d4");
    assert.match(page(), /Checking your move/);
    await settle();
    titles.push(/<h3[^>]*>([^<]+)/.exec(page())[1]);
    round.actions["next-quick"]();
  }
  assert.deepEqual(titles, ["2.d4 is good, in 0.0 seconds.", "2.d4 is worse.", "2.d4, in 0.0 seconds."]);
  assert.deepEqual(results, [["g-0", true], ["g-1", false]]);
});

test("the rounds go on through the list, and leaving stops the clock", () => {
  const { round, clock, page } = open(ROUND + 1);
  round.actions.begin();
  round.stop();
  assert.equal(clock.tick, null);
  assert.equal(round.state, "ready");
  for (let i = 0; i < ROUND; i += 1) {
    if (i === 0) round.actions.begin();
    round.play("Nf3");
    round.actions["next-quick"]();
  }
  assert.match(page(), /8 of 8 good moves in time.*Next round/s);
  round.actions["more-quick"]();
  assert.equal(quickKey(round.current), `quick:g-${ROUND}`);
  round.actions["again-quick"]();
  assert.equal(round.round.length, 1);
});

test("in Today, a round ends with the way on to the next task", () => {
  const round = new QuickRound([decision("a")], { redraw: () => {}, onResult: () => {}, single: true, every: () => () => {} });
  round.actions.begin();
  assert.equal(round.finished, false);
  round.play("Nf3");
  round.actions["next-quick"]();
  assert.equal(round.finished, true);
  const page = round.html(input, () => "<b>the next task</b>");
  assert.match(page, /1 of 1 good move in time.*the next task/s);
  assert.doesNotMatch(page, /The same again/);
});
