// Tests for playing a Puzzle.
import test from "node:test";
import assert from "node:assert/strict";
import { keyOf, numbered, PuzzleExercise } from "../../src/chess_opening_lab/web/puzzle-exercise.mjs";

const FEN = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
const puzzle = {
  id: "g1-2", fen: FEN, colour: "white", played: "Ke2", answers: ["Nf3", "Nc3"], line: ["Nf3", "Nc6"],
  before: 0.55, after: 0.3, chance: null, opponent: "X", time: 0, url: "https://www.chess.com/game/live/1",
};
const input = { marks: () => ({}), promotionHtml: () => "" };

const VERDICTS = { a3: { good: false, cost: 80 }, Bc4: { good: true, cost: 5 }, h3: null };
const compare = async (fen, wanted, san) => VERDICTS[san];
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function exercise(puzzles = [puzzle]) {
  const results = [];
  const played = new PuzzleExercise(puzzles, { redraw: () => {}, compare, onResult: (p, ok) => results.push([keyOf(p), ok]) });
  return { played, results };
}

test("the right move solves it, and the board can be stepped through the line", () => {
  const { played, results } = exercise();
  assert.match(played.html(input), /White to move.*Find something better than Ke2/s);
  played.play("Nf3");
  assert.deepEqual(results, [["mistake:g1-2", true]]);
  assert.match(played.html(input), /2\.Nf3 is right.*55% to 30%.*Nc3 is just as good/s);
  played.actions["step-on"]();
  played.actions["step-on"]();
  assert.match(played.position().fen(), /^r1bqkbnr/);
  for (let i = 0; i < 3; i += 1) played.actions["step-back"]();
  assert.equal(played.position().fen(), FEN);
});

test("another good answer is right too, but has no line of its own", () => {
  const { played, results } = exercise();
  played.play("Nc3");
  assert.equal(results[0][1], true);
  assert.deepEqual(played.moves, ["Nc3"]);
});

test("a good move that the report didn't look at is right too", async () => {
  const { played, results } = exercise();
  played.play("h3");
  await settle();
  assert.equal(played.misses, 0);
  assert.match(played.html(input), /couldn&#39;t check h3/);
  played.play("Bc4");
  await settle();
  assert.deepEqual(results, [["mistake:g1-2", true]]);
  assert.match(played.html(input), /2\.Bc4 is right.*Nf3 and Nc3 are just as good/s);
});

test("the move from the Game is wrong without asking Stockfish", () => {
  const { played } = exercise();
  played.play("Ke2");
  assert.equal(played.misses, 1);
});

test("a wrong move or a hint counts as a miss, once", async () => {
  const { played, results } = exercise([puzzle, { ...puzzle, id: "g2-2" }]);
  played.play("a3");
  assert.match(played.html(input), /Checking a3/);
  await settle();
  assert.match(played.html(input), /a3 isn&#39;t it/);
  played.actions.help();
  assert.equal(played.hint, "g1");
  played.actions.help();
  assert.equal(played.solved, "Nf3");
  assert.deepEqual(results, [["mistake:g1-2", false]]);
  played.actions["next-puzzle"]();
  assert.equal(played.puzzle.id, "g2-2");
  assert.equal(played.misses, 0);
});

test("a missed chance says what the opponent did", () => {
  const { played } = exercise([{ ...puzzle, chance: "e5" }]);
  assert.match(played.html(input), /just played e5, which is a mistake/);
  assert.equal(numbered(FEN.replace(" w ", " b "), "Nf6"), "2...Nf6");
});

test("a move from a game of top players says who played it and why", () => {
  const recall = { id: "AbCd1234", mover: "Ann", white: "Ann <A>", black: "Bo B", date: "1 May 2026", why: "It takes the centre." };
  const { played, results } = exercise([{ key: "guess:AbCd1234-2", fen: FEN, colour: "white", answers: ["Nf3", "Nc3"], line: ["Nf3", "Nc6"], recall }]);
  assert.match(played.html(input), /What did Ann play\?.*top-games\.html#AbCd1234">Ann &#60;A&#62; against Bo B<\/a>, 1 May 2026/s);
  played.play("Nc3");
  assert.match(played.html(input), /2\.Nc3 is right.*Ann played Nf3\. It takes the centre\..*Nf3 is just as good/s);
  assert.deepEqual(results, [["guess:AbCd1234-2", true]]);
});
