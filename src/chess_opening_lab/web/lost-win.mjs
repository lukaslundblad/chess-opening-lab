// The rules of Beat the clock: the Player plays a Lost Win on against Stockfish, with the time
// they really had. The page draws it, and `now` is a clock in milliseconds.
import { Chess } from "./chess.mjs";
import { distinct, parseInfo, rankOf } from "./engine.mjs";

// The opponent gives up when they are this far behind, or about to be mated, twice in a row.
const HOPELESS = -1000;
const MATE_SOON = 5;

export class LostWinGame {
  constructor(position, now) {
    this.now = now;
    this.colour = position.colour === "white" ? "w" : "b";
    this.chess = new Chess(position.fen);
    this.increment = position.increment * 1000;
    this.start = position.seconds * 1000;
    this.left = this.start;
    this.since = now(); // when the Player's clock started running, or null while it stands still
    this.moves = 0;
    this.hopeless = 0;
    this.result = null; // { won, text } once the game is over
  }

  get isPlayersTurn() {
    return !this.result && this.since !== null;
  }

  timeLeft() {
    return Math.max(0, this.left - (this.since === null ? 0 : this.now() - this.since));
  }

  // The average seconds the Player used for a move.
  pace() {
    const used = this.start + this.moves * this.increment - this.timeLeft();
    return this.moves ? used / 1000 / this.moves : 0;
  }

  // Ends the game if the Player's time is up. To be called while their clock runs.
  tick() {
    if (this.isPlayersTurn && this.timeLeft() === 0) this.end(false, "Your time ran out.");
    return !this.result;
  }

  play(san) {
    if (!this.isPlayersTurn || !this.tick()) return;
    const left = this.timeLeft();
    this.chess.move(san);
    this.moves += 1;
    this.left = left + this.increment;
    this.since = null;
    this.checkBoard(true);
  }

  // Stockfish's move (UCI) and its own Evaluation: { cp } or { mate }, from its side.
  answer(uci, { cp, mate } = {}) {
    if (this.result) return;
    const lost = mate === undefined ? cp <= HOPELESS : mate < 0 && -mate <= MATE_SOON;
    this.hopeless = lost ? this.hopeless + 1 : 0;
    if (this.hopeless === 2) return this.end(true, "Your opponent gave up.");
    this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    this.since = this.now();
    this.checkBoard(false);
  }

  checkBoard(playerMoved) {
    if (this.chess.isCheckmate()) this.end(playerMoved, playerMoved ? "Checkmate." : "Checkmate, you lost.");
    else if (this.chess.isGameOver()) this.end(false, "It's a draw, and you had a win.");
  }

  end(won, text) {
    this.left = this.timeLeft();
    this.since = null;
    this.result = { won, text };
  }
}

// "0:27", and with tenths below ten seconds.
export function clockText(ms) {
  const seconds = ms / 1000;
  if (seconds < 10) return `0:0${(Math.floor(seconds * 10) / 10).toFixed(1)}`;
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

// Stockfish as the opponent. It gets the same short time for every move.
export class Opponent {
  constructor(createWorker, moveMs = 300) {
    Object.assign(this, { createWorker, moveMs, worker: null, asked: null, pending: 0, lines: 1 });
  }

  // Loading the engine takes a moment, so the page does it before the clock starts.
  load() {
    if (this.worker) return;
    this.worker = this.createWorker();
    this.worker.onmessage = ({ data }) => this.receive(String(data));
    this.worker.onerror = () => {
      this.failed = true;
      this.asked?.onError();
      this.asked = null;
    };
  }

  // Calls onMove(uci, info) with Stockfish's move, unless `forget` was called meanwhile. It
  // only looks at the moves in `among` (UCI) when there are any. With more than one of the
  // `lines`, the info has that many of the best moves in its `lines`.
  ask(fen, onMove, onError, { moveMs = this.moveMs, among = [], lines = 1 } = {}) {
    if (this.failed) return onError();
    this.load();
    this.asked = { onMove, onError, info: {}, found: [], lines, stale: this.pending };
    this.pending += 1;
    if (lines !== this.lines) {
      this.lines = lines;
      this.worker.postMessage(`setoption name MultiPV value ${lines}`);
    }
    this.worker.postMessage(`position fen ${fen}`);
    this.worker.postMessage(`go movetime ${moveMs}${among.length ? ` searchmoves ${among.join(" ")}` : ""}`);
  }

  forget() {
    this.asked = null;
  }

  receive(text) {
    const { asked } = this;
    if (!text.startsWith("bestmove")) {
      const info = parseInfo(text);
      if (!info || !asked || asked.stale) return;
      const rank = rankOf(text);
      asked.found[rank - 1] = info;
      if (rank === 1) asked.info = info;
      return;
    }
    // An answer to a position that was forgotten comes before the one asked for.
    this.pending -= 1;
    if (asked?.stale) {
      asked.stale -= 1;
      return;
    }
    this.asked = null;
    asked?.onMove(text.split(" ")[1], asked.lines > 1 ? { ...asked.info, lines: distinct(asked.found) } : asked.info);
  }
}
