// Tests for Beat the clock: the time, the way a game ends, and Stockfish as the opponent.
import test from "node:test";
import assert from "node:assert/strict";
import { clockText, LostWinGame, Opponent } from "../../src/chess_opening_lab/web/lost-win.mjs";

// White is a queen up, and Qa8 is checkmate.
const FEN = "6k1/5ppp/8/8/8/8/5PPP/Q5K1 w - - 0 30";

function game(options = {}) {
  let time = 1000;
  const played = new LostWinGame({ fen: FEN, colour: "white", seconds: 20, increment: 2, ...options }, () => time);
  return { played, wait: (ms) => (time += ms) };
}

test("the time runs only on the Player's turn, and a move adds the increment", () => {
  const { played, wait } = game();
  wait(5000);
  assert.equal(played.timeLeft(), 15_000);
  played.play("h3");
  assert.equal(played.isPlayersTurn, false);
  wait(60_000);
  assert.equal(played.timeLeft(), 17_000);
  played.answer("h7h6", { cp: -900 });
  assert.equal(played.isPlayersTurn, true);
  wait(1000);
  assert.equal(played.timeLeft(), 16_000);
  assert.equal(played.pace(), 6);
});

test("the game is lost when the time is up, also if a move comes just after", () => {
  const { played, wait } = game();
  wait(20_000);
  played.play("Qa8#");
  assert.deepEqual(played.result, { won: false, text: "Your time ran out." });
  assert.equal(played.moves, 0);
});

test("checkmate wins it, and a draw doesn't", () => {
  const { played } = game();
  played.play("Qa8#");
  assert.deepEqual(played.result, { won: true, text: "Checkmate." });
  const stalemate = game({ fen: "7k/8/5K2/8/8/8/6Q1/8 w - - 0 60" }).played;
  stalemate.play("Qg6");
  assert.equal(stalemate.result.won, false);
  assert.match(stalemate.result.text, /draw/);
});

test("the opponent gives up when it is hopeless twice in a row", () => {
  const { played } = game();
  played.play("h3");
  played.answer("h7h6", { cp: -1200 });
  played.play("h4");
  played.answer("h6h5", { mate: -9 }); // too far away to count
  played.play("g3");
  played.answer("g7g6", { mate: -4 });
  assert.equal(played.result, null);
  played.play("Kg2");
  played.answer("g8g7", { cp: -1000 });
  assert.deepEqual(played.result, { won: true, text: "Your opponent gave up." });
});

test("the opponent can win", () => {
  const { played } = game({ fen: "6k1/8/8/8/8/r7/1q6/7K w - - 0 40" });
  played.play("Kg1");
  played.answer("a3a1", { mate: 1 });
  assert.deepEqual(played.result, { won: false, text: "Checkmate, you lost." });
});

test("the clock shows tenths only at the end", () => {
  assert.deepEqual([95_000, 27_900, 10_000, 9_990, 0].map(clockText), ["1:35", "0:27", "0:10", "0:09.9", "0:00.0"]);
});

test("Stockfish's answer to a forgotten position is not used for the next one", () => {
  const sent = [];
  const worker = { postMessage: (text) => sent.push(text) };
  const opponent = new Opponent(() => worker);
  const moves = [];
  opponent.ask("one", (uci) => moves.push(["one", uci]), assert.fail);
  opponent.forget();
  opponent.ask("two", (uci, info) => moves.push(["two", uci, info.cp]), assert.fail);
  worker.onmessage({ data: "info depth 9 score cp 50 nodes 1 pv e2e4" });
  worker.onmessage({ data: "bestmove e2e4" });
  assert.deepEqual(moves, []);
  worker.onmessage({ data: "info depth 9 score cp -30 nodes 1 pv d2d4" });
  worker.onmessage({ data: "bestmove d2d4 ponder d7d5" });
  assert.deepEqual(moves, [["two", "d2d4", -30]]);
  assert.deepEqual(sent.slice(0, 2), ["position fen one", "go movetime 300"]);
});

test("an engine that can't start is reported at once and later", () => {
  const worker = { postMessage() {} };
  const opponent = new Opponent(() => worker);
  let problems = 0;
  opponent.ask("one", assert.fail, () => (problems += 1));
  worker.onerror();
  opponent.ask("two", assert.fail, () => (problems += 1));
  assert.equal(problems, 2);
});
