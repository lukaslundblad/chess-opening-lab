// Listen to a line on the Practise tab: the device reads the moves aloud with its own voice,
// and leaves a pause before the Player's, so that they can say the answer first.
import { boardHtml } from "./board.mjs";
import { escapeHtml, markedMoves } from "./html.mjs";
import { fullLabel, isPlayersTurn, moveLabel, positionAfter } from "./openings-model.mjs";

const PIECES = { N: "knight", B: "bishop", R: "rook", Q: "queen", K: "king" };
const THINKING_MS = 3000;
const BETWEEN_MS = 700;
// Some browsers never say that they are done speaking.
const LONGEST_MS = 8000;
const LONGEST_CHARACTER_MS = 130;

// "Nxf6+" becomes "knight takes f 6, check".
export function spoken(san) {
  const end = san.endsWith("#") ? ", checkmate" : san.endsWith("+") ? ", check" : "";
  if (san.startsWith("O-O-O")) return `castles queenside${end}`;
  if (san.startsWith("O-O")) return `castles${end}`;
  const [file, rank] = san.match(/[a-h][1-8]/g).at(-1);
  const from = san.match(/^[NBRQK]([a-h]?[1-8]?)x?[a-h][1-8]/)?.[1];
  const piece = PIECES[san[0]] ?? "pawn";
  const promoted = san.match(/=([NBRQ])/);
  return `${piece}${from ? ` from ${from.split("").join(" ")}` : ""} ${san.includes("x") ? "takes" : "to"} ${file} ${rank}${promoted ? `, becomes a ${PIECES[promoted[1]]}` : ""}${end}`;
}

const SAN = /(?:\d+\.(?:\.\.)?|\.\.\.)(O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)([+#]?)[!?]*|\b(O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8])([+#]?)[!?]*/g;

// A comment as it is read: "12...Nf6 stops e5" becomes "knight to f 6 stops e 5".
export const spokenText = (text) =>
  text
    .replace(SAN, (_, numbered, check, plain, plainCheck) => `${spoken(`${numbered ?? plain}${check ?? plainCheck ?? ""}`)}`)
    .replace(/\b([a-h])([1-8])\b/g, "$1 $2");

// Says something, and resolves when it is said.
export function say(text) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(LONGEST_MS, LONGEST_CHARACTER_MS * text.length));
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const words = new SpeechSynthesisUtterance(text);
    Object.assign(words, { lang: "en-US", rate: 0.95, onend: done, onerror: done });
    speechSynthesis.speak(words);
  });
}

export class Listening {
  // `item` is { opening, line }. `speak`, `wait` and `hush` are the voice and the time.
  constructor(item, { redraw, speak = say, wait = (ms) => new Promise((r) => setTimeout(r, ms)), hush = () => speechSynthesis.cancel() }) {
    Object.assign(this, { item, redraw, speak, wait, hush, ply: null, turn: 0 });
  }

  get playing() {
    return this.ply !== null;
  }

  async start() {
    this.stop();
    const turn = this.turn;
    const { opening, line } = this.item;
    const over = () => turn !== this.turn;
    const opponent = opening.colour === "white" ? "Black" : "White";
    for (const [ply, san] of line.moves.entries()) {
      const own = isPlayersTurn(opening.colour, ply);
      if (own) {
        await this.wait(THINKING_MS);
        if (over()) return;
      }
      this.ply = ply;
      this.redraw();
      await this.speak(`${own ? "You" : opponent}: ${spoken(san)}.`);
      if (over()) return;
      await this.wait(BETWEEN_MS);
      if (over()) return;
    }
    this.ply = null;
    this.redraw();
  }

  stop() {
    this.turn += 1;
    if (this.playing) this.hush();
    this.ply = null;
  }

  html() {
    const { opening, line } = this.item;
    const { moves } = line;
    const shown = this.playing ? moves.slice(0, this.ply + 1) : moves;
    const board = boardHtml(positionAfter(shown), { flipped: opening.colour === "black" });
    const now = this.playing ? moveLabel(moves[this.ply], this.ply) : escapeHtml(fullLabel(opening, line.id));
    return `<div class="workspace"><div>${board}</div><div>
      <h3 class="plain" aria-live="off">${now}</h3>
      <p>${markedMoves(shown, opening.colour)}</p>
      <p>Your device reads the moves aloud. Before each of yours there is a pause of three seconds, so you can say it first. Keep the screen on, because a phone stops reading when it locks.</p>
      <div class="actions"><button type="button" data-action="${this.playing ? "stop-listening" : "listen"}">${this.playing ? "Stop" : "Listen"}</button>
      <button type="button" class="quiet" data-action="next-choice">Another line</button></div></div></div>`;
  }

  actions = { listen: () => { this.start(); }, "stop-listening": () => this.stop() };
}
