// Quick moves on the Practise tab: positions where the Player thought for long in a Game
// although several moves were equally good (see quick_decisions.py). Now they have five seconds
// for a good one, which matters more than the best one.
import { boardHtml } from "./board.mjs";
import { Chess } from "./chess.mjs";
import { colourName, escapeHtml, gameLink, plural } from "./html.mjs";
import { compareMoves } from "./move-judge.mjs";
import { numbered } from "./puzzle-exercise.mjs";

export const LIMIT_SECONDS = 5;
export const ROUND = 8;
const TICK_MS = 100;
const button = (action, label, kind = "") =>
  `<button type="button" class="${kind}" data-action="${action}">${label}</button>`;
const seconds = (value) => `${value.toFixed(1)} seconds`;

export const quickKey = ({ id }) => `quick:${id}`;

export class QuickRound {
  // `decisions` in the order to play them, of which a round takes the next few. `onResult` hears
  // for each one whether a good move came in time. `now` gives milliseconds, and `every` calls a
  // function again and again until what it returns is called. `single` leaves out what comes
  // after the round, because Today goes on by itself.
  constructor(decisions, { redraw, onResult, single = false, now = () => performance.now(), compare = compareMoves, every = repeat }) {
    Object.assign(this, { decisions, redraw, onResult, single, now, compare, every, first: 0 });
    this.reset();
  }

  reset() {
    this.stop();
    const left = this.decisions.slice(this.first, this.first + ROUND);
    Object.assign(this, { round: left, index: 0, results: [], state: "ready", verdict: null });
    Object.assign(this, { selected: null, promotion: null });
  }

  get current() {
    return this.round[this.index];
  }

  position() {
    // With the opponent's last move played, so that the board marks it.
    const chess = new Chess(this.current.start);
    chess.move(this.current.before);
    return chess;
  }

  // The state is "ready", "running", "checking", "told" (what the move was worth) or "over".
  begin() {
    Object.assign(this, { state: "running", verdict: null, selected: null, promotion: null });
    this.since = this.now();
    this.end = this.every(() => this.tick(), TICK_MS);
  }

  get spent() {
    return (this.now() - this.since) / 1000;
  }

  get finished() {
    return this.state === "over";
  }

  tick() {
    if (this.state !== "running") return;
    if (this.spent >= LIMIT_SECONDS) {
      this.tell({ san: null, good: false, spent: LIMIT_SECONDS });
      this.redraw();
    } else this.onTick?.(1 - this.spent / LIMIT_SECONDS);
  }

  async play(san) {
    if (this.state !== "running") return;
    const { spent, current } = this;
    this.stop();
    if (current.good.includes(san)) this.tell({ san, good: true, spent });
    else {
      this.state = "checking";
      this.redraw();
      const verdict = await this.compare(current.fen, current.good[0], san);
      if (this.state !== "checking" || this.current !== current) return; // the Player has left
      // What Stockfish can't say isn't called wrong.
      this.tell({ san, good: verdict?.good ?? true, unsure: !verdict, spent });
    }
    this.redraw();
  }

  tell(verdict) {
    this.stop();
    Object.assign(this, { state: "told", verdict, selected: null, promotion: null });
    this.results.push(verdict);
    if (!verdict.unsure) this.onResult(this.current, verdict.good);
  }

  next() {
    if (this.index + 1 < this.round.length) {
      this.index += 1;
      this.begin();
    } else this.state = "over";
  }

  stop() {
    this.end?.();
    this.end = null;
    if (this.state === "running" || this.state === "checking") this.state = "ready";
  }

  // -------------------------------------------------------------------------------------
  // The page

  // `after` gives what to show when the round is over, in place of its own buttons.
  html(input, after) {
    const { state, current } = this;
    if (state === "over") return this.overHtml(after);
    const chess = this.position();
    const playing = state === "running";
    const board = boardHtml(chess, { flipped: current.colour === "black", ...(state !== "ready" && input.marks(chess, playing)) });
    const [, , , , , move] = current.fen.split(" ");
    const last = current.colour === "white" ? `${Number(move) - 1}...${current.before}` : `${move}.${current.before}`;
    return `<div class="workspace quick"><div>${state === "ready" ? `<div class="covered" aria-hidden="true">${board}</div>` : board}${input.promotionHtml()}</div>
      <div><p class="count">Position ${this.index + 1} of ${this.round.length}</p>${this.sideHtml(last)}</div></div>`;
  }

  sideHtml(last) {
    const { state, current, verdict } = this;
    if (state === "ready") {
      return `<h3 class="plain">A good move in ${LIMIT_SECONDS} seconds</h3>
        <p>In these positions from your own games you thought for a long time, although several moves were equally good. It doesn't have to be the best move. Look at checks and captures, and play a move that improves a piece.</p>
        <div class="actions">${button("begin", "Start")}</div>`;
    }
    if (state === "running" || state === "checking") {
      return `<div data-say><h3 class="plain">${colourName(current.colour)} to move</h3>
        <p>Your opponent just played ${escapeHtml(last)}.</p>
        <div class="countdown"><i data-left style="width:100%"></i></div>
        <p class="status">${state === "checking" ? "Checking your move with Stockfish…" : ""}</p></div>`;
    }
    const { san, good, unsure, spent } = verdict;
    const name = san && numbered(current.fen, san);
    const title = !san ? "Time is up." : unsure ? `${name}, in ${seconds(spent)}.` : good ? `${name} is good, in ${seconds(spent)}.` : `${name} is worse.`;
    const others = current.good.filter((move) => move !== san);
    return `<div data-say><h3 class="plain ${good && !unsure ? "ok" : ""}">${escapeHtml(title)}</h3>
      ${unsure ? "<p>Stockfish couldn't check it.</p>" : ""}
      <p>${escapeHtml(others.join(", "))} ${others.length === 1 ? "is" : "are"} ${good ? "as good" : "good here"}. In the game you played ${escapeHtml(current.played)} after ${Math.round(current.seconds)} seconds.</p></div>
      <div class="actions">${button("next-quick", this.index + 1 < this.round.length ? "Next position" : "See how it went")}</div>
      <p class="count">${gameLink(current)}</p>`;
  }

  overHtml(after) {
    const { results, round } = this;
    const good = results.filter((result) => result.good).length;
    const average = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
    const more = this.first + ROUND < this.decisions.length;
    return `<h3 class="plain">${good} of ${plural(results.length, "good move")} in time</h3>
      <p>You took ${seconds(average(results.map(({ spent }) => spent)))} for each. In the games it was ${seconds(average(round.map((decision) => decision.seconds)))}.</p>
      ${this.single ? after() : `<div class="actions">${more ? button("more-quick", "Next round") : ""}${button("again-quick", "The same again", "quiet")}</div>`}`;
  }

  // Draws the time that is left without drawing the page again.
  drawn(root) {
    const bar = root.querySelector("[data-left]");
    if (bar && this.state === "running") bar.style.width = `${Math.max(0, 100 - (100 * this.spent) / LIMIT_SECONDS)}%`;
    this.onTick = (left) => { if (bar) bar.style.width = `${100 * left}%`; };
  }

  actions = {
    begin: () => this.begin(),
    "next-quick": () => this.next(),
    "again-quick": () => { this.reset(); this.begin(); },
    "more-quick": () => { this.first += ROUND; this.reset(); this.begin(); },
  };
}

function repeat(action, ms) {
  const timer = setInterval(action, ms);
  return () => clearInterval(timer);
}
