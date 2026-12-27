// The page of the top players' games. The address says what is open: "#" is the list of Model
// Games with the players and the Watches, "#<id>" one of the games, and "#moves/…" the Move Tree
// of a Watch and "#spar/…" Sparring in it.
import { BoardInput } from "./board-input.mjs";
import { announce, redraw } from "./focus.mjs";
import { colourName, escapeHtml, firstMoves, markedMoves, plural } from "./html.mjs";
import { day, guessedText, keyOf, ModelGame, RESULTS } from "./model-game.mjs";
import { parseKnownLines } from "./openings-search.mjs";
import { PracticeLog } from "./practice-log.mjs";
import { readSparringAddress, Sparring, sparringAddress } from "./sparring.mjs";
import { differenceText, gamesFrom, ownGameMoves, ownGameText, percent, readTreeAddress, TopMoves, treeAddress } from "./top-moves.mjs";
import { chartText } from "./walkthrough-view.mjs";
import { asChosen, followed, isSame, nameOf, playerText, withPlayer, withWish } from "./watches.mjs";

const app = document.getElementById("top-games-app");
const log = new PracticeLog();
const WAITING = [3, 5, 10];
const PROBLEM = "This couldn't be loaded. Check your connection and try again.";
const button = (action, label, kind = "", data = "") =>
  `<button type="button" class="${kind}" data-action="${action}" ${data}>${label}</button>`;

let index = null; // top-games.json
let saved = []; // the Saved Openings
let chosen = null; // { watches, waiting }, both null until the Player has chosen
let wishes = []; // the ids of the games that the Player asked comments for
let followedNames = []; // the names of the Followed Players
let names = null; // of the Named Lines, once the form is used
let view = {};

const ask = async (name, init) => {
  const response = await fetch(name, { cache: "no-cache", ...init });
  if (!response.ok) throw new Error(name);
  return response.json();
};

// ---------------------------------------------------------------------------------------
// The list

const isSeen = (game) => Boolean(log.get(keyOf(game)));

function gameHtml(game) {
  const { id, white, black, ratings, opening, colour, model, outcome, event, date, length, known, written, wished } = game;
  const facts = [
    `${model} is ${colourName(colour)} and ${RESULTS[outcome]}`,
    plural(Math.ceil(length / 2), "move"),
    known ? `you know ${firstMoves(known)}` : "",
  ];
  return `<li><a href="#${id}"><span class="tag">${escapeHtml(opening)}</span>
    <b>${escapeHtml(white)} <small>${ratings[0]}</small><br>${escapeHtml(black)} <small>${ratings[1]}</small></b>
    <span>${escapeHtml(facts.filter(Boolean).join(", "))}.</span>
    <small>${escapeHtml(event)}, ${day(date)}${written ? ". With extra comments by Claude" : ""}${wished ? ". You asked for it" : ""}${followedNames.includes(game[colour]) ? `. You follow ${escapeHtml(model)}` : ""}</small></a></li>`;
}

function gamesHtml() {
  const waiting = index.games.filter((game) => !isSeen(game));
  const seen = index.games.filter(isSeen).sort((a, b) => log.get(keyOf(b)).at - log.get(keyOf(a)).at);
  const list = waiting.length
    ? `<ul class="model-games">${waiting.map(gameHtml).join("")}</ul>`
    : "<p>You have been through all of them. The next update fetches new ones.</p>";
  const guessed = guessedText(log.entries);
  return `<h2 id="waiting">Waiting for you</h2>${list}${guessed ? `<p class="count">${guessed}</p>` : ""}
    ${seen.length ? `${folded("seen")}<summary>${plural(seen.length, "game")} you have been through</summary><ul class="model-games">${seen.map(gameHtml).join("")}</ul></details>` : ""}`;
}

const ASKED = "The comments come with the next update";

// For a game of the year that isn't a Model Game yet: the Player can ask for its comments.
function wishHtml(id) {
  if (index.games.some((game) => game.id === id)) return `<a href="#${id}">With comments</a>`;
  // Still a button, so that the keyboard keeps its place when it was pressed.
  if (wishes.includes(id)) return `<button type="button" class="asked ok" data-action="wish" data-id="${id}" aria-disabled="true" tabindex="-1">${ASKED}</button>`;
  return button("wish", "Ask for comments", "quiet small", `data-id="${id}"`);
}

async function wish(id) {
  if (wishes.includes(id)) return;
  const own = view;
  const before = wishes;
  const next = withWish(wishes, id, (other) => index.games.some((game) => game.id === other && isSeen(game)));
  if (!next) own.wishProblem = "Ten games are asked for already. Go through one of them first.";
  else {
    wishes = next;
    own.wishProblem = "";
    render();
    try {
      await ask("api/wishes", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ games: next }) });
    } catch {
      wishes = before;
      own.wishProblem = "That couldn't be saved. Check your connection and try again.";
    }
  }
  if (view !== own) return;
  render();
  if (!own.wishProblem) announce(ASKED);
}

async function follow(name) {
  const own = view;
  const before = followedNames;
  const next = withPlayer(followedNames, name);
  if (!next) own.wishProblem = "You follow thirty players already. Stop following one of them first.";
  else {
    followedNames = next;
    own.wishProblem = "";
    render();
    try {
      await ask("api/players", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ names: next }) });
    } catch {
      followedNames = before;
      own.wishProblem = "That couldn't be saved. Check your connection and try again.";
    }
  }
  if (view !== own) return;
  render();
  if (!own.wishProblem) announce(`You ${next.includes(name) ? "" : "no longer "}follow ${name}.`);
}

const followHtml = (name) => {
  const on = followedNames.includes(name);
  return `<p>${button("player", on ? "Stop following" : "Follow", "quiet small", `data-name="${escapeHtml(name)}" aria-label="${on ? "Stop following" : "Follow"} ${escapeHtml(name)}"`)}
    ${on ? "The next update picks one of their games for you, when there is a good one." : ""}</p>`;
};

const wishProblemHtml = () => (view.wishProblem ? `<p class="status bad">${escapeHtml(view.wishProblem)}</p>` : "");

// The start of a part of the list that opens and closes. It stays as the Player left it when the
// list is drawn again, so that nothing jumps under their finger.
const folded = (key, isOpen = false) =>
  `<details data-keep="${escapeHtml(key)}" ${view.kept?.get(key) ?? isOpen ? "open" : ""}>`;

function ownGamesHtml(mine, colour, tree) {
  if (!mine.length) return "<p>You haven't played it in the last year.</p>";
  const rows = mine.map((game) => `<li>${RESULTS[game.outcome][0].toUpperCase()}${RESULTS[game.outcome].slice(1)} against ${escapeHtml(game.opponent)}
      <small>${day(new Date(game.time * 1000).toISOString().slice(0, 10))}</small><br>${escapeHtml(ownGameText(game, colour))}
      <a href="${treeAddress(tree, ownGameMoves(game))}">What they play there</a></li>`);
  return `${folded(`mine ${tree}`)}<summary>${mine.length === 1 ? "Your newest game" : `Your ${mine.length} newest games`} next to theirs</summary><ul class="from-here">${rows.join("")}</ul></details>`;
}

const inWords = (idea) => idea[0].toLowerCase() + idea.slice(1); // "Knight to c6" in a sentence

// From positions that both came to: what top players do more often, and what the Player does.
function planHtml({ moves, top, you, more, less }, colour, tree) {
  const rows = (ideas) => ideas.map(([idea, theirs, own]) =>
    `<tr><th scope="row">${escapeHtml(idea)}</th><td>${percent(theirs)}</td><td>${percent(own)}</td></tr>`).join("");
  return `<li><p>${markedMoves(moves, colour)}</p>
    <table class="plans"><thead><tr><th scope="col">Later in the game, up to move 20</th><th scope="col">They</th><th scope="col">You</th></tr></thead>
      <tbody>${rows(more)}${rows(less)}</tbody></table>
    <p>From ${plural(top[0], "game")} of top players, who scored ${percent(top[1])}, and ${you[0]} of yours, where you scored ${percent(you[1])}. <a href="${treeAddress(tree, moves)}">See the position</a> or <a href="${sparringAddress(tree, moves)}">play from there</a></p></li>`;
}

function usualHtml(usual, tree, isOpen) {
  if (!usual.length) return "";
  const rows = usual.map(([idea, share, move]) => `<li>${escapeHtml(inWords(idea))}, around move ${move} <small>${percent(share)}</small></li>`);
  return `${folded(`usual ${tree}`, isOpen)}<summary>What they usually do</summary><ul class="from-here">${rows.join("")}</ul></details>`;
}

function movesHtml() {
  const watches = index.watches.filter(({ tree }) => tree);
  if (!watches.length) return "";
  const cards = watches.map(({ name, colour, tree, differences, mine, plans }) => {
    const rows = differences.map((row) => `<li><p>${markedMoves(row.moves, colour)}</p>
      <p>${escapeHtml(differenceText(row))} <a href="${treeAddress(tree, row.moves)}">See the position</a> or <a href="${sparringAddress(tree, row.moves)}">play from there</a></p></li>`);
    return `<article><h3 class="plain">${escapeHtml(name)} <small>as ${colourName(colour)}</small></h3>
      ${rows.length ? `<ul class="differences">${rows.join("")}</ul>` : mine.length ? "<p>Nothing that you play often here is rare among top players.</p>" : ""}
      ${plans.differences.length ? `<h4>Other plans than theirs</h4><ul class="differences">${plans.differences.map((plan) => planHtml(plan, colour, tree)).join("")}</ul>` : ""}
      ${usualHtml(plans.usual, tree, !mine.length)}
      ${ownGamesHtml(mine, colour, tree)}
      <div class="actions"><a class="button" href="${sparringAddress(tree)}">Play against their moves</a>
        <a class="button quiet" href="${treeAddress(tree)}">Explore their moves</a></div></article>`;
  });
  return `<h2 id="moves">Your moves and theirs</h2>
    <p>Where top players hardly ever play what you usually do, where your plans are different, and every move they tried in your openings in the last year. Another plan isn't a mistake, but theirs may be worth a try.</p>
    <div class="groups">${cards.join("")}</div>`;
}

function playersHtml() {
  const groups = index.players.filter(({ players }) => players.length);
  if (!groups.length) return "";
  const cards = groups.map(({ watch, players }) => {
    const about = index.watches.find(({ id }) => id === watch);
    const rows = players.map((player) => `<li>${folded(`${watch} ${player.name}`)}<summary><b>${escapeHtml(player.name)}</b> <small>${player.rating}${followedNames.includes(player.name) ? ", you follow them" : ""}</small>
        <span>${escapeHtml(playerText(player))}</span></summary>${followHtml(player.name)}
      <ul>${player.closest.map(({ id, url, opponent, date, result, moves }) => `<li><a href="${escapeHtml(url)}">${escapeHtml(opponent)}</a>
        <small>${RESULTS[result]}, ${day(date)}</small><br>${markedMoves(moves.split(" "), about.colour)}<br>${wishHtml(id)}</li>`).join("")}</ul></details></li>`);
    return `<article><h3 class="plain">${escapeHtml(about.name)} <small>as ${colourName(about.colour)}</small></h3><ul class="role-models">${rows.join("")}</ul></article>`;
  });
  return `<h2 id="players">Who plays your lines</h2>
    <p>The strong players who were in your openings most often in the last year. A game counts for more when it follows moves of yours that few others play. Open a name to see the games that come closest to your lines, and to follow a player. One game of each player you follow is always among the ones that wait for you, when there is a good one.</p>
    ${wishProblemHtml()}<div class="groups">${cards.join("")}</div>`;
}

// The strongest games of the last weeks, so that the Player sees what is being played now.
function recentHtml() {
  const watches = index.watches.filter(({ recent }) => recent.found);
  if (!watches.length) return "";
  const cards = watches.map(({ name, colour, recent }) =>
    `<article><h3 class="plain">${escapeHtml(name)} <small>${plural(recent.found, "game")}</small></h3>
      ${gamesFrom(recent.strongest, colour, wishHtml, "")}</article>`);
  return `<h2 id="recent">Played in the last ${Math.round(watches[0].recent.days / 7)} weeks</h2>
    <p>The strongest new games in your openings. The best ones for you come by themselves, but you can ask for the comments on any of them.</p>
    ${wishProblemHtml()}<div class="groups">${cards.join("")}</div>`;
}

function watchesHtml() {
  const entries = followed(chosen, saved, index.starting);
  const found = new Map(index.watches.map((watch) => [watch.id, watch.found]));
  const rows = entries.map((entry, i) => {
    const { name, colour, id } = nameOf(entry, saved);
    const count = found.has(id) ? `${plural(found.get(id), "game")} of the last year` : "the first games come with the next update";
    return `<li><b>${escapeHtml(name)}</b> <small>as ${colourName(colour)}, ${count}</small>
      ${button("remove", "Stop following", "quiet", `data-index="${i}" aria-label="Stop following ${escapeHtml(name)}"`)}</li>`;
  });
  const left = saved.filter(({ id, lines }) => lines.length && !entries.some((entry) => entry.opening === id));
  const now = chosen.waiting ?? index.waiting;
  const options = (WAITING.includes(now) ? WAITING : [...WAITING, now].sort((a, b) => a - b))
    .map((n) => `<option ${n === now ? "selected" : ""}>${n}</option>`);
  return `<h2 id="following">What you follow</h2>
    <p>Every night new tournament games are looked through for these openings.</p>
    <ul class="watches">${rows.join("") || "<li>Nothing yet.</li>"}</ul>
    ${left.length ? `<p>Follow one of your own: ${left.map(({ id, name }) => button("add", escapeHtml(name), "quiet", `data-opening="${escapeHtml(id)}"`)).join(" ")}</p>` : ""}
    <form class="actions" data-form="name">
      <input type="search" name="opening" list="opening-names" maxlength="100" required autocomplete="off"
        aria-label="Name of an opening" placeholder="Any opening, e.g. King's Indian Defense">
      <datalist id="opening-names">${(names ?? []).map((name) => `<option value="${escapeHtml(name)}">`).join("")}</datalist>
      <select name="colour" aria-label="Your colour"><option value="white">as White</option><option value="black">as Black</option></select>
      <button type="submit">Follow</button></form>
    ${followedNames.length ? `<p>You also follow these players:</p><ul class="watches">${followedNames.map((name) => `<li><b>${escapeHtml(name)}</b> ${button("player", "Stop following", "quiet", `data-name="${escapeHtml(name)}" aria-label="Stop following ${escapeHtml(name)}"`)}</li>`).join("")}</ul>` : ""}
    <p><label>Games waiting at a time <select name="waiting">${options.join("")}</select></label></p>
    <p class="status ${view.problem ? "bad" : ""}">${escapeHtml(view.said ?? "")}</p>`;
}

// The page is long, so links at the top lead to the parts below the first one.
const PARTS = { moves: "Your moves and theirs", players: "Who plays your lines", recent: "New games", following: "What you follow" };

function listHtml() {
  const parts = `${gamesHtml()}${movesHtml()}${playersHtml()}${recentHtml()}${watchesHtml()}`;
  const links = Object.entries(PARTS).filter(([id]) => parts.includes(`<h2 id="${id}">`));
  return `<nav class="parts" aria-label="Parts of this page">${links.map(([id, name]) => `<a href="#${id}">${name}</a>`).join("")}</nav>
  ${parts}
  <p class="count">The games come from the <a href="https://lichess.org/broadcast">broadcasts on Lichess</a>, which shares them under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.</p>`;
}

async function choose(next, said) {
  const own = view;
  const before = chosen;
  chosen = next;
  Object.assign(own, { said: "Saving…", problem: false });
  render();
  try {
    await ask("api/watches", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
    own.said = said;
  } catch {
    chosen = before;
    Object.assign(own, { said: "That couldn't be saved. Check your connection and try again.", problem: true });
  }
  if (view === own) render();
}

const entries = () => followed(chosen, saved, index.starting);
const NEXT = "The games come with the next update.";

function add(entry) {
  const { name } = nameOf(entry, saved);
  if (entries().some((other) => isSame(other, entry))) {
    Object.assign(view, { said: `You already follow ${name}.`, problem: false });
    return render();
  }
  return choose(asChosen(chosen, [...entries(), entry]), `You now follow ${name}. ${NEXT}`);
}

// ---------------------------------------------------------------------------------------
// The page

const input = new BoardInput(app, {
  state: () => view.exercise,
  position: () => view.exercise.position(),
  render,
  play: (san) => view.exercise.play(san),
});

function ending() {
  const next = index.games.find((game) => !isSeen(game) && game.id !== view.exercise.data.id);
  const tree = index.watches.find(({ id }) => id === view.exercise.data.watch)?.tree;
  return `<div class="actions">${next ? `<a class="button" href="#${next.id}">Next game</a>` : ""}${tree ? `<a class="button quiet" href="${treeAddress(tree)}">What others play here</a>` : ""}<a class="button quiet" href="#">All games</a></div>`;
}

function render() {
  const { exercise, problem, page } = view;
  if (page === "game") {
    document.body.dataset.page = "practise";
    const body = exercise
      ? `<h2 class="page-title">${escapeHtml(exercise.data.opening ?? exercise.data.name)}</h2>${view.unsaved ? '<p class="bad">That you have been through it couldn\'t be stored. Check your connection.</p>' : ""}${wishProblemHtml()}${exercise.html(input, ending)}`
      : `<p class="status">${problem || "Loading…"}</p>`;
    redraw(app, () => {
      app.innerHTML = `<p class="crumbs"><a href="#">← Top players' games</a></p>${body}`;
      exercise?.drawn(app);
    });
    return;
  }
  delete document.body.dataset.page;
  for (const part of app.querySelectorAll("details[data-keep]")) {
    view.kept ??= new Map();
    view.kept.set(part.dataset.keep, part.open);
  }
  redraw(app, () => { app.innerHTML = index ? listHtml() : `<p class="status">${problem || "Loading…"}</p>`; });
}

async function load() {
  const [games, openings, watches, asked, followedPlayers] = await Promise.all(
    [ask("top-games.json"), ask("api/openings"), ask("api/watches"), ask("api/wishes"), ask("api/players"), log.load()]);
  wishes = asked.games;
  followedNames = followedPlayers.names;
  saved = openings.openings;
  chosen = watches;
  index = games;
}

async function openPage() {
  view.exercise?.stop();
  const id = location.hash.slice(1);
  const isGame = /^[A-Za-z0-9]{8}$/.test(id);
  const tree = readTreeAddress(location.hash);
  const spar = readSparringAddress(location.hash);
  const own = { page: isGame || tree || spar ? "game" : "list" };
  view = own;
  render();
  if (own.page === "game") window.scrollTo(0, 0);
  try {
    if (!index) await load();
    if (tree) {
      const data = await ask(tree.file);
      if (view !== own) return;
      // The address follows the board, so that a position can be opened again.
      const onMove = (moves) => history.replaceState(null, "", treeAddress(tree.file, moves));
      own.exercise = new TopMoves(data, { moves: tree.moves, onMove, extra: wishHtml });
    } else if (spar) {
      const data = await ask(spar.file);
      if (view !== own) return;
      own.exercise = new Sparring(data, { ...spar, redraw: () => view === own && render(), extra: wishHtml });
    } else if (isGame) {
      const game = await ask(`model-${id}.json`);
      if (view !== own) return;
      own.exercise = new ModelGame(game, {
        redraw: () => view === own && render(),
        onDone: async () => {
          own.unsaved = !(await log.recordAll(own.exercise.results));
          if (view === own) render();
        },
      });
    }
  } catch {
    own.problem = PROBLEM;
  }
  if (view !== own) return;
  render();
  if (own.page === "list" && (id === "waiting" || id in PARTS)) {
    const part = document.getElementById(id);
    if (!part) return;
    // Tab goes on from here.
    part.tabIndex = -1;
    part.focus({ preventScroll: true });
    part.scrollIntoView();
  }
}

app.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return choosePlace(event);
  const { action } = target.dataset;
  if (action === "promote") return input.promote(target.dataset.piece);
  if (action === "remove") {
    const left = entries();
    const [gone] = left.splice(Number(target.dataset.index), 1);
    return choose(asChosen(chosen, left), `You no longer follow ${nameOf(gone, saved).name}. Its waiting games go away with the next update.`);
  }
  if (action === "wish") return wish(target.dataset.id);
  if (action === "player") return follow(target.dataset.name);
  if (action === "add") return add({ opening: target.dataset.opening });
  view.exercise.actions[action](target.dataset);
  return render();
});

// The position under a point of the chart.
function placeAt({ target, clientX }) {
  const plot = target.closest?.("[data-plot]");
  if (!plot || !view.exercise) return null;
  const { left, width } = plot.getBoundingClientRect();
  const { length } = view.exercise;
  return Math.max(0, Math.min(length, Math.round(((clientX - left) / width) * length)));
}

function choosePlace(event) {
  const at = placeAt(event);
  if (at === null) return;
  view.exercise.go(at);
  render();
}

app.addEventListener("pointermove", (event) => {
  const plot = event.target.closest?.("[data-plot]");
  if (plot && view.exercise) plot.title = chartText(view.exercise, placeAt(event));
});

async function loadNames() {
  if (names) return;
  const response = await fetch("known-lines.tsv");
  if (!response.ok) throw new Error("known-lines.tsv");
  names = [...new Set(parseKnownLines(await response.text()).map(({ name }) => name))];
  const list = document.getElementById("opening-names");
  if (list) list.innerHTML = names.map((name) => `<option value="${escapeHtml(name)}">`).join("");
}

app.addEventListener("focusin", ({ target }) => {
  // When this fails, sending the form tries again and says so.
  if (target.name === "opening") loadNames().catch(() => {});
});

app.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { opening, colour } = event.target.elements;
  const typed = opening.value.trim().toLowerCase();
  let said = "There is no opening with that name. Choose one of the names that appear while you type.";
  try {
    await loadNames();
    const name = names.find((known) => known.toLowerCase() === typed);
    if (name) return add({ name, colour: colour.value });
  } catch {
    said = "The names of the openings couldn't be loaded. Check your connection and try again.";
  }
  // The form keeps what was typed, so only the line under it is drawn again.
  const status = app.querySelector(".status");
  status.textContent = said;
  announce(said);
  status.classList.add("bad");
  return undefined;
});

app.addEventListener("change", (event) => {
  if (event.target.name !== "waiting") return;
  const waiting = Number(event.target.value);
  choose({ ...asChosen(chosen, entries()), waiting }, `From the next update, ${waiting} games wait for you at a time.`);
});

document.addEventListener("keydown", (event) => {
  if (!view.exercise || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!view.exercise.key(event.key)) return;
  event.preventDefault();
  render();
});

window.addEventListener("hashchange", openPage);
openPage();
