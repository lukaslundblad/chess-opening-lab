// Whether another move than the one an exercise asks for is good too. Many positions have
// several good moves, so no exercise calls a move wrong before Stockfish has compared the two
// in the browser (see docs/adr/0015).
import { Chess } from "./chess.mjs";
import { Opponent } from "./lost-win.mjs";

// The same as AS_GOOD in puzzles.py: a move is as good when it gives up less expected score than
// this, about 0.3 pawns in an even position.
const AS_GOOD = 0.03;
const MOVE_MS = 600;
// When it is a close call, a longer look decides, so that the same move isn't good one time and
// worse the next.
const LONG_MS = 1500;
const CLOSE = 0.03;
// Without an answer by then, such as on a slow connection, nothing is called wrong.
const PATIENCE_MS = 12_000;
export const MATE = 10_000;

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

  // { good, cost, best, own } for `played` against `wanted`, both SAN: the cost is in
  // centipawns, and `best` and `own` are the looks at the positions after them. It is null when
  // Stockfish can't say.
  compare(fen, wanted, played) {
    return this.inTurn(async () => {
      let [best, own] = [await this.after(fen, wanted), await this.after(fen, played)];
      const lost = () => share(best.value) - share(own.value);
      if (Math.abs(lost() - AS_GOOD) < CLOSE && played !== wanted) {
        [best, own] = [await this.after(fen, wanted, LONG_MS), await this.after(fen, played, LONG_MS)];
      }
      return { good: lost() < AS_GOOD, cost: Math.max(0, best.value - own.value), best, own };
    });
  }

  // { value, line } for a position: the Evaluation in centipawns for the side to move, and
  // Stockfish's best moves (UCI). It is null when Stockfish can't say.
  look(fen) {
    return this.inTurn(() => this.find(fen));
  }

  // The engine takes one question at a time.
  inTurn(question) {
    const answer = this.last.then(question).catch(() => null);
    this.last = answer;
    return answer;
  }

  // The same after a move, but with the Evaluation for the side that played it.
  async after(before, san, ms) {
    const chess = new Chess(before);
    chess.move(san);
    const { value, line } = await this.find(chess.fen(), ms);
    return { value: value && -value, line };
  }

  async find(fen, ms = MOVE_MS) {
    const chess = new Chess(fen);
    if (chess.isGameOver()) return { value: chess.isCheckmate() ? -MATE : 0, line: [] };
    // Short and long looks are kept apart, because two moves are only compared by equally long ones.
    const key = `${ms} ${fen}`;
    if (!this.known.has(key)) this.known.set(key, await this.ask(fen, ms));
    return this.known.get(key);
  }

  ask(fen, moveMs) {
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
        this.engine.ask(fen, (_, { cp, mate, pv = [] }) => value({ value: cp ?? Math.sign(mate ?? 0) * MATE, line: pv }), done(reject), { moveMs });
      } catch (error) {
        done(reject)(error);
      }
    });
  }
}

const judge = new MoveJudge(() => new Worker("stockfish/stockfish-19-lite-single.js"));
export const compareMoves = (fen, wanted, played) => judge.compare(fen, wanted, played);
export const lookAt = (fen) => judge.look(fen);
