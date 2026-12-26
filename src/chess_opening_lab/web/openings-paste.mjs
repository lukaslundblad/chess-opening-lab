// Reading what the Player copied or shared from chess.com: a link to a game, a PGN or moves.
import { commonMoves, parsePgn, positionAfter, samePosition } from "./openings-model.mjs";

// The played moves of a Game are offered up to here: 15 moves by each side, as in game-moves.json.
export const OPENING_PLIES = 30;
const MIN_SHARED_PLIES = 4;

// The id in a link to a chess.com game, a number or a long one with letters, in any of the
// forms the app and the website use (/game/live/1, /live/game/1, /analysis/game/live/1/review).
export function gameId(text) {
  const link = /chess\.com\/[^\s"]*/i.exec(text)?.[0] || "";
  const id = /\/((?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22})|\d{6,})(?=[/?#]|$)/i.exec(link);
  return id ? id[1].toLowerCase() : null;
}

const tagsOf = (text) =>
  Object.fromEntries([...text.matchAll(/\[(\w+)\s+"([^"]*)"\]/g)].reverse().map((m) => [m[1], m[2]]));

// chess.com names the opening in a link, such as ".../Catalan-Opening-Closed-5.Nf3". As in
// study.py, only the words before the first move number are kept.
function openingName(tags) {
  const slug = /\/openings\/([^/?#]+)/.exec(tags.ECOUrl || "")?.[1];
  if (!slug) return "";
  return slug.split(/\.\.\.|-\d/)[0].split("-").filter(Boolean).join(" ");
}

// What a pasted text is: { link: id }, { lines, notes, ... } or null when there is nothing in it.
// Throws an Error with a message for the Player when it looks like moves but can't be read.
export function readPaste(text, player, movesTo) {
  if (!text.trim()) return null;
  const tags = tagsOf(text);
  const id = gameId(text);
  if (id && !Object.keys(tags).length) return { link: id };
  if (/^\s*https?:\/\/\S+\s*$/.test(text)) {
    throw new Error("Only links to a single game can be read. In chess.com, choose Share and copy the PGN instead.");
  }
  const { lines, notes } = parsePgn(text, movesTo);
  const same = (name) => name && name.toLowerCase() === player.toLowerCase();
  const colour = same(tags.White) ? "white" : same(tags.Black) ? "black" : undefined;
  const opponent = colour && (colour === "white" ? tags.Black : tags.White);
  return {
    lines,
    notes,
    colour,
    opening: openingName(tags),
    name: opponent ? `Game against ${opponent}` : "",
    // A line someone wrote down is kept whole; a played game goes on long after its opening.
    game: Boolean(tags.White && tags.Black && /1-0|0-1|1\/2-1\/2/.test(tags.Result || "")),
  };
}

// The Saved Opening that a pasted line continues, if one shares at least two moves by each side.
export function closestOpening(openings, moves, colour) {
  let best = null;
  let most = MIN_SHARED_PLIES - 1;
  for (const opening of openings) {
    if (colour && opening.colour !== colour) continue;
    for (const line of opening.lines) {
      const shared = commonMoves([line, { moves }]).length;
      if (shared > most) [best, most] = [opening, shared];
    }
  }
  return best;
}

// The moves that lead to a position, from the first of the lines that reaches it.
export function movesToPosition(lines, fen) {
  for (const { moves } of lines) {
    const chess = positionAfter([]);
    for (const [i, san] of moves.entries()) {
      chess.move(san);
      if (samePosition(chess.fen(), fen)) return moves.slice(0, i + 1);
    }
  }
  return null;
}
