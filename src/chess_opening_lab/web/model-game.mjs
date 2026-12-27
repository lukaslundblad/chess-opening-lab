// Going through a Model Game: a game of top players in one of the Player's openings, with
// comments on its moves, a comparison with the Player's own Games, and a few moves to guess
// first. The comments come from model_comments.py. Used by the page of the top players' games
// and by Today.
import { boardHtml } from "./board.mjs";
import { colourName, escapeHtml, firstMoves, markedMoves, movesText, plural } from "./html.mjs";
import { savePgn } from "./model-pgn.mjs";
import { compareMoves } from "./move-judge.mjs";
import { moveLabel, positionAfter } from "./openings-model.mjs";
import { canSpeak, Showing } from "./showing.mjs";
import { chartPart, movesPart } from "./walkthrough-view.mjs";

// How many moves the Player guesses when they play along.
const PLAY_ALONG = 15;
const SHOWN_GUESSES = 5;
// How much of the game can become a line in My openings.
const OPENING_MOVES = 10;

export const keyOf = ({ id }) => `model:${id}`;

// A Recall: a move that the Player had to guess in a Model Game, asked again on a later day.
// Its key in the Practice Log has the game and the ply.
const recallKey = ({ id }, ply) => `guess:${id}-${ply}`;

export function readRecallKey(key) {
  const [, id, ply] = /^guess:([^-]+)-(\d+)$/.exec(key) ?? [];
  return id ? { id, ply: Number(ply) } : null;
}

// How many of the moves they had to guess the Player has found in all games, with the times
// that a Recall asked for one again. Nothing before there were a few.
export function guessedText(entries) {
  const guessed = Object.entries(entries).filter(([key]) => readRecallKey(key)).map(([, entry]) => entry);
  const right = guessed.reduce((sum, entry) => sum + entry.right, 0);
  const all = guessed.reduce((sum, entry) => sum + entry.right + entry.wrong, 0);
  return all < SHOWN_GUESSES ? "" : `You have found ${right} of the ${all} moves you had to guess in all these games (${Math.round((100 * right) / all)}%).`;
}

// How much of the game is shown after the move that was recalled.
const RECALL_LINE = 5;

// A Recall as a position to play (see puzzle-exercise.mjs), or null when the game has no such
// move any more.
export function recallPuzzle(game, ply) {
  const guess = game.guesses.find((one) => one.ply === ply);
  if (!guess) return null;
  return {
    key: recallKey(game, ply),
    fen: positionAfter(game.moves.slice(0, ply)).fen(),
    colour: ply % 2 ? "black" : "white",
    answers: [guess.answer, ...guess.also],
    line: game.moves.slice(ply, ply + RECALL_LINE),
    recall: { id: game.id, mover: game.names[ply % 2], white: game.white, black: game.black, date: day(game.date), why: game.notes[ply]?.text ?? "" },
  };
}

const SIGNS = { strong: "!", inaccuracy: "?!", mistake: "?" };
const WORDS = { strong: "strong move", inaccuracy: "not the best", mistake: "mistake" };
export const RESULTS = { win: "won", draw: "drew", loss: "lost" };
// One or more moves of which the first has its number, such as "22...Bxg3 23.fxg3 f4!".
const SAN = "(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=[QRBN])?)[+#]?[!?]*";
const VARIATION = new RegExp(`(\\d+\\.(?:\\.\\.)?${SAN}(?: (?:\\d+\\.(?:\\.\\.)?)?${SAN})*)`);
const button = (action, label, kind = "") =>
  `<button type="button" class="${kind}" data-action="${action}">${label}</button>`;

export const day = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export const players = ({ white, black, ratings }) => `${white} (${ratings[0]}) against ${black} (${ratings[1]})`;

export class ModelGame {
  // `onDone` hears once that the Player has reached the end. `compare` judges a guess that isn't
  // the move of the game (see move-judge.mjs). `voice` is what a Showing speaks and waits with.
  constructor(game, { redraw, onDone, single = false, compare = compareMoves, voice = {} }) {
    Object.assign(this, { data: game, redraw, onDone, single, compare });
    // `at` is the number of moves played on the board, and in a better line `side` is
    // { from, moves, at }, where `from` is the position it starts in.
    Object.assign(this, { at: 0, side: null, done: false, checking: null, selected: null, promotion: null });
    this.guesses = new Map(game.guesses.map((guess) => [guess.ply, guess]));
    this.told = new Map(); // what the Player played instead of guessing on, by ply
    this.found = new Map(); // how good each guess was: "same", "good", "other" or "shown"
    this.along = false;
    this.showing = new Showing(this, voice);
  }

  // What the Practice Log hears at the end: the game itself, and how each move to guess went that
  // the Player came to. The extra ones of playing along don't come back.
  get results() {
    const guesses = this.data.guesses.filter(({ ply }) => this.found.has(ply));
    return [
      [keyOf(this.data), true],
      ...guesses.map(({ ply }) => [recallKey(this.data, ply), ["same", "good"].includes(this.found.get(ply))]),
    ];
  }

  // What the parts of the Walkthrough ask for (see walkthrough-view.mjs).
  get length() {
    return this.data.moves.length;
  }

  get game() {
    return { moves: this.shownMoves, colour: this.data.colour };
  }

  // The answer to a guess isn't given away by the list of moves.
  get shownMoves() {
    return this.data.moves.map((san, ply) => (this.isOpen(ply) ? "?" : san));
  }

  kind = (ply) => (this.isOpen(ply) ? undefined : this.data.kinds[ply]);
  score = (position) => this.data.scores[position] ?? null;
  isKey = (ply) => !this.isOpen(ply) && ["strong", "mistake"].includes(this.data.kinds[ply]);

  // Whether the move at `ply` still waits for a guess.
  isOpen = (ply) => this.guesses.has(ply) && !this.told.has(ply);

  get own() {
    return this.data.colour === "white" ? 0 : 1;
  }

  // The moves to guess when the Player plays along: the next ones of the player with their
  // colour after what they know, without the ones that weren't good.
  get alongPlies() {
    const { known, kinds } = this.data;
    return kinds
      .map((kind, ply) => ({ kind, ply }))
      .filter(({ kind, ply }) => ply % 2 === this.own && ply >= Math.max(known, 4) && !["inaccuracy", "mistake"].includes(kind))
      .map(({ ply }) => ply)
      .slice(0, PLAY_ALONG);
  }

  playAlong() {
    this.along = true;
    for (const ply of this.alongPlies) {
      if (!this.guesses.has(ply)) this.guesses.set(ply, { ply, answer: this.data.moves[ply], also: [] });
    }
    this.go(this.alongPlies[0]);
  }

  get asking() {
    return !this.side && this.isOpen(this.at);
  }

  position() {
    const { moves } = this.data;
    return positionAfter(this.side ? [...moves.slice(0, this.side.from), ...this.side.moves.slice(0, this.side.at)] : moves.slice(0, this.at));
  }

  // -------------------------------------------------------------------------------------
  // Moving through the game

  // The Player goes somewhere, which ends a Showing.
  go(at) {
    this.showing.stop();
    this.put(at);
  }

  put(at) {
    Object.assign(this, { at: Math.max(0, Math.min(this.length, at)), side: null, checking: null, selected: null, promotion: null });
    if (this.at < this.length || this.done) return;
    this.done = true;
    this.onDone(this.data);
  }

  step(by) {
    this.showing.stop();
    const { side } = this;
    if (side) side.at = Math.max(0, Math.min(side.moves.length, side.at + by));
    else if (by > 0 && this.asking) this.giveUp();
    else this.go(this.at + by);
  }

  // Shows the move that was to be guessed.
  giveUp() {
    this.told.set(this.at, "");
    this.found.set(this.at, "shown");
    this.put(this.at + 1);
  }

  // Where the next key moment is: after a move that matters, or before one to guess.
  nextKey() {
    const keys = this.data.keys.map((ply) => ply + 1);
    const guesses = [...this.guesses.keys()].filter(this.isOpen);
    const places = [...keys.filter((at) => !this.isOpen(at - 1)), ...guesses].filter((at) => at > this.at);
    return places.length ? Math.min(...places) : this.length;
  }

  async play(san) {
    if (!this.asking || this.checking) return;
    const ply = this.at;
    const { answer, also } = this.guesses.get(ply);
    const tell = (text, found) => {
      this.told.set(ply, text);
      this.found.set(ply, found);
      this.put(ply + 1);
    };
    const mover = this.names[ply % 2];
    if (san === answer) tell(`You found it. ${mover} played the same.`, "same");
    else if (also.includes(san)) tell(`${san} is just as good. ${mover} chose ${answer}.`, "good");
    else {
      const checking = { san };
      this.checking = checking;
      this.redraw();
      const verdict = await this.compare(this.position().fen(), answer, san);
      if (this.checking !== checking) return; // the Player has gone on meanwhile
      if (!verdict) tell(`You chose ${san}, and ${mover} chose ${answer}.`, "other");
      else if (verdict.good) tell(`${san} is good too, says Stockfish. ${mover} chose ${answer}.`, "good");
      else tell(`You chose ${san}. ${answer} is better, and that is what ${mover} played.`, "other");
    }
    this.redraw();
  }

  stop() {
    this.showing.stop();
    this.checking = null;
  }

  // -------------------------------------------------------------------------------------
  // The page

  get names() {
    return this.data.names;
  }

  html(input, ending = () => "") {
    const { data } = this;
    const { own } = this;
    return `<p class="count">${escapeHtml(players(data))}. ${escapeHtml(data.event)}, ${day(data.date)}.
        <a href="${escapeHtml(data.url)}">Open on Lichess</a> ${button("save", "Save with comments", "quiet small")}</p>
      <div class="workspace walk model"><div><div>${this.boardHtml(input)}</div><div class="controls">${this.controlsHtml()}</div>${this.showingHtml()}</div>
      <div><div class="comment" ${this.showing.on && this.showing.aloud ? "" : "data-say"}>${this.commentHtml()}${this.done && !this.side ? ending() : ""}</div>
        <figure><figcaption>${escapeHtml(this.names[own])}'s expected score</figcaption><div class="chart">${chartPart(this, this)}</div>
          <p class="key"><span><i class="mistake own"></i>${escapeHtml(this.names[own])}'s mistake</span><span><i class="mistake their"></i>${escapeHtml(this.names[1 - own])}'s</span><span><i class="strong own"></i>Strong move</span></p></figure>
        <div class="move-list" data-list>${movesPart(this, this)}</div></div></div>`;
  }

  boardHtml(input) {
    const chess = this.position();
    const board = boardHtml(chess, { flipped: this.data.colour === "black", ...input.marks(chess, this.asking && !this.checking) });
    return `${board}${input.promotionHtml()}`;
  }

  controlsHtml() {
    const { side, at, showing } = this;
    const [now, last] = side ? [side.at, side.moves.length] : [at, this.length];
    const step = (action, label, name, off) =>
      `<button type="button" class="quiet" data-action="${action}" aria-label="${name}" ${off ? "disabled" : ""}>${label}</button>`;
    let main = button("next-key", this.nextKey() === this.length ? "To the end" : "Next key moment");
    if (showing.on) main = button("stop-showing", "Stop");
    else if (side) main = button("leave", "Back to the game");
    else if (at === this.length) main = button("first", "Back to the start", "quiet");
    return `${step("back", "◀", "One move back", now === 0)}${step("on", "▶", "One move on", now === last)}${main}`;
  }

  // The ways to let the game play by itself.
  showingHtml() {
    if (this.showing.on || this.side || this.asking || this.at === this.length) return "";
    return `<div class="actions showing">${button("show", "Let it play", "quiet")}${canSpeak() ? button("show-aloud", "Read it aloud", "quiet") : ""}</div>`;
  }

  commentHtml() {
    const { data, side, at } = this;
    if (side) {
      return `<h3 class="plain">${escapeHtml(side.title)}</h3>
        <p>${markedMoves(side.moves, data.colour, data.moves.slice(0, side.from))}</p>
        <p class="count">This is how Stockfish would go on. It wasn't played.</p>`;
    }
    if (this.asking) return this.guessHtml();
    if (!at) return this.introHtml();
    const ply = at - 1;
    const note = data.notes[ply];
    const kind = data.kinds[ply];
    const sign = SIGNS[kind] ? `<b class="sign ${kind}" title="${WORDS[kind]}">${SIGNS[kind]}</b> ` : "";
    const name = `${this.names[ply % 2]} played ${moveLabel(data.moves[ply], ply)}`;
    const told = this.told.get(ply);
    return `<h3 class="plain">${sign}${escapeHtml(name)}</h3>
      ${told ? `<p class="ok">${escapeHtml(told)}</p>` : ""}
      ${note?.text ? `<p>${this.marked(note.text, ply)}</p>` : ""}
      ${note?.way ? `<p>${escapeHtml(note.way)}</p>` : ""}
      ${note?.rare ? `<p class="count">${escapeHtml(note.rare)}</p>` : ""}
      ${note?.you ? `<p class="versus"><b>And you?</b> ${escapeHtml(note.you)}</p>` : ""}
      ${note?.line ? `<div class="actions">${button("better", "Show the better line", "quiet")}</div>` : ""}
      ${at === this.length ? this.lessonsHtml() : ""}`;
  }

  // The comment, with the moves in it to be looked at on the board (see preview.mjs).
  marked(text, ply) {
    const { moves, colour } = this.data;
    let last = [];
    return text
      .split(VARIATION)
      .map((part, i) => {
        if (i % 2 === 0) return escapeHtml(part);
        const [, number, dots] = /^(\d+)\.(\.\.)?/.exec(part);
        const from = 2 * (Number(number) - 1) + (dots ? 1 : 0);
        const line = part.split(" ").map((word) => word.replace(/^\d+\.(\.\.)?/, "").replace(/[!?]+$/, ""));
        // It goes on from the line before it, or it starts from the game.
        const before = [last, moves].map((start) => start.slice(0, from)).find((start) => start.length === from && canPlay(start, line));
        const later = from > ply + 1 && before && !last.length && line.some((san, j) => moves[from + j] !== san);
        if (!before || later) return escapeHtml(part);
        last = [...before, ...line];
        return markedMoves(line, colour, before);
      })
      .join("");
  }

  introHtml() {
    const { intro, known, colour, guesses, written } = this.data;
    const about = [
      known ? `You know ${firstMoves(known)} from your own games.` : "",
      guesses.length ? `At ${plural(guesses.length, "moment")} the game stops, and you can guess the move.` : "",
    ];
    return `<h3 class="plain">Look at it as ${colourName(colour)}</h3>
      ${intro.map((text) => `<p>${escapeHtml(text)}</p>`).join("")}
      <p>${about.filter(Boolean).join(" ")}</p>
      ${this.along || this.alongPlies.length < 3 ? "" : `<div class="actions">${button("along", `Play along: guess ${this.alongPlies.length} of ${escapeHtml(this.names[this.own])}'s moves`, "quiet")}</div>`}
      <p class="count">${written ? "Claude wrote the comments on the key moments and checked them with Stockfish. The other comments are automatic." : "The comments are automatic, from Stockfish, the masters and your own games."}</p>`;
  }

  guessHtml() {
    const { at, checking } = this;
    const status = checking ? `Checking ${escapeHtml(checking.san)} with Stockfish…` : "";
    return `<h3 class="plain">What would you play as ${colourName(at % 2 ? "black" : "white")}?</h3>
      <p>${escapeHtml(this.names[at % 2])} found a good move here. Play yours on the board.</p>
      <p class="status">${status}</p>
      <div class="actions">${button("tell", "Show me", "quiet")}</div>`;
  }

  lessonsHtml() {
    return `${this.scoreHtml()}<h3 class="lessons">What to take with you</h3><ul>${[...this.data.lessons, ...this.data.habits].map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ul>${this.addHtml()}`;
  }

  // The opening of the game as a line for My openings, up to a move of the model player.
  addHtml() {
    const { moves, colour, watch } = this.data;
    // The Watch on a Saved Opening has its id, and the others are called "white:Catalan Opening".
    const into = watch && !watch.includes(":") ? `~${watch}` : "";
    const line = moves.slice(0, 2 * OPENING_MOVES - (colour === "white" ? 1 : 0));
    return `<div class="actions"><a class="button quiet" href="openings.html#add-${colour}${into}=${encodeURIComponent(movesText(line))}">Add the first ${OPENING_MOVES} moves to My openings</a></div>`;
  }

  // How the guesses went, once there were a few.
  scoreHtml() {
    const count = (kind) => [...this.found.values()].filter((found) => found === kind).length;
    const tried = this.found.size - count("shown");
    if (tried < 2) return "";
    const same = count("same");
    const good = count("good");
    return `<p class="ok">Of ${tried} moves that you guessed, ${same} ${same === 1 ? "was" : "were"} the one played${good ? `, and ${good} ${good === 1 ? "was" : "were"} just as good` : ""}.</p>`;
  }

  // Keeps the move on the board in view in the list, without moving the page.
  drawn(root) {
    const list = root.querySelector("[data-list]");
    const current = list?.querySelector("[aria-current]");
    if (current) list.scrollTop += current.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 2;
  }

  // For the arrow keys. Whether the key did something.
  key(name) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[name];
    if (by) this.step(by);
    return Boolean(by);
  }

  actions = {
    back: () => this.step(-1),
    on: () => this.step(1),
    save: () => savePgn(this.data),
    tell: () => this.step(1),
    first: () => this.go(0),
    along: () => this.playAlong(),
    show: () => { this.showing.start(false); },
    "show-aloud": () => { this.showing.start(true); },
    "stop-showing": () => this.showing.stop(),
    leave: () => { this.side = null; },
    go: ({ at }) => this.go(Number(at)),
    "next-key": () => {
      if (this.asking) this.step(1);
      else this.go(this.nextKey());
    },
    better: () => {
      this.showing.stop();
      const { from, moves, title } = this.data.notes[this.at - 1].line;
      this.side = { from, moves, title, at: 1 };
    },
  };
}

function canPlay(before, line) {
  try {
    positionAfter([...before, ...line]);
    return true;
  } catch {
    return false;
  }
}
