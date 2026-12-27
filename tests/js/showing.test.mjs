// Tests for a Model Game that plays by itself.
import test from "node:test";
import assert from "node:assert/strict";
import { ModelGame } from "../../src/chess_opening_lab/web/model-game.mjs";

const MOVES = ["e4", "e6", "d4", "d5", "exd5", "exd5"];
const GAME = {
  id: "AbCd1234", colour: "black", names: ["White", "Black"], white: "Ann", black: "Bo", ratings: [2600, 2600],
  event: "Open", date: "2026-12-01", url: "https://lichess.org/x", moves: MOVES, scores: MOVES.map(() => 0.5), kinds: MOVES.map(() => "good"),
  notes: { 0: { text: "Takes the centre." }, 1: { text: "It prepares ...d5. Good.", you: "You play it too." } },
  keys: [1], guesses: [{ ply: 3, answer: "d5", also: [] }], intro: ["A short game."], lessons: ["Play d5."], habits: ["You seldom castle."], known: 0, written: false,
};

// Runs a Showing in no time. `waiting` can act while it waits.
function open(waiting = () => {}) {
  const heard = [];
  const waits = [];
  let asleep = 0;
  const game = new ModelGame(GAME, {
    redraw: () => {}, onDone: () => heard.push("DONE"), compare: async () => null,
    voice: {
      speak: async (text) => { heard.push(text); waiting(game); },
      hush: () => heard.push("HUSH"),
      wait: async (ms) => { waits.push(ms); waiting(game); },
      awake: async () => () => { asleep += 1; },
    },
  });
  return { game, heard, waits, slept: () => asleep };
}

test("it plays to the end, and gives more time to a longer comment and to a guess", async () => {
  const { game, heard, waits, slept } = open();
  await game.showing.start(false);
  assert.equal(game.at, 6);
  assert.deepEqual(heard, ["DONE"]);
  assert.equal(waits[0], 50 * "A short game.".length);
  assert.equal(waits[1], 800 + 50 * "Takes the centre.".length);
  assert.ok(waits[2] > waits[1]);
  assert.equal(waits.filter((ms) => ms === 250).length, 40);
  assert.deepEqual(game.results.at(-1), ["guess:AbCd1234-3", false]);
  assert.equal(game.showing.on, false);
  assert.equal(slept(), 1);
});

test("the voice reads every move, and the comments on the key moments", async () => {
  const { game, heard } = open();
  await game.showing.start(true);
  assert.deepEqual(heard, [
    "A short game.", "White: pawn to e 4.", "Black: pawn to e 6.", "It prepares pawn to d 5.", "Good.", "You play it too.",
    "White: pawn to d 4.", "What would you play as Black?", "Black: pawn to d 5.", "White: pawn takes d 5.",
    "DONE", "Black: pawn takes d 5.", "What to take with you:", "Play d 5.", "You seldom castle.", "HUSH",
  ]);
});

test("a guess in time counts, and the game goes on by itself", async () => {
  const { game } = open((one) => one.asking && one.play("d5"));
  await game.showing.start(false);
  assert.equal(game.at, 6);
  assert.deepEqual(game.results.at(-1), ["guess:AbCd1234-3", true]);
});

test("going somewhere else in the game ends it", async () => {
  let gone = false;
  const { game, slept } = open((one) => {
    if (one.at !== 2 || gone) return;
    gone = true;
    one.step(-1);
  });
  await game.showing.start(false);
  assert.deepEqual([game.at, game.showing.on, slept()], [1, false, 1]);
  const input = { marks: () => ({}), promotionHtml: () => "" };
  assert.match(game.html(input), /data-action="show">Let it play/);
  game.actions.show();
  assert.match(game.html(input), /data-action="stop-showing">Stop/);
  game.actions["stop-showing"]();
  assert.equal(game.showing.on, false);
});
