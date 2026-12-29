// Tests for the list of openings and the Answer Sheet.
import test from "node:test";
import assert from "node:assert/strict";
import { positionsOf } from "../../src/chess_opening_lab/web/main-moves.mjs";
import { answerSheet, rowsHtml, sheetHtml } from "../../src/chess_opening_lab/web/openings-list.mjs";

const opening = (name, colour, games, ...lines) => ({
  id: name, name, colour, games, notes: {},
  lines: lines.map((moves, i) => ({ id: `${i}`, name: "", moves: moves.split(" ") })),
});

test("openings are grouped by what the Player faces, their own first", () => {
  const html = rowsHtml([
    opening("Often", "black", 90, "e4 e6"),
    opening("Dutch", "black", undefined, "d4 f5"),
    opening("Bird <b>", "black", 5, "f4 d5"),
    opening("Mine", "black", undefined, "e4 c5"),
    opening("Gambit", "white", 7, "d4 d5 c4"),
  ]);
  const order = ["You play White", "Gambit", "against 1.e4", "Mine", "Often", "against 1.d4", "Dutch", "the rest", "Bird &#60;"];
  const places = order.map((text) => html.indexOf(text));
  assert.ok(places.every((place, i) => place > (places[i - 1] ?? -1)), places.join(" "));
  assert.match(html, /1 line, 90 Games.*1 line, saved by you|saved by you.*90 Games/s);
});

test("Favourite Openings come first, and only there", () => {
  const openings = [
    opening("Often", "black", 90, "e4 e6"),
    opening("Star <b>", "black", 5, "e4 c6"),
    opening("Gambit", "white", 7, "d4 d5 c4"),
  ];
  const html = rowsHtml(openings, ["Star <b>", "gone"]);
  const places = ["<h2>Favourites", "Star &#60;", "Black, 1 line", "You play White", "Gambit", "against 1.e4", "Often"].map((text) => html.indexOf(text));
  assert.ok(places.every((place, i) => place > (places[i - 1] ?? -1)), places.join(" "));
  assert.equal(html.match(/<li>/g).length, 3);
  assert.equal(html.match(/aria-pressed="true"/g).length, 1);
  assert.doesNotMatch(rowsHtml(openings), /<h2>Favourites/);
  // A group whose only opening is a favourite goes away.
  assert.doesNotMatch(rowsHtml(openings, ["Gambit"]), /You play White/);
});

test("an opening without lines still has a row", () => {
  assert.match(rowsHtml([opening("Empty", "black", undefined)]), /the rest.*Empty.*0 lines.*disabled/s);
});

test("the Answer Sheet shows the answers of positions met three times, or the Main Move", () => {
  const lines = [opening("A", "white", 9, "d4 d5 c4", "d4 d5 Nf3", "d4 f5 c4")];
  const games = [..."123"].map(() => [9, "w", "win", "X", "", "d4 d5 c4 e6"]);
  games.push([9, "w", "win", "X", "", "d4 f5 c4"], [1, "w", "win", "X", "", "d4 d5 c4"]);
  const [[title, [row, ...others]]] = answerSheet(lines, games, 5, {});
  assert.deepEqual([title, row.met, row.answers, others], ["You play White", 3, ["c4", "Nf3"], []]);
  assert.match(sheetHtml([[title, [row]]]), /undecided.*2\.c4.* or .*2\.Nf3/s);
  const position = positionsOf(["d4", "d5", "c4"])[2];
  assert.deepEqual(answerSheet(lines, games, 5, { [position]: "Nf3" })[0][1][0].answers, ["Nf3"]);
  assert.match(sheetHtml([]), /nothing here yet/);
});
