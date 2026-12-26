// Today: picks a few minutes of Practice from what is due, and says how well the Player knows
// each opening. Only rules, without the page.
import { isSurprise, positionsOf } from "./main-moves.mjs";
import { costOf, practiceItem, practiceKey, teaches } from "./lessons.mjs";
import { isDue, knowledge, lineKeyOf } from "./practice-log.mjs";

const REPEATED_LINES = 4;
const NEW_LINES = 2;

const startsWith = (moves, start) => start.every((san, i) => moves[i] === san);
const firstHalf = (moves) => moves.slice(0, Math.ceil(moves.length / 2));
const POINTS = { win: 1, draw: 0.5, loss: 0 };
const MIN_COMPARED = 5;

// How many of the Games (records of game-moves.json) went along with each line for at least
// half of its moves, so that the lines the Player meets most come first.
export function timesMet(openings, games, since) {
  const recent = { white: [], black: [] };
  for (const [time, colour, , , , moves] of games) {
    if (time >= since) recent[colour === "w" ? "white" : "black"].push(moves.split(" "));
  }
  const met = new Map();
  for (const { colour, lines } of openings) {
    for (const { moves } of lines) {
      const half = firstHalf(moves);
      met.set(lineKeyOf(colour, moves), recent[colour].filter((game) => startsWith(game, half)).length);
    }
  }
  return met;
}

// The items to practise now (see practiceItem), first what is due and then a few new lines: the
// ones where the Player's usual moves cost them most, and then the ones they meet most. Lines
// with a Surprise are left to the Player to practise. `book` has the Lessons.
export function planLines(openings, log, met, now, mains = {}, book = new Map()) {
  const items = openings.flatMap((opening) =>
    opening.lines
      .filter((line) => !isSurprise(opening.colour, line.moves, mains) && teaches(opening, line, book))
      .map((line) => ({
        ...practiceItem(opening, line, book, log),
        met: met.get(lineKeyOf(opening.colour, line.moves)) ?? 0,
      }))
      // A Lesson from before a choice can still teach the other move after the line's end.
      .filter((item) => !isSurprise(opening.colour, item.line.moves, mains)),
  );
  // Two openings can hold the same line, and two move orders can lead to the same Lesson.
  const unique = [...new Map(items.map((item) => [item.key, item])).values()];
  const often = (a, b) => (b.lesson?.met ?? b.met) - (a.lesson?.met ?? a.met);
  const due = unique.filter((item) => isDue(log[item.key], now));
  // The least known first, because they are the ones about to be forgotten.
  due.sort((a, b) => log[a.key].level - log[b.key].level || often(a, b));
  const fresh = unique.filter((item) => !log[item.key]);
  fresh.sort((a, b) => costOf(b.lesson) - costOf(a.lesson) || often(a, b));
  const repeated = due.slice(0, REPEATED_LINES);
  return [...repeated, ...fresh.slice(0, NEW_LINES)];
}

// How to go on when the Player has just made `san` their Main Move in a position: the shortest
// line that has it, first what is due and then what is new, from that move on. It is null when
// no line goes on after it yet.
export function ownItem(openings, colour, position, san, { log, mains, book }) {
  const found = [];
  for (const opening of openings.filter((o) => o.colour === colour)) {
    for (const line of opening.lines) {
      const item = practiceItem(opening, line, book, log);
      const { moves } = item.line;
      const start = positionsOf(moves).findIndex((p, i) => p === position && moves[i] === san);
      if (start < 0 || start === moves.length - 1 || isSurprise(colour, moves, mains)) continue;
      const order = isDue(log[item.key], Date.now()) ? 0 : log[item.key] ? 2 : 1;
      found.push({ order, length: moves.length, item: { ...item, line: { ...item.line, start } } });
    }
  }
  found.sort((a, b) => a.order - b.order || a.length - b.length);
  return found[0]?.item ?? null;
}

// The first `count` exercises that are due and then those that are new, in the order of the list.
export const nextUp = (keys, log, now, count = 1) =>
  [...keys.filter((key) => isDue(log[key], now)), ...keys.filter((key) => !log[key])].slice(0, count);

// How many of an opening's lines the Player knows, is learning and hasn't practised.
// Move orders that lead to the same Lesson count once.
export function progress(opening, log, book = new Map()) {
  const counts = { known: 0, learning: 0, new: 0 };
  const keys = new Set(opening.lines.map((line) => practiceKey(opening.colour, line, book)));
  for (const key of keys) counts[knowledge(log[key])] += 1;
  return counts;
}

// The Player's score in an opening's practised lines, before each was first practised and after:
// { before, after } with { games, score }, or null while either has too few Games to compare.
export function scoresAround(opening, log, games, book = new Map()) {
  const practised = opening.lines
    .map((line) => ({ half: firstHalf(line.moves), first: log[practiceKey(opening.colour, line, book)]?.first }))
    .filter(({ first }) => first);
  if (!practised.length) return null;
  const points = { before: [], after: [] };
  for (const [time, side, outcome, , , text] of games) {
    if (side !== opening.colour[0]) continue;
    const moves = text.split(" ");
    const line = practised.find(({ half }) => startsWith(moves, half));
    if (line) points[time * 1000 < line.first ? "before" : "after"].push(POINTS[outcome]);
  }
  if (Math.min(points.before.length, points.after.length) < MIN_COMPARED) return null;
  const sumUp = (list) => ({ games: list.length, score: list.reduce((sum, p) => sum + p, 0) / list.length });
  return { before: sumUp(points.before), after: sumUp(points.after) };
}
