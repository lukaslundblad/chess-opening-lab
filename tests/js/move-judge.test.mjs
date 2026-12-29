// Tests for judging another move than the one an exercise asks for.
import test from "node:test";
import assert from "node:assert/strict";
import { howMuchWorse, MoveJudge } from "../../src/chess_opening_lab/web/move-judge.mjs";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// A Stockfish that knows the Evaluation of some positions, by how they begin.
function judge(values) {
  const asked = [];
  let fen;
  const worker = {
    postMessage(text) {
      if (text.startsWith("position")) fen = text.slice("position fen ".length);
      else {
        asked.push(fen);
        const [, score] = Object.entries(values).find(([start]) => fen.startsWith(start));
        queueMicrotask(() => {
          worker.onmessage({ data: `info depth 12 seldepth 14 multipv 1 score ${score} nodes 1 pv a7a6` });
          worker.onmessage({ data: "bestmove a7a6" });
        });
      }
    },
  };
  return { asked, judge: new MoveJudge(() => worker) };
}

const D4 = "rnbqkbnr/pppppppp/8/8/3P4";
const E4 = "rnbqkbnr/pppppppp/8/8/4P3";
const G4 = "rnbqkbnr/pppppppp/8/8/6P1";

test("a move is good when it is about as good as the wanted one", async () => {
  // The Evaluations are from the side to move, which is the opponent.
  const { judge: j, asked } = judge({ [D4]: "cp -30", [E4]: "cp -10", [G4]: "cp 80" });
  const [close, far] = await Promise.all([j.compare(START, "d4", "e4"), j.compare(START, "d4", "g4")]);
  const best = { value: 30, line: ["a7a6"] };
  assert.deepEqual(close, { good: true, cost: 20, best, own: { value: 10, line: ["a7a6"] } });
  assert.deepEqual(far, { good: false, cost: 110, best, own: { value: -80, line: ["a7a6"] } });
  // The wanted move is only looked at once, but a close call is looked at again for longer.
  assert.equal(asked.filter((fen) => fen.startsWith(G4)).length, 1);
  assert.equal(asked.filter((fen) => fen.startsWith(D4)).length, 2);
  assert.equal(asked.filter((fen) => fen.startsWith(E4)).length, 2);
  // A better move than the line's own is good too.
  const { good, cost } = await j.compare(START, "e4", "d4");
  assert.deepEqual([good, cost], [true, 0]);
});

test("when both moves win easily, it doesn't matter by how much", async () => {
  const { judge: j } = judge({ [D4]: "cp -1500", [E4]: "cp -1000", [G4]: "mate 2" });
  assert.equal((await j.compare(START, "d4", "e4")).good, true);
  const lost = await j.compare(START, "d4", "g4");
  assert.equal(lost.good, false);
  assert.equal(howMuchWorse(lost.cost), "much worse");
});

test("a finished game needs no engine", async () => {
  const fen = "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2";
  const { judge: j, asked } = judge({ rnb1kbnr: "cp 0", rnbqkbnr: "cp 0" });
  assert.equal((await j.compare(fen, "Qh4#", "d5")).good, false);
  assert.equal(asked.length, 1);
});

test("without Stockfish there is no verdict", async () => {
  assert.equal(await new MoveJudge(() => { throw new Error("no worker"); }).compare(START, "d4", "e4"), null);
  const silent = new MoveJudge(() => ({ postMessage() {} }), 5);
  assert.equal(await silent.compare(START, "d4", "e4"), null);
});

test("a position is looked at for the side to move", async () => {
  const { judge: j } = judge({ [D4]: "cp -30" });
  assert.deepEqual(await j.look(`${D4}/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1`), { value: -30, line: ["a7a6"] });
  const mated = "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3";
  assert.deepEqual(await j.look(mated), { value: -10_000, line: [] });
  assert.equal(await new MoveJudge(() => { throw new Error("no worker"); }).look(START), null);
});
