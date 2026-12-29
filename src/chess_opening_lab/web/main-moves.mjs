// Main Moves: where the Player's lines have two answers in the same position, the one they
// choose is the main one, and lines with the other are their Surprises. Practice can also make a
// move that no line has yet the main one (see docs/adr/0018). The choices are stored
// by the Worker's /api/main-moves as { position: move }.
import { Chess } from "./chess.mjs";
import { isPlayersTurn } from "./openings-model.mjs";

const API = "api/main-moves";
const positions = new Map(); // by line
const fens = new Map([["", new Chess().fen()]]); // after each start of a line

// The position before each move of a line: the pieces, the side to move and castling. Most lines
// share their first moves with another one, and playing a move takes time on a phone, so only
// the moves after the longest start that was played before are played.
export function positionsOf(moves) {
  const start = (length) => moves.slice(0, length).join(" ");
  const id = start(moves.length);
  if (!positions.has(id)) {
    let known = moves.length;
    while (!fens.has(start(known))) known -= 1;
    const chess = new Chess(fens.get(start(known)));
    for (let i = known; i < moves.length; i += 1) {
      chess.move(moves[i]);
      fens.set(start(i + 1), chess.fen());
    }
    positions.set(id, moves.map((_, i) => fens.get(start(i)).split(" ").slice(0, 3).join(" ")));
  }
  return positions.get(id);
}

// The same for the position after the last move.
export function placeAfter(moves) {
  positionsOf(moves);
  return fens.get(moves.join(" ")).split(" ").slice(0, 3).join(" ");
}

// Whether a line has a move of the Player's where they chose another one as their main move.
export const isSurprise = (colour, moves, mains) =>
  positionsOf(moves).some(
    (position, ply) => isPlayersTurn(colour, ply) && mains[position] && mains[position] !== moves[ply],
  );

// The openings with the lines that the Main Moves ask for: where a line has another move and no
// line of that colour goes on with the Player's own, there is one that ends with it. The nightly
// report makes a Lesson from the same line (see with_own_moves in lessons.py), which goes on.
export function withOwnMoves(openings, mains) {
  const answered = new Set(openings.flatMap(({ colour, lines }) =>
    lines.flatMap(({ moves }) => positionsOf(moves).map((position, i) => `${colour} ${position} ${moves[i]}`))));
  return openings.map((opening) => {
    const added = [];
    for (const { id, moves } of opening.lines) {
      const ply = positionsOf(moves).findIndex(
        (position, i) => isPlayersTurn(opening.colour, i) && mains[position] && mains[position] !== moves[i],
      );
      if (ply < 0) continue;
      const position = positionsOf(moves)[ply];
      const answer = `${opening.colour} ${position} ${mains[position]}`;
      if (answered.has(answer)) continue;
      answered.add(answer);
      added.push({ id: `${id}-own`, name: "", moves: [...moves.slice(0, ply), mains[position]], own: true });
    }
    return added.length ? { ...opening, lines: [...opening.lines, ...added] } : opening;
  });
}

const POINTS = { win: 1, draw: 0.5, loss: 0 };

// The positions where the lines have an answer, the ones met most first:
// { position, colour, moves, met, options: [{ san, lines, games, score }] }. `games` are the
// records of game-moves.json, and count from `since`.
export function answersMet(openings, games, since) {
  const found = new Map();
  for (const { colour, lines } of openings) {
    for (const { moves } of lines) {
      for (const [ply, position] of positionsOf(moves).entries()) {
        if (!isPlayersTurn(colour, ply)) continue;
        if (!found.has(position)) found.set(position, { position, colour, paths: new Set(), options: new Map() });
        const { paths, options } = found.get(position);
        paths.add(moves.slice(0, ply).join(" "));
        const option = options.get(moves[ply]) ?? new Set();
        options.set(moves[ply], option.add(moves.join(" ")));
      }
    }
  }
  const recent = games.filter(([time]) => time >= since);
  return [...found.values()]
    .map(({ position, colour, paths, options }) => {
      const starts = [...paths].map((path) => (path ? `${path} ` : ""));
      const here = recent.flatMap(([, side, outcome, , , moves]) => {
        const start = side === colour[0] && starts.find((s) => moves.startsWith(s));
        return typeof start === "string" ? [{ san: moves.slice(start.length).split(" ")[0], outcome }] : [];
      });
      const answers = [...options].map(([san, lines]) => {
        const played = here.filter((game) => game.san === san);
        const points = played.reduce((sum, { outcome }) => sum + POINTS[outcome], 0);
        return { san, lines: lines.size, games: played.length, score: played.length ? points / played.length : null };
      });
      answers.sort((a, b) => b.games - a.games || b.lines - a.lines);
      const moves = [...paths][0];
      return { position, colour, moves: moves ? moves.split(" ") : [], met: here.length, options: answers };
    })
    .sort((a, b) => b.met - a.met);
}

// Only the positions with two or more answers.
export const findChoices = (...args) => answersMet(...args).filter(({ options }) => options.length > 1);

const load = (address, options) =>
  fetch(address, options).then((response) => (response.ok ? response.json() : {})).catch(() => ({}));

// { chosen, usual }: what the Player chose, and the sound moves they usually play where a line has
// another one, which the nightly report finds (see usual_moves in lessons.py). Without them, such
// as without a connection, every line counts as a main one.
export async function loadMains() {
  const [{ mains = {} }, usual] = await Promise.all([
    load(API, { cache: "no-store" }), load("usual-moves.json", { cache: "no-cache" }),
  ]);
  return { chosen: mains, usual };
}

// The Main Move of every position that has one. A choice comes before a habit.
export const allMains = ({ chosen, usual }) => ({ ...usual, ...chosen });

// Stores a choice, or forgets it when `san` is null. Resolves to all the choices.
export async function chooseMain(position, san) {
  const response = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ position, san }),
  });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || "");
  return (await response.json()).mains;
}
