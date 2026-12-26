// Whether another move than the one an exercise asks for is good too. Many positions have
// several good moves, so no exercise calls a move wrong before Stockfish has compared the two
// in the browser (see docs/adr/0015).
import { Chess } from "./chess.mjs";
import { Opponent } from "./lost-win.mjs";

// The same as AS_GOOD in puzzles.py: a move is as good when it gives up less expected score than
// this, about 0.3 pawns in an even position.
const AS_GOOD = 0.03;
const MOVE_MS = 600;
// Without an answer by then, such as on a slow connection, nothing is called wrong.
const PATIENCE_MS = 12_000;
const MATE = 10_000;

const share = (centipawns) => 1 / (1 + Math.exp(-0.00368208 * centipawns));

// "0.4 pawns worse", from centipawns.
export const howMuchWorse = (cost) => (cost >= 1000 ? "much worse" : `${(cost / 100).toFixed(1)} pawns worse`);

export class MoveJudge {
  constructor(createWorker, patience = PATIENCE_MS) {
    this.engine = new Opponent(createWorker, MOVE_MS);
    this.patience = patience;
    this.known = new Map();
    this.last = Promise.resolve();
  }

  // { good, cost } for `played` against `wanted`, both SAN: the cost is in centipawns. It is
  // null when Stockfish can't say. The engine takes one question at a time.
  compare(fen, wanted, played) {
    const answer = this.last.then(async () => {
      try {
        const [best, own] = [await this.valueAfter(fen, wanted), await this.valueAfter(fen, played)];
        return { good: share(best) - share(own) < AS_GOOD, cost: Math.max(0, best - own) };
      } catch {
        return null;
      }
    });
    this.last = answer;
    return answer;
  }

  // The Evaluation after a move, from the side that played it.
  async valueAfter(before, san) {
    const chess = new Chess(before);
    chess.move(san);
    if (chess.isCheckmate()) return MATE;
    if (chess.isGameOver()) return 0;
    const fen = chess.fen();
    if (!this.known.has(fen)) this.known.set(fen, -(await this.ask(fen)));
    return this.known.get(fen);
  }

  ask(fen) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.engine.forget();
        reject(new Error("no answer"));
      }, this.patience);
      const done = (settle) => (value) => {
        clearTimeout(timer);
        settle(value);
      };
      const value = done(resolve);
      try {
        this.engine.ask(fen, (_, { cp, mate }) => value(cp ?? Math.sign(mate ?? 0) * MATE), done(reject));
      } catch (error) {
        done(reject)(error);
      }
    });
  }
}

const judge = new MoveJudge(() => new Worker("stockfish/stockfish-19-lite-single.js"));
export const compareMoves = (fen, wanted, played) => judge.compare(fen, wanted, played);
