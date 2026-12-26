// The Speed Round on the Practise tab: one line as fast as the Player can, with the time each
// of their moves took.
import { boardHtml } from "./board.mjs";
import { escapeHtml, markedMoves, plural } from "./html.mjs";
import { compareMoves } from "./move-judge.mjs";
import { fullLabel, isPlayersTurn, moveLabel, positionAfter } from "./openings-model.mjs";

const SLOW_SECONDS = 3;
const button = (action, label, kind = "") =>
  `<button type="button" class="${kind}" data-action="${action}">${label}</button>`;

export class SpeedRound {
  // `item` is { opening, line }. `now` gives milliseconds, and `onResult(item, misses)` hears
  // about a round played to its end. `compare` judges the moves that aren't the line's (see
  // move-judge.mjs), while the round goes on.
  constructor(item, { redraw, onResult, now = () => performance.now(), compare = compareMoves }) {
    Object.assign(this, { item, redraw, onResult, now, compare });
    this.reset();
  }

  reset() {
    Object.assign(this, { ply: 0, times: [], running: false, checking: false, done: false, tried: [], selected: null, promotion: null });
    this.toPlayer();
  }

  // The opponent's moves take no time, so that only the Player's are measured.
  toPlayer() {
    const { opening, line } = this.item;
    while (this.ply < line.moves.length && !isPlayersTurn(opening.colour, this.ply)) this.ply += 1;
  }

  get count() {
    const { opening, line } = this.item;
    return line.moves.filter((_, ply) => isPlayersTurn(opening.colour, ply)).length;
  }

  start() {
    this.reset();
    this.running = true;
    this.since = this.now();
  }

  // A round that was left isn't stored.
  stop() {
    Object.assign(this, { running: false, checking: false, times: [] });
  }

  position() {
    return positionAfter(this.item.line.moves.slice(0, this.ply));
  }

  play(san) {
    if (!this.running) return;
    const { moves } = this.item.line;
    const wanted = moves[this.ply];
    const seconds = (this.now() - this.since) / 1000;
    if (san !== wanted) {
      const verdict = this.compare(this.position().fen(), wanted, san);
      this.tried.push({ san, seconds, verdict });
      this.redraw();
      return;
    }
    this.times.push({ ply: this.ply, seconds, tried: this.tried });
    this.ply += 1;
    this.toPlayer();
    this.tried = [];
    this.since = this.now();
    if (this.ply >= moves.length) this.finish();
    this.redraw();
  }

  // A move is only wrong when Stockfish says it is worse. After another good move, finding out
  // which one the line has doesn't count as time either.
  async finish() {
    const { times } = this;
    Object.assign(this, { running: false, checking: true });
    for (const time of times) {
      const verdicts = await Promise.all(time.tried.map(({ verdict }) => verdict));
      time.wrong = time.tried.filter((_, i) => verdicts[i]?.good === false).map(({ san }) => san);
      time.good = time.tried.filter((_, i) => verdicts[i]?.good).map(({ san }) => san);
      if (time.tried.length && !time.wrong.length) time.seconds = time.tried[0].seconds;
    }
    if (this.times !== times) return; // the Player has left the round or started again
    Object.assign(this, { checking: false, done: true });
    this.onResult(this.item, times.filter((time) => time.wrong.length).length);
    this.redraw();
  }

  resultHtml() {
    const { times, item } = this;
    const { moves } = item.line;
    const total = times.reduce((sum, { seconds }) => sum + seconds, 0);
    const slowest = times.reduce((a, b) => (b.seconds > a.seconds ? b : a));
    const missed = times.filter((time) => time.wrong.length).length;
    const rows = times.map(({ ply, seconds, wrong, good }) => {
      const look = wrong.length ? "wrong" : seconds > SLOW_SECONDS ? "slow" : "quick";
      const note = wrong.length ? `${wrong.join(" and ")} first, which is worse` : good.length ? `${good.join(" and ")} first, which is good too` : "";
      return `<li><span>${markedMoves([moves[ply]], item.opening.colour, moves.slice(0, ply))}</span>
        <span class="time"><i class="${look}" style="width:${Math.max(2, (seconds / slowest.seconds) * 100)}%"></i></span>
        <span>${seconds.toFixed(1)} s</span>${note ? `<small>${escapeHtml(note)}</small>` : ""}</li>`;
    });
    return `<h3 class="plain">${total.toFixed(1)} seconds for ${plural(times.length, "move")}</h3>
      <p>${missed ? `${plural(missed, "move")} wrong.` : "No mistakes."} The slowest was ${moveLabel(moves[slowest.ply], slowest.ply)}.</p>
      <ul class="times">${rows.join("")}</ul>
      <div class="actions">${button("start", "Again")}${button("next-choice", "Next line", "quiet")}</div>`;
  }

  html(input) {
    const { opening, line } = this.item;
    const { running, checking, done, tried, ply } = this;
    const chess = this.position();
    const board = boardHtml(chess, { flipped: opening.colour === "black", ...(running && input.marks(chess)) });
    let side;
    if (done) side = this.resultHtml();
    else if (checking) {
      side = '<p class="status" role="status">Checking your other moves with Stockfish…</p>';
    } else if (running) {
      const move = `${moveLabel(line.moves[ply], ply)}`;
      side = `<h3 class="plain">Move ${this.times.length + 1} of ${this.count}</h3>
        <p class="status" role="status">${tried.length ? `This line goes on with ${move}, not ${escapeHtml(tried.at(-1).san)}. Play it to go on.` : "Tap a piece, then where it goes."}</p>
        <div class="actions">${button("stop-round", "Stop", "quiet")}</div>`;
    } else {
      side = `<h3 class="plain">${escapeHtml(fullLabel(opening, line.id))}</h3>
        <p>Play this line: ${markedMoves(line.moves, opening.colour)}</p>
        <p>${plural(this.count, "move")}, as fast as you can. Your opponent's moves play by themselves, and the clock runs from Start.</p>
        <div class="actions">${button("start", "Start")}${button("next-choice", "Another line", "quiet")}</div>`;
    }
    return `<div class="workspace"><div>${board}${input.promotionHtml()}</div><div>${side}</div></div>`;
  }

  actions = { start: () => this.start(), "stop-round": () => this.reset() };
}
