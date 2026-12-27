// Beat the clock on the Practise page: shows a Lost Win, and the game the Player plays from it.
import { boardHtml } from "./board.mjs";
import { Chess } from "./chess.mjs";
import { gameLink } from "./html.mjs";
import { clockText, LostWinGame, Opponent } from "./lost-win.mjs";

const button = (action, label, kind = "") =>
  `<button type="button" class="${kind}" data-action="${action}">${label}</button>`;
const day = (time) =>
  new Date(time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const opponent = new Opponent(() => new Worker("stockfish/stockfish-19-lite-single.js"));

export class ClockExercise {
  // `lostWins` is lost-wins.json. `wonBefore(id)` says if the Player has won that one, and
  // `onResult(id, won)` hears how a game ended. In Today there is only one position.
  constructor(lostWins, { index = 0, single = false, app, redraw, wonBefore, onResult }) {
    Object.assign(this, { lostWins, index, single, app, redraw, wonBefore, onResult });
    Object.assign(this, { game: null, selected: null, promotion: null, problem: "" });
    if (lostWins.games.length) opponent.load();
  }

  get lostWin() {
    return this.lostWins.games[this.index];
  }

  // In Today, the exercise is over once a game was played to its end.
  get finished() {
    return Boolean(this.game?.result);
  }

  position() {
    return this.game.chess;
  }

  start() {
    this.stop();
    this.game = new LostWinGame(this.lostWin, () => performance.now());
    this.ticking = setInterval(() => {
      if (!this.game.tick()) return this.finish();
      const clock = this.app.querySelector(".clock.own b");
      const left = this.game.timeLeft();
      clock.textContent = clockText(left);
      clock.classList.toggle("low", left < 10_000);
    }, 100);
  }

  stop() {
    clearInterval(this.ticking);
    opponent.forget();
    Object.assign(this, { game: null, selected: null, promotion: null });
  }

  next() {
    this.stop();
    this.index = (this.index + 1) % this.lostWins.games.length;
  }

  finish() {
    clearInterval(this.ticking);
    Object.assign(this, { selected: null, promotion: null });
    this.onResult(this.lostWin.id, this.game.result.won);
    this.redraw();
  }

  play(san) {
    const { game } = this;
    game.play(san);
    if (game.result) return this.finish();
    this.redraw();
    opponent.ask(
      game.chess.fen(),
      (uci, info) => {
        game.answer(uci, info);
        if (game.result) this.finish();
        else this.redraw();
      },
      () => {
        this.stop();
        this.problem = "Stockfish couldn't start in this browser, so there is no one to play against.";
        this.redraw();
      },
    );
  }

  sideHtml() {
    const { game, lostWin } = this;
    const again = this.single || this.lostWins.games.length < 2 ? "" : ["next-position", "Another position"];
    if (game?.result) {
      const { won, text } = game.result;
      const pace = game.moves ? ` You used ${game.pace().toFixed(1)} seconds a move.` : "";
      const other = again && button(...again, won ? "" : "quiet");
      const same = button("start", won ? "Play it again" : "Try again", won || this.single ? "quiet" : "");
      return `<h2 class="page-title ${won ? "ok" : "bad"}">${won ? "You won it." : "Not this time."}</h2>
        <p class="status">${text}${pace}</p><div class="actions">${won ? other + same : same + other}</div>`;
    }
    const { increment, seconds, colour } = lostWin;
    if (game) {
      const extra = `You get ${increment} extra ${increment === 1 ? "second" : "seconds"} for every move.`;
      return `<h2 class="page-title">You are winning. Finish it.</h2>
        <p>${increment ? extra : "There is no extra time for a move."}</p>
        <div class="actions">${button("stop", "Stop", "quiet")}</div>`;
    }
    const { games, losses, onTime } = this.lostWins;
    const count = games.filter((g) => this.wonBefore(g.id)).length;
    const place = `Position ${this.index + 1} of ${games.length}${count ? `, ${count} won` : ""}`;
    const known = this.wonBefore(lostWin.id) ? '. <span class="ok">You have won this one.</span>' : "";
    return `${this.single ? "" : `<p class="count">${place}${known}</p>`}
      <h2 class="page-title">You are winning. Finish it.</h2>
      <p>You were ${(lostWin.centipawns / 100).toFixed(1)} pawns up here as ${colour === "white" ? "White" : "Black"}, and lost on time on move ${lostWin.lost_on}.</p>
      <p>You get the time you had: ${seconds} seconds${increment ? `, and ${increment} extra for every move` : ""}. Stockfish plays the other side.</p>
      <div class="actions">${button("start", "Start the clock")}${again && button(...again, "quiet")}</div>
      <p class="count">${gameLink(lostWin)}, ${day(lostWin.time)}</p>
      ${this.single ? "" : `<p class="count">${onTime} of your ${losses} losses in the last year were on time.</p>`}`;
  }

  html(input) {
    if (!this.lostWin) return "<p>You haven't lost a winning game on time in the last year.</p>";
    const { game, lostWin } = this;
    const left = game ? game.timeLeft() : lostWin.seconds * 1000;
    const thinking = game && !game.result && !game.isPlayersTurn;
    const chess = game?.chess ?? new Chess(lostWin.fen);
    const board = boardHtml(chess, {
      flipped: lostWin.colour === "black",
      ...(game && input.marks(chess, game.isPlayersTurn)),
    });
    return `<div class="workspace"><div>
        <p class="clock"><span>Stockfish</span><span>${thinking ? "thinking…" : ""}</span></p>${board}
        <p class="clock own"><span>You</span><b class="${left < 10_000 ? "low" : ""}">${clockText(left)}</b></p>
        ${input.promotionHtml()}</div>
      <div>${this.problem ? `<p class="bad">${this.problem}</p>` : ""}${this.sideHtml()}</div></div>`;
  }

  actions = { start: () => this.start(), stop: () => this.stop(), "next-position": () => this.next() };
}
