// Sparring in a Watch: the Player plays their opening, and gets the answers that top players
// really met, as often as they met them. After each move, the page says how many of the top
// players chose it. The games come from the Move Tree (see top_moves.py), and the page of the
// top players' games shows it.
import { boardHtml } from "./board.mjs";
import { colourName, escapeHtml, markedMoves, plural } from "./html.mjs";
import { compareMoves, howMuchWorse } from "./move-judge.mjs";
import { moveLabel } from "./openings-model.mjs";
import { gamesFrom, percent, readTreeAddress, TopMoves, treeAddress } from "./top-moves.mjs";

// A round is over after this many moves of the Player, or when only one game is left.
export const ROUND_MOVES = 10;
const MIN_GAMES = 2;
const button = (action, label, kind = "") =>
  `<button type="button" class="${kind}" data-action="${action}">${label}</button>`;

// "#spar/<file>/<moves>": without moves, a round starts where the tree does.
export const sparringAddress = (tree, moves) => treeAddress(tree, moves).replace("#moves/", "#spar/");
export const readSparringAddress = (hash) =>
  hash.startsWith("#spar/") ? readTreeAddress(hash.replace("#spar/", "#moves/")) : null;

export class Sparring {
  // `file` is the tree's file, and `moves` where a round starts. `random` gives a number from 0 to 1, and `compare` lets
  // Stockfish judge a move that no top player chose.
  constructor(tree, { file, moves = null, redraw, extra = () => "", random = Math.random, compare = compareMoves }) {
    Object.assign(this, { data: tree, file, from: moves, redraw, extra, random, compare });
    this.start();
  }

  start() {
    this.tree = new TopMoves(this.data, { moves: this.from });
    // What the Player did: { label, san, verdict: "top", "good", "worse", "other" or "shown", text }.
    this.moves = [];
    Object.assign(this, { over: false, checking: null, selected: null, promotion: null, answer: "" });
    this.reply();
  }

  position() {
    return this.tree.position();
  }

  get mine() {
    return this.tree.path.length % 2 === (this.data.colour === "white" ? 0 : 1);
  }

  // The opponent's move, when it is their turn. Then the round goes on, or it is over.
  reply() {
    const { tree } = this;
    this.answer = "";
    if (!this.mine && tree.next.length && this.moves.length < ROUND_MOVES) {
      const san = this.draw(tree.next);
      this.answer = moveLabel(san, tree.path.length);
      tree.go(san);
    }
    this.over = this.moves.length >= ROUND_MOVES || !this.mine || !tree.next.length ||
      (this.moves.length > 0 && tree.places.length < MIN_GAMES);
  }

  // One of the moves, each as likely as it was in the games.
  draw(moves) {
    let left = this.random() * moves.reduce((sum, { games }) => sum + games, 0);
    return (moves.find(({ games }) => (left -= games) < 0) ?? moves.at(-1)).san;
  }

  async play(san) {
    if (this.over || this.checking) return;
    const { next, path } = this.tree;
    const all = next.reduce((sum, { games }) => sum + games, 0);
    const [top] = next;
    const label = moveLabel(san, path.length);
    const theirs = `${moveLabel(top.san, path.length)}, in ${top.games} of ${plural(all, "game")}`;
    const found = next.find((move) => move.san === san);
    if (found) {
      const more = found === top ? "" : ` Most chose ${theirs}.`;
      const share = all === 1 ? "The one top player here played it too." : `${percent(found.games / all)} of the top players played it too.`;
      this.told({ san, label, verdict: "top", text: `${label}: ${share}${more}` }, san);
    } else {
      const checking = {};
      this.checking = checking;
      this.redraw();
      const verdict = await this.compare(this.position().fen(), top.san, san);
      if (this.checking !== checking) return; // the Player has gone on meanwhile
      this.checking = null;
      const [name, says] = !verdict ? ["other", "."] : verdict.good
        ? ["good", ", but Stockfish finds it good too."]
        : ["worse", `, and it is ${howMuchWorse(verdict.cost)}, says Stockfish.`];
      this.told({ san, label, verdict: name, text: `${label}: no top player chose it here${says} The game goes on with ${theirs}.` }, top.san);
    }
    this.redraw();
  }

  told(move, goOn) {
    this.moves.push(move);
    this.tree.go(goOn);
    Object.assign(this, { selected: null, promotion: null });
    this.reply();
  }

  show() {
    if (this.over || this.checking) return;
    const { next: [top], path } = this.tree;
    const label = moveLabel(top.san, path.length);
    this.told({ san: top.san, label, verdict: "shown", text: `${label} is what most top players chose.` }, top.san);
  }

  stop() {
    this.checking = null;
  }

  drawn() {}

  key() {
    return false;
  }

  actions = {
    show: () => this.show(),
    again: () => this.start(),
  };

  // -------------------------------------------------------------------------------------
  // The page

  html(input) {
    const { data, tree, over, checking } = this;
    const chess = this.position();
    const board = boardHtml(chess, { flipped: data.colour === "black", ...(!over && !checking && input.marks(chess)) });
    return `<div class="workspace walk top-moves"><div><div>${board}${input.promotionHtml()}</div></div>
      <div><p class="path">${tree.path.length ? markedMoves(tree.path, data.colour) : "The first move"}</p>
        ${over ? this.overHtml() : this.turnHtml()}</div></div>`;
  }

  turnHtml() {
    const { moves, answer, checking, tree } = this;
    const last = moves.at(-1);
    const intro = last ? "" : `<p>You are ${colourName(this.data.colour)}. Your opponent plays what top players really met, as often as they met it. Play what you would play.</p>`;
    return `${intro}<div class="status" role="status">${checking ? "<p>Checking your move with Stockfish…</p>" : `${last ? `<p>${escapeHtml(last.text)}</p>` : ""}${answer ? `<p><b>Your opponent plays ${escapeHtml(answer)}.</b></p>` : ""}`}</div>
      <p class="count">${plural(tree.places.length, "game")} of top players came here.</p>
      <div class="actions">${button("show", "Show their move", "quiet")}</div>`;
  }

  overHtml() {
    const { moves, tree, data, file } = this;
    const right = moves.filter(({ verdict }) => verdict === "top" || verdict === "good").length;
    const points = tree.places.reduce((sum, [game]) => sum + game.score, 0) / tree.places.length;
    const went = tree.places.length < MIN_GAMES
      ? "Only one game of top players came this far."
      : `${plural(tree.places.length, "game")} of top players came this far, and ${colourName(data.colour)} got ${percent(points)} of the points.`;
    return `<h3 class="plain">${right} of ${plural(moves.length, "move")} were good</h3>
      <ol class="spar-moves">${moves.map(({ verdict, text }) => `<li class="${verdict}">${escapeHtml(text)}</li>`).join("")}</ol>
      <p>${went}</p>
      <div class="actions">${button("again", "Play again")}<a class="button quiet" href="${treeAddress(file, tree.path)}">See every move here</a></div>
      ${gamesFrom(tree.places.map(([game]) => game), data.colour, this.extra)}`;
  }
}
