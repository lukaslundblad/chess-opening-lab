// The Practise tab: Today's few minutes of Practice, the list of exercises, and how well the
// Player knows their openings. The address says what is open: "#" is the list, "#today" Today,
// "#clock" Beat the clock, "#plans" the Plans, or one of them with "#plans/<id>",
// "#puzzles" the Puzzles, or only the Missed Chances with "#puzzles/chances", "#speed" the Speed Round, "#listen" Listen to a line, "#main" the Main Moves, "#games" what the newest Games did with the lines, or one of them
// with "#games/<number>", "#missing" the replies without an answer, and "#quick" the Quick Decisions.
import { boardHtml } from "./board.mjs";
import { BoardInput } from "./board-input.mjs";
import { ClockExercise } from "./clock-exercise.mjs";
import { colourName, escapeHtml, plural } from "./html.mjs";
import { LinePractice } from "./line-practice.mjs";
import { lessonTitle, loadLessons, practiceItem } from "./lessons.mjs";
import { loadReasons } from "./line-reasons.mjs";
import { Listening } from "./listening.mjs";
import { lineBook, checkGame, missingAnswers } from "./line-check.mjs";
import { redraw } from "./focus.mjs";
import { gameHtml, gamesHtml, missingHtml } from "./line-pages.mjs";
import { allMains, chooseMain, findChoices, isSurprise, loadMains, positionsOf, withOwnMoves } from "./main-moves.mjs";
import { withFrequent } from "./openings-frequent.mjs";
import { fullLabel, moveLabel, positionAfter } from "./openings-model.mjs";
import { lineKeyOf, PracticeLog } from "./practice-log.mjs";
import { Opponent } from "./lost-win.mjs";
import { keyOf, PuzzleExercise } from "./puzzle-exercise.mjs";
import { quickKey, QuickRound } from "./quick-round.mjs";
import { SpeedRound } from "./speed-round.mjs";
import { ModelGame, readRecallKey, recallPuzzle } from "./model-game.mjs";
import { nextUp, ownItem, planLines, progress, scoresAround, timesMet } from "./today.mjs";
import { todaysGame } from "./watches.mjs";

const YEAR_SECONDS = 365 * 86_400;
const app = document.getElementById("practise-app");
const button = (action, label, kind = "") =>
  `<button type="button" class="${kind}" data-action="${action}">${label}</button>`;

const log = new PracticeLog();
// `exercise` is what is being played: a LinePractice or a ClockExercise. In Today, `tasks` are
// the ones after it.
let view = { page: "list", exercise: null };

// ---------------------------------------------------------------------------------------
// The data, fetched once and only when a page needs it

const files = new Map();

function file(name) {
  if (!files.has(name)) {
    const loading = fetch(name, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(name))));
    files.set(name, loading);
    loading.catch(() => files.delete(name));
  }
  return files.get(name);
}

// The Lessons, by line. They are fetched once, and are empty when that fails.
let book = new Map();
const lessons = loadLessons().then((found) => (book = found));

// The Main Moves, once they are needed. A choice made on this page replaces them.
// `chosen` are the Player's choices and `usual` their habits, and `mains` both.
let main = null;
let mains = {};

async function allOpenings() {
  const [stored, frequent, found] = await Promise.all([
    file("api/openings"), file("frequent-openings.json"), main ?? loadMains(), lessons,
  ]);
  main ??= found;
  mains = allMains(main);
  await pause();
  return withOwnMoves(withFrequent(stored.openings, frequent, stored.removed ?? []), mains);
}

// Makes a move the Player's Main Move in a position of the line they are practising, and finds
// the line to go on with. Lines with the other move leave Today.
async function keepMove(item, ply, san) {
  const own = view;
  const { colour } = item.opening;
  const position = positionsOf([...item.line.moves.slice(0, ply), san])[ply];
  main.chosen = await chooseMain(position, san);
  const next = ownItem(await allOpenings(), colour, position, san, { log: log.entries, mains, book });
  if (own.tasks) {
    const left = own.tasks.filter((task) => task.kind !== "line" ||
      (task.key !== next?.key && !isSurprise(task.opening.colour, task.line.moves, mains)));
    own.total -= own.tasks.length - left.length;
    own.tasks = left;
    if (next) own.task = { kind: "line", ...next };
  }
  return next;
}

const TODAYS_PUZZLES = 2;
const TODAYS_QUICK_MOVES = 3;
const TODAYS_RECALLS = 2;

// Lets the browser answer a tap between two pieces of work.
const pause = () => new Promise((resolve) => setTimeout(resolve));

// What Today is made of: the lines to practise, a line of a Rule, two Puzzles, three Quick
// Decisions, a Lost Win, two Recalls and a game of top players in one of the Player's openings.
async function planToday() {
  const [openings, games, sets, lostWins, puzzles, decisions, topGames] = await Promise.all([
    allOpenings(),
    file("game-moves.json"),
    file("practice.json"),
    file("lost-wins.json"),
    file("puzzles.json"),
    // Before their first update, the Quick Decisions and the Model Games are missing, and Today
    // goes on without them.
    file("quick-decisions.json").catch(() => []),
    file("top-games.json").catch(() => ({ games: [] })),
    log.load(),
  ]);
  const now = Date.now();
  await pause();
  const met = timesMet(openings, games, now / 1000 - YEAR_SECONDS);
  await pause();
  const tasks = planLines(openings, log.entries, met, now, mains, book).map((item) => ({ kind: "line", ...item }));
  await pause();
  // A Rule doesn't argue with a move that the Player has chosen, but a habit is what it is for.
  const rules = sets.filter((set) => set.kind === "rule").flatMap((opening) =>
    opening.lines.filter((line) => !isSurprise(opening.colour, line.moves, main.chosen)).map((line) => ({ kind: "rule", key: lineKeyOf(opening.colour, line.moves), opening, line })),
  );
  const [rule] = nextUp(rules.map((r) => r.key), log.entries, now);
  if (rule) tasks.push(rules.find((r) => r.key === rule));
  for (const key of nextUp(puzzles.map(keyOf), log.entries, now, TODAYS_PUZZLES)) {
    tasks.push({ kind: "puzzle", key, puzzle: puzzles.find((p) => keyOf(p) === key) });
  }
  const quick = nextUp(decisions.map(quickKey), log.entries, now, TODAYS_QUICK_MOVES);
  if (quick.length) {
    tasks.push({ kind: "quick", key: "quick", decisions: quick.map((key) => decisions.find((d) => quickKey(d) === key)) });
  }
  const [win] = nextUp(lostWins.games.map((g) => `win:${g.id}`), log.entries, now);
  if (win) tasks.push({ kind: "win", key: win, lostWins });
  const listed = new Set(topGames.games.map(({ id }) => id));
  const recalls = Object.keys(log.entries).filter((key) => listed.has(readRecallKey(key)?.id));
  const due = nextUp(recalls, log.entries, now, TODAYS_RECALLS);
  const model = todaysGame(topGames.games, log.entries, now);
  const [game, ...seen] = await Promise.all([
    model && file(`model-${model.id}.json`),
    ...due.map((key) => file(`model-${readRecallKey(key).id}.json`)),
  ]);
  due.forEach((key, i) => {
    const puzzle = recallPuzzle(seen[i], readRecallKey(key).ply);
    if (puzzle) tasks.push({ kind: "recall", key, puzzle });
  });
  if (model) tasks.push({ kind: "model", key: `model:${model.id}`, about: model, game });
  const habits = Object.keys(main.usual).filter((position) => !main.chosen[position]).length;
  return { tasks, openings, games, habits };
}

// ---------------------------------------------------------------------------------------
// The exercises

// Whether the results could be stored; the page says so when they couldn't.
const remember = (key, ok) => rememberAll([[key, ok]]);

async function rememberAll(results) {
  const own = view;
  if (await log.recordAll(results)) return;
  own.unsaved = true;
  if (view === own) render();
}

const clockExercise = (lostWins, options) =>
  new ClockExercise(lostWins, {
    app,
    redraw: render,
    wonBefore: (id) => (log.get(`win:${id}`)?.right ?? 0) > 0,
    onResult: (id, won) => {
      if (view.tasks) view.results.push(won);
      remember(`win:${id}`, won);
    },
    ...options,
  });

const puzzleExercise = (puzzles, options) =>
  new PuzzleExercise(puzzles, {
    redraw: render,
    onResult: (puzzle, ok) => {
      if (view.tasks) view.results.push(ok);
      remember(keyOf(puzzle), ok);
    },
    ...options,
  });

const quickRound = (decisions, options) =>
  new QuickRound(decisions, {
    redraw: render,
    onResult: (decision, ok) => {
      if (view.tasks) view.results.push(ok);
      remember(quickKey(decision), ok);
    },
    ...options,
  });

function startTask() {
  const [task, ...rest] = view.tasks;
  view.exercise?.stop();
  Object.assign(view, { task, tasks: rest });
  if (task.kind === "win") {
    const index = task.lostWins.games.findIndex((g) => `win:${g.id}` === task.key);
    view.exercise = clockExercise(task.lostWins, { index, single: true });
  } else if (task.kind === "model") {
    view.exercise = new ModelGame(task.game, { redraw: render, onDone: () => rememberAll(view.exercise.results) });
  } else if (task.kind === "quick") view.exercise = quickRound(task.decisions, { single: true });
  else if (task.kind === "puzzle" || task.kind === "recall") view.exercise = puzzleExercise([task.puzzle], { single: true });
  else {
    view.exercise = new LinePractice([task], {
      redraw: render,
      onResult: ({ key }, misses) => {
        view.results.push(!misses);
        remember(key, !misses);
      },
      ...(task.kind === "line" && { keepMove }),
    });
  }
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------------------------------
// The pages

const EXERCISES = [
  ["#clock", "Beat the clock", "Win your own games that you were winning, but lost on time."],
  ["#quick", "Quick moves", "A good move in five seconds, where you thought long in your games."],
  ["#puzzles", "Your own mistakes", "Positions from your newest games where you can find something better."],
  ["top-games.html", "Top players' games", "Games in the openings you play, with comments, and the players who play them most."],
  ["top-games.html#moves", "Spar with top players", "Play your opening against the moves that they really met."],
  ["walkthrough.html", "Walk through a game", "Every move of one of your newest games, the good and the bad ones."],
  ["#speed", "Speed round", "Play one line as fast as you can, and see which moves cost you time."],
  ["#listen", "Listen to a line", "Your phone reads the moves aloud, and you say yours first."],
  ["#plans", "Plans after the opening", "Four moves to aim for when your line is over, so you play faster."],
  ["#main", "One main move", "Where your lines have two answers, choose the one to practise."],
  ["#games", "Did you follow your lines?", "Your newest games, and where each one left your lines."],
  ["#missing", "Missing answers", "Replies you meet often that none of your lines answers."],
  ["openings.html", "Your opening lines", "Choose an opening in My openings and play its lines from memory."],
  ["endgames.html", "Endgame drills", "Your costliest endgames, to download and play against a computer."],
];
const TASK_NAMES = {
  line: (task) => [
    lessonTitle(task),
    `as ${colourName(task.opening.colour)}, ${task.learn ? `new: ${plural(task.lesson.steps.length, "move")} to learn` : log.get(task.key) ? "to repeat" : "new"}`,
  ],
  rule: (task) => ["A rule", task.opening.name],
  puzzle: ({ puzzle }) => [puzzle.chance ? "A chance you missed" : "A mistake of your own", `against ${puzzle.opponent}`],
  quick: ({ decisions }) => ["Quick moves", `${plural(decisions.length, "position")} where you thought long, five seconds each`],
  win: () => ["Win a won position", "against the clock"],
  recall: ({ puzzle: { recall } }) => ["A move from a game you saw", `${recall.white} against ${recall.black}`],
  model: ({ about }) => ["A game of top players", `in your ${about.opening}: ${about.white} against ${about.black}`],
};
// Learning the moves and then playing them from memory takes twice as long.
const LEARNING_SECONDS = 30;
const TASK_SECONDS = { line: 30, rule: 20, puzzle: 30, quick: 40, win: 60, recall: 30, model: 300 };

function todayHtml() {
  const { plan, problem } = view;
  if (problem) return `<div class="today"><h2>Today</h2><p>${problem}</p></div>`;
  if (!plan) return '<div class="today"><h2>Today</h2><p>Looking for what to practise…</p></div>';
  const { tasks } = plan;
  const minutes = Math.max(1, Math.round(tasks.reduce((sum, { kind, learn }) => sum + TASK_SECONDS[kind] + (learn ? LEARNING_SECONDS : 0), 0) / 60));
  const steps = tasks.map((task) => TASK_NAMES[task.kind](task).map(escapeHtml));
  return `<div class="today"><h2>Today: ${plural(minutes, "minute")}</h2>
    <p>What you are about to forget, new answers where your usual move costs you most, and positions from your own games.</p>
    <ol>${steps.map(([name, about]) => `<li><b>${name}</b> <span>${about}</span></li>`).join("")}</ol>
    <div class="actions"><a class="button" href="#today">Start</a></div>
    ${plan.habits ? `<p>In ${plural(plan.habits, "position")} your lines have more than one answer, and Today goes with the good one you usually play. <a href="#main">See them</a></p>` : ""}</div>`;
}

// Whether Practice helped: the score in the lines before and after the first time.
function helpHtml(opening) {
  const scores = scoresAround(opening, log.entries, view.plan.games, book);
  if (!scores) return "";
  const [before, after] = [scores.before, scores.after].map(({ score, games }) => `${Math.round(score * 100)}% in ${plural(games, "Game")}`);
  return `<small class="help">Before you practised: ${before}. Since then: ${after}.</small>`;
}

function progressHtml() {
  if (!view.plan) return "";
  const rows = { started: [], untouched: [] };
  for (const opening of view.plan.openings.filter((o) => o.lines.length)) {
    const counts = progress(opening, log.entries, book);
    const bar = Object.entries(counts).map(([kind, n]) => (n ? `<i class="${kind}" style="flex:${n}"></i>` : ""));
    const row = `<li><a href="openings.html#${opening.id}">${escapeHtml(opening.name)}</a>
      <small>as ${opening.colour === "white" ? "White" : "Black"}</small>
      <span class="knowledge" aria-hidden="true">${bar.join("")}</span>
      <small>${counts.known} known, ${counts.learning} learning, ${counts.new} new</small>${helpHtml(opening)}</li>`;
    rows[counts.known + counts.learning === 0 ? "untouched" : "started"].push(row);
  }
  const { started, untouched } = rows;
  return `<h2>How well you know your lines</h2>
    <p>You practise the part of each line that you don't play by yourself yet. A line moves up when you play it without a mistake on different days, and down when you miss a move.</p>
    ${started.length ? `<ul class="progress">${started.join("")}</ul>` : ""}
    ${untouched.length ? `<details><summary>${plural(untouched.length, "opening")} you haven't practised yet</summary>
      <ul class="progress">${untouched.join("")}</ul></details>` : ""}`;
}

const listHtml = () =>
  `${todayHtml()}<div class="exercises">${EXERCISES.map(
    ([href, title, text]) => `<a href="${href}"><b>${title}</b><span>${text}</span></a>`,
  ).join("")}</div>${progressHtml()}`;

function sessionHtml() {
  const { exercise, task, tasks, results, total } = view;
  if (view.over) {
    const right = results.filter(Boolean).length;
    return `<h2 class="page-title">Done for today</h2>
      <p>${right} of ${results.length} without a mistake. What you missed comes back tomorrow.</p>
      <div class="actions"><a class="button" href="#">Back to Practise</a>${button("more", "Practise more", "quiet")}</div>`;
  }
  const next = button("next-task", tasks.length ? "Next" : "Finish");
  const [name, about] = TASK_NAMES[task.kind](task).map(escapeHtml);
  const title = task.kind === "win" ? "" : `<h2 class="page-title">${task.kind === "rule" ? about : name}</h2>`;
  const body = exercise.html(input, () => `<div class="actions">${next}</div>`);
  // These can be left before they are over.
  const after = ["win", "model", "quick"].includes(task.kind) && !(task.kind === "model" && exercise.done) && !(task.kind === "quick" && exercise.finished)
    ? `<div class="actions">${exercise.finished ? next : button("next-task", "Skip", "quiet")}</div>`
    : "";
  return `<p class="count">Task ${total - tasks.length} of ${total}</p>${title}${body}${after}`;
}

// The Speed Round and Listen to a line are about one line, which the Player can choose.
const LINE_PAGES = {
  speed: {
    title: "Speed round",
    open: (item) => new SpeedRound(item, {
      redraw: render,
      onResult: ({ key }, misses) => remember(key, !misses),
    }),
  },
  listen: { title: "Listen to a line", open: (item) => new Listening(item, { redraw: render }) },
};

function chooseLine(index) {
  view.exercise?.stop();
  view.index = index % view.items.length;
  view.exercise = LINE_PAGES[view.page].open(view.items[view.index]);
}

function lineHtml() {
  const { items, index, page, exercise } = view;
  const title = `<h2 class="page-title">${LINE_PAGES[page].title}</h2>`;
  if (!items.length) return `${title}<p>Save a line in My openings first.</p>`;
  const groups = new Map();
  for (const [i, { opening, label }] of items.entries()) {
    const option = `<option value="${i}" ${i === index ? "selected" : ""}>${escapeHtml(label)}</option>`;
    groups.set(opening, (groups.get(opening) ?? "") + option);
  }
  const options = [...groups].map(([{ name, colour }, lines]) =>
    `<optgroup label="${escapeHtml(name)}, as ${colourName(colour)}">${lines}</optgroup>`);
  return `${title}<p><label>Line <select name="line">${options.join("")}</select></label></p>${exercise.html(input)}`;
}

function puzzlesHtml() {
  const { exercise, chances, count } = view;
  const tab = (href, label, on) => `<a class="button ${on ? "" : "quiet"}" ${on ? 'aria-current="page"' : ""} href="${href}">${label}</a>`;
  const top = `<h2 class="page-title">Your own mistakes</h2>
    <div class="actions">${tab("#puzzles", "All", !chances)}${tab("#puzzles/chances", "Chances you missed", chances)}</div>`;
  return exercise ? `${top}${exercise.html(input)}` : `${top}<p>${count ? "Loading…" : "There is nothing here yet. The nightly report looks for them in your newest games."}</p>`;
}

function plansHtml() {
  const { plans, plan } = view;
  if (!plan) return "<p>There are no plans yet. They come with the next nightly report.</p>";
  const chess = positionAfter(plan.moves);
  const colour = plan.colour === "white" ? "White" : "Black";
  const moves = plan.moves.map((san, i) => (i % 2 ? san : moveLabel(san, i))).join(" ");
  const steps = plan.steps.map(({ idea, why }) => `<li><b>${escapeHtml(idea)}</b>${why ? ` <span>${escapeHtml(why)}</span>` : ""}</li>`);
  const options = plans.map((p) =>
    `<option value="${p.id}" ${p === plan ? "selected" : ""}>${escapeHtml(p.name)}, as ${p.colour === "white" ? "White" : "Black"}</option>`);
  return `<h2 class="page-title">A plan for after the opening</h2>
    <p><label>Opening <select name="plan">${options.join("")}</select></label></p>
    <div class="workspace"><div>${boardHtml(chess, {
      flipped: plan.colour === "black",
      arrows: plan.steps.map((step) => ({ from: step.origin, to: step.target })),
    })}</div>
    <div><p class="count">You are ${colour}. You reached this ${plural(plan.games, "time")} in the last year.</p>
      <p><span data-before="" data-colour="${plan.colour}">${escapeHtml(moves)}</span></p>
      <ol class="plan">${steps.join("")}</ol>
      <p>These moves come back in Stockfish's best play against the usual answers. Check first that your opponent doesn't threaten something.</p>
      <div class="actions"><a class="button" href="https://lichess.org/?fen=${encodeURIComponent(chess.fen())}#ai">Play it from here</a>
      <a class="button quiet" href="openings.html#${plan.id}">Open in My openings</a></div></div></div>`;
}

const CHECKED_GAMES = 30;
const MAX_MISSING = 12;
// A deeper search than a game against the clock needs. The best answer is only suggested over
// the Player's usual one when it is this much better (centipawns).
const adviser = new Opponent(() => new Worker("stockfish/stockfish-19-lite-single.js"), 1000);
const SAME_CENTIPAWNS = 30;

const ask = (fen) =>
  new Promise((resolve, reject) => {
    adviser.ask(fen, (uci, info) => resolve({ uci, value: info.cp ?? Math.sign(info.mate ?? 0) * 10_000 }), reject);
  });

// Finds an answer to each missing reply, one after the other while the page is open.
async function advise(own) {
  for (const missing of own.missing) {
    if (view !== own) return;
    const chess = positionAfter(missing.moves);
    try {
      const best = await ask(chess.fen());
      const move = chess.move({ from: best.uci.slice(0, 2), to: best.uci.slice(2, 4), promotion: best.uci[4] });
      chess.undo();
      const { usual } = missing;
      missing.answer = move.san;
      if (usual.san !== move.san) {
        chess.move(usual.san);
        if (best.value + (await ask(chess.fen())).value < SAME_CENTIPAWNS) missing.answer = usual.san;
      }
    } catch {
      own.trouble = "Stockfish couldn't start in this browser, so there are no suggestions.";
      if (view === own) render();
      return;
    }
    if (view === own) render();
  }
}

const MAX_CHOICES = 20;

function mainHtml() {
  const { choices } = view;
  if (!choices.length) return '<h2 class="page-title">One main move</h2><p>Your lines have one answer in every position.</p>';
  const cards = choices.slice(0, MAX_CHOICES).map((choice, i) => {
    const { colour, moves, options, position } = choice;
    const chosen = main.chosen[position];
    const usual = main.usual[position];
    const chess = positionAfter(moves);
    const arrows = options.map(({ san }) => {
      const { from, to } = chess.move(san);
      chess.undo();
      return { from, to };
    });
    const buttons = options.map(({ san, lines, games, score }) => {
      const played = games ? `${plural(games, "Game")}, ${Math.round(score * 100)}%` : "not played";
      const isMain = (chosen ?? usual) === san;
      const state = isMain ? (chosen ? "Main" : "Main, your habit") : chosen ?? usual ? "Surprise" : "";
      return `<button type="button" class="quiet option" data-action="main" data-choice="${i}" data-san="${san}"
        aria-pressed="${isMain}"><b>${moveLabel(san, moves.length)}</b> <span>${state}</span>
        <small>${played} last year, in ${plural(lines, "line")}</small></button>`;
    });
    const text = moves.map((san, ply) => (ply % 2 ? san : moveLabel(san, ply))).join(" ") || "Your first move";
    return `<article class="main-choice"><h3 class="plain">
        <span data-before="" data-colour="${colour}">${escapeHtml(text)}</span></h3>
      <div>${boardHtml(chess, { flipped: colour === "black", coordinates: false, arrows })}<div>${buttons.join("")}</div></div></article>`;
  });
  const left = choices.length - MAX_CHOICES;
  return `<h2 class="page-title">One main move</h2>
    <p>In these positions your lines have more than one answer. Choose your main one: Today then only asks for that. The other becomes your surprise, and you can still practise it from its opening. Tap your choice again to undo it. Where you haven't chosen, a sound move that you usually play is the main one.</p>
    ${view.trouble ? `<p class="status bad">${view.trouble}</p>` : ""}
    <div class="main-choices">${cards.join("")}</div>
    ${left > 0 ? `<p class="count">${plural(left, "position")} you meet less often will follow when these are done.</p>` : ""}`;
}

async function setMain({ choice, san }) {
  const own = view;
  const { position } = own.choices[choice];
  own.trouble = "";
  try {
    main.chosen = await chooseMain(position, main.chosen[position] === san ? null : san);
    mains = allMains(main);
  } catch {
    own.trouble = "Your choice couldn't be stored. Check your connection and try again.";
  }
  if (view === own) render();
}

function pageHtml() {
  const { page, problem, exercise } = view;
  if (page === "list") return listHtml();
  const unsaved = view.unsaved ? '<p class="bad">The last result couldn\'t be stored. Check your connection.</p>' : "";
  let body;
  if (problem) body = `<p>${problem}</p>`;
  else if (page === "plans" && view.plans) body = plansHtml();
  else if (page === "puzzles" && view.count !== undefined) body = puzzlesHtml();
  else if (LINE_PAGES[page] && view.items) body = lineHtml();
  else if (page === "main" && view.choices) body = mainHtml();
  else if (page === "games" && view.game && !exercise) body = gameHtml(view.game);
  else if (page === "games" && view.games && !exercise) body = gamesHtml(view.games);
  else if (page === "missing" && view.missing) body = missingHtml(view, app.dataset.player);
  else if (!exercise && !view.over) body = "<p>Loading…</p>";
  else if (page === "today") body = sessionHtml();
  else if (page === "quick") body = `<h2 class="page-title">Quick moves</h2>${exercise.html(input)}`;
  else body = exercise.html(input, () => '<div class="actions"><a class="button" href="#games">Back to your games</a></div>');
  return `<p class="crumbs"><a href="#">← Practise</a></p>${unsaved}${body}`;
}

const input = new BoardInput(app, {
  state: () => view.exercise,
  position: () => view.exercise.position(),
  render,
  play: (san) => view.exercise.play(san),
});

function render() {
  if (view.page === "list") delete document.body.dataset.page;
  else document.body.dataset.page = "practise";
  redraw(app, () => {
    app.innerHTML = pageHtml();
    view.exercise?.drawn?.(app);
  });
}

const ACTIONS = {
  hint: () => view.exercise.showHint(),
  "next-task": () => {
    if (view.tasks.length) return startTask();
    view.exercise.stop();
    Object.assign(view, { exercise: null, over: true });
  },
  more: () => openPage(),
  "practise-expected": () => {
    // From the opponent's move before the one that went wrong.
    const { expected, ply } = view.game.check;
    const from = Math.max(0, ply - 1);
    view.exercise = new LinePractice(expected.map(({ opening, line }) => practiceItem(opening, line, book, log.entries, from)), {
      redraw: render,
      onResult: ({ key }, misses) => remember(key, !misses),
      keepMove,
    });
  },
  "keep-move": () => { view.exercise.keep(); },
  "next-line": () => view.exercise.nextLine(),
  "next-choice": () => chooseLine(view.index + 1),
};

app.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const { action, piece } = target.dataset;
  // Choosing a piece plays the move, which draws the page by itself.
  if (action === "promote") return input.promote(piece);
  if (action === "main") return setMain(target.dataset);
  (ACTIONS[action] ?? view.exercise.actions[action])(target.dataset);
  render();
});

app.addEventListener("change", (event) => {
  if (event.target.name === "plan") location.hash = `#plans/${event.target.value}`;
  if (event.target.name === "line") {
    chooseLine(Number(event.target.value));
    render();
  }
});

const PROBLEM = "This couldn't be loaded. Check your connection and try again.";

async function openPage() {
  view.exercise?.stop();
  const [name, id] = location.hash.slice(1).split("/");
  const page = ["clock", "today", "puzzles", "speed", "listen", "plans", "main", "games", "missing", "quick"].includes(name) ? name : "list";
  const own = { page, exercise: null };
  view = own;
  render();
  try {
    if (page === "clock") {
      const [lostWins] = await Promise.all([file("lost-wins.json"), log.load()]);
      const won = (g) => (log.get(`win:${g.id}`)?.right ?? 0) > 0;
      const index = Math.max(0, lostWins.games.findIndex((g) => !won(g)));
      if (view === own) own.exercise = clockExercise(lostWins, { index });
    } else if (LINE_PAGES[page]) {
      const [openings, games] = await Promise.all([allOpenings(), file("game-moves.json"), log.load()]);
      const met = timesMet(openings, games, Date.now() / 1000 - YEAR_SECONDS);
      // The lines met most come first, and all lines of an opening stay together.
      const often = ({ colour, lines }) => Math.max(...lines.map(({ moves }) => met.get(lineKeyOf(colour, moves))));
      own.items = openings
        .filter(({ lines }) => lines.length)
        .sort((a, b) => often(b) - often(a))
        .flatMap((opening) => opening.lines.map((line) =>
          ({ ...practiceItem(opening, line, book, log.entries), label: fullLabel(opening, line.id) })));
      // What the Player has learned comes first: the rest would only be a guess.
      own.items.sort((a, b) => Boolean(log.get(b.key)) - Boolean(log.get(a.key)));
      if (view === own && own.items.length) chooseLine(0);
    } else if (page === "puzzles") {
      const [puzzles] = await Promise.all([file("puzzles.json"), log.load()]);
      own.chances = id === "chances";
      const chosen = puzzles.filter((p) => p.chance || !own.chances);
      const first = new Set(nextUp(chosen.map(keyOf), log.entries, Date.now(), chosen.length));
      chosen.sort((a, b) => first.has(keyOf(b)) - first.has(keyOf(a)));
      own.count = chosen.length;
      if (view === own && own.count) own.exercise = puzzleExercise(chosen);
    } else if (page === "quick") {
      const [decisions] = await Promise.all([file("quick-decisions.json"), log.load()]);
      const first = new Set(nextUp(decisions.map(quickKey), log.entries, Date.now(), decisions.length));
      const order = [...decisions].sort((a, b) => first.has(quickKey(b)) - first.has(quickKey(a)));
      if (view !== own) return;
      if (order.length) own.exercise = quickRound(order);
      else own.problem = "There is nothing here yet. The nightly report looks for long thinks in your newest games.";
    } else if (page === "games" || page === "missing") {
      const [openings, games] = await Promise.all([allOpenings(), file("game-moves.json"), log.load()]);
      if (page === "missing") {
        const all = missingAnswers(openings, games, Date.now() / 1000 - YEAR_SECONDS);
        Object.assign(own, { missing: all.slice(0, MAX_MISSING), total: all.length });
        if (view === own) advise(own);
      } else {
        const books = { white: lineBook(openings, "white"), black: lineBook(openings, "black") };
        own.games = [...games].sort((a, b) => b[0] - a[0]).slice(0, CHECKED_GAMES).map((game) => {
          const [time, side, outcome, opponent, name, text, number] = game;
          const colour = side === "w" ? "white" : "black";
          const moves = text ? text.split(" ") : [];
          return { time, colour, outcome, opponent, name, moves, number, check: checkGame(books[colour], colour, moves) };
        });
        own.game = own.games.find((game) => game.number === id);
      }
    } else if (page === "main") {
      const [openings, games] = await Promise.all([allOpenings(), file("game-moves.json")]);
      const choices = findChoices(openings, games, Date.now() / 1000 - YEAR_SECONDS);
      // What still has to be chosen comes first.
      const order = ({ position }) => (main.chosen[position] ? 2 : main.usual[position] ? 1 : 0);
      choices.sort((a, b) => order(a) - order(b) || b.met - a.met);
      own.choices = choices;
    } else if (page === "plans") {
      own.plans = await file("plans.json");
      own.plan = own.plans.find((p) => p.id === id) ?? own.plans[0];
    } else {
      own.plan = await planToday();
      await pause();
      if (view === own && page === "today") {
        Object.assign(own, { tasks: own.plan.tasks, total: own.plan.tasks.length, results: [] });
        if (own.total) startTask();
        else own.problem = "There is nothing to practise yet. Save a line in My openings first.";
      }
    }
  } catch {
    own.problem = PROBLEM;
  }
  if (view === own) render();
}

window.addEventListener("hashchange", openPage);
loadReasons();
openPage();
