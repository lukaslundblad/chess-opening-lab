// Tests for playing an opening against the moves that top players met.
import test from "node:test";
import assert from "node:assert/strict";
import { readSparringAddress, ROUND_MOVES, Sparring, sparringAddress } from "../../src/chess_opening_lab/web/sparring.mjs";

const about = { white: "Ann", black: "Bo", ratings: [2700, 2650], date: "2026-12-01", url: "https://lichess.org/x" };
const game = (id, score, moves, at) => ({ ...about, id, score, moves, at });
const TREE = {
  name: "My French", colour: "black", start: ["e4", "e6"], before: [], own: {}, differences: [],
  games: [
    game("a", 1, "e4 e6 d4 d5 e5 c5", [1, 2, 3, 4, 5, 6, 0]),
    game("b", 0, "e4 e6 d4 d5 e5 c5", [1, 2, 3, 4, 5, 6, 0]),
    game("c", 0.5, "e4 e6 d4 d5 Nc3 Nf6", [1, 2, 3, 4, 5, 0, 0]),
    game("d", 1, "e4 e6 d4 c5 d5", [1, 2, 3, 4, 0, 0]),
  ],
};
const input = { marks: () => ({ playable: true }), promotionHtml: () => "" };
const open = (options) => {
  const drawn = [];
  const spar = new Sparring(TREE, { file: "top-moves-0123456789.json", redraw: () => drawn.push(1), random: () => 0, ...options });
  return { spar, drawn, page: () => spar.html(input) };
};

test("the opponent starts, and a move of top players is right", async () => {
  const { spar, page } = open();
  assert.deepEqual(spar.tree.path, ["e4", "e6", "d4"]);
  assert.match(page(), /You are Black.*Your opponent plays 2\.d4\..*4 games of top players came here/s);
  await spar.play("d5");
  assert.match(page(), /2\.\.\.d5: 75% of the top players played it too\.<.*Your opponent plays 3\.e5/s);
  assert.doesNotMatch(page(), /You are Black/);
  await spar.play("c5");
  assert.equal(spar.over, true);
  assert.match(page(), /2 of 2 moves were good.*2 games of top players came this far, and Black got 50% of the points.*Play again.*#moves\/0123456789\/e4%20e6%20d4%20d5%20e5%20c5/s);
});

test("a move that few chose names the usual one", async () => {
  const { spar, page } = open();
  await spar.play("c5");
  assert.equal(spar.over, true);
  assert.match(page(), /2\.\.\.c5: 25% of the top players played it too\. Most chose 2\.\.\.d5, in 3 of 4 games\..*Only one game/s);
});

test("the answers come as often as in the games", () => {
  const moves = [{ san: "e5", games: 2 }, { san: "Nc3", games: 1 }];
  const drawn = (value) => open({ random: () => value }).spar.draw(moves);
  assert.deepEqual([0, 0.6, 0.7, 0.999].map(drawn), ["e5", "e5", "Nc3", "Nc3"]);
});

test("another move is compared, and the game goes on with theirs", async () => {
  for (const [answer, words, right] of [
    [{ good: true, cost: 5 }, /2\.\.\.b6: no top player chose it here, but Stockfish finds it good too\. The game goes on with 2\.\.\.d5, in 3 of 4 games\./, "2 of 2"],
    [{ good: false, cost: 80 }, /no top player chose it here, and it is 0\.8 pawns worse, says Stockfish\./, "1 of 2"],
    [null, /no top player chose it here\. The game/, "1 of 2"],
  ]) {
    const { spar, drawn, page } = open({ compare: async (fen, wanted, played) => (assert.deepEqual([wanted, played], ["d5", "b6"]), answer) });
    const played = spar.play("b6");
    assert.match(page(), /Checking your move/);
    spar.play("d5"); // not while it is checked
    await played;
    assert.equal(drawn.length, 2);
    assert.match(page(), words);
    assert.deepEqual(spar.tree.path, ["e4", "e6", "d4", "d5", "e5"]);
    await spar.play("c5");
    assert.match(page(), new RegExp(`${right} moves were good`));
  }
});

test("an answer that comes after the Player has left changes nothing", async () => {
  const { spar } = open({ compare: async () => ({ good: true }) });
  const played = spar.play("b6");
  spar.stop();
  await played;
  assert.deepEqual(spar.moves, []);
});

test("their move can be shown, and a round can start again", () => {
  const { spar, page } = open();
  spar.actions.show();
  assert.match(page(), /2\.\.\.d5 is what most top players chose\./);
  spar.actions.show();
  assert.match(page(), /0 of 2 moves were good/);
  spar.actions.show(); // over
  assert.equal(spar.moves.length, 2);
  spar.actions.again();
  assert.deepEqual([spar.moves.length, spar.over], [0, false]);
});

test("a round can start later in the opening, and again from there", () => {
  const { spar } = open({ moves: ["e4", "e6", "d4", "d5", "e5"] });
  assert.equal(spar.tree.path.at(-1), "e5");
  spar.actions.show();
  assert.deepEqual(spar.moves.map(({ san }) => san), ["c5"]);
  spar.actions.again();
  assert.equal(spar.tree.path.length, 5);
});

test("a round has an end", () => {
  const long = "Nf3 Nf6 Ng1 Ng8".split(" ");
  const moves = Array.from({ length: 28 }, (_, i) => long[i % 4]).join(" ");
  const games = ["a", "b"].map((id) => game(id, 1, moves, Array.from({ length: 29 }, (_, i) => i + 1)));
  const spar = new Sparring({ ...TREE, colour: "white", start: [], games }, { file: "x", redraw: () => {} });
  while (!spar.over) spar.show();
  assert.equal(spar.moves.length, ROUND_MOVES);
});

test("Sparring has its own address", () => {
  const address = sparringAddress("top-moves-0123456789.json");
  assert.equal(address, "#spar/0123456789");
  assert.deepEqual(readSparringAddress(address), { file: "top-moves-0123456789.json", moves: null });
  const from = sparringAddress("top-moves-0123456789.json", ["e4", "e6"]);
  assert.deepEqual(readSparringAddress(from), { file: "top-moves-0123456789.json", moves: ["e4", "e6"] });
  assert.equal(readSparringAddress("#moves/0123456789"), null);
});
