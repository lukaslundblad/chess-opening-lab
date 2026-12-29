// The Walkthrough: one whole Game, with every move judged by Stockfish, in the browser or
// beforehand by judge-games.mjs (see docs/adr/0017 and 0023). Only rules, without the page.
import { Chess } from "./chess.mjs";
import { Opponent } from "./lost-win.mjs";
import { movesOfPgn } from "./opponent.mjs";

// How much expected score a move gives away before it is no longer good, and before it is a
// Mistake: the same as SLIP_DROP in positions.py.
const INACCURATE = 0.05;
const MISTAKE = 0.1;
// Every position gets a quick look, and a move that may be more than fine a longer one.
const QUICK_MS = 120;
const LONG_MS = 700;
const DOUBT = 0.035;
// A sacrifice gives up at least this much material, in pawns. It is only brilliant when it gives
// away less expected score than this and leaves the Player no worse than even.
const SACRIFICE = 2;
const AS_GOOD = 0.02;
const EVEN = 0.5;
// With fewer moves to choose from than this, finding the only good one says little.
const LEAST_CHOICE = 4;
// What is stored of a Walkthrough is only used while this is the same. To be raised when the
// rules above, or what is stored, change. walkthroughs.py has the same number.
export const VERSION = 1;
const MATE = 10_000;
// How far a line is followed to see what it wins, and shown.
const LINE_PLIES = 8;
const PATIENCE_MS = 20_000;

const share = (centipawns) => 1 / (1 + Math.exp(-0.00368208 * centipawns));
const other = (colour) => (colour === "white" ? "black" : "white");
export const moverOf = (ply) => (ply % 2 ? "black" : "white");

// ---------------------------------------------------------------------------------------
// The Game

const RESULTS = { win: "win", agreed: "draw", repetition: "draw", stalemate: "draw", insufficient: "draw",
  "50move": "draw", timevsinsufficient: "draw" };

const tag = (pgn, name) => new RegExp(`\\[${name} "([^"]*)"\\]`).exec(pgn)?.[1] ?? "";

// "French Defense Tarrasch", like opening_name in study.py.
function openingOf(pgn) {
  const address = /\/openings\/([^"]+)"/.exec(pgn)?.[1] ?? "";
  return address.split(/\.\.\.|-\d/)[0].split("-").filter(Boolean).join(" ");
}

export const numberOf = (url) => url.replace(/\/+$/, "").split("/").at(-1);

// What the Walkthrough needs of a game as chess.com gives it.
export function readGame(raw, player) {
  const colour = raw.white.username.toLowerCase() === player.toLowerCase() ? "white" : "black";
  const pgn = raw.pgn ?? "";
  const clocks = [...pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map(
    ([, h, m, s]) => Number(h) * 3600 + Number(m) * 60 + Number(s),
  );
  const control = /^(\d+)(?:\+(\d+))?$/.exec(raw.time_control ?? "");
  return {
    number: numberOf(raw.url),
    url: raw.url,
    time: raw.end_time,
    colour,
    outcome: RESULTS[raw[colour].result] ?? "loss",
    opponent: raw[other(colour)].username,
    opening: openingOf(pgn),
    kind: raw.time_class,
    ending: tag(pgn, "Termination"),
    moves: movesOfPgn(pgn, Infinity),
    clocks: control ? clocks : [],
    start: control ? Number(control[1]) : 0,
    increment: control ? Number(control[2] ?? 0) : 0,
  };
}

// The seconds a move took and left on the clock, or null when chess.com doesn't say.
export function timeOf({ clocks, start, increment }, ply) {
  const left = clocks[ply];
  if (left === undefined) return null;
  const before = ply < 2 ? start : clocks[ply - 2];
  return { left, used: Math.max(0, before + increment - left) };
}

// ---------------------------------------------------------------------------------------
// What a line wins

const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const NAMES = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen" };
const NUMBERS = ["", "a", "two", "three", "four", "five"];

function count(chess) {
  const pieces = { w: {}, b: {} };
  for (const piece of chess.board().flat()) {
    if (piece && piece.type !== "k") pieces[piece.color][piece.type] = (pieces[piece.color][piece.type] ?? 0) + 1;
  }
  return pieces;
}

const listed = (pieces) => {
  const parts = Object.entries(pieces).map(([type, n]) => `${NUMBERS[n] ?? n} ${NAMES[type]}${n > 1 ? "s" : ""}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
};

// The material a line (UCI) wins for `colour`: `net` in pawns, and in words, such as "a knight
// for a pawn", what the side that comes out ahead gets. A line is followed to its last quiet
// move, because the one after a capture may take back.
export function winnings(fen, line, colour) {
  const chess = new Chess(fen);
  const start = count(chess);
  let end = start;
  for (const uci of line.slice(0, LINE_PLIES)) {
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (!move.captured || chess.isCheckmate()) end = count(chess);
  }
  const own = colour[0];
  const their = own === "w" ? "b" : "w";
  const lost = { [own]: {}, [their]: {} };
  let net = 0;
  let promoted = false;
  for (const [type, value] of Object.entries(VALUES)) {
    const gone = (side) => (start[side][type] ?? 0) - (end[side][type] ?? 0);
    const [mine, theirs] = [gone(own), gone(their)];
    net += (theirs - mine) * value;
    if (mine < 0 || theirs < 0) promoted = true;
    if (mine > theirs) lost[own][type] = mine - theirs;
    if (theirs > mine) lost[their][type] = theirs - mine;
  }
  if (!net) return { net, words: "" };
  if (promoted) return { net, words: "material, with a pawn that becomes a queen" };
  const [won, paid] = net > 0 ? [lost[their], lost[own]] : [lost[own], lost[their]];
  return { net, words: `${listed(won)}${Object.keys(paid).length ? ` for ${listed(paid)}` : ""}` };
}

// How much material the side to move wins on a square, in pawns, when both sides take there for
// as long as it pays. Only legal moves count, so a pinned piece doesn't protect.
function wonOn(chess, square) {
  const takers = chess.moves({ verbose: true }).filter((m) => m.captured && m.to === square);
  if (!takers.length) return 0;
  const taker = takers.reduce((a, b) => ((VALUES[b.piece] ?? 100) < (VALUES[a.piece] ?? 100) ? b : a));
  chess.move(taker);
  const won = VALUES[taker.captured] - wonOn(chess, square);
  chess.undo();
  return Math.max(0, won);
}

// Whether a move offers a piece for clearly less than it is worth. A piece that was already lost
// isn't offered.
export function isSacrifice(fen, uci) {
  const chess = new Chess(fen);
  const inCheck = chess.inCheck();
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (move.piece === "k") return false;
  const gained = (VALUES[move.captured] ?? 0) + (move.promotion ? VALUES[move.promotion] - 1 : 0);
  if (wonOn(chess, move.to) - gained < SACRIFICE) return false;
  if (inCheck) return true;
  const [board, turn, castling, , ...rest] = fen.split(" ");
  const waited = new Chess([board, turn === "w" ? "b" : "w", castling, "-", ...rest].join(" "));
  return wonOn(waited, move.from) < SACRIFICE;
}

// ---------------------------------------------------------------------------------------
// Stockfish

export class Analyst {
  // With more than one of the `lines`, an answer has the next best moves in `rest`.
  constructor(createWorker, { patience = PATIENCE_MS, lines = 1 } = {}) {
    this.engine = new Opponent(createWorker, QUICK_MS);
    Object.assign(this, { patience, lines });
  }

  // { cp or mate, depth, line (UCI) }, from the side to move.
  ask(fen, moveMs, among) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("no answer")), this.patience);
      const settle = (finish) => (value) => {
        clearTimeout(timer);
        finish(value);
      };
      try {
        this.engine.ask(
          fen,
          (uci, info) => {
            clearTimeout(timer);
            const lookOf = ({ cp, mate, depth, pv }) => ({ cp, mate, depth, line: pv ?? [uci] });
            const rest = info.lines?.slice(1).map(lookOf);
            resolve({ ...lookOf(info), ...(rest && { rest }) });
          },
          settle(() => reject(new Error("no engine"))),
          { moveMs, among, lines: among ? 1 : this.lines },
        );
      } catch (error) {
        settle(reject)(error);
      }
    });
  }
}

// ---------------------------------------------------------------------------------------
// The Walkthrough

// The first moves of a line (UCI) from a position, in SAN.
export function sansFrom(fen, line) {
  const chess = new Chess(fen);
  return line.slice(0, LINE_PLIES).map(
    (uci) => chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san,
  );
}

// A look without the moves that are never shown.
const short = (look) =>
  look ? { ...look, line: look.line.slice(0, LINE_PLIES), ...(look.rest && { rest: look.rest.map(short) }) } : null;

export class Walkthrough {
  // `ask(fen, ms, among)` is Stockfish, and `onChange` hears that more is known.
  // `quick` and `long` are the milliseconds for a look.
  constructor(game, ask, onChange = () => {}, { quick = QUICK_MS, long = LONG_MS } = {}) {
    Object.assign(this, { game, ask, onChange, quickMs: quick, longMs: long, stopped: false, done: false, trouble: false });
    const chess = new Chess();
    this.fens = [chess.fen()];
    this.played = []; // { uci, san, takesBack, choice, offers }
    let last = null;
    for (const san of game.moves) {
      const choice = chess.moves().length;
      const move = chess.move(san);
      const takesBack = Boolean(move.captured && last?.captured && last.to === move.to);
      const uci = `${move.from}${move.to}${move.promotion ?? ""}`;
      const own = moverOf(this.played.length) === game.colour;
      const offers = own && !takesBack && choice > 1 && isSacrifice(this.fens.at(-1), uci);
      this.played.push({ uci, san: move.san, takesBack, choice, offers });
      this.fens.push(chess.fen());
      last = move;
    }
    // A repetition can only be seen with the whole Game, and only the end can be over.
    this.end = chess.isCheckmate() ? { mate: 0, line: [] } : chess.isGameOver() ? { cp: 0, line: [] } : null;
    this.quick = [];
    this.long = [];
    this.others = []; // what the best of all other moves was worth, for the Player's good moves
    this.settled = this.played.map(() => false);
  }

  // What is stored of a Walkthrough that is done, for `restore`.
  toJSON() {
    const looks = (list) => Array.from(list, short);
    const { quick, long, others } = this;
    return { version: VERSION, moves: this.game.moves.join(" "), quick: looks(quick), long: looks(long), others: looks(others) };
  }

  // Takes over what was stored, unless it is of another Game or from older rules.
  restore(stored) {
    if (stored?.version !== VERSION || stored.moves !== this.game.moves.join(" ")) return false;
    const { quick, long, others } = stored;
    Object.assign(this, { quick, long, others, done: true, settled: this.played.map(() => true) });
    return true;
  }

  get length() {
    return this.played.length;
  }

  // The expected score of the side to move.
  static worth({ cp, mate }) {
    if (mate === undefined) return share(cp ?? 0);
    return share(mate > 0 ? MATE : -MATE);
  }

  // The Player's expected score in a position, or null while it isn't known.
  score(position) {
    const value = this.long[position] ?? this.quick[position];
    if (!value) return null;
    const own = Walkthrough.worth(value);
    return moverOf(position) === this.game.colour ? own : 1 - own;
  }

  // The two looks at a move, before and after it. Both are as long, or they can't be compared.
  looks(ply) {
    const values = this.long[ply] && this.long[ply + 1] ? this.long : this.quick;
    return values[ply] && values[ply + 1] ? [values[ply], values[ply + 1]] : null;
  }

  // How much expected score a move gave away, for the side that played it.
  cost(ply) {
    const looks = this.looks(ply);
    if (!looks) return null;
    const [before, after] = looks;
    if (looks[0] === this.long[ply] && before.line[0] === this.played[ply].uci) return 0;
    return Math.max(0, Walkthrough.worth(before) - (1 - Walkthrough.worth(after)));
  }

  // "brilliant", "strong", "best", "good", "inaccuracy" or "mistake", or null while it isn't settled.
  kind(ply) {
    if (!this.settled[ply]) return null;
    const cost = this.cost(ply);
    if (cost >= MISTAKE) return "mistake";
    if (cost >= INACCURATE) return "inaccuracy";
    if (this.isBrilliant(ply)) return "brilliant";
    if (this.lead(ply) >= MISTAKE) return "strong";
    return this.looks(ply)[0].line[0] === this.played[ply].uci ? "best" : "good";
  }

  isBrilliant(ply) {
    return this.played[ply].offers && this.cost(ply) < AS_GOOD && this.score(ply + 1) >= EVEN;
  }

  // How much the best of the other moves would have given away.
  lead(ply) {
    const next = this.others[ply];
    const before = next && (next.long ? this.long : this.quick)[ply];
    return before ? Walkthrough.worth(before) - Walkthrough.worth(next) : 0;
  }

  isKey(ply) {
    const kind = this.kind(ply);
    return kind === "mistake" || kind === "strong" || kind === "brilliant";
  }

  // The position after the Player's next key moment from a position, or null when none is known.
  // The opponent's count too when `theirs` is on.
  nextKey(at, theirs = false) {
    for (let ply = at; ply < this.length; ply += 1) {
      if (this.isKey(ply) && (theirs || moverOf(ply) === this.game.colour)) return ply + 1;
    }
    return null;
  }

  stop() {
    this.stopped = true;
  }

  // Goes through the Game twice: a quick look at every position, and then a longer one where a
  // move may have been a Mistake, a sound sacrifice or the only good one.
  async run() {
    try {
      for (let i = 0; i <= this.length; i += 1) {
        this.quick[i] = await this.look(i, this.quickMs);
        if (this.stopped) return;
        this.onChange();
      }
      for (let ply = 0; ply < this.length; ply += 1) {
        await this.settle(ply);
        if (this.stopped) return;
        this.settled[ply] = true;
        this.onChange();
      }
      this.done = true;
    } catch {
      if (this.stopped) return;
      this.trouble = true;
    }
    this.onChange();
  }

  async look(position, ms) {
    return position === this.length && this.end ? this.end : this.ask(this.fens[position], ms);
  }

  async lookLonger(position) {
    this.long[position] ??= await this.look(position, this.longMs);
  }

  async settle(ply) {
    if (this.cost(ply) >= DOUBT || this.isBrilliant(ply)) {
      await this.lookLonger(ply);
      await this.lookLonger(ply + 1);
    }
    const { uci, takesBack, choice } = this.played[ply];
    if (moverOf(ply) !== this.game.colour || takesBack || choice < LEAST_CHOICE) return;
    if (this.cost(ply) >= INACCURATE || this.stopped) return;
    const chess = new Chess(this.fens[ply]);
    const among = chess.moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion ?? ""}`).filter((m) => m !== uci);
    this.others[ply] = await this.ask(this.fens[ply], this.quickMs, among);
    if (this.lead(ply) < MISTAKE || this.stopped) return;
    await this.lookLonger(ply);
    this.others[ply] = { ...(await this.ask(this.fens[ply], this.longMs, among)), long: true };
  }

  // A line (UCI) from a position, in SAN.
  sans(position, line) {
    return sansFrom(this.fens[position], line);
  }

  // What Stockfish would have played, and how it answers the move that was played.
  better(ply) {
    return this.sans(ply, this.looks(ply)[0].line);
  }

  answer(ply) {
    return this.sans(ply + 1, this.looks(ply)[1].line);
  }

  // Why a move was bad: { kind, moves or words }, or null when no fixed rule can tell.
  reason(ply) {
    const [before, after] = this.looks(ply);
    if (ply === this.length - 1 && this.end?.cp === 0) return { kind: "draw" };
    if (after.mate > 0) return { kind: "allows-mate", moves: after.mate };
    if (before.mate > 0 && !(after.mate <= 0)) return { kind: "misses-mate", moves: before.mate };
    const mover = moverOf(ply);
    const now = winnings(this.fens[ply], [this.played[ply].uci, ...after.line], mover);
    const best = winnings(this.fens[ply], before.line, mover);
    if (now.net >= best.net) return null;
    if (now.net < 0) return { kind: "loses", words: now.words };
    return best.net > 0 ? { kind: "misses", words: best.words } : null;
  }

  // What a strong move does that the best of the others didn't.
  gain(ply) {
    const [before] = this.looks(ply);
    if (before.mate > 0) return { kind: "mate", moves: before.mate };
    const { net, words } = winnings(this.fens[ply], before.line, moverOf(ply));
    return net > 0 ? { kind: "wins", words } : null;
  }

  // How many moves of each kind a side has made so far.
  tally(colour) {
    const kinds = {};
    for (let ply = colour === "white" ? 0 : 1; ply < this.length; ply += 2) {
      const kind = this.kind(ply);
      if (kind) kinds[kind] = (kinds[kind] ?? 0) + 1;
    }
    return kinds;
  }
}
