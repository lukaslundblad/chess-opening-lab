// The Walkthrough page. The address says which Game is open: "#<number>/<end time>", from its
// chess.com link, or "#latest"; without one the page lists the newest Games. They come straight
// from chess.com, so a Game can be walked through before the site has fetched it. The newest ones
// that it has fetched are judged already, and so are the ones that were opened here before.
import "./favourites.mjs"; // the star buttons
import { BoardInput } from "./board-input.mjs";
import { Engine } from "./engine.mjs";
import { gamesOfMonth, newestGames } from "./opponent.mjs";
import { returnTo, spotOf } from "./focus.mjs";
import { positionAfter } from "./openings-model.mjs";
import { topPlayersIn, topPlayersText, treeAddress } from "./top-moves.mjs";
import { Analyst, readGame, Walkthrough } from "./walkthrough.mjs";
import { WalkthroughStore } from "./walkthrough-store.mjs";
import * as parts from "./walkthrough-view.mjs";

const LISTED = 30;
const DAY = 86_400;
// The page is drawn again at most this often while Stockfish works.
const REDRAW_MS = 400;

const app = document.getElementById("walk-app");
const { player } = app.dataset;
const startStockfish = () => new Worker("stockfish/stockfish-19-lite-single.js");
const analyst = new Analyst(startStockfish);
// Looks at the position on the board, next to the analyst who goes through the Game.
const SUGGESTIONS = 3;
const engine = new Engine(startStockfish, SUGGESTIONS);
const store = new WalkthroughStore();
const walks = new Map(); // the Games already judged while the page was open
let newest = null;
let theirs = false; // whether the next key moment can be the opponent's
let view = {};
let pressed = false; // while a finger or the mouse is down, nothing is drawn away under it

const month = (time) => new Date(time * 1000).toISOString().slice(0, 7).replace("-", "/");

async function loadNewest() {
  newest ??= newestGames(player, LISTED);
  try {
    const games = (await newest).filter((raw) => raw.pgn);
    return games.sort((a, b) => b.end_time - a.end_time).map((raw) => readGame(raw, player)).filter((g) => g.moves.length);
  } catch (error) {
    newest = null;
    throw error;
  }
}

async function findGame(number, time) {
  if (number === "latest") return (await loadNewest())[0];
  if (!time) return (await loadNewest()).find((game) => game.number === number);
  // chess.com's months don't change at midnight UTC, so the day before counts too.
  for (const name of new Set([month(time), month(time - DAY)])) {
    const raw = (await gamesOfMonth(player, name)).find((g) => g.url.endsWith(`/${number}`));
    if (raw) return readGame(raw, player);
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// Drawing

// Only what has changed is drawn again, so that a button doesn't go away under a finger.
function draw() {
  const { walk, drawn } = view;
  if (!walk) return;
  look();
  const drawings = {
    ...parts,
    boardPart: () => parts.boardPart(walk, view, input.marks(input.position())),
    promotionPart: () => input.promotionHtml(),
  };
  for (const name of ["summary", "board", "promotion", "controls", "toggle", "comment", "thoughts", "chart", "moves"]) {
    const html = drawings[`${name}Part`](walk, view);
    if (drawn[name] === html) continue;
    drawn[name] = html;
    const element = app.querySelector(`[data-part="${name}"]`);
    const spot = element.contains(document.activeElement) ? spotOf(app) : null;
    element.innerHTML = html;
    if (spot && name === "moves") element.querySelector("[aria-current]")?.focus({ preventScroll: true });
    else returnTo(app, spot);
  }
  const now = parts.thoughts(walk, view);
  // The bar keeps its height until the next Evaluation comes.
  if (now) {
    const white = walk.game.colour === "white" ? now.share : 1 - now.share;
    app.querySelector(".eval div").style.height = `${white * 100}%`;
  }
  showCurrent();
}

// Has Stockfish look at the position on the board, unless it is known.
function look() {
  const { walk } = view;
  const fen = input.position().fen();
  if (view.lookingAt === fen) return;
  view.lookingAt = fen;
  if (!parts.needsLook(walk, view)) return engine.stop();
  const own = view;
  const tell = (live) => {
    if (view !== own || own.lookingAt !== fen) return;
    own.live = { fen, ...live };
    drawSoon();
  };
  engine.analyse(fen, (info) => tell({ info }), () => tell({ failed: true }));
}

// Keeps the move on the board in view in the list, without moving the page.
function showCurrent() {
  if (view.shownAt === view.at) return;
  view.shownAt = view.at;
  const list = app.querySelector('[data-part="moves"]');
  const current = list.querySelector("[aria-current]");
  if (!current) list.scrollTop = 0;
  else list.scrollTop += current.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 2;
}

function drawSoon() {
  const own = view;
  own.timer ??= setTimeout(() => {
    own.timer = null;
    if (view !== own) return;
    if (pressed) drawSoon();
    else draw();
  }, REDRAW_MS);
}

// ---------------------------------------------------------------------------------------
// Moving through the Game

async function loadJson(path) {
  const response = await fetch(path, { cache: "no-cache" }).catch(() => null);
  return response?.ok ? response.json() : null;
}

// For a Game that got into one of the Watches: what top players did in its positions, which the
// comments say, and the way to their games.
async function compareWithTopPlayers(own, { colour, moves }) {
  const index = await loadJson("top-games.json");
  for (const watch of index?.watches ?? []) {
    // The tree is only loaded when the Player's own first moves are the opening's, in any order.
    const { name, tree, start } = watch;
    if (watch.colour !== colour || !tree || !start) continue;
    const mine = (_, ply) => ply % 2 === (colour === "white" ? 0 : 1);
    const early = moves.slice(0, start.length + 4).filter(mine);
    if (!start.filter(mine).every((san) => early.includes(san))) continue;
    const data = await loadJson(tree);
    if (view !== own) return;
    const found = data ? topPlayersIn(data, moves) : [];
    if (!found.some(Boolean)) continue;
    const address = (ply) => `top-games.html${treeAddress(tree, moves.slice(0, ply))}`;
    own.top = found.map((here, ply) => here && { text: topPlayersText(here, moves[ply], ply), address: address(ply) });
    draw();
    const link = document.createElement("p");
    const a = document.createElement("a");
    a.href = address(found.length);
    a.textContent = `Compare it with top players' games in your ${name}`;
    link.append(a);
    app.append(link);
    return;
  }
}

// The Player's own move on the board. The one of the Game, or of the line that is shown, goes on
// with it, and any other starts a line of its own.
function play(san) {
  const { walk, at, side } = view;
  if (!side && walk.game.moves[at] === san) go(at + 1);
  else if (side?.moves[side.at] === san) side.at += 1;
  else startLine([san], { title: "Your own moves", own: true });
  draw();
}

// Goes on with other moves than the Game's from the position on the board, and shows the first.
function startLine(sans, about) {
  const { at, side } = view;
  const before = side ? side.moves.slice(0, side.at) : [];
  view.side = { from: side?.from ?? at, moves: [...before, ...sans], at: before.length + 1, ...about };
}

const input = new BoardInput(app, {
  state: () => view,
  position: () => positionAfter(parts.movesOnBoard(view.walk, view)),
  render: draw,
  play,
});

const go = (at) => Object.assign(view, { at: Math.max(0, Math.min(view.walk.length, at)), side: null });

function step(by) {
  const { side } = view;
  if (!side) return go(view.at + by);
  side.at = Math.max(0, Math.min(side.moves.length, side.at + by));
}

const ACTIONS = {
  back: () => step(-1),
  on: () => step(1),
  key: () => go(view.walk.nextKey(view.at, theirs) ?? view.walk.length),
  start: () => go(0),
  theirs: () => { view.theirs = theirs = !theirs; },
  go: ({ at }) => go(Number(at)),
  leave: () => { view.side = null; },
  better: () => {
    const ply = view.at - 1;
    view.side = { from: ply, moves: view.walk.better(ply), at: 1, title: "The better move" };
  },
  answer: () => {
    const ply = view.at - 1;
    view.side = { from: ply + 1, moves: view.walk.answer(ply), at: 1, title: "The best answer" };
  },
  suggestion: ({ line }) => {
    const { sans } = parts.thoughts(view.walk, view).lines[line];
    startLine(sans, { title: "Stockfish's suggestion" });
  },
  promote: ({ piece }) => input.promote(piece),
};

app.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (target) {
    if (target.dataset.action !== "promote") putDown();
    ACTIONS[target.dataset.action](target.dataset);
    draw();
    return;
  }
  const at = positionAt(event);
  if (at === null) return;
  putDown();
  go(at);
  draw();
});

// A piece that was picked up belongs to the position that is left.
const putDown = () => Object.assign(view, { selected: null, promotion: null });

window.addEventListener("pointerdown", () => { pressed = true; }, true);
// The click comes right after the release.
const release = () => setTimeout(() => { pressed = false; });
window.addEventListener("pointerup", release);
window.addEventListener("pointercancel", release);

// The position under a point of the chart.
function positionAt({ target, clientX }) {
  const plot = target.closest?.("[data-plot]");
  if (!plot || !view.walk) return null;
  const { left, width } = plot.getBoundingClientRect();
  return Math.max(0, Math.min(view.walk.length, Math.round(((clientX - left) / width) * view.walk.length)));
}

app.addEventListener("pointermove", (event) => {
  const reading = app.querySelector("[data-reading]");
  if (!reading) return;
  const at = positionAt(event);
  reading.textContent = at === null ? "" : parts.chartText(view.walk, at);
});

document.addEventListener("keydown", (event) => {
  if (!view.walk || event.altKey || event.ctrlKey || event.metaKey) return;
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!by) return;
  event.preventDefault();
  putDown();
  step(by);
  draw();
});

// ---------------------------------------------------------------------------------------
// Opening the page

async function openPage() {
  view.walk?.stop();
  engine.stop();
  const own = {};
  view = own;
  const [number, time] = location.hash.slice(1).split("/");
  // On a phone the page's own title makes room for the board.
  if (number) document.body.dataset.page = "practise";
  else delete document.body.dataset.page;
  const spot = spotOf(app);
  app.innerHTML = `<p role="status">Asking chess.com for ${number ? "the game" : "your newest games"}…</p>`;
  returnTo(app, spot);
  window.scrollTo(0, 0);
  const all = '<p class="crumbs"><a href="#">← Your newest games</a></p>';
  try {
    if (!number) {
      const games = (await loadNewest()).slice(0, LISTED);
      if (view !== own) return;
      const held = spotOf(app);
      app.innerHTML = parts.listHtml(games);
      returnTo(app, held);
      return;
    }
    const game = await findGame(number, Number(time) || 0);
    if (view !== own) return;
    if (!game?.moves.length) {
      app.innerHTML = `${all}<p>chess.com doesn't have that game, or nothing was played in it.</p>`;
      return;
    }
    let walk = walks.get(game.number);
    if (!walk?.done) {
      walk = new Walkthrough(game, (...question) => analyst.ask(...question), drawSoon);
      walks.set(game.number, walk);
      await store.restore(walk);
      if (view !== own) return;
    }
    Object.assign(own, { walk, at: 0, side: null, theirs, drawn: {} });
    const held = spotOf(app);
    app.innerHTML = parts.gameHtml(walk);
    returnTo(app, held);
    draw();
    compareWithTopPlayers(own, game);
    if (!walk.done) walk.run().then(() => walk.done && store.keep(walk));
  } catch (error) {
    if (view !== own) return;
    const message = document.createElement("p");
    message.className = "bad";
    message.textContent = error.message;
    app.innerHTML = number ? all : "";
    app.append(message);
  }
}

window.addEventListener("hashchange", openPage);
openPage();
