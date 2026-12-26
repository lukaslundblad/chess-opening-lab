// Reading a player's newest games from chess.com's free public list: an opponent's in the shape
// of game-moves.json, so that the Answer Sheet can be made from them, and the Player's own for
// the Walkthrough.
// chess.com turns some browsers away, so the Worker asks for the page.
const API = "api/player-games";
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w";
const PLIES = 30;
const ENOUGH_GAMES = 200;
const MAX_MONTHS = 4;

// The first moves of a chess.com PGN, which has no side variations.
export function movesOfPgn(pgn, plies = PLIES) {
  const text = pgn.replace(/^\[.*\]\s*$/gm, "").replace(/\{[^}]*\}/g, "");
  const words = text.split(/\s+/).filter((word) => word && !/^\d+\.|^\$|^(1-0|0-1|1\/2-1\/2|\*)$/.test(word));
  return words.slice(0, plies);
}

// A game as the Player would see it from the other side of the board: when the opponent is
// White, the Player is Black.
export function recordOf(game, name) {
  const theyAreWhite = game.white.username.toLowerCase() === name.toLowerCase();
  return [game.end_time, theyAreWhite ? "b" : "w", "draw", name, "", movesOfPgn(game.pgn ?? "").join(" ")];
}

async function read(name, month = "") {
  const query = new URLSearchParams({ name, month });
  let response;
  try {
    response = await fetch(`${API}?${query}`);
  } catch {
    throw new Error("chess.com couldn't be reached. Check your connection.");
  }
  // Only the Demo says this: it doesn't ask chess.com about anyone.
  if (response.status === 403) throw new Error((await response.json()).message);
  if (response.status === 404 || response.status === 400) throw new Error("chess.com has no player with that name.");
  if (!response.ok) throw new Error("chess.com didn't answer. Try again in a minute.");
  return response.json();
}

// The standard games of one month ("2026/12") as chess.com gives them.
export async function gamesOfMonth(name, month) {
  const { games } = await read(name, month);
  return games.filter((g) => g.rules === "chess" && (!g.initial_setup || g.initial_setup.startsWith(START)));
}

// The newest games of a player. Whole months are read until there are enough.
export async function newestGames(name, enough) {
  const { archives } = await read(name);
  const found = [];
  for (const address of archives.slice(-MAX_MONTHS).reverse()) {
    found.push(...(await gamesOfMonth(name, address.slice(-7))));
    if (found.length >= enough) break;
  }
  return found;
}

// The same as records.
export const opponentsGames = async (name) =>
  (await newestGames(name, ENOUGH_GAMES)).map((game) => recordOf(game, name));
