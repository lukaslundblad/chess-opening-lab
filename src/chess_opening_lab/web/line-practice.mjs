// Practice: the page plays the opponent's moves of a line, and the Player finds their own. Used
// by My openings for the lines of one opening, and by Today for lines of several. A line with a
// Lesson that is new to the Player is shown first, move by move, and then asked from memory.
import { boardHtml } from "./board.mjs";
import { colourName, escapeHtml, plural } from "./html.mjs";
import { beforeText, isWorse, reasonOf, stepAt, WORSE } from "./lessons.mjs";
import { reasonFor } from "./line-reasons.mjs";
import { compareMoves, howMuchWorse } from "./move-judge.mjs";
import { fullLabel, isPlayersTurn, judgeMove, moveLabel, noteKey, positionAfter } from "./openings-model.mjs";

const REPLY_DELAY_MS = 450;
// A move that loses more than this (centipawns) is a slip, and not a move to keep.
const MAX_OWN_COST = 150;

export class LinePractice {
  // `items` are { opening, line } in the order to practise them, with a `lesson` and whether to
  // `learn` it first if there is one (see practiceItem in lessons.mjs). `redraw` is called after every
  // change, and `onResult(item, misses)` when a line is finished. `compare` judges a move that
  // isn't the line's (see move-judge.mjs). `keepMove(item, ply, san)` makes a move the Player's
  // Main Move and resolves to the item to go on with, or null; without it that isn't offered.
  constructor(items, { redraw, onResult = () => {}, compare = compareMoves, keepMove = null }) {
    Object.assign(this, { queue: items, redraw, onResult, compare, keepMove, results: [], timer: null });
    this.nextLine();
  }

  get opening() {
    return this.item.opening;
  }

  get moves() {
    return this.item.line.moves.slice(0, this.ply);
  }

  get finished() {
    return this.done && !this.queue.length;
  }

  get total() {
    return this.results.length + this.queue.length + (this.done ? 0 : 1);
  }

  get playable() {
    return !this.done && !this.checking && isPlayersTurn(this.opening.colour, this.ply);
  }

  position() {
    return positionAfter(this.moves);
  }

  nextLine() {
    [this.item, ...this.queue] = this.queue;
    Object.assign(this, { misses: 0, done: false, learning: Boolean(this.item.learn) });
    this.begin(this.taskText());
  }

  // What to do in a line that starts at the position to play better. On a phone this is the
  // only text that is always in sight.
  taskText() {
    const { opening, line, lesson } = this.item;
    if (lesson || !line.start) return "";
    const task = opening.why ? "Play the move of the rule" : "Find the best move";
    const { usual } = line.instead?.ply === line.start ? line.instead : {};
    return `${task}${usual ? `, not your usual ${usual}` : ""}.`;
  }

  // A Lesson, or a line from another page, starts at its first position to learn and not at
  // move one.
  begin(text) {
    Object.assign(this, { ply: this.item.line.start ?? 0, selected: null, promotion: null });
    this.newMove();
    this.say(text);
    this.advance();
  }

  // `told` is whether the Player has been told the move to play now, and `tries` how many worse
  // ones they have played. `checking` is the move that Stockfish is looking at, and `other` a
  // move of the Player's that they can keep instead.
  newMove() {
    Object.assign(this, { hint: null, told: false, tries: 0, checking: null, other: "" });
  }

  // What the Lesson says about the move to play now.
  get step() {
    return stepAt(this.item.lesson, this.ply);
  }

  stop() {
    this.checking = null;
    clearTimeout(this.timer);
  }

  say(text, kind = "") {
    this.status = { text, kind };
  }

  // Play the opponent's moves until it is the Player's turn or the line is over. A line that
  // ends on the opponent's move ends right after the Player's last one plus that reply.
  advance() {
    clearTimeout(this.timer);
    const { opening, line } = this.item;
    if (this.ply >= line.moves.length && this.learning) {
      this.learning = false;
      this.begin("Now play the same moves from memory.");
    } else if (this.ply >= line.moves.length) {
      this.done = true;
      this.results.push({ id: line.id, label: fullLabel(opening, line.id), misses: this.misses });
      // The Reason for the last move stays.
      const over = this.misses ? "Line done." : "Line done without a mistake.";
      this.say(this.status.text.replace("Right.", over) || over, this.misses ? "" : "ok");
      this.onResult(this.item, this.misses);
    } else if (!isPlayersTurn(opening.colour, this.ply)) {
      this.timer = setTimeout(() => {
        this.ply += 1;
        this.advance();
        this.redraw();
      }, REPLY_DELAY_MS);
    } else if (this.learning) {
      const why = this.step ? ` It ${reasonOf(this.step)}.` : "";
      this.say(`Play ${moveLabel(line.moves[this.ply], this.ply)}.${why}`);
    }
  }

  play(san) {
    const { opening, line } = this.item;
    const verdict = judgeMove(opening.lines, line, this.ply, san);
    const { step } = this;
    if (verdict === "right") {
      const why = step ? step.why : reasonFor(line.moves, this.ply);
      this.ply += 1;
      this.newMove();
      this.say(`Right.${why ? ` ${san} ${why}.` : ""}`, "ok");
      this.advance();
    } else if (step?.usual === san && this.learning) {
      this.compared(san, step.cost);
    } else if (this.learning) {
      this.check(san);
    } else if (verdict === "other-line") {
      this.other = san;
      this.tell(`${san} belongs to another of your lines.`);
    } else if (step?.also.includes(san) || (step?.usual === san && !isWorse(step))) {
      this.other = san;
      this.tell(`${san} is good too.`);
    } else if (step?.usual === san) {
      this.other = san;
      this.miss(san, step.cost, beforeText(step));
    } else if (line.instead?.usual === san && this.ply === line.instead.ply) {
      this.miss(san, line.instead.cost);
    } else {
      this.check(san);
    }
    this.redraw();
  }

  // "3.Nc3", the move that the line goes on with.
  get wanted() {
    return moveLabel(this.item.line.moves[this.ply], this.ply);
  }

  // Another good move is no mistake, but the line can only go on with its own.
  tell(text) {
    this.told = true;
    this.say(`${text} This line goes on with ${this.wanted}, so play that now.`);
  }

  // The second time, the Player is told the move instead of left to guess.
  miss(san, cost, usual = "") {
    this.misses += 1;
    this.tries += 1;
    this.told ||= this.tries > 1;
    const next = this.told ? `Play ${this.wanted}.` : "Try again.";
    this.say(`${usual || `${san} is ${howMuchWorse(cost)} than the move to find.`} ${next}`, "bad");
  }

  // While learning nothing is a mistake: the Player hears how their move compares.
  compared(san, cost) {
    if (cost < MAX_OWN_COST) this.other = san;
    const verdict = cost < WORSE ? `${san} is good too.` : `${san} is ${howMuchWorse(cost)} than ${this.wanted}.`;
    const choice = this.other && this.keepMove ? `Follow the arrow, or keep ${san} as your move.` : "Follow the arrow.";
    this.say(`${verdict} ${choice}`);
  }

  async check(san) {
    const checking = { san };
    this.checking = checking;
    this.say(`Checking ${san} with Stockfish…`);
    const verdict = await this.compare(this.position().fen(), this.item.line.moves[this.ply], san);
    if (this.checking !== checking) return; // the Player has gone on meanwhile
    this.checking = null;
    if (!verdict || verdict.good || verdict.cost < MAX_OWN_COST) this.other = san;
    if (this.learning && verdict) this.compared(san, verdict.good ? 0 : verdict.cost);
    else if (!verdict) this.tell(`Stockfish couldn't check ${san}.`);
    else if (verdict.good) this.tell(`${san} is good too.`);
    else this.miss(san, verdict.cost);
    this.redraw();
  }

  // The move that the Player can make their own here: one they tried, or while they learn the
  // one they usually play when it is as good.
  get keepable() {
    if (!this.keepMove || !this.playable) return "";
    const { step } = this;
    return this.other || (this.learning && step?.usual && !isWorse(step) ? step.usual : "");
  }

  // From now on `san` is the Player's move here. Practice goes on with a line that has it.
  async keep() {
    const san = this.keepable;
    if (!san) return;
    const { item, ply } = this;
    const checking = { san };
    this.checking = checking;
    this.say(`Keeping ${san}…`);
    let own;
    try {
      own = await this.keepMove(item, ply, san);
    } catch {
      if (this.checking !== checking) return;
      Object.assign(this, { checking: null, other: san });
      this.say("Your move couldn't be stored. Check your connection and try again.", "bad");
      this.redraw();
      return;
    }
    if (this.checking !== checking) return; // the Player has gone on meanwhile
    this.misses = 0;
    if (own) {
      Object.assign(this, { item: own, learning: Boolean(own.learn) });
      this.begin(`${san} is your move here from now on. Play it.`);
    } else {
      const moves = [...item.line.moves.slice(0, ply), san];
      this.item = { ...item, lesson: undefined, line: { ...item.line, moves } };
      this.ply = moves.length;
      this.newMove();
      this.done = true;
      this.results.push({ id: item.line.id, label: fullLabel(item.opening, item.line.id), misses: 0 });
      this.say(`${san} is your move here from now on. What comes after it is ready after the next nightly report.`, "ok");
    }
    this.redraw();
  }

  // First the piece, then the move.
  showHint() {
    if (!this.playable || this.learning) return;
    const move = this.position().move(this.item.line.moves[this.ply]);
    this.misses += 1;
    if (this.hint) {
      this.say(`Your move is ${moveLabel(move.san, this.ply)}.${this.step?.why ? ` It ${this.step.why}.` : ""}`);
    }
    else {
      this.hint = move.from;
      this.say("Move the marked piece.");
    }
  }

  // The board with what was said about the last move, and what goes next to it. `input` is the
  // page's BoardInput, and `ending` the buttons for when every line is done.
  html(input, ending) {
    const { opening, line } = this.item;
    const { moves, results, done, hint, learning } = this;
    const { lesson } = this.item;
    const chess = this.position();
    const arrows = [];
    if ((learning || this.told) && this.playable) {
      const { from, to } = chess.move(line.moves[this.ply]);
      chess.undo();
      arrows.push({ from, to });
    }
    const board = boardHtml(chess, {
      flipped: opening.colour === "black",
      hint,
      ...(arrows.length && { arrows }),
      ...(this.playable && input.marks(chess)),
    });
    const note = opening.notes[noteKey(moves)];
    const text = moves.map((san, i) => (i % 2 === 0 ? moveLabel(san, i) : san)).join(" ");
    const place = Math.min(results.length + (done ? 0 : 1), this.total);
    let next = `<button type="button" class="quiet" data-action="hint">${hint ? "Show the move" : "Hint"}</button>`;
    if (learning) next = "";
    if (done) next = '<button type="button" data-action="next-line">Next line</button>';
    return `<div class="workspace"><div>${board}${input.promotionHtml()}
        <p class="status ${this.status.kind}" role="status">${escapeHtml(this.status.text)}</p>
        ${this.keepable ? `<div class="actions"><button type="button" class="quiet" data-action="keep-move">Always play ${escapeHtml(this.keepable)} here</button></div>` : ""}</div>
      <div>${this.total > 1 ? `<p>Line ${place} of ${this.total}</p>` : ""}
        <h3 class="plain">${this.titleHtml()}</h3>
        ${done ? "" : lesson ? this.contextHtml() : this.taskHtml()}
        <p><span data-before="" data-colour="${opening.colour}">${escapeHtml(text)}</span></p>
        ${note ? `<p><em>${escapeHtml(note)}</em></p>` : ""}
        ${lesson && done ? summaryHtml(this.item) : ""}
        ${this.finished ? ending(results) : `<div class="actions">${next}</div>`}</div></div>`;
  }

  titleHtml() {
    const { lesson, opening, line } = this.item;
    if (this.done) return escapeHtml(lesson ? "What to remember" : fullLabel(opening, line.id));
    if (this.learning) return "Learn the moves";
    return lesson ? "From memory" : "Play your moves";
  }

  // What a line without a Lesson asks for, at its first move: the Rule, and the move that the
  // Player should replace.
  taskHtml() {
    const { opening, line } = this.item;
    const { start = 0, instead } = line;
    const rule = start && this.ply === start ? opening.why : "";
    const usual = instead?.ply === this.ply ? `Your usual ${instead.usual} is ${howMuchWorse(instead.cost)} here.` : "";
    return [rule, usual].filter(Boolean).map((text) => `<p class="count">${escapeHtml(text)}</p>`).join("");
  }

  // Where the Player is and why it matters, and what they did here before while they learn.
  contextHtml() {
    const { opening, line, lesson } = this.item;
    const { ply } = this;
    const texts = [];
    const reply = lesson.replies.find((r) => r.ply === ply - 1);
    if (ply <= lesson.steps[0].ply) {
      const met = lesson.met ? ` You got this far in ${plural(lesson.met, "game")} in the last year.` : "";
      texts.push(`You play ${colourName(opening.colour)}.${met}`);
    }
    if (reply) {
      const them = colourName(opening.colour === "white" ? "black" : "white");
      texts.push(`${them} played ${moveLabel(line.moves[reply.ply], reply.ply)} in ${reply.times} of ${plural(reply.games, "game")}.`);
    }
    if (this.learning && this.playable) texts.push(beforeText(this.step));
    return texts.filter(Boolean).map((text) => `<p class="count">${escapeHtml(text)}</p>`).join("");
  }
}

// The Lesson in short, once it is over: each move with its Reason, and how to go on.
function summaryHtml({ lesson }) {
  const isSaved = lesson.key.startsWith("line:");
  const own = lesson.line.split(" ").length;
  const steps = lesson.steps.map((step) => {
    const added = isSaved && step.ply >= own ? "This comes after your saved line." : "";
    const more = [beforeText(step), added].filter(Boolean).join(" ");
    return `<li><b>${moveLabel(lesson.moves[step.ply], step.ply)}</b> ${escapeHtml(reasonOf(step))}.
      ${more ? `<span>${escapeHtml(more)}</span>` : ""}</li>`;
  });
  const next = lesson.next.map(({ san, why }) => `<b>${san}</b>${why ? ` (${escapeHtml(why)})` : ""}`);
  return `<ul class="plan">${steps.join("")}</ul>
    ${next.length ? `<p>Stockfish's next moves for you: ${next.join(", ")}.</p>` : ""}`;
}
