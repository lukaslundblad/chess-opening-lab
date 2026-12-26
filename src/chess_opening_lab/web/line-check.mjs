// Compares Games with the Player's Saved Lines and Frequent Openings: where a Game left them,
// and which replies the Player has no answer for. Only rules, without the page.
import { positionsOf } from "./main-moves.mjs";
import { isPlayersTurn } from "./openings-model.mjs";

// What the lines of one colour say: for each position, the moves in it and a line for each.
export function lineBook(openings, colour) {
  const book = new Map();
  for (const opening of openings.filter((o) => o.colour === colour)) {
    for (const line of opening.lines) {
      for (const [ply, position] of positionsOf(line.moves).entries()) {
        if (!book.has(position)) book.set(position, new Map());
        const moves = book.get(position);
        if (!moves.has(line.moves[ply])) moves.set(line.moves[ply], { opening, line });
      }
    }
  }
  return book;
}

// Where a Game's first moves left the lines, or null if they never were in one:
// "left": the Player played another move than their lines, which are in `expected`;
// "new": the opponent played a move at `ply` that the lines have no answer to;
// "end": the Game went along with a line to its end, or as far as the record of it goes.
export function checkGame(book, colour, moves) {
  const positions = positionsOf(moves);
  // Another move order can lead back into the lines.
  const comesBack = (ply) => positions.some((position, i) => i > ply && isPlayersTurn(colour, i) && book.has(position));
  let last = null; // the last line the Game was in after a move of the Player's
  for (const [ply, san] of moves.entries()) {
    const known = book.get(positions[ply]);
    if (isPlayersTurn(colour, ply)) {
      if (!known) {
        if (comesBack(ply)) continue;
        return last && { kind: "end", ply, ...last };
      }
      const same = known.get(san);
      if (!same) {
        const expected = [...known].map(([move, from]) => ({ san: move, ...from }));
        return last || ply < 2 ? { kind: "left", ply, expected } : null;
      }
      last = same;
    } else if (last && !comesBack(ply)) {
      return { kind: known && !known.has(san) ? "new" : "end", ply, ...last };
    }
  }
  return last && { kind: "end", ply: moves.length, ...last };
}

const POINTS = { win: 1, draw: 0.5, loss: 0 };

// The replies without an answer in the Player's lines, the ones met most first:
// { colour, moves (ending with the reply), games, usual: { san, games, score } | null }.
export function missingAnswers(openings, games, since, minGames = 2) {
  const found = new Map();
  const books = { w: lineBook(openings, "white"), b: lineBook(openings, "black") };
  for (const [time, side, outcome, , , text] of games) {
    if (time < since || !text) continue;
    const moves = text.split(" ");
    const colour = side === "w" ? "white" : "black";
    const check = checkGame(books[side], colour, moves);
    if (check?.kind !== "new") continue;
    const position = positionsOf(moves)[check.ply + 1];
    if (!position) continue;
    if (!found.has(position)) {
      found.set(position, { colour, moves: moves.slice(0, check.ply + 1), games: 0, answers: new Map() });
    }
    const missing = found.get(position);
    missing.games += 1;
    const answer = moves[check.ply + 1];
    missing.answers.set(answer, [...(missing.answers.get(answer) ?? []), POINTS[outcome]]);
  }
  return [...found.values()]
    .filter((missing) => missing.games >= minGames)
    .sort((a, b) => b.games - a.games)
    .map(({ answers, ...missing }) => {
      const [san, points] = [...answers].sort((a, b) => b[1].length - a[1].length)[0];
      const score = points.reduce((sum, p) => sum + p, 0) / points.length;
      return { ...missing, usual: { san, games: points.length, score } };
    });
}
