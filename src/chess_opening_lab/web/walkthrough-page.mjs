// The Walkthrough page. The address says which Game is open: "#<number>/<end time>", from its
// chess.com link, or "#latest"; without one the page lists the newest Games. They come straight
// from chess.com, so a Game can be walked through before the site has fetched it.
import "./favourites.mjs"; // the star buttons
import { gamesOfMonth, newestGames } from "./opponent.mjs";
import { returnTo, spotOf } from "./focus.mjs";
import { topPlayersIn, topPlayersText, treeAddress } from "./top-moves.mjs";
import { Analyst, readGame, Walkthrough } from "./walkthrough.mjs";
import * as parts from "./walkthrough-view.mjs";

const LISTED = 30;
const DAY = 86_400;
// The page is drawn again at most this often while Stockfish works.
const REDRAW_MS = 400;

const app = document.getElementById("walk-app");
const { player } = app.dataset;
const analyst = new Analyst(() => new Worker("stockfish/stockfish-19-lite-single.js"));
const walks = new Map(); // the Games already judged while the page was open
let newest = null;
let theirs = false; // whether the next key moment can be the opponent's
let view = {};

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
  for (const name of ["summary", "board", "controls", "toggle", "comment", "chart", "moves"]) {
    const html = parts[`${name}Part`](walk, view);
    if (drawn[name] === html) continue;
    drawn[name] = html;
    const element = app.querySelector(`[data-part="${name}"]`);
    const spot = element.contains(document.activeElement) ? spotOf(app) : null;
    element.innerHTML = html;
    if (spot && name === "moves") element.querySelector("[aria-current]")?.focus({ preventScroll: true });
    else returnTo(app, spot);
  }
  showCurrent();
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
    if (view === own) draw();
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
};

app.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (target) {
    ACTIONS[target.dataset.action](target.dataset);
    draw();
    return;
  }
  const at = positionAt(event);
  if (at === null) return;
  go(at);
  draw();
});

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
  step(by);
  draw();
});

// ---------------------------------------------------------------------------------------
// Opening the page

async function openPage() {
  view.walk?.stop();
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
    }
    Object.assign(own, { walk, at: 0, side: null, theirs, drawn: {} });
    const held = spotOf(app);
    app.innerHTML = parts.gameHtml(walk);
    returnTo(app, held);
    draw();
    compareWithTopPlayers(own, game);
    if (!walk.done) walk.run();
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
