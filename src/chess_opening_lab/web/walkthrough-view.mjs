// The HTML of the Walkthrough: what is said about each move, the chart, the list of moves and
// the list of Games (the rules are in walkthrough.mjs).
import { boardHtml } from "./board.mjs";
import { colourName, escapeHtml, favouritePlace, markedMoves, plural } from "./html.mjs";
import { moveLabel, positionAfter } from "./openings-model.mjs";
import { moverOf, timeOf, Walkthrough } from "./walkthrough.mjs";

const RESULTS = { win: ["Won", "ok"], loss: ["Lost", "bad"], draw: ["Draw", ""] };
// The signs chess books use, and in words, so that the colour never says it alone.
const SIGNS = { strong: "!", inaccuracy: "?!", mistake: "?" };
const VERDICTS = {
  strong: "is a strong move",
  best: "is the best move",
  good: "is a good move",
  inaccuracy: "is not the best",
  mistake: "is a mistake",
};
// A good move that gives up less than this is as good as the first choice, which isn't named.
const WORTH_SAYING = 0.02;
const percent = (score) => `${Math.round(score * 100)}%`;
const day = (time, year) =>
  new Date(time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(year && { year: "numeric" }) });
const button = (action, label, kind = "") =>
  `<button type="button" class="${kind}" data-action="${action}">${label}</button>`;

// "1:05", or "0:07".
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export const gameAddress = ({ number, time }) => `#${number}/${time}`;

// Where the Player is: `at` is the number of moves played on the board. In a line of
// Stockfish's, `side` is { from, moves, at }, where `from` is the position it starts in. With
// `theirs`, the next key moment can also be a Mistake of the opponent's.
export function boardPart(walk, { at, side }) {
  const { moves, colour } = walk.game;
  const played = side ? [...moves.slice(0, side.from), ...side.moves.slice(0, side.at)] : moves.slice(0, at);
  const chess = positionAfter(played);
  const arrows = [];
  // After a bad move, the answer to it.
  if (!side && ["mistake", "inaccuracy"].includes(walk.kind(at - 1))) {
    const [answer] = walk.answer(at - 1);
    if (answer) {
      const { from, to } = chess.move(answer);
      chess.undo();
      arrows.push({ from, to, kind: moverOf(at - 1) === colour ? "bad" : "good" });
    }
  }
  return boardHtml(chess, { flipped: colour === "black", arrows });
}

export function controlsPart(walk, { at, side, theirs }) {
  const [now, last] = side ? [side.at, side.moves.length] : [at, walk.length];
  const step = (action, label, name, off) =>
    `<button type="button" class="quiet" data-action="${action}" aria-label="${name}" ${off ? "disabled" : ""}>${label}</button>`;
  return `${step("back", "◀", "One move back", now === 0)}${step("on", "▶", "One move on", now === last)}
    ${side ? button("leave", "Back to the game") : keyButton(walk, at, theirs)}`;
}

export const togglePart = (_, { theirs }) =>
  `<label class="theirs"><input type="checkbox" data-action="theirs" ${theirs ? "checked" : ""}> Stop at my opponent's mistakes too</label>`;

function keyButton(walk, at, theirs) {
  if (walk.nextKey(at, theirs) !== null) return button("key", "Next key moment");
  if (walk.done || walk.trouble) return at < walk.length ? button("key", "To the end") : button("start", "Back to the start");
  return '<button type="button" disabled>Looking for the next…</button>';
}

const REASONS = {
  draw: () => "It ends the game in a draw.",
  "allows-mate": ({ moves }, answer) => `It allows mate in ${moves}, starting with ${answer}.`,
  "misses-mate": ({ moves }, _, better) => `There was a mate in ${moves}, starting with ${better}.`,
  loses: ({ words }, answer) => `After ${answer} it loses ${words}.`,
  misses: ({ words }, _, better) => `${better} would have won ${words}.`,
};

// What is said about a bad move, of either side.
function badMove(walk, ply) {
  const { game } = walk;
  const own = moverOf(ply) === game.colour;
  const [before, after] = walk.looks(ply).map((look, i) => {
    const worth = Walkthrough.worth(look);
    return moverOf(ply + i) === game.colour ? worth : 1 - worth;
  });
  const [answer] = walk.answer(ply);
  const [better] = walk.better(ply);
  const said = (san, position) => san && markedMoves([san], game.colour, game.moves.slice(0, position));
  const reason = walk.reason(ply);
  const out = [`Your expected score ${own ? "fell" : "rose"} from ${percent(before)} to ${percent(after)}.`];
  if (own && walk.kind(ply - 1) === "mistake") out.push("Your opponent had just made a mistake, and this lets them get away with it.");
  if (reason) out.push(REASONS[reason.kind](reason, said(answer, ply + 1), said(better, ply)));
  else if (answer) out.push(`The best answer is ${said(answer, ply + 1)}.`);
  // When the move only missed something, there is no answer to find.
  const missed = reason?.kind.startsWith("misses");
  const reply = missed ? null : game.moves[ply + 1];
  const who = own ? "Your opponent" : "You";
  if (answer && reply === answer) out.push(`${who} found it.`);
  else if (reply && answer && ["mistake", "inaccuracy"].includes(walk.kind(ply + 1))) out.push(`${who} missed it and played ${said(reply, ply + 1)}.`);
  if (!missed && better) out.push(`Better was ${said(better, ply)}.`);
  return out;
}

function fineMove(walk, ply, kind) {
  const { game } = walk;
  const out = [];
  if (kind === "strong") {
    out.push(`It was the only good one: any other would have cost you at least ${Math.round(walk.lead(ply) * 100)} points of expected score.`);
    const gain = walk.gain(ply);
    if (gain?.kind === "mate") out.push(`It leads to mate in ${gain.moves}.`);
    if (gain?.kind === "wins") out.push(`It wins ${gain.words}.`);
  }
  if (kind === "good" && walk.cost(ply) >= WORTH_SAYING) {
    out.push(`It is nearly as good as Stockfish's first choice, ${markedMoves([walk.better(ply)[0]], game.colour, game.moves.slice(0, ply))}.`);
  }
  if (moverOf(ply) === game.colour && walk.kind(ply - 1) === "mistake") out.push("You made use of your opponent's mistake.");
  return out;
}

function timeText({ game }, ply) {
  const time = moverOf(ply) === game.colour && timeOf(game, ply);
  const used = time && (time.used < 1 ? "less than a second" : plural(Math.round(time.used), "second"));
  return time ? `You took ${used} and had ${clock(time.left)} left.` : "";
}

const tallied = (tally, kinds) => {
  const names = { mistake: ["mistake", "mistakes"], inaccuracy: ["inaccuracy", "inaccuracies"], strong: ["strong move", "strong moves"] };
  const parts = kinds.map((kind) => `${tally[kind] ?? "no"} ${names[kind][tally[kind] === 1 ? 0 : 1]}`);
  return `${parts.slice(0, -1).join(", ")}${parts.length > 1 ? " and " : ""}${parts.at(-1)}`;
};

// How the Game went as a whole, or how far Stockfish has come with it.
export function summaryPart(walk) {
  const { game, length } = walk;
  if (walk.trouble) return '<p class="bad" role="status">Stockfish stopped in this browser. Load the page again to go on.</p>';
  if (!walk.done) {
    const looked = walk.quick.filter(Boolean).length;
    const settled = walk.settled.filter(Boolean).length;
    const text = looked <= length ? "Stockfish is going through the game…" : "Stockfish is looking closer at the moves that matter…";
    return `<p class="count" role="status">${text}</p><progress max="${2 * length + 1}" value="${looked + settled}" aria-label="How far Stockfish has come"></progress>`;
  }
  const own = walk.tally(game.colour);
  const their = walk.tally(game.colour === "white" ? "black" : "white");
  return `<p>You made ${tallied(own, ["mistake", "inaccuracy", "strong"])}. Your opponent made ${tallied(their, ["mistake", "inaccuracy"])}.</p>`;
}

// What top players did in the same position, when it is one of a Watch.
const topText = (here) => (here ? `<p>${escapeHtml(here.text)} <a href="${escapeHtml(here.address)}">See their games</a></p>` : "");

export function commentPart(walk, { at, side, top }) {
  const { game } = walk;
  if (side) {
    return `<h3 class="plain">${side.title}</h3>
      <p>${markedMoves(side.moves, game.colour, game.moves.slice(0, side.from))}</p>
      <p class="count">This is how Stockfish would go on. It wasn't played.</p>`;
  }
  if (!at) return '<h3 class="plain">The start of the game</h3><p>Go through it with the arrows, or jump to your next key moment: a mistake, or a strong move.</p>';
  const ply = at - 1;
  const own = moverOf(ply) === game.colour;
  const kind = walk.kind(ply);
  const label = moveLabel(game.moves[ply], ply);
  const name = own ? label : `Your opponent's ${label}`;
  const over = at === walk.length ? `<p>The game ends here${game.ending ? `: ${escapeHtml(game.ending)}` : ""}.</p>` : "";
  const time = timeText(walk, ply);
  const after = `${topText(top?.[ply])}${time ? `<p class="count">${time}</p>` : ""}${over}`;
  if (!kind) {
    const waiting = walk.trouble ? "" : '<p class="count">Stockfish hasn\'t judged this move yet.</p>';
    return `<h3 class="plain">${escapeHtml(name)}</h3>${waiting}${after}`;
  }
  const bad = kind === "mistake" || kind === "inaccuracy";
  const sign = SIGNS[kind] ? `<b class="sign ${kind}" aria-hidden="true">${SIGNS[kind]}</b> ` : "";
  const sentences = bad ? badMove(walk, ply) : fineMove(walk, ply, kind);
  const buttons = bad
    ? `<div class="actions">${button("better", "Show better move")}${walk.answer(ply).length ? button("answer", "Show best answer", "quiet") : ""}</div>`
    : "";
  return `<h3 class="plain">${sign}${escapeHtml(name)} ${VERDICTS[kind]}</h3>
    ${sentences.length ? `<p>${sentences.join(" ")}</p>` : ""}${after}${buttons}`;
}

// The Player's expected score after every move, with the key moments marked.
export function chartPart(walk, { at }) {
  const { length } = walk;
  const points = [];
  for (let i = 0; i <= length; i += 1) {
    const score = walk.score(i);
    if (score !== null) points.push([i, 100 - score * 100]);
  }
  const text = points.map(([x, y]) => `${x},${y.toFixed(1)}`);
  const last = points.at(-1)?.[0] ?? 0;
  const place = (i) => `left:${((100 * i) / length).toFixed(2)}%`;
  const marks = points
    .filter(([i]) => i && walk.isKey(i - 1))
    .map(([i, y]) => {
      const own = moverOf(i - 1) === walk.game.colour;
      const kind = walk.kind(i - 1);
      return `<i class="${kind} ${own ? "own" : "their"}" style="${place(i)};top:${y.toFixed(1)}%"></i>`;
    });
  return `<div class="scores" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
    <div class="plot" data-plot><svg viewBox="0 0 ${length} 100" preserveAspectRatio="none" aria-hidden="true">
      ${text.length ? `<polygon points="0,100 ${text.join(" ")} ${last},100"/><polyline points="${text.join(" ")}"/>` : ""}
      <line x1="0" x2="${length}" y1="50" y2="50"/></svg>
      <u style="${place(at)}"></u>${marks.join("")}</div>`;
}

// What the chart says at a point: the move, and the expected score after it.
export function chartText(walk, at) {
  const score = walk.score(at);
  const move = at ? moveLabel(walk.game.moves[at - 1], at - 1) : "Start";
  return score === null ? move : `${move}: ${percent(score)}`;
}

export function movesPart(walk, { at }) {
  const { moves } = walk.game;
  const cell = (ply) => {
    if (ply >= moves.length) return "<span></span>";
    const kind = walk.kind(ply);
    const sign = SIGNS[kind] ? ` <b class="sign ${kind}">${SIGNS[kind]}</b>` : "";
    const verdict = kind ? ` title="${escapeHtml(moves[ply])} ${VERDICTS[kind]}"` : "";
    return `<button type="button" data-action="go" data-at="${ply + 1}"${verdict} ${at === ply + 1 ? 'aria-current="true"' : ""}>${escapeHtml(moves[ply])}${sign}</button>`;
  };
  const rows = [];
  for (let ply = 0; ply < moves.length; ply += 2) rows.push(`<li><span>${ply / 2 + 1}.</span>${cell(ply)}${cell(ply + 1)}</li>`);
  return `<ol>${rows.join("")}</ol>`;
}

// The page around the parts, which the page fills and keeps up to date one by one.
export function gameHtml({ game }) {
  const about = [game.opening, `as ${colourName(game.colour)}`, game.kind, day(game.time)].filter(Boolean).join(", ");
  // The Demo's made-up Games have no page on chess.com.
  const link = game.url.startsWith("https://") ? ` <a href="${escapeHtml(game.url)}">Open on chess.com</a>` : "";
  return `<p class="crumbs"><a href="#">← Your newest games</a></p>
    <div class="game-title"><h2 class="page-title">${RESULTS[game.outcome][0]} against ${escapeHtml(game.opponent)}</h2>${favouritePlace(game)}</div>
    <p class="count">${escapeHtml(about)}.${link}</p>
    <div class="workspace walk"><div><div data-part="board"></div><div class="controls" data-part="controls"></div><div data-part="toggle"></div></div>
    <div><div class="comment" data-part="comment" aria-live="polite"></div><div class="summary" data-part="summary"></div>
      <figure><figcaption>Your expected score <output data-reading></output></figcaption><div class="chart" data-part="chart"></div>
        <p class="key"><span><i class="mistake own"></i>Your mistake</span><span><i class="mistake their"></i>Your opponent's</span><span><i class="strong own"></i>Your strong move</span></p></figure>
      <div class="move-list" data-part="moves"></div></div></div>`;
}

// A Game in a list. `about` is what is said about it before the day, `page` the address of the
// Walkthrough from the page with the list, and `extra` comes last.
export function gameRow(game, about, { page = "", year = false, extra = "" } = {}) {
  const [result, look] = RESULTS[game.outcome];
  return `<li><span class="result ${look}">${result}</span><div>
      <p><a href="${escapeHtml(page + gameAddress(game))}">${escapeHtml(game.opponent)}</a></p>
      <p><small>${escapeHtml([...about, day(game.time, year)].filter(Boolean).join(", "))}</small></p></div>${extra}</li>`;
}

export function listHtml(games) {
  if (!games.length) return "<p>There are no games to walk through yet.</p>";
  const rows = games.map((game) => {
    const about = [game.opening, `as ${colourName(game.colour)}`, game.kind, plural(Math.ceil(game.moves.length / 2), "move")];
    return gameRow(game, about, { extra: favouritePlace(game) });
  });
  return `<div class="actions"><a class="button" href="${gameAddress(games[0])}">Walk through your latest game</a></div>
    <ul class="checked favourites">${rows.join("")}</ul>`;
}
