// Adding the Frequent Openings in frequent-openings.json to the Saved Openings (see
// docs/adr/0008). They are only stored once the Player changes one, and then as a Saved
// Opening under the same id. `removed` holds what the Player deleted: ids of whole openings,
// and lines as "colour:moves".
import { addLine, noteKey } from "./openings-model.mjs";

export const isFrequent = (opening) => opening.id.startsWith("games-");

const startsWith = (moves, prefix) => prefix.every((san, i) => moves[i] === san);
const lineKey = (colour, moves) => `${colour}:${noteKey(moves)}`;

// The Saved Openings, with the frequent lines that none of them has yet. The Player's own
// openings are left exactly as they are.
export function withFrequent(saved, frequent, removed) {
  const gone = removed
    .filter((entry) => entry.includes(":"))
    .map((entry) => entry.split(":"))
    .map(([colour, moves]) => ({ colour, moves: moves.split(" ") }));
  const isMissing = (colour, { moves }) =>
    !saved.some((o) => o.colour === colour && o.lines.some((line) => startsWith(line.moves, moves))) &&
    // A line gets longer or shorter as Games are played, and stays deleted all the same.
    !gone.some((g) => g.colour === colour && (startsWith(g.moves, moves) || startsWith(moves, g.moves)));

  const result = [...saved];
  for (const opening of frequent) {
    if (removed.includes(opening.id)) continue;
    const lines = opening.lines.filter((line) => isMissing(opening.colour, line));
    const at = result.findIndex((o) => o.id === opening.id);
    if (at >= 0) {
      if (result[at].colour === opening.colour) result[at] = addTo(result[at], opening, lines);
    } else if (lines.length) result.push({ ...opening, version: 0, lines });
  }
  return result;
}

function addTo(stored, { games, names }, lines) {
  let opening = stored;
  for (const line of lines) opening = addLine(opening, line.moves, line.name).opening;
  const added = Object.entries(names).filter(([key]) =>
    lines.some((line) => startsWith(line.moves, key.split(" "))),
  );
  return { ...opening, games, names: { ...Object.fromEntries(added), ...opening.names } };
}

// What to remember when the Player deletes these lines, so that they don't come back from the
// Player's Games: every frequent line that one of them covers.
export function removedLines(frequent, colour, lines) {
  return frequent
    .filter((opening) => opening.colour === colour)
    .flatMap((opening) => opening.lines)
    .filter(({ moves }) => lines.some((line) => startsWith(line.moves, moves)))
    .map(({ moves }) => lineKey(colour, moves));
}
