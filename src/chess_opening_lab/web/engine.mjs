// Stockfish in the browser, for the Evaluation bar on the My openings page and the Suggestions in
// the Walkthrough. The engine is
// stockfish.js's small single-threaded build in web/stockfish (see docs/adr/0007).
import { Chess } from "./chess.mjs";
import { moveLabel } from "./openings-model.mjs";

const MAX_DEPTH = 20;
const MAX_MS = 8000;
const LINE_PLIES = 6;

// A finished "info" line from the engine, or null. The score is for the side to move.
export function parseInfo(text) {
  const match = /^info depth (\d+) .*?\bscore (cp|mate) (-?\d+) (?!lowerbound|upperbound).*?\bpv (.+)$/.exec(text);
  if (!match) return null;
  const [, depth, kind, value, pv] = match;
  return { depth: Number(depth), [kind]: Number(value), pv: pv.trim().split(/\s+/) };
}

// Which of the best moves an "info" line is about, when Stockfish is asked for several.
export const rankOf = (text) => Number(/ multipv (\d+) /.exec(text)?.[1] ?? 1);

// The best moves that were found, the best first. A search that was cut short can have the same
// move twice, once from the depth before.
export const distinct = (lines) =>
  lines.filter((info, i) => info && lines.findIndex((other) => other?.pv[0] === info.pv[0]) === i);

// The Evaluation from the Player's side: `share` is their expected score from 0 to 1 (the same
// curve as positions.py), `label` the number and `line` Stockfish's moves.
export function describe(fen, info, colour) {
  const chess = new Chess(fen);
  const own = (chess.turn() === "w") === (colour === "white");
  const sign = own ? 1 : -1;
  const startPly = (chess.moveNumber() - 1) * 2 + (chess.turn() === "w" ? 0 : 1);
  const line = [];
  for (const [i, uci] of info.pv.slice(0, LINE_PLIES).entries()) {
    const { san } = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    line.push(i === 0 || (startPly + i) % 2 === 0 ? moveLabel(san, startPly + i) : san);
  }
  const result = { depth: info.depth, line: line.join(" ") };
  if (info.mate !== undefined) {
    const winning = info.mate * sign > 0;
    return { ...result, share: winning ? 1 : 0, label: `${winning ? "" : "-"}M${Math.abs(info.mate)}` };
  }
  const centipawns = info.cp * sign;
  const pawns = (Math.abs(centipawns) / 100).toFixed(1);
  const mark = pawns === "0.0" ? "" : centipawns > 0 ? "+" : "-";
  return { ...result, share: 1 / (1 + Math.exp(-0.00368208 * centipawns)), label: `${mark}${pawns}` };
}

// A position where the game is over needs no engine.
export function finalResult(fen, colour) {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) {
    const lost = (chess.turn() === "w") === (colour === "white");
    return { share: lost ? 0 : 1, label: "#", line: "Checkmate", depth: 0 };
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) {
    return { share: 0.5, label: "0.0", line: "Draw", depth: 0 };
  }
  return null;
}

// Searches one position at a time and always the newest one asked for. The engine must answer
// "bestmove" to a stopped search before it takes the next, so a new position waits for that.
export class Engine {
  // With more than one of the `lines`, what onInfo gets has the best moves in its `lines`.
  constructor(createWorker, lines = 1) {
    this.createWorker = createWorker;
    this.lines = lines;
    this.known = new Map();
    this.worker = null;
    this.running = null;
    this.wanted = null;
    this.failed = false;
  }

  // Calls onInfo with ever deeper results for the position, then stops by itself.
  analyse(fen, onInfo, onError) {
    if (this.wanted?.fen === fen) {
      Object.assign(this.wanted, { onInfo, onError });
      const latest = this.known.get(fen);
      if (latest) onInfo(latest);
      return;
    }
    this.wanted = { fen, onInfo, onError };
    if (this.failed) return onError?.();
    const known = this.known.get(fen);
    if (known) onInfo(known);
    if (known?.done) return this.halt();
    if (!this.worker) this.start();
    else if (this.running) this.halt();
    else this.search();
  }

  stop() {
    this.wanted = null;
    this.halt();
  }

  halt() {
    if (this.running && !this.running.stopped) {
      this.running.stopped = true;
      this.worker.postMessage("stop");
    }
  }

  start() {
    try {
      this.worker = this.createWorker();
    } catch {
      return this.fail();
    }
    this.worker.onmessage = ({ data }) => this.receive(String(data));
    this.worker.onerror = () => this.fail();
    if (this.lines > 1) this.worker.postMessage(`setoption name MultiPV value ${this.lines}`);
    this.search();
  }

  fail() {
    this.failed = true;
    this.running = null;
    this.wanted?.onError?.();
  }

  search() {
    const { fen } = this.wanted;
    this.running = { fen, stopped: false };
    this.worker.postMessage(`position fen ${fen}`);
    this.worker.postMessage(`go depth ${MAX_DEPTH} movetime ${MAX_MS}`);
  }

  receive(text) {
    if (!this.running) return;
    const { fen, stopped } = this.running;
    if (text.startsWith("bestmove")) {
      const latest = this.known.get(fen);
      if (latest && !stopped) latest.done = true;
      this.running = null;
      if (this.wanted && !this.known.get(this.wanted.fen)?.done) this.search();
      return;
    }
    const info = parseInfo(text);
    if (!info || stopped) return;
    const latest = this.known.get(fen);
    const rank = rankOf(text);
    if (rank > 1) {
      if (!latest || info.depth < (latest.lines[rank - 1]?.depth ?? 0)) return;
      latest.lines[rank - 1] = info;
    } else {
      if (info.depth < (latest?.depth ?? 0)) return;
      this.known.set(fen, this.lines > 1 ? { ...info, lines: [info, ...(latest?.lines.slice(1) ?? [])] } : info);
    }
    if (this.wanted?.fen === fen) this.wanted.onInfo(this.known.get(fen));
  }
}
