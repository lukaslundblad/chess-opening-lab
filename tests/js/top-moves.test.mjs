// Tests for exploring every move that top players tried in a Watch.
import test from "node:test";
import assert from "node:assert/strict";
import { differenceText, ownGameMoves, ownGameText, readTreeAddress, TopMoves, topPlayersIn, topPlayersText, treeAddress } from "../../src/chess_opening_lab/web/top-moves.mjs";

const about = { ratings: [2700, 2650], date: "2026-12-01", url: "https://lichess.org/x" };
// 1.d4 e6 2.e4 gets to the position after 1.e4 e6 2.d4, which has number 4.
const TREE = {
  name: "My <French>", colour: "black", start: ["e4", "e6"], before: [1, 2, 3],
  games: [
    { ...about, id: "a", white: "Ann", black: "Bo", score: 1, moves: "e4 e6 d4 d5 e5", at: [1, 2, 3, 4, 5, 0] },
    { ...about, id: "b", white: "Cy", black: "Di", score: 0, moves: "e4 e6 d4 d5 Nc3", at: [1, 2, 3, 4, 5, 0] },
    { ...about, id: "c", white: "Ed", black: "Flo", score: 0.5, moves: "d4 e6 e4 c5", at: [1, 0, 0, 4, 0] },
  ],
  own: { 4: { d5: [3, 0.5], a6: [1, 1] } },
  differences: [],
};
const input = { marks: () => ({ playable: true }), promotionHtml: () => "" };

test("the tree starts where its games meet, and counts the moves from there", () => {
  const tree = new TopMoves(TREE, {});
  assert.deepEqual(tree.path, ["e4", "e6"]);
  assert.deepEqual(tree.next, [{ san: "d4", games: 2, points: 1 }]);
  assert.match(tree.html(input), /What their opponents chose.*2 games of top players.*You didn't\..*never got into your My &#60;French&#62;/s);
});

test("a game that came with another move order counts as well", () => {
  const seen = [];
  const tree = new TopMoves(TREE, { onMove: (moves) => seen.push(moves.join(" ")) });
  tree.actions.move({ san: "d4" });
  assert.deepEqual(tree.next.map(({ san, games }) => [san, games]), [["d5", 2], ["c5", 1]]);
  const page = tree.html(input);
  assert.match(page, /What top players chose with your colour.*2\.\.\.d5.*67%.*75%.*3 games, got 50%.*2\.\.\.a6.*nobody.*and you 4 times/s);
  assert.doesNotMatch(page, /aren't counted/);
  assert.match(page, /openings\.html#add-black=1\.e4%20e6%202\.d4"/);
  tree.go("c5");
  assert.match(tree.html(input), /aren't followed further.*Ed against Flo.*draw/s);
  tree.key("ArrowLeft");
  tree.key("ArrowLeft");
  assert.equal(tree.places.length, 2);
  tree.key("ArrowRight");
  tree.key("ArrowRight"); // the moves that were taken back come again
  assert.deepEqual(tree.path, ["e4", "e6", "d4", "c5"]);
  assert.deepEqual(seen, ["e4 e6 d4", "e4 e6 d4 c5", "e4 e6 d4", "e4 e6", "e4 e6 d4", "e4 e6 d4 c5"]);
  assert.equal(tree.key("x"), false);
});

test("a move that nobody played leaves the board as it was", () => {
  const tree = new TopMoves(TREE, { moves: ["e4", "e6", "d4", "a6"] });
  assert.deepEqual(tree.path, ["e4", "e6", "d4"]);
  tree.play("h5");
  assert.deepEqual(tree.path, ["e4", "e6", "d4"]);
  assert.match(tree.html(input), /No top player went for 2\.\.\.h5 here/);
});

test("each move of a Game is put next to the moves of top players, for as long as they are together", () => {
  const games = ["Nc3", "Nc3", "Nc3", "e5"].map((san, i) => ({ ...TREE.games[0], id: `${i}`, moves: `e4 e6 d4 d5 ${san}` }));
  const tree = { ...TREE, games: [...games, TREE.games[2]] };
  const most = { san: "d5", games: 4, points: 4 };
  // Nothing about the first three positions, which games reach without getting into the
  // opening, nor about the one that only four games came to.
  assert.deepEqual(topPlayersIn(tree, ["e4", "e6", "d4", "d5", "Bd3", "c5"]), [null, null, null, { games: 5, same: 4, most }, null]);
  assert.deepEqual(topPlayersIn(tree, ["e4", "e6", "d4", "a6"]).at(-1), { games: 5, same: 0, most });
  assert.deepEqual(topPlayersIn(tree, ["b3", "e5"]), [null]);
  assert.equal(topPlayersText({ games: 5, same: 4, most }, "d5", 3), "This is also the most played move in top games: 80% of the 5 that came here.");
  assert.equal(topPlayersText({ games: 5, same: 1, most }, "c5", 3), "20% of the 5 top games here had this move. 80% had 2...d5.");
  assert.equal(topPlayersText({ games: 10, same: 4, most }, "c5", 3), "40% of the 10 top games here had this move, and as many had 2...d5.");
  assert.equal(topPlayersText({ games: 4, same: 0, most }, "a6", 3), "None of the 4 top games here had this move. They all had 2...d5.");
});

test("a move order that no top player used is followed again where it comes together with theirs", () => {
  const at = [1, 2, 3, 4, 5, 6];
  const games = [0, 1, 2, 3, 4].map((i) => ({ ...about, id: `${i}`, score: 1, moves: "e4 e6 d4 d5 Nc3 Nf6", at }));
  const tree = { ...TREE, games };
  const most = { san: "Nf6", games: 5, points: 5 };
  // 1.Nc3 e6 2.e4 d5 3.d4 is nobody's way to the position after 3.Nc3.
  assert.deepEqual(topPlayersIn(tree, ["Nc3", "e6", "e4", "d5", "d4", "Bb4", "a3"]), [null, null, null, null, null, { games: 5, same: 0, most }]);
  const page = new TopMoves(tree, { moves: ["Nc3", "e6", "e4", "d5", "d4"] });
  assert.deepEqual(page.path, ["e4", "e6", "d4", "d5", "Nc3"]);
  assert.equal(page.said, "");
  page.key("ArrowLeft");
  assert.deepEqual(page.path, ["e4", "e6", "d4", "d5"]);
  // It is still lost at the end here.
  assert.match(new TopMoves(tree, { moves: ["Nc3", "e6"] }).said, /went on with 1\.Nc3\./);
  // The same moves in an order that can't be played.
  assert.equal(page.join(["d5", "e4", "Nc3", "e6", "d4"]), false);
});

test("the address of a position opens it again", () => {
  const file = "top-moves-0123456789.json";
  const address = treeAddress(file, ["e4", "Bb5+"]);
  assert.deepEqual(readTreeAddress(address), { file, moves: ["e4", "Bb5+"] });
  assert.deepEqual(readTreeAddress(treeAddress(file)), { file, moves: null });
  assert.deepEqual(readTreeAddress(`#moves/0123456789/%E0%A4%A`), { file, moves: null });
  assert.equal(readTreeAddress("#moves"), null);
  assert.equal(readTreeAddress("#AbCd1234"), null);
});

test("a difference is told in one sentence or two", () => {
  const row = { moves: ["e4", "e6", "d4", "d5", "Nc3", "Nf6", "e5"], you: ["Ng8", 4, 7], youTop: 0, top: ["Nfd7", 30, 30] };
  assert.equal(differenceText(row), "You play 4...Ng8 here, in 4 of your 7 games. None of the 30 top games had that. They all chose 4...Nfd7.");
  assert.match(differenceText({ ...row, youTop: 2, top: ["Nfd7", 24, 30] }), /Only 2 of the 30 top games had that\. 80% chose/);
});

test("a Game of the Player's own says who left the top players, and opens the tree there", () => {
  const game = { moves: "e4 e6 d4", same: 3, next: "a6" };
  assert.equal(ownGameText(game, "black"), "You were with them for 2 moves. Then you played 2...a6.");
  assert.equal(ownGameText(game, "white"), "You were with them for 2 moves. Then your opponent played 2...a6.");
  assert.match(ownGameText({ ...game, next: null }, "black"), /as far as the games are followed/);
  const tree = new TopMoves(TREE, { moves: ownGameMoves(game) });
  assert.deepEqual(tree.path, ["e4", "e6", "d4"]);
  assert.match(tree.html(input), /The game went on with 2\.\.\.a6\. No top player was in that position/);
  assert.deepEqual(ownGameMoves({ ...game, next: null }), ["e4", "e6", "d4"]);
});
