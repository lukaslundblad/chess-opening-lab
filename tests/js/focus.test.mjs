// Tests for keeping the keyboard's place when a page is drawn again (the browser tests in
// tests/browser/accessibility.spec.mjs use it on real pages).
import test from "node:test";
import assert from "node:assert/strict";
import { squareAfter } from "../../src/chess_opening_lab/web/board-input.mjs";
import { boardHtml, positionText } from "../../src/chess_opening_lab/web/board.mjs";
import { Chess } from "../../src/chess_opening_lab/web/chess.mjs";
import { likeness } from "../../src/chess_opening_lab/web/focus.mjs";
import { moveAfter } from "../../src/chess_opening_lab/web/preview.mjs";

const thing = (tag, data = {}, more = {}) => ({ tag, data, name: "", href: "", ...more });

test("a button is found again by what it does, and the most alike one wins", () => {
  const pressed = thing("BUTTON", { action: "go", line: "a", ply: "3" });
  assert.equal(likeness(pressed, thing("BUTTON", { action: "go", line: "a", ply: "3" })), 3);
  assert.equal(likeness(pressed, thing("BUTTON", { action: "go", line: "a", ply: "4" })), 2);
  assert.equal(likeness(pressed, thing("BUTTON", { action: "delete" })), -1);
  assert.equal(likeness(pressed, thing("A", { action: "go", line: "a", ply: "3" })), -1);
});

test("squares, links and fields are only themselves", () => {
  assert.equal(likeness(thing("BUTTON", { square: "e2" }), thing("BUTTON", { square: "e4" })), -1);
  assert.equal(likeness(thing("BUTTON", { square: "e2" }), thing("BUTTON", { square: "e2" })), 1);
  assert.equal(likeness(thing("A", {}, { href: "#today" }), thing("A", {}, { href: "#clock" })), -1);
  assert.equal(likeness(thing("A", {}, { href: "#today" }), thing("A", {}, { href: "#today" })), 0);
  assert.equal(likeness(thing("SELECT", {}, { name: "plan" }), thing("SELECT", {}, { name: "plan" })), 0);
  assert.equal(likeness(thing("H2"), thing("H2")), -1);
});

test("what opens and closes a part of the page is known by the part", () => {
  assert.equal(likeness(thing("SUMMARY", { keep: "seen" }), thing("SUMMARY", { keep: "seen" })), 1);
  assert.equal(likeness(thing("SUMMARY", { keep: "seen" }), thing("SUMMARY", { keep: "mine" })), -1);
});

test("the arrow keys stay on the board", () => {
  assert.equal(squareAfter(0, "ArrowLeft"), 0);
  assert.equal(squareAfter(0, "ArrowUp"), 0);
  assert.equal(squareAfter(7, "ArrowRight"), 7);
  assert.equal(squareAfter(8, "ArrowLeft"), 8);
  assert.equal(squareAfter(9, "ArrowUp"), 1);
  assert.equal(squareAfter(63, "ArrowDown"), 63);
});

test("the arrow keys stop at the first and the last move", () => {
  assert.deepEqual([moveAfter(0, "ArrowLeft", 3), moveAfter(0, "ArrowRight", 3), moveAfter(2, "ArrowRight", 3)], [0, 1, 2]);
});

test("a board says its position in words", () => {
  const chess = new Chess("4k3/8/8/8/8/8/PP6/4K2R w K - 0 1");
  assert.equal(positionText(chess), "Chess board. White: king e1, rook h1, pawns a2 and b2. Black: king e8.");
  assert.match(boardHtml(chess), /role="img" aria-label="Chess board\. White: king e1/);
  assert.doesNotMatch(boardHtml(chess, { kind: "mini" }), /aria-label/);
});

test("a board to play on is one stop for Tab, also while the Player waits", () => {
  const chess = new Chess();
  chess.move("e4");
  const stops = (html) => [...html.matchAll(/data-square="(\w+)"[^>]*tabindex="0"/g)].map(([, square]) => square);
  const playable = boardHtml(chess, { playable: true, cursor: "e7", selected: "e7", targets: new Set(["e5"]) });
  assert.deepEqual(stops(playable), ["e7"]);
  assert.match(playable, /aria-label="e5, can move here"/);
  assert.match(playable, /data-last="White played e4"/);
  const waiting = boardHtml(chess, { cursor: "e7" });
  assert.deepEqual(stops(waiting), ["e7"]);
  assert.equal(waiting.match(/aria-disabled="true"/g).length, 64);
  assert.doesNotMatch(waiting, /playable/);
});
