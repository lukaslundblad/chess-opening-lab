// A Showing: a Model Game that plays by itself, with time to read each comment, or with the
// device's own voice reading the comments on the key moments aloud. At a move to guess it waits
// a little for the Player.
import { say, spoken, spokenText } from "./listening.mjs";

const MOVE_MS = 800;
const READING_MS = 50; // for each character of a comment
const BETWEEN_MS = 500;
const GUESS_MS = 10_000;
const TICK_MS = 250;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
// Chrome stops in the middle of a long text, so it is read one sentence at a time.
const sentences = (text) => text.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);

export const canSpeak = () => Boolean(globalThis.speechSynthesis);

export class Showing {
  // `speak`, `hush` and `wait` are the voice and the time, and `awake` keeps the screen on: it
  // resolves with what lets it go off again.
  constructor(game, { speak = say, hush = () => globalThis.speechSynthesis?.cancel(), wait = pause, awake = keepAwake } = {}) {
    Object.assign(this, { game, speak, hush, wait, awake, turn: 0, on: false, aloud: false });
  }

  async start(aloud) {
    this.stop();
    const { game, turn } = this;
    Object.assign(this, { on: true, aloud });
    const over = () => turn !== this.turn;
    this.awake().then((release) => (over() ? release() : (this.release = release)));
    if (!game.at) await this.tell(game.data.intro, over);
    while (!over() && game.at < game.length) {
      if (game.asking) await this.ask(over);
      else game.put(game.at + 1);
      if (over()) return;
      game.redraw();
      await this.comment(over);
    }
    if (over()) return;
    if (this.aloud) await this.tell(["What to take with you:", ...game.data.lessons, ...game.data.habits], over);
    if (over()) return;
    this.stop();
    game.redraw();
  }

  // Gives the Player time to guess, and then shows the move.
  async ask(over) {
    const { game } = this;
    const { at } = game;
    game.redraw();
    if (this.aloud) await this.tell([`What would you play as ${at % 2 ? "Black" : "White"}?`], over);
    for (let left = GUESS_MS; !over() && game.at === at && (left > 0 || game.checking); left -= TICK_MS) await this.wait(TICK_MS);
    if (!over() && game.at === at) game.giveUp();
  }

  // The move that is on the board now. The voice leaves out the comments on ordinary moves.
  async comment(over) {
    const { game } = this;
    const ply = game.at - 1;
    const { text = "", way = "", you = "", rare = "" } = game.data.notes[ply] ?? {};
    const told = game.told.get(ply) ?? "";
    if (!this.aloud) return this.wait(MOVE_MS + READING_MS * (text.length + way.length + you.length + rare.length + told.length));
    const move = `${ply % 2 ? "Black" : "White"}: ${spoken(game.data.moves[ply])}.`;
    const isKey = game.data.keys.includes(ply) || told;
    return this.tell([move, ...(isKey ? [told, text, way, rare, you] : [])], over);
  }

  async tell(texts, over) {
    if (!this.aloud) return this.wait(READING_MS * texts.join("").length);
    for (const sentence of texts.flatMap(sentences)) {
      await this.speak(spokenText(sentence));
      if (over()) return null;
    }
    return this.wait(BETWEEN_MS);
  }

  stop() {
    this.turn += 1;
    if (this.on && this.aloud) this.hush();
    this.release?.();
    Object.assign(this, { on: false, release: null });
  }
}

// Not every browser can, and it is refused when the battery is low.
async function keepAwake() {
  try {
    const lock = await navigator.wakeLock.request("screen");
    return () => lock.release();
  } catch {
    return () => {};
  }
}
