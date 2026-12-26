// Finding lines to save on the My openings page: named opening lines (known-lines.tsv) and the
// Player's own Games (game-moves.json).
import { commonMoves, parsePgn } from "./openings-model.mjs";

const MIN_GAMES = 3;
const START_PLIES = 8;

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const startsWith = (moves, prefix) => prefix.every((san, i) => moves[i] === san);
const POINTS = { win: 1, draw: 0.5, loss: 0 };

// "ECO, name, PGN" rows, as in the lichess-org/chess-openings data set.
export function parseKnownLines(tsv) {
  return tsv
    .split("\n")
    .slice(1)
    .filter(Boolean)
    .map((row) => {
      const [eco, name, pgn] = row.split("\t");
      return { eco, name, moves: pgn.trim().split(/\s+/).filter((word) => !/^\d+\.$/.test(word)) };
    });
}

// What was typed: moves such as "1.e4 c6 2.d4" to start with, or words to look for.
export function readQuery(query) {
  if (!query.trim()) return { moves: [], words: [] };
  try {
    const { lines } = parsePgn(query);
    if (lines.length === 1) return { moves: lines[0].moves, words: [] };
  } catch {
    // Not moves, so words.
  }
  return { moves: [], words: plain(query).split(/\s+/).filter(Boolean) };
}

const matches = ({ moves, words }, text, item) =>
  startsWith(item.moves, moves) && words.every((word) => plain(text).includes(word));

// How many of the words are whole words in the text, so that "open" finds "Open Defense"
// before every "Opening".
function wholeWords({ words }, text) {
  const found = new Set(plain(text).split(/[^\p{L}\p{N}]+/u));
  return words.filter((word) => found.has(word)).length;
}

// The best match first, then the shortest line, so that an opening comes before its sub-lines.
export function findKnown(known, query) {
  if (!query.moves.length && !query.words.length) return [];
  return known
    .filter((line) => matches(query, `${line.eco} ${line.name}`, line))
    .map((line) => ({ line, words: wholeWords(query, line.name) }))
    .sort((a, b) => b.words - a.words || a.line.moves.length - b.line.moves.length)
    .map(({ line }) => line);
}

export function findGames(games, query) {
  return games
    .filter((g) => matches(query, `${g.opening} ${g.opponent}`, g))
    .map((game) => ({ game, words: wholeWords(query, `${game.opening} ${game.opponent}`) }))
    .sort((a, b) => b.words - a.words || b.game.time - a.game.time)
    .map(({ game }) => game);
}

// The lines the Player reaches most in these Games. Games are put together by colour and
// their first moves, and each line then goes on for as long as at least half of its Games,
// and at least three, play the same next move.
export function frequentLines(games, prefix = []) {
  const plies = Math.max(START_PLIES, prefix.length + 2);
  const groups = new Map();
  for (const game of games) {
    if (game.moves.length < plies) continue;
    const key = `${game.colour}:${game.moves.slice(0, plies).join(" ")}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(game);
  }
  return [...groups.values()]
    .filter((group) => group.length >= MIN_GAMES)
    .map((group) => {
      let left = group;
      let moves = commonMoves(group);
      for (;;) {
        const next = new Map();
        for (const g of left) {
          const san = g.moves[moves.length];
          if (san) next.set(san, [...(next.get(san) || []), g]);
        }
        const [san, most] = [...next].sort((a, b) => b[1].length - a[1].length)[0] || [];
        if (!san || most.length < MIN_GAMES || most.length * 2 < group.length) break;
        moves = [...moves, san];
        left = most;
      }
      return {
        colour: group[0].colour,
        moves,
        games: group.length,
        score: group.reduce((sum, g) => sum + POINTS[g.outcome], 0) / group.length,
        opening: mostCommon(group.map((g) => g.opening).filter(Boolean)) || "",
      };
    })
    .sort((a, b) => b.games - a.games);
}

function mostCommon(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// The name of a known line, split into its opening and the rest: "Catalan Opening" and
// "Open Defense" for "Catalan Opening: Open Defense".
export function splitName(name) {
  const [opening, ...rest] = name.split(": ");
  return { opening, line: rest.join(": ") };
}
