// Tests for the Walkthrough: reading a game, judging its moves, and what is said about them.
import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "../../src/chess_opening_lab/web/chess.mjs";
import { Analyst, readGame, timeOf, Walkthrough, winnings } from "../../src/chess_opening_lab/web/walkthrough.mjs";
import * as view from "../../src/chess_opening_lab/web/walkthrough-view.mjs";

const raw = (moves, extra = {}) => ({
  url: "https://www.chess.com/game/live/7", end_time: 1798226502, time_class: "blitz", time_control: "180+2",
  white: { username: "Laselu", result: "win" }, black: { username: "<Opp>", result: "resigned" },
  pgn: `[ECOUrl "https://www.chess.com/openings/Queens-Gambit-Declined-3.Nf3-Nf6"]\n[Termination "Laselu won by resignation"]\n\n${moves} 1-0\n`,
  ...extra,
});

// Stockfish by table: the FEN's position part to { cp or mate, line }, for the side to move.
// `others` answers when the move that was played is left out.
function stockfish(moves, values, others = {}) {
  const chess = new Chess();
  const table = new Map([[chess.fen(), 0]]);
  moves.forEach((san, i) => {
    chess.move(san);
    table.set(chess.fen(), i + 1);
  });
  const asked = [];
  const ask = async (fen, ms, among) => {
    const position = table.get(fen);
    asked.push([position, ms, Boolean(among)]);
    if (among) return others[position] ?? { cp: values[position]?.cp ?? 0, line: [among[0]] };
    return values[position] ?? { cp: 0, line: [] };
  };
  return { ask, asked };
}

const at = (n) => ({ at: n, side: null });

test("a game is read from the Player's side, with its clocks", () => {
  const pgn = "1. d4 {[%clk 0:02:59]} 1... d5 {[%clk 0:03:01.5]} 2. c4 {[%clk 0:02:31]} 2... e6 {[%clk 0:03:00]}";
  const game = readGame(raw(pgn), "laselu");
  assert.deepEqual(
    [game.number, game.colour, game.outcome, game.opponent, game.opening],
    ["7", "white", "win", "<Opp>", "Queens Gambit Declined"],
  );
  assert.deepEqual(game.moves, ["d4", "d5", "c4", "e6"]);
  assert.deepEqual(timeOf(game, 0), { left: 179, used: 3 });
  assert.deepEqual(timeOf(game, 2), { left: 151, used: 30 });
  const black = readGame(raw(pgn, { white: { username: "x", result: "agreed" }, black: { username: "laselu", result: "agreed" } }), "Laselu");
  assert.deepEqual([black.colour, black.outcome], ["black", "draw"]);
  // Daily games have days for a move, which say nothing here.
  assert.equal(timeOf(readGame(raw(pgn, { time_control: "1/86400" }), "laselu"), 0), null);
});

test("a line is followed until nothing more is taken back", () => {
  const fen = new Chess().fen();
  assert.deepEqual(winnings(fen, ["e2e4", "d7d5"], "white"), { net: 0, words: "" });
  // 1.e4 d5 2.exd5 is only a pawn once Black doesn't take back.
  assert.equal(winnings(fen, ["e2e4", "d7d5", "e4d5"], "white").net, 0);
  assert.equal(winnings(fen, ["e2e4", "d7d5", "e4d5", "d8d5"], "white").net, 0);
  assert.deepEqual(winnings(fen, ["e2e4", "d7d5", "e4d5", "g8f6"], "white"), { net: 1, words: "a pawn" });
  assert.deepEqual(winnings(fen, ["e2e4", "d7d5", "e4d5", "g8f6"], "black"), { net: -1, words: "a pawn" });
  // A knight for a pawn: 1.e4 e5 2.Nf3 Nc6 3.Nxe5 Nxe5 4.d3
  const trade = ["e2e4", "e7e5", "g1f3", "b8c6", "f3e5", "c6e5", "d2d3"];
  assert.deepEqual(winnings(fen, trade, "white"), { net: -2, words: "a knight for a pawn" });
  const promotes = winnings("7k/P7/8/8/8/8/8/K7 w - - 0 1", ["a7a8q", "h8h7"], "white");
  assert.match(promotes.words, /becomes a queen/);
});

test("a bad move is a Mistake, with the better move, its price and whether it was punished", async () => {
  // 3.Nxe5 gives a knight for a pawn, and Black takes it.
  const moves = ["e4", "e5", "Nf3", "Nc6", "Nxe5", "Nxe5", "d3"];
  const { ask, asked } = stockfish(moves, {
    4: { cp: 30, line: ["f1b5", "a7a6", "b5a4", "g8f6"] },
    5: { cp: 300, line: ["c6e5", "d2d4", "e5g6", "b1c3"] },
    6: { cp: -300, line: ["d2d4", "e5g6"] },
    7: { cp: 300, line: ["d7d6"] },
  });
  const game = readGame(raw("1. e4 e5 2. Nf3 Nc6 3. Nxe5 Nxe5 4. d3"), "laselu");
  const walk = new Walkthrough(game, ask);
  await walk.run();
  assert.equal(walk.done, true);
  assert.deepEqual([4, 5, 6].map((ply) => walk.kind(ply)), ["mistake", "best", "good"]);
  // It was looked at longer, both before and after the move.
  assert.ok(asked.some(([position, ms]) => position === 4 && ms > 500) && asked.some(([position, ms]) => position === 5 && ms > 500));
  const text = view.commentPart(walk, at(5));
  assert.match(text, /3\.Nxe5 is a mistake.*fell from 53% to 25%/s);
  assert.match(text, /After <span[^>]*>3\.\.\.Nxe5<\/span> it loses a knight for a pawn\. Your opponent found it\. Better was <span[^>]*>3\.Bb5</);
  assert.match(text, /Show better move/);
  assert.match(view.boardPart(walk, at(5)), /<g class="bad">/);
  assert.equal(walk.nextKey(0), 5);
  assert.equal(walk.nextKey(5), null);
  assert.match(view.summaryPart(walk), /You made 1 mistake, no inaccuracies and no strong moves\. Your opponent made no mistakes/);
  assert.match(view.movesPart(walk, at(5)), /aria-current="true">Nxe5 <b class="sign mistake">\?/);
  assert.match(view.commentPart(walk, at(7)), /The game ends here: Laselu won by resignation/);
  const top = [null, null, null, null, { text: "None of the <9> top games", address: "top-games.html#moves/0123456789/e4" }];
  assert.match(view.commentPart(walk, { ...at(5), top }), /None of the &#60;9&#62; top games <a href="top-games\.html#moves\/0123456789\/e4">See their games</);
  assert.doesNotMatch(view.commentPart(walk, { ...at(4), top }), /top games/);
});

test("a missed mate and an allowed one are named", async () => {
  const moves = ["f3", "e5", "g4", "d6"];
  const { ask } = stockfish(moves, {
    2: { cp: -60, line: ["b1c3"] },
    3: { mate: 1, line: ["d8h4"] },
    4: { cp: -60, line: ["b1c3"] },
  });
  const walk = new Walkthrough(readGame(raw("1. f3 e5 2. g4 d6"), "laselu"), ask);
  await walk.run();
  assert.match(view.commentPart(walk, at(3)), /It allows mate in 1, starting with <span[^>]*>2\.\.\.Qh4#<\/span>\. Your opponent missed it and played/);
  // The opponent's Mistake keeps its mark, but the next key moment only stops there when asked.
  assert.match(view.movesPart(walk, at(3)), />d6 <b class="sign mistake">/);
  assert.equal(walk.nextKey(3), null);
  assert.equal(walk.nextKey(3, true), 4);
  assert.match(view.controlsPart(walk, at(3)), /To the end/);
  assert.match(view.togglePart(walk, at(3)), /data-action="theirs" >/);
  assert.match(view.controlsPart(walk, { ...at(3), theirs: true }), /Next key moment/);
  assert.match(view.togglePart(walk, { theirs: true }), /data-action="theirs" checked>/);
  const missed = view.commentPart(walk, at(4));
  assert.match(missed, /Your opponent&#39;s 2\.\.\.d6 is a mistake.*rose from 0% to.*There was a mate in 1, starting with/s);
  assert.doesNotMatch(missed, /found it|missed it/);
});

test("the only good move is a Strong Move, but taking back isn't", async () => {
  const moves = ["e4", "d5", "exd5", "Qxd5", "Nc3"];
  const values = {
    2: { cp: 40, line: ["e4d5"] }, 3: { cp: -40, line: ["d8d5"] },
    4: { cp: 40, line: ["b1c3"] }, 5: { cp: -40, line: ["d5a5"] },
  };
  const poor = { cp: -300, line: ["a2a3"] };
  const { ask, asked } = stockfish(moves, values, { 2: { cp: 35, line: ["b1c3"] }, 3: poor, 4: poor });
  const white = new Walkthrough(readGame(raw("1. e4 d5 2. exd5 Qxd5 3. Nc3"), "laselu"), ask);
  await white.run();
  assert.deepEqual([2, 4].map((ply) => white.kind(ply)), ["best", "strong"]);
  assert.match(view.commentPart(white, at(5)), /3\.Nc3 is a strong move.*only good one.*at least 29 points/s);
  // Only the Player's own moves are compared with all others, and 2...Qxd5 takes back.
  assert.ok(!asked.some(([position, , among]) => among && position === 3));
  const black = readGame(raw("1. e4 d5 2. exd5 Qxd5 3. Nc3", {
    white: { username: "x", result: "win" }, black: { username: "laselu", result: "resigned" },
  }), "laselu");
  const other = new Walkthrough(black, ask);
  await other.run();
  assert.equal(other.kind(3), "best");
});

test("a draw by repetition is seen at the end of the game", async () => {
  const text = "1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8";
  const { ask } = stockfish([], {});
  const winning = async (fen, ms, among) => ({ ...(await ask(fen, ms, among)), cp: fen.includes(" w ") ? -600 : 600, line: ["e7e5"] });
  const walk = new Walkthrough(readGame(raw(text), "laselu"), winning);
  await walk.run();
  assert.equal(walk.kind(7), "mistake");
  assert.deepEqual(walk.reason(7), { kind: "draw" });
});

test("nothing is judged before Stockfish is done with it, and a failure says so", async () => {
  let answer;
  const walk = new Walkthrough(readGame(raw("1. e4 e5"), "laselu"), () => new Promise((resolve, reject) => { answer = reject; }));
  const running = walk.run();
  assert.equal(walk.kind(0), null);
  assert.match(view.commentPart(walk, at(1)), /hasn't judged this move yet/);
  assert.match(view.controlsPart(walk, at(0)), /disabled>Looking for the next/);
  assert.match(view.summaryPart(walk), /<progress/);
  answer(new Error("no engine"));
  await running;
  assert.match(view.summaryPart(walk), /Stockfish stopped/);
});

test("a walk that was left stops asking", async () => {
  let asked = 0;
  const walk = new Walkthrough(readGame(raw("1. e4 e5"), "laselu"), async () => {
    asked += 1;
    walk.stop();
    return { cp: 0, line: [] };
  });
  await walk.run();
  assert.equal(asked, 1);
  assert.equal(walk.done, false);
});

test("a line of Stockfish's is shown on the board from where it starts", async () => {
  const moves = ["e4", "e5"];
  const { ask } = stockfish(moves, {});
  const walk = new Walkthrough(readGame(raw("1. e4 e5"), "laselu"), ask);
  await walk.run();
  const side = { from: 1, moves: ["c5", "Nf3"], at: 2, title: "The better move" };
  assert.match(view.commentPart(walk, { at: 2, side }), /The better move.*1\.\.\.c5 2\.Nf3/s);
  assert.match(view.controlsPart(walk, { at: 2, side }), /aria-label="One move on" disabled.*Back to the game/s);
  assert.match(view.chartText(walk, 1), /^1\.e4: 50%$/);
});

test("the list names the games safely", () => {
  const html = view.listHtml([readGame(raw("1. e4 e5 2. Nf3"), "laselu")]);
  assert.match(html, /href="#7\/1798226502">Walk through your latest game/);
  assert.match(html, /&#60;Opp&#62;.*as White, blitz, 2 moves/s);
  assert.match(view.listHtml([]), /no games/);
});

test("Stockfish is asked for the time and moves that are wanted", async () => {
  const sent = [];
  const worker = { postMessage: (text) => sent.push(text) };
  const analyst = new Analyst(() => worker);
  const answer = analyst.ask("fen", 700, ["e2e4", "d2d4"]);
  worker.onmessage({ data: "info depth 9 seldepth 9 multipv 1 score cp 31 nodes 1 pv e2e4 e7e5" });
  worker.onmessage({ data: "bestmove e2e4" });
  assert.deepEqual(await answer, { cp: 31, mate: undefined, line: ["e2e4", "e7e5"] });
  assert.equal(sent[1], "go movetime 700 searchmoves e2e4 d2d4");
  const failing = analyst.ask("fen", 100);
  worker.onerror();
  await assert.rejects(failing, /no engine/);
});
