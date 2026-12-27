// Tests for the Favourites: saving a Game with its star, and the page that lists them.
import test from "node:test";
import assert from "node:assert/strict";
import { Favourites } from "../../src/chess_opening_lab/web/favourites.mjs";
import { favouritesHtml } from "../../src/chess_opening_lab/web/favourites-page.mjs";

const game = (number, time = 1_798_000_000) => ({
  number, time, colour: "black", opponent: "<Opp>", outcome: "win", opening: "Catalan Opening", kind: "blitz",
});

// A Worker with these Favourites, which fails while `down` is set.
function site(...games) {
  const state = { down: false, asked: [] };
  globalThis.fetch = async (path, { method = "GET", body } = {}) => {
    state.asked.push([method, path, body && JSON.parse(body)]);
    if (state.down) throw new Error("no connection");
    return Response.json({ games });
  };
  return state;
}

test("a star adds a Game, and pressed again takes it away", async () => {
  const state = site();
  const favourites = new Favourites();
  await favourites.load();
  assert.equal(await favourites.toggle(game("1")), "");
  assert.ok(favourites.has("1"));
  assert.equal(await favourites.toggle(game("1")), "");
  assert.ok(!favourites.has("1"));
  assert.deepEqual(state.asked.slice(1), [
    ["PUT", "api/favourites/1", game("1")],
    ["DELETE", "api/favourites/1", undefined],
  ]);
});

test("the change is shown at once, and undone when it couldn't be stored", async () => {
  const state = site(game("2"));
  const favourites = new Favourites();
  await favourites.load();
  state.down = true;
  for (const [number, was] of [["1", false], ["2", true]]) {
    const seen = [];
    const message = await favourites.toggle(game(number), () => seen.push(favourites.has(number)));
    assert.match(message, /couldn't be saved/);
    assert.deepEqual(seen, [!was, was]);
  }
});

test("a star pressed before the stored ones are known never takes one away", async () => {
  const state = site(game("1"));
  const favourites = new Favourites();
  await favourites.toggle(game("1"));
  assert.ok(favourites.has("1"));
  assert.deepEqual(state.asked.map(([method]) => method), ["GET"]);
});

test("a second press while the first is being stored does nothing", async () => {
  const state = site();
  const favourites = new Favourites();
  await favourites.load();
  await Promise.all([favourites.toggle(game("1")), favourites.toggle(game("1"))]);
  assert.ok(favourites.has("1"));
  assert.equal(state.asked.length, 2);
});

test("after a failure, loading is tried again", async () => {
  const state = site(game("1", 10), game("2", 20));
  state.down = true;
  const favourites = new Favourites();
  assert.equal(await favourites.load(), false);
  state.down = false;
  assert.equal(await favourites.load(), true);
  assert.deepEqual(favourites.list().map(({ number }) => number), ["2", "1"]);
});

test("the page links each Game's Walkthrough, and says how to add one", () => {
  const html = favouritesHtml([game("7")]);
  assert.match(html, /Won.*<a href="walkthrough\.html#7\/1798000000">&#60;Opp&#62;<\/a>.*Catalan Opening, as Black, blitz, \d+ December 2026/s);
  assert.match(html, /data-favourite=/);
  assert.match(favouritesHtml([]), /no favourite games yet.*☆ Favourite.*index\.html#games.*walkthrough\.html/s);
});
