// The Line Finder: which Saved Lines fit the moves that the Player plays on the board of an
// opening on My openings, and what they are called.
import { placeAfter } from "./main-moves.mjs";
import { fullLabel, moveLabel, noteKey } from "./openings-model.mjs";

const startsWith = (moves, prefix) => prefix.every((san, i) => moves[i] === san);

export const linesWith = ({ lines }, moves) => lines.filter((line) => startsWith(line.moves, moves));

// Where the moves are in the opening: the Saved Line that has them and the ply in it, or null
// when none does. The line already on the board is kept while it fits. A line that gets to the
// same position by another move order fits too, and is then `reordered`.
export function findLine(opening, moves, lineId) {
  const fitting = linesWith(opening, moves);
  const line = fitting.find(({ id }) => id === lineId) ?? fitting[0];
  if (line) return { line, ply: moves.length, reordered: false };
  const place = placeAfter(moves);
  for (const other of opening.lines) {
    // From the end, because a position that comes back is best known by its last visit.
    for (let ply = other.moves.length; ply > 0; ply--) {
      if (placeAfter(other.moves.slice(0, ply)) === place) return { line: other, ply, reordered: true };
    }
  }
  return null;
}

// What these Saved Lines are called together: the one line's label, or the names of the
// Variations that all of them are in. Empty when they have no name in common.
export function sharedLabel(opening, lines) {
  if (lines.length === 1) return fullLabel(opening, lines[0].id);
  return Object.entries(opening.names ?? {})
    .map(([key, name]) => ({ name, moves: key.split(" ") }))
    .filter(({ name, moves }) => name && lines.every((line) => startsWith(line.moves, moves)))
    .sort((a, b) => a.moves.length - b.moves.length)
    .map(({ name }) => name)
    .join(": ");
}

// The moves that the Saved Lines go on with, the one in most lines first, each with what the
// lines behind it are called. `label` leaves out what the lines before the move share already,
// and is empty when it would only repeat the move.
export function nextMoves(opening, moves) {
  const here = linesWith(opening, moves);
  const before = here.length ? sharedLabel(opening, here) : "";
  const groups = new Map();
  for (const line of here) {
    const san = line.moves[moves.length];
    if (san) groups.set(san, [...(groups.get(san) ?? []), line]);
  }
  return [...groups]
    .map(([san, lines]) => {
      const move = moveLabel(san, moves.length);
      const full = sharedLabel(opening, lines);
      const own = before && full.startsWith(before) ? full.slice(before.length).replace(/^: /, "") : full;
      return { san, move, lines: lines.length, label: own === `Line with ${move}` ? "" : own };
    })
    .sort((a, b) => b.lines - a.lines);
}

// Each side's moves, whatever their order.
const orderless = (moves) =>
  [0, 1].map((side) => noteKey(moves.filter((_, i) => i % 2 === side).sort())).join("|");

// Finds Lichess's name for a position from the Named Lines, also after another move order.
export function nameFinder(known) {
  const byMoves = new Map();
  for (const line of known) {
    const key = orderless(line.moves);
    byMoves.set(key, [...(byMoves.get(key) ?? []), line]);
  }
  // The name of the last position in the moves that has one, or "".
  return (moves) => {
    for (let ply = moves.length; ply > 0; ply--) {
      const played = moves.slice(0, ply);
      const found = byMoves.get(orderless(played))?.find((line) => placeAfter(line.moves) === placeAfter(played));
      if (found) return found.name;
    }
    return "";
  };
}
