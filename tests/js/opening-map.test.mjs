// Tests for the Opening Map's tree and blocks.
import test from "node:test";
import assert from "node:assert/strict";
import { buildTree, layOut, lookOf, mapHtml, nodeAt } from "../../src/chess_opening_lab/web/opening-map.mjs";

const game = (moves, outcome = "win", par = 50, time = 9, side = "w") => [time, side, outcome, "X", "", moves, "1", "a", par];
const games = [
  game("d4 d5 c4"),
  game("d4 d5 Nf3", "loss", 40),
  game("d4 Nf6", "draw", 60),
  game("e4 e5"),
  game("d4 d5", "win", 50, 1),
  game("e4 e6", "win", 50, 9, "b"),
];

test("the tree counts the last year's Games of one colour, with score and Par", () => {
  const root = buildTree(games, "white", 5);
  assert.equal(root.games, 4);
  assert.deepEqual(root.children.map((n) => [n.san, n.games]), [["d4", 3], ["e4", 1]]);
  assert.equal(root.children[0].score, 0.5);
  assert.ok(Math.abs(root.children[0].par - 0.5) < 1e-9);
  assert.equal(buildTree([], "black", 0).games, 0);
});

test("an address that Games no longer go to stops at the last move they did", () => {
  const { node, path } = nodeAt(buildTree(games, "white", 5), ["d4", "d5", "e3"]);
  assert.deepEqual([path, node.games], [["d4", "d5"], 2]);
});

test("the blocks of a column fill their parent, the biggest on top", () => {
  const blocks = layOut(buildTree(games, "white", 5), []);
  const first = blocks.filter((b) => b.column === 0);
  assert.deepEqual(first.map((b) => [b.node.san, b.top, b.height]), [["d4", 0, 0.75], ["e4", 0.75, 0.25]]);
  const d5 = blocks.find((b) => b.path.join(" ") === "d4 d5");
  assert.deepEqual([d5.column, d5.top, d5.height], [1, 0, 0.5]);
});

test("only a clear difference over enough Games is coloured", () => {
  assert.equal(lookOf({ games: 9, score: 1, par: 0.5 }), "few");
  assert.equal(lookOf({ games: 10, score: 0.6, par: 0.5 }), "above");
  assert.equal(lookOf({ games: 10, score: 0.4, par: 0.5 }), "below");
  assert.equal(lookOf({ games: 10, score: 0.52, par: 0.5 }), "level");
});

test("the page names the position and links each block", () => {
  const html = mapHtml(buildTree(games, "white", 5), "white", ["d4"]);
  assert.match(html, /1\.d4<\/h2>\s*<p>3 Games\. You score 50%/);
  assert.match(html, /href="#white\/d4%20d5" aria-label="1\.d4 1\.\.\.d5: 2 Games\. You score/);
  assert.match(mapHtml(buildTree([], "black", 0), "black", []), /There are no Games/);
});
