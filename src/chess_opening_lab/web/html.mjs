// Small pieces of HTML that the pages written in the browser share.
import { moveLabel } from "./openings-model.mjs";

export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// "the first move" or "the first 4 moves", from a number of plies.
export const firstMoves = (plies) => (plies > 2 ? `the first ${Math.ceil(plies / 2)} moves` : "the first move");

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const colourName = (colour) => (colour === "white" ? "White" : "Black");

// "2.c4 e6", for moves of which the first is at `from`.
export const movesText = (moves, from = 0) =>
  moves.map((san, i) => (i && (from + i) % 2 ? san : moveLabel(san, from + i))).join(" ");

// The same, marked so that preview.mjs shows the position after each move. `before` are the
// moves that lead to the first one.
export const markedMoves = (moves, colour, before = []) =>
  `<span data-before="${escapeHtml(before.join(" "))}" data-colour="${colour}">${escapeHtml(movesText(moves, before.length))}</span>`;

// The Demo's made-up Games have no page on chess.com to link to.
export function gameLink({ url, opponent: name }) {
  const text = `Your game against ${escapeHtml(name)}`;
  return url.startsWith("https://") ? `<a href="${escapeHtml(url)}">${text}</a>` : text;
}

// What is stored of a Favourite: enough to list it, and to find it on chess.com again.
export const favouriteOf = ({ number, time, colour, opponent, outcome, opening, kind }) => ({
  number, time, colour, opponent, outcome, opening: opening ?? "", kind,
});

// The place for a Game's star button, which favourites.mjs puts there. app.js, which can't import this, writes the same.
export const favouritePlace = (game) =>
  `<span data-favourite="${escapeHtml(JSON.stringify(favouriteOf(game)))}"></span>`;
