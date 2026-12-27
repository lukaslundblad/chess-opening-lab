// Puzzles on the Practise tab: a position of the Player's own Game where they made a Slip, to
// be played better. After the right move the board can be stepped through how play goes on.
// A Recall, a move from a Model Game, is played in the same way (see model-game.mjs).
import { boardHtml } from "./board.mjs";
import { Chess } from "./chess.mjs";
import { compareMoves } from "./move-judge.mjs";
import { colourName, escapeHtml, gameLink } from "./html.mjs";

const button = (action, label, kind = "", name = "") =>
  `<button type="button" class="${kind}" data-action="${action}" ${name ? `aria-label="${name}"` : ""}>${label}</button>`;
const percent = (score) => `${Math.round(score * 100)}%`;
const day = (time) => new Date(time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

// "12.Nf3" or "12...Nf6", for the move to be played in a position.
export function numbered(fen, san) {
  const [, turn, , , , number] = fen.split(" ");
  return `${number}${turn === "w" ? "." : "..."}${san}`;
}

export const keyOf = (puzzle) => puzzle.key ?? `mistake:${puzzle.id}`;

export class PuzzleExercise {
  // `puzzles` in the order to play them. `onResult(puzzle, ok)` hears once for each whether it
  // was solved without a miss. `compare` judges a move that isn't among the answers, because
  // the nightly report only looks at the best few (see move-judge.mjs).
  constructor(puzzles, { redraw, onResult, single = false, compare = compareMoves }) {
    Object.assign(this, { puzzles, redraw, onResult, single, compare, index: 0 });
    this.open();
  }

  get puzzle() {
    return this.puzzles[this.index];
  }

  open() {
    Object.assign(this, { solved: "", shown: 0, misses: 0, hint: null, tried: "", checking: null, selected: null, promotion: null });
  }

  position() {
    const chess = new Chess(this.puzzle.fen);
    for (const san of this.moves.slice(0, this.shown)) chess.move(san);
    return chess;
  }

  // How play goes on after the answer that was given. Only the best one has a whole line.
  get moves() {
    const { line } = this.puzzle;
    return !this.solved || this.solved === line[0] ? line : [this.solved];
  }

  play(san) {
    if (this.checking || this.solved) return;
    if (this.puzzle.answers.includes(san)) this.solve(san);
    else if (san === this.puzzle.played) this.miss(san);
    else this.check(san);
    this.redraw();
  }

  miss(san) {
    this.misses += 1;
    this.tried = `${san} isn't it. Try again.`;
  }

  async check(san) {
    const checking = { san };
    Object.assign(this, { checking, tried: "" });
    const verdict = await this.compare(this.puzzle.fen, this.puzzle.answers[0], san);
    if (this.checking !== checking) return; // the Player has gone on meanwhile
    this.checking = null;
    if (!verdict) this.tried = `Stockfish couldn't check ${san}. Try another move.`;
    else if (verdict.good) this.solve(san);
    else this.miss(san);
    this.redraw();
  }

  solve(san) {
    Object.assign(this, { solved: san, shown: 1, hint: null });
    this.onResult(this.puzzle, !this.misses);
  }

  // First the piece, then the move.
  help() {
    if (this.checking) return;
    this.misses += 1;
    if (this.hint) return this.solve(this.puzzle.answers[0]);
    this.tried = "";
    this.hint = this.position().move(this.puzzle.answers[0]).from;
  }

  stop() {
    this.checking = null;
  }

  html(input, ending) {
    const { puzzle, solved, shown, hint, tried, checking, misses } = this;
    const { fen, colour, played, answers, before, after, chance, time, recall } = puzzle;
    const chess = this.position();
    const board = boardHtml(chess, { flipped: colour === "black", hint, ...input.marks(chess, !solved && !checking) });
    const place = this.single ? "" : `<p class="count">Position ${this.index + 1} of ${this.puzzles.length}</p>`;
    let side;
    if (solved) {
      const others = answers.filter((san) => san !== solved);
      const move = numbered(fen, solved);
      side = `<h3 class="plain ${misses ? "" : "ok"}">${misses ? `The answer is ${move}.` : `${move} is right.`}</h3>
        <p>${recall ? escapeHtml([misses || solved === answers[0] ? "" : `${recall.mover} played ${answers[0]}.`, recall.why].filter(Boolean).join(" ")) : `You played ${escapeHtml(played)} in the game. That took your expected score from ${percent(before)} to ${percent(after)}.`}</p>
        ${others.length ? `<p>${others.join(" and ")} ${others.length > 1 ? "are" : "is"} just as good.</p>` : ""}
        ${this.moves.length > 1 ? `<div class="actions">${button("step-back", "◀", "quiet", "One move back")}${button("step-on", "▶", "quiet", "One move on")}
          <span>${this.moves.slice(0, shown).join(" ")}</span></div>` : ""}
        ${this.single ? ending() : `<div class="actions">${button("next-puzzle", "Next position")}</div>`}`;
    } else {
      const why = recall
        ? `You have been through this game. What did ${escapeHtml(recall.mover)} play?`
        : chance
        ? `Your opponent just played ${escapeHtml(chance)}, which is a mistake. Use it.`
        : `Find something better than ${escapeHtml(played)}.`;
      side = `<h3 class="plain">${colourName(colour)} to move</h3><p>${why}</p>
        <p class="status ${checking ? "" : "bad"}">${checking ? `Checking ${escapeHtml(checking.san)} with Stockfish…` : escapeHtml(tried)}</p>
        <div class="actions">${button("help", hint ? "Show the move" : "Hint", "quiet")}</div>`;
    }
    return `<div class="workspace"><div>${board}${input.promotionHtml()}</div><div>${place}${side}
      <p class="count">${recall ? `<a href="top-games.html#${recall.id}">${escapeHtml(recall.white)} against ${escapeHtml(recall.black)}</a>, ${recall.date}` : `${gameLink(puzzle)}, ${day(time)}`}</p></div></div>`;
  }

  actions = {
    help: () => this.help(),
    "next-puzzle": () => {
      this.index = (this.index + 1) % this.puzzles.length;
      this.open();
    },
    "step-back": () => { this.shown = Math.max(0, this.shown - 1); },
    "step-on": () => { this.shown = Math.min(this.moves.length, this.shown + 1); },
  };
}
