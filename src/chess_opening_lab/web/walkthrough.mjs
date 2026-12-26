// The Walkthrough: one whole Game, with every move judged by Stockfish in the browser (see
// docs/adr/0017). Only rules, without the page.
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
// With fewer moves to choose from than this, finding the only good one says little.
const LEAST_CHOICE = 4;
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

// ---------------------------------------------------------------------------------------
// Stockfish

export class Analyst {
  constructor(createWorker, patience = PATIENCE_MS) {
    this.engine = new Opponent(createWorker, QUICK_MS);
    this.patience = patience;
  }

  // { cp or mate, line (UCI) }, from the side to move.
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
            resolve({ cp: info.cp, mate: info.mate, line: info.pv ?? [uci] });
          },
          settle(() => reject(new Error("no engine"))),
          { moveMs, among },
        );
      } catch (error) {
        settle(reject)(error);
      }
    });
  }
}

// ---------------------------------------------------------------------------------------
// The Walkthrough

export class Walkthrough {
  // `ask(fen, ms, among)` is Stockfish, and `onChange` hears that more is known.
  constructor(game, ask, onChange = () => {}) {
    Object.assign(this, { game, ask, onChange, stopped: false, done: false, trouble: false });
    const chess = new Chess();
    this.fens = [chess.fen()];
    this.played = []; // { uci, san, takesBack, choice }
    let last = null;
    for (const san of game.moves) {
      const choice = chess.moves().length;
      const move = chess.move(san);
      const takesBack = Boolean(move.captured && last?.captured && last.to === move.to);
      this.played.push({ uci: `${move.from}${move.to}${move.promotion ?? ""}`, san: move.san, takesBack, choice });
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

  // "strong", "best", "good", "inaccuracy" or "mistake", or null while it isn't settled.
  kind(ply) {
    if (!this.settled[ply]) return null;
    const cost = this.cost(ply);
    if (cost >= MISTAKE) return "mistake";
    if (cost >= INACCURATE) return "inaccuracy";
    if (this.lead(ply) >= MISTAKE) return "strong";
    return this.looks(ply)[0].line[0] === this.played[ply].uci ? "best" : "good";
  }

  // How much the best of the other moves would have given away.
  lead(ply) {
    const next = this.others[ply];
    const before = next && (next.long ? this.long : this.quick)[ply];
    return before ? Walkthrough.worth(before) - Walkthrough.worth(next) : 0;
  }

  isKey(ply) {
    const kind = this.kind(ply);
    return kind === "mistake" || kind === "strong";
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
  // move may have been a Mistake or the only good one.
  async run() {
    try {
      for (let i = 0; i <= this.length; i += 1) {
        this.quick[i] = await this.look(i, QUICK_MS);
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
    this.long[position] ??= await this.look(position, LONG_MS);
  }

  async settle(ply) {
    if (this.cost(ply) >= DOUBT) {
      await this.lookLonger(ply);
      await this.lookLonger(ply + 1);
    }
    const { uci, takesBack, choice } = this.played[ply];
    if (moverOf(ply) !== this.game.colour || takesBack || choice < LEAST_CHOICE) return;
    if (this.cost(ply) >= INACCURATE || this.stopped) return;
    const chess = new Chess(this.fens[ply]);
    const among = chess.moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion ?? ""}`).filter((m) => m !== uci);
    this.others[ply] = await this.ask(this.fens[ply], QUICK_MS, among);
    if (this.lead(ply) < MISTAKE || this.stopped) return;
    await this.lookLonger(ply);
    this.others[ply] = { ...(await this.ask(this.fens[ply], LONG_MS, among)), long: true };
  }

  // A line (UCI) from a position, in SAN.
  sans(position, line) {
    const chess = new Chess(this.fens[position]);
    return line.slice(0, LINE_PLIES).map(
      (uci) => chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san,
    );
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
