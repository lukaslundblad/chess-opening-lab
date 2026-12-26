// Two lists on the Practise tab that compare the Player's Games with their lines (see
// line-check.mjs): what the newest Games did, and the replies without an answer.
import { boardHtml } from "./board.mjs";
import { colourName, escapeHtml, markedMoves, movesText, plural } from "./html.mjs";
import { positionAfter } from "./openings-model.mjs";

const RESULTS = { win: ["Won", "ok"], loss: ["Lost", "bad"], draw: ["Draw", ""] };
const day = (time) => new Date(time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

// What happened, with the move it happened on.
function verdict({ check, colour, moves }) {
  if (!check) return "Not in any of your lines";
  const { kind, ply } = check;
  const move = moves[ply] && markedMoves([moves[ply]], colour, moves.slice(0, ply));
  if (kind === "left") {
    const expected = check.expected.map(({ san }) => markedMoves([san], colour, moves.slice(0, ply))).join(" or ");
    return `<span class="bad">You left your line</span> with ${move}. It says ${expected}`;
  }
  if (kind === "new") return `<b>Your opponent played something new</b>: ${move}`;
  return `<span class="ok">You followed your line to its end</span>${move ? `. Next came ${move}` : ""}`;
}

export function gamesHtml(games) {
  const count = (kind) => games.filter(({ check }) => check?.kind === kind).length;
  const rows = games.map((game) => {
    const [result, look] = RESULTS[game.outcome];
    return `<li><span class="result ${look}">${result}</span><div>
      <p><a href="#games/${game.number}">${escapeHtml(game.opponent)}</a> <small>${colourName(game.colour)}, ${day(game.time)}</small></p>
      <p>${verdict(game)}</p></div></li>`;
  });
  return `<h2 class="page-title">Did you follow your lines?</h2>
    <p>Your ${plural(games.length, "newest game")}, compared with the lines you have now. You left your line in ${count("left")},
    your opponent did in ${count("new")}, and ${count("end")} went to the end of a line.</p>
    <ul class="checked">${rows.join("")}</ul>`;
}

const URL = "https://www.chess.com/game/live/";

export function gameHtml(game) {
  const { check, colour, moves, opponent, number, name } = game;
  const ply = check?.ply ?? 0;
  const before = moves.slice(0, ply);
  const chess = positionAfter(before);
  const arrow = (san, kind) => {
    const { from, to } = chess.move(san);
    chess.undo();
    return { from, to, kind };
  };
  const arrows = [];
  if (moves[ply]) arrows.push(arrow(moves[ply], check?.kind === "left" ? "bad" : "played"));
  if (check?.kind === "left") arrows.push(...check.expected.map(({ san }) => arrow(san, "good")));
  const inLine = check?.kind === "left" ? check.expected[0] : check;
  const buttons = [];
  if (check?.kind === "left") buttons.push('<button type="button" data-action="practise-expected">Practise your line</button>');
  if (check && check.kind !== "left") {
    buttons.push(`<a class="button" href="openings.html#${inLine.opening.id}">Open ${escapeHtml(inLine.opening.name)}</a>`);
  }
  buttons.push(`<a class="button quiet" href="walkthrough.html#${encodeURIComponent(number)}/${game.time}">Walk through the game</a>`);
  // The Demo's made-up Games have no page on chess.com, and no number either.
  if (/^\d+$/.test(number)) buttons.push(`<a class="button quiet" href="${URL}${number}">Open the game</a>`);
  return `<p><a href="#games">All your newest games</a></p>
    <h2 class="page-title">${RESULTS[game.outcome][0]} against ${escapeHtml(opponent)}</h2>
    <div class="workspace"><div>${boardHtml(chess, { flipped: colour === "black", arrows })}</div>
    <div><p class="count">${escapeHtml(name)}, as ${colourName(colour)}, ${day(game.time)}</p>
      ${before.length ? `<p>${markedMoves(before, colour)}</p>` : ""}<p>${verdict(game)}.</p>
      ${check?.kind === "left" ? `<p>From ${escapeHtml(inLine.opening.name)}. Green is your line, and red is what you played.</p>` : ""}
      <div class="actions">${buttons.join("")}</div></div></div>`;
}

// `player` goes into the PGN of the Add link, so that My openings knows the colour.
export function missingHtml({ missing, total, trouble }, player) {
  if (!missing.length) return '<h2 class="page-title">Missing answers</h2><p>Your lines answer every reply you met twice or more in the last year.</p>';
  const rows = missing.map(({ colour, moves, games, usual, answer }) => {
    const chess = positionAfter(moves);
    let arrows = [];
    if (answer) {
      const { from, to } = chess.move(answer);
      chess.undo();
      arrows = [{ from, to }];
    }
    const pgn = `[${colourName(colour)} "${player}"]\n\n${movesText([...moves, answer])} *`;
    const mine = `You usually play ${usual.san} (${plural(usual.games, "Game")}, ${Math.round(usual.score * 100)}%)`;
    const advice = answer
      ? `<p>Play <b class="ok">${markedMoves([answer], colour, moves)}</b></p>
         <p class="count">${answer === usual.san ? `${mine}, and Stockfish agrees.` : `${mine}. Stockfish prefers ${answer}.`}</p>
         <div class="actions"><a class="button" href="openings.html#add=${encodeURIComponent(pgn)}">Add to My openings</a></div>`
      : `<p class="count">${mine}. ${trouble ? "" : "Stockfish is looking for an answer…"}</p>`;
    return `<article class="main-choice"><h3 class="plain">${markedMoves(moves, colour)}</h3>
      <div>${boardHtml(chess, { flipped: colour === "black", coordinates: false, arrows })}
      <div><p class="count">As ${colourName(colour)}, ${plural(games, "Game")} last year</p>${advice}</div></div></article>`;
  });
  return `<h2 class="page-title">Missing answers</h2>
    <p>Your opponents played these in the last year, and none of your lines says what to do. The ones you meet most come first.</p>
    ${trouble ? `<p class="bad">${trouble}</p>` : ""}<div class="main-choices">${rows.join("")}</div>
    ${total > missing.length ? `<p class="count">${plural(total - missing.length, "reply").replace("replys", "replies")} you meet less often will follow when these are done.</p>` : ""}`;
}
