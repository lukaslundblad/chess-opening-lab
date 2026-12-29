// Judges whole Games before they are opened, with the Walkthrough's own rules and the Stockfish
// program of this computer (see docs/adr/0023). walkthroughs.py starts it:
//
//   node judge-games.mjs <path to Stockfish> <Games at a time> <seconds>
//
// It reads { number, colour, pgn } from standard input, one Game per line, and writes
// { number, walkthrough } for each one that is done. When the seconds are up, no new Game is
// started.
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { createInterface } from "node:readline";
import { movesOfPgn } from "./web/opponent.mjs";
import { Analyst, Walkthrough } from "./web/walkthrough.mjs";

// The program is several times faster than the browser's Stockfish, so these looks go deeper
// although they take about as long.
const LOOKS = { quick: 150, long: 500 };
const LINES = 3;

const [, , stockfish, atOnce, seconds] = process.argv;
const processes = [];

// The program behind the few parts of a Web Worker that Opponent uses.
function startWorker() {
  const engine = spawn(stockfish, { stdio: ["pipe", "pipe", "inherit"] });
  processes.push(engine);
  const worker = { postMessage: (text) => engine.stdin.write(`${text}\n`) };
  createInterface({ input: engine.stdout }).on("line", (data) => worker.onmessage({ data }));
  engine.on("error", () => worker.onerror());
  engine.on("exit", () => worker.onerror());
  engine.stdin.on("error", () => {}); // the exit says it
  return worker;
}

const games = [];
for await (const line of createInterface({ input: process.stdin })) if (line) games.push(JSON.parse(line));

const until = Date.now() + Number(seconds) * 1000;
let failed = false;

async function work() {
  const analyst = new Analyst(startWorker, { lines: LINES });
  while (games.length && Date.now() < until) {
    const { number, colour, pgn } = games.shift();
    const game = { colour, moves: movesOfPgn(pgn, Infinity) };
    const walkthrough = new Walkthrough(game, (...question) => analyst.ask(...question), undefined, LOOKS);
    await walkthrough.run();
    if (walkthrough.done) process.stdout.write(`${JSON.stringify({ number, walkthrough })}\n`);
    else {
      failed = true;
      return;
    }
  }
}

await Promise.all(Array.from({ length: Number(atOnce) || availableParallelism() }, work));
for (const engine of processes) engine.kill();
process.exitCode = failed ? 1 : 0;
