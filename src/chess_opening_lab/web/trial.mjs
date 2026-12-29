// A Trial: from a position in Practice, the Player plays whatever they like and sees what
// happens. The page answers with Stockfish's best move and says why the Player's was good or
// bad. The moves can also be played for the opponent, and nothing here counts as a mistake.
import { boardHtml } from "./board.mjs";
import { colourName, escapeHtml, markedMoves } from "./html.mjs";
import { explainAnswer, explainMove, explainSameAnswer, sameAnswer, sansOf, temptingMoves } from "./explain.mjs";
import { howMuchWorse } from "./move-judge.mjs";
import { isPlayersTurn, moveLabel, positionAfter } from "./openings-model.mjs";

const button = (action, label, { kind = "quiet", name = "", off = false, data = "" } = {}) =>
  `<button type="button" class="${kind}" data-action="${action}" ${data} ${name ? `aria-label="${name}"` : ""} ${off ? "disabled" : ""}>${label}</button>`;

export class Trial {
  // `spots` are the positions to try moves in: { before, wanted }, with the moves up to there
  // and the one that the line goes on with, and `index` the one to start with. With `secret` the
  // Player hasn't found that move yet, so it isn't named. `tried` are moves they already tried
  // there. `compare` and `look` ask Stockfish (see move-judge.mjs).
  constructor({ spots, index = spots.length - 1, colour, secret = false, tried = [], compare, look, redraw }) {
    Object.assign(this, { spots, colour, secret, tried, compare, look, redraw, verdicts: new Map() });
    this.open(index);
  }

  get spot() {
    return this.spots[this.index];
  }

  open(index) {
    this.index = index;
    this.verdicts = new Map();
    this.again();
    if (!this.secret) this.suggest();
  }

  // Back to the position where the Trial starts.
  again() {
    Object.assign(this, { line: [], at: 0, about: null, checking: null, trouble: "" });
  }

  get moves() {
    return [...this.spot.before, ...this.line.slice(0, this.at)];
  }

  position() {
    return positionAfter(this.moves);
  }

  get playable() {
    return !this.checking && !this.position().isGameOver();
  }

  stop() {
    this.stopped = true;
    this.checking = null;
  }

  // Looks at a few moves that look good, one after the other, so that the Player has something
  // to press. A move that they play themselves only has to wait for one of them.
  async suggest() {
    const { index } = this;
    const { before, wanted } = this.spot;
    const fen = positionAfter(before).fen();
    this.names = temptingMoves(before, wanted, this.tried);
    for (const san of this.names) {
      const verdict = this.verdicts.get(san) ?? (await this.compare(fen, wanted, san));
      if (this.stopped || this.index !== index) return;
      if (!verdict) return; // Stockfish doesn't work here
      this.verdicts.set(san, verdict);
      this.redraw();
    }
  }

  async play(san) {
    const before = this.moves;
    const checking = { san };
    const own = isPlayersTurn(this.colour, before.length);
    Object.assign(this, { line: [...this.line.slice(0, this.at), san], at: this.at + 1, about: null, trouble: "", checking });
    const about = await (own ? this.judge(before, san) : this.answer(before, san));
    if (this.checking !== checking) return; // the Player has gone on meanwhile
    this.checking = null;
    if (about) {
      this.about = about;
      this.line.push(...about.line);
      // The answer is played at once, so that the Player can go on from it.
      if (about.line?.length) this.at += 1;
    } else {
      this.line.pop();
      this.at -= 1;
      this.trouble = `Stockfish couldn't check ${san}. Try again.`;
    }
    this.redraw();
  }

  // The Player's own move, against the line's, or later on against Stockfish's best.
  async judge(before, san) {
    const fen = positionAfter(before).fen();
    const first = before.length === this.spot.before.length;
    let { wanted } = this.spot;
    if (!first) {
      const best = await this.look(fen);
      if (!best) return null;
      [wanted] = sansOf(before, best.line);
    }
    const { index } = this;
    // The list of moves and the explanation say the same.
    const verdict = (first && this.verdicts.get(san)) || (await this.compare(fen, wanted, san));
    if (!verdict) return null;
    if (first && this.index === index) this.verdicts.set(san, verdict);
    const secret = first && this.secret;
    const about = explainMove({ before, colour: this.colour, wanted, san, verdict, secret });
    const [answer] = about.line;
    if (about.kind === "bad" && !secret && sameAnswer(before, wanted, answer)) {
      const look = await this.look(positionAfter([...before, wanted, answer]).fen());
      const text = look && explainSameAnswer({ before, wanted, answer, look });
      if (text) about.texts.push(text);
    }
    return about;
  }

  // Another answer of the opponent's, which the Player wants to see handled.
  async answer(before, san) {
    const look = await this.look(positionAfter([...before, san]).fen());
    return look && explainAnswer({ before, colour: this.colour, san, look });
  }

  step(by) {
    this.at = Math.max(0, Math.min(this.line.length, this.at + by));
  }

  actions = {
    "trial-back": () => this.step(-1),
    "trial-on": () => this.step(1),
    "trial-again": () => this.again(),
    "trial-spot": ({ index }) => this.open(Number(index)),
    "trial-move": ({ san }) => {
      this.again();
      this.play(san);
    },
  };

  // Shown below the board, where it is in sight on a phone too.
  get status() {
    if (this.checking) return { text: `Checking ${this.checking.san} with Stockfish…`, kind: "" };
    if (this.trouble) return { text: this.trouble, kind: "bad" };
    if (this.about) return { text: `${this.about.title}${/[?]$/.test(this.about.title) ? "" : "."}`, kind: { bad: "bad", right: "ok" }[this.about.kind] ?? "" };
    return { text: "Play any move to see what happens. Nothing counts here.", kind: "" };
  }

  // `leave` is the label of the button back to Practice.
  html(input, leave) {
    const { colour, line, at, about, status } = this;
    const { before } = this.spot;
    const chess = this.position();
    const own = isPlayersTurn(colour, this.moves.length);
    const board = boardHtml(chess, { flipped: colour === "black", ...input.marks(chess, this.playable) });
    const steps = line.length && !this.checking
      ? `${button("trial-back", "◀", { name: "One move back", off: at === 0 })}${button("trial-on", "▶", { name: "One move on", off: at === line.length })}
        ${button("trial-again", "Take it back")}`
      : "";
    const turn = about && this.playable
      ? own ? "It is your turn: play on, or step through the line." : `You can also play another answer for ${colourName(colour === "white" ? "black" : "white")}.`
      : "";
    return `<div class="workspace trial"><div>${board}${input.promotionHtml()}
        <p class="status ${status.kind}">${escapeHtml(status.text)}</p>
        <div class="controls">${steps}</div>
        <div class="actions">${button("trial-leave", leave, { kind: "" })}</div></div>
      <div>${this.spotsHtml()}
        ${about ? `<ul class="why">${about.texts.map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ul>` : ""}
        ${line.length ? `<p>${markedMoves(line, colour, before)}</p>` : ""}
        ${turn ? `<p class="count">${turn}</p>` : ""}
        ${this.secret ? "" : this.suggestionsHtml()}</div></div>`;
  }

  spotsHtml() {
    const label = ({ before, wanted }) => moveLabel(wanted, before.length);
    const title = `<h3 class="plain">${this.secret ? "Try a move" : `Instead of ${escapeHtml(label(this.spot))}`}</h3>`;
    if (this.spots.length < 2) return title;
    const others = this.spots.map((spot, i) =>
      button("trial-spot", escapeHtml(label(spot)), { data: `data-index="${i}" aria-pressed="${i === this.index}"` }));
    return `${title}<p class="count">Choose which of your moves to replace:</p><div class="actions spots">${others.join("")}</div>`;
  }

  suggestionsHtml() {
    const { wanted } = this.spot;
    const row = (san, verdict) => `<li>${button("trial-move", `<b>${escapeHtml(san)}</b> <span>${verdict}</span>`, { data: `data-san="${escapeHtml(san)}"` })}</li>`;
    const say = (san) => {
      const verdict = this.verdicts.get(san);
      return verdict ? (verdict.good ? "is good too" : `is ${howMuchWorse(verdict.cost)}`) : "";
    };
    return `<h3 class="plain">Moves to look at</h3>
      <ul class="tries">${row(wanted, "is the line's move")}${this.names.map((san) => row(san, say(san))).join("")}</ul>`;
  }
}
