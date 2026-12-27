// The Watches: the openings in which the Player follows what top players do. Only rules,
// without the page (see watches.py for how a game is found in one).
import { plural } from "./html.mjs";

export const isSame = (a, b) => a.opening === b.opening && a.name === b.name && a.colour === b.colour;

// What is followed now. Until the Player has chosen, that is every Saved Opening and the
// `starting` ones. An opening that was deleted is left out.
export const followed = (chosen, saved, starting) =>
  (chosen.watches ?? [...saved.filter(({ lines }) => lines.length).map(({ id }) => ({ opening: id })), ...starting])
    .filter((entry) => !entry.opening || saved.some(({ id }) => id === entry.opening));

export const asChosen = (chosen, watches) => ({ watches, waiting: chosen.waiting ?? null });

// The id is the one that watches.py gives it.
export function nameOf(entry, saved) {
  if (!entry.opening) return { ...entry, id: `${entry.colour}:${entry.name}` };
  const { id, name, colour } = saved.find((opening) => opening.id === entry.opening);
  return { id, name, colour };
}

// "12 games, 64%, and 3 in the Catalan Opening".
export function playerText({ games, score, also }) {
  const others = also.map(({ name, games: n }) => `${n} in ${name}`);
  return [plural(games, "game"), `${Math.round(score * 100)}% of the points`, ...others].join(", ");
}

// The Wishes after the Player asked for one more game: without the ones they have been through.
// Null when there is no room.
export const MAX_WISHES = 10;
export function withWish(wishes, id, isSeen) {
  const left = wishes.filter((wish) => wish !== id && !isSeen(wish));
  return left.length < MAX_WISHES ? [...left, id] : null;
}

// The Followed Players after one was pressed: with that name, or without it. Null when there is
// no room.
export const MAX_PLAYERS = 30;
export function withPlayer(names, name) {
  if (names.includes(name)) return names.filter((other) => other !== name);
  return names.length < MAX_PLAYERS ? [...names, name] : null;
}

// The Model Game to go through today, at most one a day: the first that waits in another Watch
// than the last one, so that the openings take turns. What the Player asked for goes first.
export function todaysGame(games, log, now) {
  const entryOf = ({ id }) => log[`model:${id}`];
  const today = new Date(now).toDateString();
  if (games.some((game) => entryOf(game) && new Date(entryOf(game).at).toDateString() === today)) return null;
  const waiting = games.filter((game) => !entryOf(game));
  if (waiting[0]?.wished || waiting[0]?.followed) return waiting[0];
  const [last] = games.filter(entryOf).sort((a, b) => entryOf(b).at - entryOf(a).at);
  return waiting.find(({ watch }) => watch !== last?.watch) ?? waiting[0] ?? null;
}
