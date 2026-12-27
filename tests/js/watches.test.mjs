// Tests for the Watches on the page of the top players' games, and for the game in Today.
import test from "node:test";
import assert from "node:assert/strict";
import { asChosen, followed, isSame, MAX_PLAYERS, nameOf, playerText, todaysGame, withPlayer, withWish } from "../../src/chess_opening_lab/web/watches.mjs";

const SAVED = [
  { id: "french", name: "My French", colour: "black", lines: [{}] },
  { id: "empty", name: "Empty", colour: "white", lines: [] },
];
const CATALAN = { name: "Catalan Opening", colour: "white" };

test("until the Player chooses, every Saved Opening with lines is followed", () => {
  const nothing = { watches: null, waiting: null };
  assert.deepEqual(followed(nothing, SAVED, [CATALAN]), [{ opening: "french" }, CATALAN]);
  assert.deepEqual(asChosen(nothing, [CATALAN]), { watches: [CATALAN], waiting: null });
});

test("a choice replaces that, without the openings that are gone", () => {
  const chosen = { watches: [{ opening: "gone" }, CATALAN], waiting: 3 };
  assert.deepEqual(followed(chosen, SAVED, []), [CATALAN]);
  assert.equal(asChosen(chosen, []).waiting, 3);
});

test("a Watch has the name and the id that the nightly job gives it", () => {
  assert.equal(nameOf(CATALAN, SAVED).id, "white:Catalan Opening");
  assert.deepEqual(nameOf({ opening: "french" }, SAVED), { id: "french", name: "My French", colour: "black" });
  assert.ok(isSame(CATALAN, { ...CATALAN }));
  assert.ok(!isSame(CATALAN, { ...CATALAN, colour: "black" }));
});

test("a player is described in one line", () => {
  const player = { games: 1, score: 0.5, also: [{ name: "Catalan Opening", games: 3 }] };
  assert.equal(playerText(player), "1 game, 50% of the points, 3 in Catalan Opening");
});

test("Today has the first game that waits, once a day", () => {
  const games = [{ id: "a" }, { id: "b" }];
  const now = new Date(2026, 11, 27, 8).getTime();
  const yesterday = new Date(2026, 11, 26, 22).getTime();
  assert.equal(todaysGame(games, {}, now).id, "a");
  assert.equal(todaysGame(games, { "model:a": { at: yesterday } }, now).id, "b");
  assert.equal(todaysGame(games, { "model:a": { at: now - 1000 } }, now), null);
  assert.equal(todaysGame(games, { "model:a": { at: yesterday }, "model:b": { at: yesterday } }, now), null);
});

test("the openings take turns in Today, but a Wish goes first", () => {
  const now = new Date("2026-12-26T12:00:00").getTime();
  const log = { "model:a": { at: now - 2 * 86400_000 }, "model:b": { at: now - 86400_000 } };
  const game = (id, watch, more) => ({ id, watch, ...more });
  const seen = [game("a", "dutch"), game("b", "french")];
  assert.equal(todaysGame([...seen, game("c", "french"), game("d", "dutch")], log, now).id, "d");
  assert.equal(todaysGame([...seen, game("c", "french", { wished: true }), game("d", "dutch")], log, now).id, "c");
  assert.equal(todaysGame([...seen, game("c", "french")], log, now).id, "c");
});

test("a Wish is added once, and makes room for itself among the ones gone through", () => {
  const none = () => false;
  assert.deepEqual(withWish(["a"], "b", none), ["a", "b"]);
  assert.deepEqual(withWish(["b", "a"], "b", none), ["a", "b"]);
  const full = [..."abcdefghij"];
  assert.equal(withWish(full, "k", none), null);
  assert.deepEqual(withWish(full, "k", (id) => id === "a"), [..."bcdefghijk"]);
});

test("pressing a player follows them, and pressing again stops it", () => {
  assert.deepEqual(withPlayer(["Ann"], "Bo"), ["Ann", "Bo"]);
  assert.deepEqual(withPlayer(["Ann", "Bo"], "Ann"), ["Bo"]);
  const full = Array.from({ length: MAX_PLAYERS }, (_, i) => `Player ${i}`);
  assert.equal(withPlayer(full, "One more"), null);
  assert.equal(withPlayer(full, "Player 3").length, MAX_PLAYERS - 1);
});
