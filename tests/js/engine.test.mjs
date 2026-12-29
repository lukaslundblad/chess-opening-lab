// Tests for the Evaluation bar's engine: reading its answers, and the real engine itself.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { describe, distinct, Engine, finalResult, parseInfo } from "../../src/chess_opening_lab/web/engine.mjs";
import { positionAfter } from "../../src/chess_opening_lab/web/openings-model.mjs";

const fenAfter = (moves) => positionAfter(moves ? moves.split(" ") : []).fen();
const START = fenAfter("");
const AFTER_E4 = fenAfter("e4");
const info = (depth, score, pv) =>
  `info depth ${depth} seldepth 9 multipv 1 score ${score} nodes 1 nps 1 hashfull 0 time 1 pv ${pv}`;

test("only finished info lines count", () => {
  assert.deepEqual(parseInfo(info(12, "cp -26", "e7e5 g1f3")), { depth: 12, cp: -26, pv: ["e7e5", "g1f3"] });
  assert.deepEqual(parseInfo(info(5, "mate 3", "e7e5")), { depth: 5, mate: 3, pv: ["e7e5"] });
  assert.equal(parseInfo(info(12, "cp 30 lowerbound", "e7e5")), null);
  assert.equal(parseInfo("info depth 3 currmove e2e4 currmovenumber 1"), null);
  assert.equal(parseInfo("bestmove e2e4"), null);
});

test("the Evaluation is from the Player's side, whoever is to move", () => {
  // Black is to move and is 50 centipawns better.
  const answer = { depth: 9, cp: 50, pv: ["e7e5", "g1f3", "b8c6"] };
  const black = describe(AFTER_E4, answer, "black");
  assert.equal(black.label, "+0.5");
  assert.ok(black.share > 0.5);
  assert.equal(black.line, "1...e5 2.Nf3 Nc6");
  const white = describe(AFTER_E4, answer, "white");
  assert.equal(white.label, "-0.5");
  assert.ok(Math.abs(white.share + black.share - 1) < 1e-9);
  assert.equal(describe(START, { depth: 9, cp: -3, pv: ["e2e4"] }, "white").label, "0.0");
  assert.equal(describe(AFTER_E4, { depth: 9, mate: 2, pv: ["e7e5"] }, "white").label, "-M2");
  assert.equal(describe(AFTER_E4, { depth: 9, mate: 2, pv: ["e7e5"] }, "black").share, 1);
});

test("a finished game needs no engine", () => {
  const mated = fenAfter("f3 e5 g4 Qh4#");
  assert.equal(finalResult(mated, "white").share, 0);
  assert.equal(finalResult(mated, "black").share, 1);
  assert.equal(finalResult(START, "white"), null);
});

test("a new position stops the old search and waits for it to end", () => {
  const sent = [];
  const worker = { postMessage: (text) => sent.push(text) };
  const engine = new Engine(() => worker);
  const say = (data) => worker.onmessage({ data });
  const seen = [];
  engine.analyse(START, (i) => seen.push(["start", i.depth]));
  say(info(1, "cp 10", "e2e4"));
  engine.analyse(AFTER_E4, (i) => seen.push(["e4", i.depth]));
  assert.equal(sent.at(-1), "stop");
  say(info(2, "cp 10", "e2e4"));
  say("bestmove e2e4");
  assert.equal(sent.at(-2), `position fen ${AFTER_E4}`);
  say(info(1, "cp -10", "e7e5"));
  say("bestmove e7e5");
  assert.deepEqual(seen, [["start", 1], ["e4", 1]]);
  // A finished position is answered from memory.
  const before = sent.length;
  engine.stop();
  engine.analyse(AFTER_E4, (i) => seen.push(["again", i.depth]));
  assert.deepEqual(seen.at(-1), ["again", 1]);
  assert.equal(sent.length, before);
});

test("several best moves are kept together as they get deeper", () => {
  const sent = [];
  const worker = { postMessage: (text) => sent.push(text) };
  const engine = new Engine(() => worker, 3);
  const ranked = (rank, depth, pv) => worker.onmessage({ data: info(depth, "cp 10", pv).replace("multipv 1", `multipv ${rank}`) });
  let last;
  engine.analyse(START, (i) => { last = i.lines.map((l) => `${l.depth} ${l.pv[0]}`); });
  assert.equal(sent[0], "setoption name MultiPV value 3");
  ranked(1, 5, "e2e4");
  ranked(2, 5, "d2d4");
  ranked(3, 5, "c2c4");
  assert.deepEqual(last, ["5 e2e4", "5 d2d4", "5 c2c4"]);
  ranked(1, 6, "d2d4");
  assert.deepEqual(last, ["6 d2d4", "5 d2d4", "5 c2c4"]);
  ranked(3, 4, "a2a3");
  assert.deepEqual(last, ["6 d2d4", "5 d2d4", "5 c2c4"]);
  assert.deepEqual(distinct([{ pv: ["d2d4"] }, { pv: ["d2d4"] }, undefined, { pv: ["c2c4"] }]).length, 2);
});

test("a browser that can't run the engine is told once per position", () => {
  let failures = 0;
  const engine = new Engine(() => {
    throw new Error("no WebAssembly");
  });
  engine.analyse(START, () => {}, () => failures++);
  engine.analyse(AFTER_E4, () => {}, () => failures++);
  assert.equal(failures, 2);
});

test("the engine shipped with the site finds a mate in one", async () => {
  const path = fileURLToPath(
    new URL("../../src/chess_opening_lab/web/stockfish/stockfish-19-lite-single.js", import.meta.url),
  );
  const engine = spawn(process.execPath, [path], { stdio: "pipe" });
  try {
    const best = await new Promise((resolve, reject) => {
      let text = "";
      engine.on("error", reject);
      engine.stdout.on("data", (chunk) => {
        text += chunk;
        const match = /bestmove (\S+)/.exec(text);
        if (match) resolve(match[1]);
      });
      engine.stdin.write(`position fen ${fenAfter("f3 e5 g4")}\ngo depth 6\n`);
    });
    assert.equal(best, "d8h4");
  } finally {
    engine.kill();
  }
});
