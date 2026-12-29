// The My openings page: the Player's Saved Openings and Frequent Openings, a board to look
// through and add Saved Lines on, a search for lines to save, and Practice. Saved Openings are
// stored by the Worker's /api/openings (see docs/adr/0006 and 0008). Stockfish judges the position on the board.
import { boardHtml } from "./board.mjs";
import { BoardInput } from "./board-input.mjs";
import { isFrequent, removedLines, withFrequent } from "./openings-frequent.mjs";
import { describe, Engine, finalResult } from "./engine.mjs";
import { announce, redraw } from "./focus.mjs";
import { escapeHtml, plural } from "./html.mjs";
import { findLine, linesWith, nameFinder, nextMoves, sharedLabel } from "./line-finder.mjs";
import { LinePractice } from "./line-practice.mjs";
import { loadLessons, practiceItem } from "./lessons.mjs";
import { loadReasons } from "./line-reasons.mjs";
import { allMains, chooseMain, isSurprise, loadMains, positionsOf, withOwnMoves } from "./main-moves.mjs";
import { ownItem } from "./today.mjs";
import { opponentsGames } from "./opponent.mjs";
import { answerSheet, rowsHtml, sheetHtml } from "./openings-list.mjs";
import { PracticeLog } from "./practice-log.mjs";
import {
  closestOpening,
  movesToPosition,
  OPENING_PLIES,
  readPaste,
} from "./openings-paste.mjs";
import {
  findGames,
  findKnown,
  frequentLines,
  parseKnownLines,
  readQuery,
  splitName,
} from "./openings-search.mjs";
import {
  addLine,
  branchPly,
  commonMoves,
  lineLabel,
  openingTree,
  mergeImport,
  moveLabel,
  newId,
  nodeLabel,
  noteKey,
  parsePgn,
  pathTo,
  positionAfter,
  pruneNotes,
  removeLine,
  shuffled,
  toPgn,
  typicalMoves,
} from "./openings-model.mjs";

const API = "api/openings";
const YEAR_SECONDS = 365 * 86_400;
const app = document.getElementById("openings-app");

// `savedOpenings` is what the Worker stores, and `openings` what the page shows: those and the
// Frequent Openings, without what the Player removed.
let savedOpenings = [];
let frequent = [];
let removed = [];
// The ids of the Favourite Openings, which the list shows first.
let favourites = [];
// The ids of the openings that have a Plan on the Practise tab.
let plans = new Set();
// `choices` are the Player's and `usual` their habits (see loadMains), and `mains` both.
let choices = {};
let mains = {};
let openings = [];
let view = { page: "list" };
let status = { text: "", kind: "" };
// Notes typed but not saved yet, so a failed save never loses text.
const drafts = new Map();

// Lines to practise that are not saved here, from a button on the Strengths page or on the study
// page of a Line, which has them in a file of its own.
let borrowed = null;
const isLine = (id) => /^line-[0-9a-f]+$/.test(id);
const current = () => openings.find((o) => o.id === view.id) || (borrowed?.id === view.id ? borrowed : undefined);

// ---------------------------------------------------------------------------------------
// Storage

async function request(path, init, api = API) {
  const response = await fetch(`${api}${path}`, { cache: "no-store", ...init });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.message || ""), { status: response.status });
  return body;
}

async function load() {
  // Without this file, the page still has everything the Player saved.
  const fromGames = fetch("frequent-openings.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);
  const withPlan = fetch("plans.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);
  const found = loadMains();
  const stored = await request("");
  choices = await found;
  mains = allMains(choices);
  plans = new Set((await withPlan).map((plan) => plan.id));
  frequent = await fromGames;
  removed = stored.removed ?? [];
  favourites = stored.favourites ?? [];
  show(stored.openings);
}

const isSaved = (id) => savedOpenings.some((o) => o.id === id);

function show(stored) {
  savedOpenings = stored;
  openings = withFrequent(savedOpenings, frequent, removed);
}

const REMOVED = "api/removed-openings";

// Remember what is about to be deleted from the Player's Games, so it doesn't come back.
async function remember(entries) {
  if (!entries.length) return;
  ({ removed } = await request("", { method: "POST", body: JSON.stringify(entries) }, REMOVED));
}

// Puts an opening among the Favourite Openings or takes it away, one press after the other.
const FAVOURITES = "api/favourite-openings";

function toggleFavourite(id) {
  const { name } = openings.find((o) => o.id === id);
  const run = queue.then(async () => {
    const favourite = !favourites.includes(id);
    try {
      ({ favourites } = await request("", { method: "POST", body: JSON.stringify({ id, favourite }) }, FAVOURITES));
      say(favourite ? `${name} is now at the top.` : `${name} is no longer a favourite.`, "ok");
    } catch (error) {
      await saveFailed(error);
    }
  });
  queue = run;
  return run;
}

function say(text, kind = "") {
  status = { text, kind };
  const box = app.querySelector(".status");
  if (box) {
    box.textContent = text;
    announce(text);
    box.className = `status ${kind}`;
    // On a phone a form can be far below the message about it.
    if (kind === "bad" && view.page !== "practise") box.scrollIntoView({ block: "nearest" });
  }
}

async function saveFailed(error) {
  if (error.status === 409 || error.status === 404) {
    await load().catch(() => {});
    say("This opening was changed on another device. The newest version is loaded, so try again.", "bad");
  } else {
    say(`Couldn't save. ${error.message || "Check your connection and try again."}`, "bad");
  }
}

// Saves run one at a time, each on top of the one before. What is on screen only changes once
// the save went through.
let queue = Promise.resolve();

function save(id, change) {
  const run = queue.then(async () => {
    try {
      const before = openings.find((o) => o.id === id);
      const next = change(before);
      const stored = await request(`/${id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(next),
      });
      show(isSaved(id) ? savedOpenings.map((o) => (o.id === id ? stored : o)) : [...savedOpenings, stored]);
      return openings.find((o) => o.id === id);
    } catch (error) {
      await saveFailed(error);
      return null;
    }
  });
  queue = run;
  return run;
}

// ---------------------------------------------------------------------------------------
// The board

function boardOf(moves, { playable = false, ...options }) {
  const chess = positionAfter(moves);
  return boardHtml(chess, { ...(playable && input.marks(chess)), ...options });
}

// Moves in a text, marked so that preview.mjs shows their positions.
const markedMoves = (text, before, colour) =>
  `<span data-before="${escapeHtml(before.join(" "))}" data-colour="${colour}">${escapeHtml(text)}</span>`;

// The Evaluation bar next to the board, with the Player's colour at the bottom like the board.
const engine = new Engine(() => new Worker("stockfish/stockfish-19-lite-single.js"));
let evaluation = { share: 0.5, label: "", line: "" };

function evaluationHtml() {
  const { label, line, depth, failed } = evaluation;
  if (failed) return "<small>Stockfish couldn't start in this browser.</small>";
  if (!label) return "<small>Stockfish is thinking…</small>";
  return `<b>${escapeHtml(label)}</b> <small>for you, by Stockfish${depth ? ` at depth ${depth}` : ""}</small>
    <br>${depth ? `Best: ${markedMoves(line, boardMoves(), boardColour())}` : escapeHtml(line)}`;
}

const whiteShare = (colour) => (colour === "white" ? evaluation.share : 1 - evaluation.share) * 100;

function withBar(board, colour) {
  return `<div class="with-bar"><div class="eval ${colour}" aria-hidden="true">
    <div style="height:${whiteShare(colour)}%"></div></div>${board}</div>`;
}

function showEvaluation(next, colour) {
  evaluation = next;
  const bar = app.querySelector(".eval div");
  if (!bar) return;
  bar.style.height = `${whiteShare(colour)}%`;
  app.querySelector(".eval-text").innerHTML = evaluationHtml();
}

// Ask for the position now on the board. The bar keeps its height until the answer comes.
function evaluate() {
  if (!app.querySelector(".eval")) return engine.stop();
  const colour = boardColour();
  const fen = positionAfter(boardMoves()).fen();
  const over = finalResult(fen, colour);
  if (over) {
    engine.stop();
    return showEvaluation(over, colour);
  }
  showEvaluation({ ...evaluation, label: "", line: "" }, colour);
  engine.analyse(
    fen,
    (info) => showEvaluation(describe(fen, info, colour), colour),
    () => showEvaluation({ share: 0.5, failed: true }, colour),
  );
}

const boardColour = () => (view.page === "find" ? view.colour : current().colour);

const boardMoves = () => {
  return view.recording ? view.recording.moves : view.moves.slice(0, view.ply);
};

const input = new BoardInput(app, {
  state: () => view.practice ?? view,
  position: () => view.practice?.position() ?? positionAfter(boardMoves()),
  render,
  play: (san) => {
    if (view.practice) return view.practice.play(san);
    if (!view.recording) return playMove(san);
    view.recording.moves = [...view.recording.moves, san];
    say("");
    render();
  },
});

// ---------------------------------------------------------------------------------------
// The pages

const button = (action, label, { kind = "", data = "", disabled = false } = {}) =>
  `<button type="button" class="${kind}" data-action="${action}" ${data} ${disabled ? "disabled" : ""}>${label}</button>`;

const statusHtml = () =>
  `<p class="status ${status.kind}">${escapeHtml(status.text)}</p>`;

const colourOptions = (colour) =>
  ["white", "black"]
    .map((c) => `<option value="${c}" ${c === colour ? "selected" : ""}>${c === "white" ? "White" : "Black"}</option>`)
    .join("");

function openingForm(opening) {
  return `<form class="panel" data-form="${opening ? "edit" : "new"}">
    <h2>${opening ? "Name and colour" : "New opening"}</h2>
    <label>Name <input name="name" required maxlength="100" value="${escapeHtml(opening?.name || "")}"
      placeholder="e.g. Catalan"></label>
    <label>You play <select name="colour">${colourOptions(opening?.colour)}</select></label>
    ${opening ? "" : `<label>Moves or PGN, if you have them. Otherwise you play the moves on a board next.
      <textarea name="pgn" rows="4" placeholder="1.d4 Nf6 2.c4 e6 3.g3 d5 (3...Bb4+ 4.Bd2)"></textarea></label>`}
    <div class="actions"><button type="submit">${opening ? "Save" : "Create"}</button>
    ${button("cancel-form", "Cancel", { kind: "quiet" })}</div></form>`;
}

// Where the browser doesn't let the page read the clipboard, the Player pastes it here.
const pasteForm = () => `<form class="panel" data-form="paste"><h2>Paste a line</h2>
  <label>A PGN, moves, or a link to one of your chess.com games.
  <textarea name="text" rows="5" required></textarea></label>
  <div class="actions"><button type="submit">Show it on the board</button>
  ${button("cancel-form", "Cancel", { kind: "quiet" })}</div></form>`;

// The iPhone's Shortcuts app can put this page in chess.com's share menu.
const shareHelp = () => `<details class="help"><summary>Add lines from the chess.com app's share menu</summary>
  <p>On an iPhone, make this shortcut once:</p>
  <ol><li>Open the Shortcuts app and tap +.</li>
  <li>Add the action <b>URL Encode</b>, and choose <b>Shortcut Input</b> as what it encodes.</li>
  <li>Add the action <b>Open URLs</b>. Type the address below in it, followed directly by the
    <b>URL Encoded Text</b> variable.<br><code>${escapeHtml(`${location.origin}${location.pathname}#add=`)}</code></li>
  <li>Tap the i, turn on <b>Show in Share Sheet</b>, and name it “Add to my openings”.</li>
  <li>At the top of the shortcut, let it receive <b>Text</b> and <b>URLs</b>. Under “If there's no
    input”, choose <b>Get Clipboard</b>.</li></ol>
  <p>After that, share a game or a PGN in chess.com and pick “Add to my openings”.</p></details>`;

function listHtml() {
  const some = openings.some(isFrequent);
  const fromGames = some
    ? `<p class="small-print">The openings with a number of Games come from your Games by themselves: lines you have
      played in at least 5 Games in the last year, up to the first move of yours that is clearly wrong. You can
      change or delete them like your own.</p>`
    : "";
  const restore = removed.length
    ? `<div class="actions">${button("restore", "Bring back what you deleted from your Games", { kind: "quiet" })}</div>`
    : "";
  const empty = "<p>Nothing saved yet. Add your first opening, and its lines will be here whenever you want to refresh your memory.</p>";
  const sheet = openings.length ? '<a class="button quiet" href="#sheet">Answer sheet</a>' : "";
  return `<div class="actions" style="margin-top:1.5rem">${view.form ? "" : button("new", "Add opening") + button("paste", "Paste line", { kind: "quiet" }) + button("find", "Find lines", { kind: "quiet" })}${sheet}</div>
    ${statusHtml()}${view.form === "paste" ? pasteForm() : view.form ? openingForm(null) : ""}
    ${openings.length ? rowsHtml(openings, favourites) : view.form ? "" : empty}${fromGames}${restore}${shareHelp()}`;
}

// The Line Finder: which Saved Lines fit the moves on the board, and what they are called.
function finderHtml(opening) {
  if (!opening.lines.length || view.recording) return "";
  const moves = boardMoves();
  const here = linesWith(opening, moves);
  const known = nameOf?.(moves) ?? "";
  const small = (text) => (text ? `<small>${escapeHtml(text)}</small>` : "");
  if (!here.length) {
    return `<b>${escapeHtml(`None of your lines has ${moveLabel(moves.at(-1), moves.length - 1)} here`)}</b>${small(known)}
      <div class="actions">${button("back-to-lines", "Back to your lines", { kind: "quiet" })}
      ${button("record", "Add as a line", { kind: "quiet" })}</div>`;
  }
  const label = sharedLabel(opening, here);
  const all = plural(opening.lines.length, "line");
  const count = here.length === opening.lines.length
    ? `${here.length > 1 ? `All ${all} start` : "Your line starts"} like this. Play a move to find a line.`
    : here.length > 1 ? `${here.length} of your ${all} fit` : `The only one of your ${all} that fits`;
  const next = nextMoves(opening, moves).map(({ san, move, lines, label: name }) =>
    button("play", `<b>${escapeHtml(move)}</b> ${escapeHtml(name)}${lines > 1 ? ` <small>${plural(lines, "line")}</small>` : ""}`, {
      kind: "quiet",
      data: `data-san="${escapeHtml(san)}"`,
    }),
  );
  return `<b>${escapeHtml(label || known || count)}</b>
    ${label && !known.endsWith(label) ? small(known) : ""}${label || known ? small(count) : ""}
    ${view.reordered ? small("The same position by another move order.") : ""}
    ${next.length ? `<div class="actions">${next.join("")}</div>` : small("The line ends here.")}`;
}

// The part of the tree that the position on the board is in: a Saved Line or a Variation.
function currentNode(opening) {
  const path = pathTo(opening, view.lineId);
  return path.find((node) => view.ply <= node.to) || path.at(-1);
}

function movesHtml(opening, { from, moves }, lineId) {
  const onBoard = !view.recording && lineId === view.lineId;
  return moves
    .slice(from)
    .map((san, i) => {
      const ply = from + i + 1;
      const classes = ["move"];
      if (onBoard && view.ply === ply) classes.push("here");
      if (opening.notes[noteKey(moves.slice(0, ply))]) classes.push("noted");
      const label = i === 0 || ply % 2 ? moveLabel(san, ply - 1) : san;
      return button("go", escapeHtml(label), {
        kind: classes.join(" "),
        data: `data-line="${lineId}" data-ply="${ply}"`,
      });
    })
    .join("");
}

function nodeActions(opening, { line, lines, moves, label }) {
  if (view.renaming) {
    const name = line ? line.name : opening.names?.[noteKey(moves)] || "";
    return `<form class="actions" data-form="rename"><input name="name" maxlength="100" aria-label="${line ? "Line" : "Variation"} name"
      value="${escapeHtml(name)}" placeholder="${line ? "Line name" : "e.g. Kinder Surprise"}"><button type="submit">Save</button></form>`;
  }
  if (line && view.confirming === line.id) {
    return `<div class="actions">${button("delete-line", "Yes, delete this line", { kind: "danger", data: `data-line="${line.id}"` })}
      ${button("keep", "Keep it", { kind: "quiet" })}</div>`;
  }
  const ids = lines.map((l) => l.id).join(" ");
  const practise = line ? "Practise this line" : `Practise ${plural(lines.length, "line")}`;
  return `<div class="actions">${button("practise-lines", practise, { kind: "quiet", data: `data-lines="${ids}"` })}
    ${label && !line ? "" : button("rename", line || opening.names?.[noteKey(moves)] ? "Rename" : "Name", { kind: "quiet" })}
    ${line ? button("ask-delete", "Delete", { kind: "danger", data: `data-what="${line.id}"` }) : ""}</div>`;
}

// A Saved Line, or a Variation with what continues from it. A Variation inside the opening is
// closed until the Player chooses it, so they pick the Variation first and then a line in it.
function nodeHtml(opening, node) {
  const { line, lines, from, to, moves, children } = node;
  const onPath = !view.recording && lines.some((l) => l.id === view.lineId);
  const isRoot = from === 0 && lines.length === opening.lines.length;
  const isOpen = Boolean(line) || isRoot || (onPath && view.ply > from);
  const isCurrent = onPath && (isRoot || view.ply > from) && (line || view.ply <= to);
  const lineId = onPath ? view.lineId : lines[0].id;
  const heading = button(
    "choose",
    `${escapeHtml(nodeLabel(opening, node))}${line ? (isSurprise(opening.colour, line.moves, mains) ? " <small>surprise</small>" : "") : ` <small>${plural(lines.length, "line")}</small>`}`,
    {
      kind: "node-name",
      data: `data-line="${lineId}" data-ply="${line ? Math.min(from + 1, to) : to}"${line ? "" : ` aria-expanded="${isOpen}"`}${isCurrent && !line && !isRoot ? ` data-close="${from}"` : ""}`,
    },
  );
  const body = isOpen
    ? `<div class="moves" data-before="${escapeHtml(moves.slice(0, from).join(" "))}" data-colour="${opening.colour}">${movesHtml(opening, node, lineId)}</div>
       ${isCurrent ? nodeActions(opening, node) : ""}`
    : "";
  const inside = isOpen && children.length
    ? `<div class="continues">${children.map((child) => nodeHtml(opening, child)).join("")}</div>`
    : "";
  return `<section class="saved-line ${line ? "" : "variation"} ${isCurrent ? "current" : ""}"><h3>${heading}</h3>${body}${inside}</section>`;
}

function recordingHtml() {
  const { moves, name } = view.recording;
  const text = moves.map((san, i) => (i % 2 === 0 ? moveLabel(san, i) : san)).join(" ");
  return `<form class="panel" data-form="record"><h2>New line</h2>
    <p>Play the moves for both sides on the board.</p>
    <p><b>${text ? markedMoves(text, [], current().colour) : "Starting position"}</b></p>
    <label>Name, if you want one <input name="name" maxlength="100" value="${escapeHtml(name)}"
      placeholder="e.g. Open Catalan"></label>
    <div class="actions"><button type="submit" ${moves.length ? "" : "disabled"}>Save line</button>
    ${button("cancel-recording", "Cancel", { kind: "quiet" })}</div></form>`;
}

function stepHtml() {
  const atEnd = view.ply >= view.moves.length;
  return (
    button("first", "⏮", { kind: "quiet", data: 'aria-label="First move"', disabled: !view.ply }) +
    button("back", "◀", { kind: "quiet", data: 'aria-label="Previous move"', disabled: !view.ply }) +
    button("forward", "▶", { kind: "quiet", data: 'aria-label="Next move"', disabled: atEnd }) +
    button("last", "⏭", { kind: "quiet", data: 'aria-label="Last move"', disabled: atEnd })
  );
}

function openingHtml(opening) {
  const moves = boardMoves();
  const key = noteKey(moves);
  const draftKey = `${opening.id} ${key}`;
  const note = drafts.get(draftKey) ?? opening.notes[key] ?? "";
  const lastMove = moves.length ? `after ${moveLabel(moves.at(-1), moves.length - 1)}` : "at the start";
  const controls = view.recording
    ? button("take-back", "Take back", { kind: "quiet", disabled: !moves.length })
    : stepHtml();
  // A Note belongs to a position in a Saved Line.
  const noteBox = view.recording || (opening.lines.length && !linesWith(opening, moves).length)
    ? ""
    : `<label class="note">Your note ${escapeHtml(lastMove)}
       <textarea rows="3" maxlength="1000" data-note="${escapeHtml(key)}"
       placeholder="The plan, a trap, why this move…">${escapeHtml(note)}</textarea></label>`;
  let side;
  if (view.recording) side = recordingHtml();
  else if (view.form === "edit") side = openingForm(opening);
  else if (view.form === "paste") side = pasteForm();
  else {
    side = `<div class="actions" style="margin:0 0 1rem">
      ${button("practise", "Practise", { data: `data-id="${opening.id}"`, disabled: !opening.lines.length })}
      ${button("paste", "Paste line", { kind: "quiet" })}
      ${button("record", view.ply ? "Add line from here" : "Add line", { kind: "quiet" })}
      ${button("find", "Find lines", { kind: "quiet" })}
      ${plans.has(opening.id) ? `<a href="practise.html#plans/${opening.id}">The plan after it</a>` : ""}</div>`;
  }
  const rest =
    view.confirming === "opening"
      ? `<div class="actions">${button("delete-opening", "Yes, delete the whole opening", { kind: "danger" })}
         ${button("keep", "Keep it", { kind: "quiet" })}</div>`
      : `<div class="actions">${button("edit", "Name and colour", { kind: "quiet" })}
         ${button("download", "Download PGN", { kind: "quiet", disabled: !opening.lines.length })}
         ${button("ask-delete", "Delete opening", { kind: "danger", data: 'data-what="opening"' })}</div>`;
  return `<p class="crumbs"><a href="#">← My openings</a></p>
    <h2 class="page-title">${escapeHtml(opening.name)}</h2>
    <div class="workspace"><div>
      ${withBar(boardOf(moves, { flipped: opening.colour === "black", playable: Boolean(view.recording || (opening.lines.length && !view.form)) }), opening.colour)}
      ${input.promotionHtml()}<div class="controls">${controls}</div>
      <div class="finder">${finderHtml(opening)}</div>
      <p class="eval-text">${evaluationHtml()}</p>${statusHtml()}${noteBox}
    </div><div>${side}
      ${openingTree(opening).map((node) => nodeHtml(opening, node)).join("")}
      ${view.recording ? "" : rest}</div></div>`;
}

// ---------------------------------------------------------------------------------------
// Finding lines

const MAX_RESULTS = 20;
let named = null;
let library = null;

// The Named Lines are only fetched when an opening or the search is opened.
function loadKnown() {
  named ??= fetch("known-lines.tsv")
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error())))
    .then(parseKnownLines)
    .catch((error) => {
      named = null;
      throw error;
    });
  return named;
}

let nameOf = null;

// Without the Named Lines, the Line Finder still has the Player's own names.
async function loadNames(mine) {
  try {
    nameOf ??= nameFinder(await loadKnown());
  } catch {
    return;
  }
  const box = view === mine && app.querySelector(".finder");
  if (box) box.innerHTML = finderHtml(current());
}

// The Player's Games are only fetched when the search is opened.
function loadLibrary() {
  library ??= Promise.all([
    loadKnown(),
    fetch("game-moves.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : [])),
  ])
    .then(([known, games]) => ({
      known,
      games: games.map(([time, colour, outcome, opponent, opening, moves, ...ids]) => ({
        time,
        colour: colour === "w" ? "white" : "black",
        outcome,
        opponent,
        opening,
        moves: moves.split(" ").filter(Boolean),
        ids,
      })),
    }))
    .catch((error) => {
      library = null;
      throw error;
    });
  return library;
}

const day = (time) =>
  new Date(time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function findResults({ known, games }, text) {
  const query = readQuery(text);
  const own = findGames(games, query);
  const frequent = frequentLines(own, query.moves).slice(0, text.trim() ? 8 : MAX_RESULTS);
  const named = findKnown(known, query);
  return [
    {
      title: "Lines you play most",
      items: frequent.map((line) => ({
        ...line,
        name: "",
        title: line.opening || "Unnamed",
        detail: `As ${line.colour}, ${plural(line.games, "game")}, ${Math.round(line.score * 100)}% score`,
      })),
      total: frequent.length,
    },
    {
      title: "Named lines",
      items: named.slice(0, MAX_RESULTS).map((line) => ({
        moves: line.moves,
        opening: splitName(line.name).opening,
        name: splitName(line.name).line,
        title: line.name,
        detail: line.eco,
      })),
      total: named.length,
    },
    {
      title: "Your games",
      items: (text.trim() ? own.slice(0, MAX_RESULTS) : []).map(gameItem),
      total: text.trim() ? own.length : 0,
    },
  ].filter((group) => group.items.length);
}

function itemMoves({ moves, from = 0, colour = view.colour }) {
  const rest = moves.slice(from);
  const text = rest.map((san, i) => (i === 0 || (from + i) % 2 === 0 ? moveLabel(san, from + i) : san)).join(" ");
  return `${from ? "… " : ""}${markedMoves(text, moves.slice(0, from), colour)}`;
}

function resultsHtml() {
  if (!view.results) return "<p><em>Loading lines…</em></p>";
  if (!view.results.length) return "<p>Nothing matches. Try an opening's name, or moves such as 1.e4 c6.</p>";
  return view.results
    .map(
      ({ title, items, total }, group) => `<h3>${title}</h3>${items
        .map((item, i) =>
          button(
            "pick",
            `<b>${escapeHtml(item.title)}</b><span>${escapeHtml(item.detail)}</span><span>${itemMoves(item)}</span>`,
            { kind: item === view.picked ? "current" : "", data: `data-group="${group}" data-index="${i}"` },
          ),
        )
        .join("")}${total > items.length ? `<p><em>${total - items.length} more. Type more to narrow it down.</em></p>` : ""}`,
    )
    .join("");
}

const gameItem = (game) => ({
  moves: game.moves,
  colour: game.colour,
  opening: game.opening,
  name: `Game against ${game.opponent}`,
  title: `${game.opening || "Unnamed"}, against ${game.opponent}`,
  detail: `As ${game.colour}, ${game.outcome}, ${day(game.time)}`,
});

// A Game by the id in its link: from the site's own Games, or else from chess.com.
async function linkedGame(id) {
  const { games } = await loadLibrary();
  const known = games.find((g) => g.ids.includes(id) || g.ids.includes(id.slice(0, 8)));
  if (known) return [gameItem(known)];
  const response = await fetch(`api/game?id=${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("That game isn't among your own newest games. In chess.com, choose Share, copy the PGN and paste that instead.");
  }
  return pastedItems(readPaste((await response.json()).pgn, app.dataset.player));
}

const pastedItems = ({ lines, notes, colour, opening, name, game }) =>
  lines.map((line, index) => ({
    moves: line.moves,
    ply: game && !index ? Math.min(OPENING_PLIES, line.moves.length) : undefined,
    colour,
    notes,
    opening,
    name: line.name || (index ? "" : name),
    title: line.name || (index ? lineLabel(lines, index) : name || opening || "Your line"),
    detail: `${index ? "Side variation" : game ? "The game" : "Main line"}, to move ${Math.ceil(line.moves.length / 2)}`,
    // Side variations are told apart by what comes after the moves they share.
    from: index ? branchPly(lines, index) : 0,
  }));

// Shows a copied or shared text on the board, ready to save in the opening it was pasted in,
// or else in the one it continues. Throws an Error to show when it can't be read.
async function showPaste(text, openingId, colour) {
  let read;
  try {
    read = readPaste(text, app.dataset.player);
  } catch (error) {
    // A line copied from the middle of a game may start from a position in a known line.
    if (!/\[FEN /i.test(text)) throw error;
    const { known } = await loadLibrary();
    const lines = [...openings.flatMap((o) => o.lines), ...known];
    read = readPaste(text, app.dataset.player, (fen) => movesToPosition(lines, fen));
  }
  if (!read) throw new Error("There is nothing to paste. Copy a PGN or a game link in chess.com first.");
  const items = read.link ? await linkedGame(read.link) : pastedItems(read);
  history.pushState(null, "", openingId ? `#${openingId}/find` : "#find");
  openPage({ pasted: { title: items.length > 1 ? "Pasted lines" : "Pasted line", items, total: items.length } });
  const [first] = items;
  view.target = openingId || closestOpening(openings, first.moves, first.colour ?? colour)?.id || "";
  view.colour = openings.find((o) => o.id === view.target)?.colour ?? colour ?? view.colour;
  // With side variations the Player chooses. They often want one of them, not the whole game.
  if (items.length === 1) pick(first);
  render();
  window.scrollTo(0, 0);
}

async function search() {
  const { query } = view;
  const mine = view;
  if (view.pasted && !query) {
    view.results = [view.pasted];
    const box = app.querySelector(".results");
    if (box) box.innerHTML = resultsHtml();
    return;
  }
  try {
    const lines = await loadLibrary();
    if (view !== mine || view.query !== query) return;
    view.results = findResults(lines, query);
    app.querySelector(".results").innerHTML = resultsHtml();
  } catch {
    if (view === mine) say("Couldn't load the lines. Check your connection and reload the page.", "bad");
  }
}

function saveFoundHtml() {
  const { picked, target, colour } = view;
  if (!picked) return "<p>Pick a line to see it on the board and save it.</p>";
  const options = [...openings]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((o) => `<option value="${o.id}" ${o.id === target ? "selected" : ""}>${escapeHtml(o.name)} (${o.colour})</option>`)
    .join("");
  const fresh = target
    ? ""
    : `<label>Name of the opening <input name="opening" maxlength="100" value="${escapeHtml(view.openingName)}"></label>
       <label>You play <select name="colour">${colourOptions(colour)}</select></label>`;
  const last = view.moves[view.ply - 1];
  return `<form class="panel" data-form="found">
    <label>Save in <select name="target"><option value="">New opening</option>${options}</select></label>${fresh}
    <label>Name of the line, if you want one <input name="line" maxlength="100" value="${escapeHtml(view.lineName)}"></label>
    <div class="actions"><button type="submit" ${view.ply ? "" : "disabled"}>Save${last ? ` up to ${escapeHtml(moveLabel(last, view.ply - 1))}` : ""}</button>
    ${view.pasted?.items.length > 1 ? `<button type="submit" name="all" value="yes" class="quiet">Save all ${view.pasted.items.length} lines</button>` : ""}</div>
    <p><small>Step back on the board to save fewer moves.</small></p></form>`;
}

function findHtml() {
  const from = view.from && openings.find((o) => o.id === view.from);
  return `<p class="crumbs"><a href="#${from ? from.id : ""}">← ${from ? escapeHtml(from.name) : "My openings"}</a></p>
    <h2 class="page-title">${!view.pasted ? "Find lines" : view.picked ? "Save the line" : "Choose a line to save"}</h2>
    <div class="workspace${view.picked ? "" : " searching"}"><div>
      ${withBar(boardOf(boardMoves(), { flipped: view.colour === "black" }), view.colour)}
      <div class="controls">${stepHtml()}</div><p class="eval-text">${evaluationHtml()}</p>
      ${statusHtml()}${saveFoundHtml()}
    </div><div><input type="search" class="search" name="query" value="${escapeHtml(view.query)}"
      aria-label="Search for lines" placeholder="An opening, an opponent, or moves like 1.e4 c6">
      <div class="results">${resultsHtml()}</div></div></div>`;
}

function pick(item) {
  const target = openings.find((o) => o.id === view.target);
  // A line for the other colour doesn't belong in the chosen opening, unless the Player
  // pasted it right there.
  const pastedHere = view.pasted && target && target.id === view.from;
  const colour = (!pastedHere && item.colour) || target?.colour || view.colour;
  const fits = target && target.colour === colour;
  Object.assign(view, {
    picked: item,
    moves: item.moves,
    ply: item.ply ?? item.moves.length,
    colour,
    target: fits ? target.id : "",
    openingName: item.opening || "",
    lineName: item.name,
  });
  say("");
}

function practiseHtml(opening) {
  const back = opening === borrowed
    ? isLine(opening.id)
      ? `<a href="${opening.id}.html">← Study page</a>`
      : '<a href="strengths.html">← Strengths and weaknesses</a>'
    : `<a href="#${opening.id}">← ${escapeHtml(opening.name)}</a>`;
  return `<p class="crumbs">${back}</p>
    <h2 class="page-title">Practise ${escapeHtml(opening.name)}</h2>
    ${view.practice.html(input, practisedHtml)}`;
}

function practisedHtml(results) {
  const missed = results.filter((r) => r.misses);
  return `<div class="panel"><h2>${missed.length ? "Practice done" : "All lines right"}</h2>
    <p>You knew ${results.length - missed.length} of ${plural(results.length, "line")} without a mistake.</p>
    ${missed.length ? `<p>Worth another look: ${missed.map((r) => escapeHtml(r.label)).join(", ")}.</p>` : ""}
    ${view.unsaved ? '<p class="bad">The result could not be stored, so Today will not know about it.</p>' : ""}
    <div class="actions">${missed.length ? button("again-missed", "Practise the missed lines") : ""}
    ${button("again-all", "Practise all again", { kind: missed.length ? "quiet" : "" })}</div></div>`;
}

function render() {
  const opening = current();
  // It may have been deleted on another device.
  if (!opening && view.page !== "find" && view.page !== "sheet") view = { page: "list", form: view.page === "list" ? view.form : null };
  document.body.dataset.page = view.page;
  redraw(app, () => {
    if (view.page === "practise") app.innerHTML = practiseHtml(opening);
    else if (view.page === "opening") app.innerHTML = openingHtml(opening);
    else if (view.page === "find") app.innerHTML = findHtml();
    else if (view.page === "sheet") app.innerHTML = view.sheet ? sheetHtml(view.sheet, view) : "<p>Loading…</p>";
    else app.innerHTML = listHtml();
  });
  evaluate();
}

// ---------------------------------------------------------------------------------------
// Practice

const log = new PracticeLog();
let book = new Map(); // the Lessons, by line

// Makes a move the Player's Main Move in a position of a line, and finds the line to go on with.
async function keepMove(item, ply, san) {
  const { colour } = item.opening;
  const position = positionsOf([...item.line.moves.slice(0, ply), san])[ply];
  choices.chosen = await chooseMain(position, san);
  mains = allMains(choices);
  return ownItem(withOwnMoves(openings, mains), colour, position, san, { log: log.entries, mains, book });
}

function startPractice(id, lineIds) {
  const saved = withOwnMoves(openings, mains).find((o) => o.id === id);
  const opening = saved ?? borrowed;
  // Surprises are only asked for when the Player picks them, or when there is nothing else.
  const own = opening.lines.filter((l) => !isSurprise(opening.colour, l.moves, mains));
  const lines = shuffled(lineIds ? opening.lines.filter((l) => lineIds.includes(l.id)) : own.length ? own : opening.lines);
  if (!lines.length) return;
  view.practice?.stop();
  const practising = { page: "practise", id };
  view = practising;
  view.practice = new LinePractice(lines.map((line) => practiceItem(opening, line, book, log.entries)), {
    redraw: render,
    ...(saved && { keepMove }),
    onResult: async ({ key }, misses) => {
      if (await log.record(key, !misses)) return;
      practising.unsaved = true;
      if (view === practising) render();
    },
  });
  const address = opening === borrowed ? `#try/${id}` : `#${id}/practise`;
  if (location.hash !== address) history.pushState(null, "", address);
  render();
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------------------------------
// Actions

function selectLine(line, ply) {
  Object.assign(view, {
    lineId: line?.id, moves: line?.moves || [], ply, reordered: false,
    selected: null, promotion: null, renaming: false, confirming: null,
  });
}

// The Player's own move on the board of an opening. The page goes to the Saved Line that has it,
// and otherwise shows the moves without a line.
function playMove(san) {
  const opening = current();
  const moves = [...boardMoves(), san];
  const found = findLine(opening, moves, view.lineId);
  if (found) {
    selectLine(found.line, found.ply);
    view.reordered = found.reordered;
    // While lines in several parts of the list fit, none of those parts is the one.
    const here = linesWith(opening, boardMoves());
    if (openingTree(opening).filter((node) => node.lines.some((line) => here.includes(line))).length > 1) view.lineId = null;
  } else {
    selectLine(null, moves.length);
    view.moves = moves;
  }
  say("");
  render();
  announce([...app.querySelectorAll(".finder > :is(b, small)")].map((part) => part.textContent).join(". "));
}

// Nothing is chosen yet: the board shows the moves that all the lines share.
function selectStart(opening) {
  selectLine(opening.lines[0], commonMoves(opening.lines).length);
  if (openingTree(opening).length > 1) view.lineId = null;
}

function step(ply) {
  if ((view.page !== "opening" && view.page !== "find") || view.recording) return;
  view.ply = Math.max(0, Math.min(view.moves.length, ply));
  // The name being typed belongs to the part of the tree that was on the board.
  view.renaming = false;
  Object.assign(view, { selected: null, promotion: null, reordered: false });
  if (view.page === "opening") {
    // Stepping goes into the first line that fits. The Player's own moves may be in none.
    const here = linesWith(current(), boardMoves());
    if (!here.some((line) => line.id === view.lineId)) view.lineId = here[0]?.id;
  }
  render();
}

function download(opening) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([toPgn(opening)], { type: "application/x-chess-pgn" }));
  link.download = `${opening.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "opening"}.pgn`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function deleteOpening(opening) {
  try {
    await queue;
    const lines = removedLines(frequent, opening.colour, opening.lines);
    await remember(isFrequent(opening) ? [opening.id, ...lines] : lines);
    if (isSaved(opening.id)) await request(`/${opening.id}`, { method: "DELETE" });
    show(savedOpenings.filter((o) => o.id !== opening.id));
    location.hash = "";
  } catch (error) {
    await saveFailed(error);
  }
}

const ACTIONS = {
  new: () => (view.form = "new"),
  "cancel-form": () => (view.form = null),
  edit: () => (view.form = "edit"),
  paste: async () => {
    const from = view.page === "opening" ? view.id : undefined;
    let text = "";
    try {
      // An iPhone asks the Player to confirm with its own "Paste" button.
      text = await navigator.clipboard.readText();
    } catch {
      // Not allowed or not possible here, so the Player pastes by hand.
    }
    if (!text.trim()) {
      view.form = "paste";
      return;
    }
    try {
      await showPaste(text, from);
    } catch (error) {
      view.form = "paste";
      render();
      app.querySelector("[data-form=paste] textarea").value = text;
      say(error.message, "bad");
      return "shown";
    }
  },
  record: () => {
    Object.assign(view, { selected: null, promotion: null });
    view.recording = { moves: view.moves.slice(0, view.ply), name: "" };
    window.scrollTo(0, 0);
  },
  "cancel-recording": () => Object.assign(view, { recording: null, selected: null, promotion: null }),
  "take-back": () => {
    view.recording.moves = view.recording.moves.slice(0, -1);
    Object.assign(view, { selected: null, promotion: null });
  },
  promote: ({ piece }) => input.promote(piece),
  go: ({ line, ply }) => {
    if (view.recording) return;
    selectLine(current().lines.find((l) => l.id === line), Number(ply));
    // On a phone the board is above the lines, so bring it back into view.
    requestAnimationFrame(() => app.querySelector(".board")?.scrollIntoView({ block: "nearest" }));
  },
  // A Variation shows the position it leads to, and a line its own first move. Choosing the
  // Variation on the board again closes it.
  choose: ({ line, ply, close }) => {
    if (view.recording) return;
    if (close === "0") selectStart(current());
    else ACTIONS.go({ line, ply: close ?? ply });
  },
  play: ({ san }) => {
    playMove(san);
    return "shown";
  },
  // To the last position that is still in one of the lines.
  "back-to-lines": () => {
    let { ply } = view;
    while (!linesWith(current(), view.moves.slice(0, ply)).length) ply -= 1;
    step(ply);
  },
  first: () => step(0),
  back: () => step(view.ply - 1),
  forward: () => step(view.ply + 1),
  last: () => step(view.moves.length),
  rename: () => (view.renaming = true),
  "ask-delete": ({ what }) => (view.confirming = what),
  keep: () => (view.confirming = null),
  "delete-line": async ({ line }) => {
    const { id, colour, lines } = current();
    try {
      await queue;
      await remember(removedLines(frequent, colour, lines.filter((l) => l.id === line)));
    } catch (error) {
      return saveFailed(error);
    }
    if (!isSaved(id)) show(savedOpenings);
    else if (!(await save(id, (o) => removeLine(o, line)))) return;
    const left = current();
    if (!left) location.hash = "";
    else {
      selectStart(left);
      say("Line deleted.");
    }
  },
  restore: async () => {
    try {
      ({ removed } = await request("", { method: "DELETE" }, REMOVED));
      show(savedOpenings);
      say("");
    } catch (error) {
      await saveFailed(error);
    }
  },
  find: () => (location.hash = view.page === "opening" ? `${view.id}/find` : "find"),
  pick: ({ group, index }) => {
    pick(view.results[group].items[index]);
    // On a phone the board is above the results.
    requestAnimationFrame(() => app.querySelector(".board")?.scrollIntoView({ block: "nearest" }));
  },
  "delete-opening": () => deleteOpening(current()),
  download: () => download(current()),
  favourite: ({ id }) => toggleFavourite(id),
  practise: ({ id }) => startPractice(id),
  "practise-lines": ({ lines }) => startPractice(view.id, lines.split(" ")),
  hint: () => view.practice.showHint(),
  "keep-move": () => { view.practice.keep(); },
  "next-line": () => view.practice.nextLine(),
  "again-all": () => startPractice(view.id),
  "again-missed": () => startPractice(view.id, view.practice.results.filter((r) => r.misses).map((r) => r.id)),
};

app.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const before = view.page;
  const { action } = target.dataset;
  const result = await (ACTIONS[action] ?? view.practice.actions[action])(target.dataset);
  if (view.page === before && result !== "shown") render();
});

const FORMS = {
  new: async (values) => {
    const base = { id: newId(), version: 0, name: values.name.trim(), colour: values.colour, lines: [], notes: {} };
    const opening = values.pgn.trim() ? mergeImport(base, parsePgn(values.pgn)) : base;
    const saved = await save(opening.id, () => opening);
    if (!saved) return;
    history.pushState(null, "", `#${saved.id}`);
    openPage();
    if (!saved.lines.length) view.recording = { moves: [], name: "" };
  },
  edit: async (values) => {
    const saved = await save(view.id, (o) => ({ ...o, name: values.name.trim(), colour: values.colour }));
    if (saved) view.form = null;
  },
  paste: (values) => showPaste(values.text, view.page === "opening" ? view.id : undefined),
  record: async (values) => {
    const { moves } = view.recording;
    let result;
    const saved = await save(view.id, (o) => {
      result = addLine(o, moves, values.name.trim());
      return result.opening;
    });
    if (!saved) return;
    view.recording = null;
    selectLine(saved.lines.find((l) => l.id === result.id), moves.length);
    say(result.added ? "Line saved." : "You already have that line.", "ok");
  },
  found: async (values) => {
    const moves = boardMoves();
    const lineName = values.line.trim();
    let id = values.target;
    let start = null;
    if (!id) {
      if (!values.opening.trim()) return say("Give the opening a name.", "bad");
      id = newId();
      start = { id, version: 0, name: values.opening.trim(), colour: values.colour, lines: [], notes: {} };
    }
    const { pasted, picked } = view;
    let result;
    const saved = await save(id, (o) => {
      const opening = o || start;
      if (values.all) {
        const before = opening.lines;
        const merged = mergeImport(opening, { lines: pasted.items.map((i) => ({ ...i, moves: i.moves.slice(0, i.ply) })), notes: picked.notes });
        result = { ...addLine(merged, moves), added: merged.lines !== before };
        return merged;
      }
      result = addLine(opening, moves, lineName);
      const notes = { ...pruneNotes(result.opening.lines, picked.notes || {}), ...opening.notes };
      return { ...result.opening, notes };
    });
    if (!saved) return;
    if (pasted) {
      // A pasted line is one errand, so show it where it ended up.
      history.pushState(null, "", `#${saved.id}`);
      openPage();
      selectLine(saved.lines.find((l) => l.id === result.id), values.all ? 0 : moves.length);
      say(result.added ? `Saved in ${saved.name}.` : `${saved.name} already has that line.`, "ok");
      window.scrollTo(0, 0);
      return;
    }
    const { added } = result;
    Object.assign(view, { target: saved.id, colour: saved.colour });
    say(added ? `Saved in ${saved.name}. Pick another line to go on.` : `${saved.name} already has that line.`, "ok");
  },
  rename: async (values) => {
    const name = values.name.trim();
    const { line, moves } = currentNode(current());
    const saved = await save(view.id, (o) => {
      if (line) return { ...o, lines: o.lines.map((l) => (l.id === line.id ? { ...l, name } : l)) };
      const { [noteKey(moves)]: _, ...others } = o.names || {};
      return { ...o, names: name ? { ...others, [noteKey(moves)]: name } : others };
    });
    if (saved) view.renaming = false;
  },
};

app.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector("[type=submit]");
  if (form.dataset.form === "opponent") {
    location.hash = `#sheet/${encodeURIComponent(form.elements.opponent.value.trim())}`;
    return;
  }
  submit.disabled = true;
  say("");
  try {
    // The form stays as it is when a save fails, so nothing typed is lost.
    const values = Object.fromEntries(new FormData(form));
    if (event.submitter?.name) values[event.submitter.name] = event.submitter.value;
    if ("name" in values && form.dataset.form !== "rename" && form.dataset.form !== "record" && !values.name.trim()) {
      return say("Give the opening a name.", "bad");
    }
    await FORMS[form.dataset.form](values);
    if (!status.text || status.kind !== "bad") render();
  } catch (error) {
    say(error.message, "bad");
  } finally {
    submit.disabled = false;
  }
});

app.addEventListener("input", (event) => {
  const { note } = event.target.dataset;
  if (note !== undefined) drafts.set(`${view.id} ${note}`, event.target.value);
  if (view.recording && event.target.name === "name") view.recording.name = event.target.value;
  if (view.page !== "find") return;
  if (event.target.name === "query") {
    view.query = event.target.value;
    search();
  }
  if (event.target.name === "opening") view.openingName = event.target.value;
  if (event.target.name === "line") view.lineName = event.target.value;
});

// A link or a whole PGN pasted in the search is not something to search for.
app.addEventListener("paste", (event) => {
  if (event.target.name !== "query") return;
  const text = event.clipboardData?.getData("text") || "";
  if (!/chess\.com\/|\[\w+\s+"/.test(text)) return;
  event.preventDefault();
  showPaste(text, view.from).catch((error) => say(error.message, "bad"));
});

app.addEventListener("change", async (event) => {
  if (view.page === "find" && (event.target.name === "target" || event.target.name === "colour")) {
    if (event.target.name === "target") view.target = event.target.value;
    else view.colour = event.target.value;
    view.colour = openings.find((o) => o.id === view.target)?.colour || view.colour;
    return render();
  }
  const { note } = event.target.dataset;
  if (note === undefined) return;
  const { id } = view;
  const text = event.target.value.trim();
  const saved = await save(id, (o) => {
    const { [note]: _, ...others } = o.notes;
    return { ...o, notes: text ? { ...others, [note]: text } : others };
  });
  if (!saved) return;
  if (drafts.get(`${id} ${note}`)?.trim() === text) drafts.delete(`${id} ${note}`);
  say("Note saved.", "ok");
});

document.addEventListener("keydown", (event) => {
  if (event.target.closest("input, textarea, select") || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "ArrowLeft") step(view.ply - 1);
  if (event.key === "ArrowRight") step(view.ply + 1);
});

// The address says what is open: "#" is the list, "#<id>" one Saved Opening, and "#find" or
// "#<id>/find" the search. "#sheet" is the Answer Sheet, and
// "#sheet/<name>" the one for an opponent. "#try/<id>" practises lines from the Strengths page or a study page. "#add=<text>"
// shows a text shared from another app, such as a chess.com link or PGN, and "#add-black=<text>"
// says that the Player has Black in it. "#add-black~<id>=<text>" is for that Saved Opening. Practice is not kept
// in the address, so opening its link starts it afresh.
function openPage({ pasted } = {}) {
  view.practice?.stop();
  const shared = /^#add(?:-(white|black))?(?:~([\w-]+))?=(.*)$/s.exec(location.hash);
  if (shared) return openShared(shared[3], shared[1], shared[2]);
  const [id, page] = location.hash.slice(1).split("/");
  if (id === "try") return practiseBorrowed(page);
  if (id === "sheet") return openSheet(page && decodeURIComponent(page));
  const opening = openings.find((o) => o.id === id);
  status = { text: "", kind: "" };
  if (id === "find" || (opening && page === "find")) {
    view = {
      page: "find",
      from: opening?.id,
      target: opening?.id || "",
      colour: opening?.colour || "white",
      query: "",
      results: null,
      moves: [],
      ply: 0,
      pasted,
    };
    search();
  } else if (!opening) view = { page: "list" };
  else {
    if (page === "practise" && opening.lines.length) return startPractice(id);
    view = { page: "opening", id };
    selectStart(opening);
    loadNames(view);
  }
  render();
}

async function openSheet(opponent) {
  const own = { page: "sheet", opponent };
  view = own;
  render();
  const since = Date.now() / 1000 - YEAR_SECONDS;
  const played = fetch("game-moves.json", { cache: "no-cache" })
    .then((response) => (response.ok ? response.json() : []))
    .catch(() => []);
  let games = await played;
  if (opponent) {
    const same = (name) => name.toLowerCase() === opponent.toLowerCase();
    own.met = games.filter(([, , , name]) => same(name)).map(([, , outcome]) => outcome);
    try {
      games = await opponentsGames(opponent);
      own.games = games.length;
    } catch (error) {
      own.problem = error.message;
      games = [];
    }
  }
  own.sheet = answerSheet(openings, games, opponent ? 0 : since, mains);
  if (view === own) render();
}

// Those pages' lines are worked out again every night, so an old link can be gone.
async function practiseBorrowed(id) {
  const address = location.hash;
  let problem = "Those lines have changed since you opened the page. Open that page again to practise them.";
  borrowed = null;
  try {
    const response = await fetch(isLine(id) ? `${id}.json` : "practice.json", { cache: "no-cache" });
    if (!response.ok) throw new Error();
    const found = await response.json();
    borrowed = isLine(id) ? found : found.find((o) => o.id === id) || null;
  } catch {
    problem = "Those lines couldn't be loaded. Check your connection and try again.";
  }
  if (location.hash !== address) return; // the Player has gone to another page meanwhile
  if (borrowed) return startPractice(id);
  history.replaceState(null, "", location.pathname);
  openPage();
  say(problem, "bad");
}

async function openShared(encoded, colour, id) {
  let text = encoded;
  try {
    text = decodeURIComponent(encoded);
  } catch {
    // Shared without encoding, so it is the text already.
  }
  // Going back must not add it again.
  history.replaceState(null, "", location.pathname);
  openPage();
  try {
    await showPaste(text, openings.find((o) => o.id === id)?.id, colour);
  } catch (error) {
    view.form = "paste";
    render();
    app.querySelector("[data-form=paste] textarea").value = text;
    say(error.message, "bad");
  }
}

window.addEventListener("hashchange", () => openPage());

loadReasons();
try {
  [book] = await Promise.all([loadLessons(), load(), log.load()]);
  openPage();
} catch {
  app.innerHTML = "<p class='bad'>Couldn't load your openings. Check your connection and reload the page.</p>";
}
