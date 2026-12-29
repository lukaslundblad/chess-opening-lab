// Tests for the Worker's part of the Demo, which runs in the visitor's browser.
import test from "node:test";
import assert from "node:assert/strict";

const START = {
  openings: [{ id: "one", version: 1, name: "Mine", colour: "white", lines: [], names: {}, notes: {} }],
  practice: { "win:abc": { level: 2, at: 1, right: 1, wrong: 0, first: 1 } },
  mains: {},
  player: "Demo Player",
  months: ["2026-11", "2026-12"],
};
const RECORDS = [
  [5, "w", "win", "Keen Raven", "", "d4 d5"],
  [6, "b", "loss", "Keen Raven", "", "e4 c6"],
  [7, "b", "loss", "Icy Newt", "", "e4 e5"],
];
const played = (number, time) => ({
  url: `made-up/demo-${number}`, end_time: time, rules: "chess", time_class: "blitz", time_control: "180",
  pgn: '[Termination "Demo Player won by resignation"]\n\n1. e4 {[%clk 0:02:59]} 1... e5 {[%clk 0:02:58]} 1-0',
  white: { username: "Demo Player", result: "win" }, black: { username: "Icy Newt" },
});
const MONTHS = { "demo-games-2026-11.json": [played(1, 5)], "demo-games-2026-12.json": [played(2, 9)] };
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(new URL(url).pathname.split("/").at(-1));
  const name = asked.at(-1);
  return Response.json(name === "demo-start.json" ? START : (MONTHS[name] ?? RECORDS));
};
const { answer, BrowserStorage, MemoryItems, opponentsList, seed } = await import(
  "../../src/chess_opening_lab/web/demo-api.mjs"
);
const { opponentsGames } = await import("../../src/chess_opening_lab/web/opponent.mjs");

const read = async (path, init) => (await answer(path, init)).json();

test("a visitor starts with the made-up player's openings, and can change them", async () => {
  const { openings } = await read("/api/openings");
  assert.deepEqual(openings, START.openings);
  const saved = await read("/api/openings/one", { method: "PUT", body: JSON.stringify({ ...openings[0], name: "New" }) });
  assert.equal(saved.version, 2);
  assert.equal((await read("/api/openings")).openings[0].name, "New");
  // The Worker's own rules hold: an old version is refused.
  assert.equal((await answer("/api/openings/one", { method: "PUT", body: JSON.stringify(openings[0]) })).status, 409);
});

test("the Practice log is kept", async () => {
  const entry = { level: 1, at: 5, right: 0, wrong: 1, first: 5 };
  await answer("/api/practice", { method: "POST", body: JSON.stringify({ "win:def": entry }) });
  assert.deepEqual((await read("/api/practice")).log, { ...START.practice, "win:def": entry });
});

test("a Favourite is kept", async () => {
  const game = { number: "demo-1", time: 5, colour: "white", opponent: "Icy Newt", outcome: "win", opening: "", kind: "blitz" };
  await answer("/api/favourites/demo-1", { method: "PUT", body: JSON.stringify(game) });
  assert.deepEqual(await read("/api/favourites"), { games: [game] });
});

test("a Favourite Opening is kept", async () => {
  await answer("/api/favourite-openings", { method: "POST", body: JSON.stringify({ id: "one", favourite: true }) });
  assert.deepEqual((await read("/api/openings")).favourites, ["one"]);
});

test("nothing can be fetched or started, and only the Demo's own files are read", async () => {
  assert.equal((await answer("/api/fetch-games", { method: "POST" })).status, 404);
  assert.equal((await answer("/api/fetch-status")).status, 404);
  assert.equal((await answer("/api/game?id=123456")).status, 404);
  assert.deepEqual(await read("/api/new-games?since=1"), { count: 0 });
  await answer("/api/player-games?name=hikaru&month=");
  assert.deepEqual(new Set(asked), new Set(["demo-start.json", "game-moves.json"]));
});

test("Opponent Lookup knows the made-up opponents and no others", async () => {
  const files = globalThis.fetch;
  globalThis.fetch = (url) => (String(url).startsWith("api/") ? answer(`/${url}`) : files(url));
  const games = await opponentsGames("keen raven");
  assert.deepEqual(games.map(([time, colour, , , , moves]) => [time, colour, moves]), [[5, "w", "d4 d5"], [6, "b", "e4 c6"]]);
  await assert.rejects(opponentsGames("hikaru"), /made-up opponents/);
  globalThis.fetch = files;
  assert.equal(opponentsList(RECORDS, "nobody", ""), null);
});

test("the Walkthrough finds the made-up player's Games, month by month", async () => {
  const { gamesOfMonth, newestGames } = await import("../../src/chess_opening_lab/web/opponent.mjs");
  const { readGame, Walkthrough } = await import("../../src/chess_opening_lab/web/walkthrough.mjs");
  const { gameHtml } = await import("../../src/chess_opening_lab/web/walkthrough-view.mjs");
  const files = globalThis.fetch;
  globalThis.fetch = (url) => (String(url).startsWith("api/") ? answer(`/${url}`) : files(url));
  assert.deepEqual((await newestGames("Demo Player", 30)).map((g) => g.end_time), [9, 5]);
  assert.deepEqual(await gamesOfMonth("Demo Player", "2020/01"), []);
  const game = readGame((await gamesOfMonth("Demo Player", "2026/12"))[0], "Demo Player");
  globalThis.fetch = files;
  assert.deepEqual([game.number, game.outcome, game.moves], ["demo-2", "win", ["e4", "e5"]]);
  assert.doesNotMatch(gameHtml(new Walkthrough(game, () => {})), /chess\.com/);
});

test("the first visit's data is only put in once, next to other things in the browser", async () => {
  const items = new MemoryItems();
  items.setItem("someone-elses", "not json");
  const storage = new BrowserStorage(items);
  await seed(storage, START);
  await storage.delete("opening:one");
  await seed(storage, START);
  assert.equal((await storage.list({ prefix: "opening:" })).size, 0);
  assert.equal((await storage.list({ prefix: "practice:" })).size, 1);
  assert.equal(items.getItem("someone-elses"), "not json");
});

test("made-up Games don't link to chess.com, and real ones do", async () => {
  const { gameLink } = await import("../../src/chess_opening_lab/web/html.mjs");
  const { gameHtml } = await import("../../src/chess_opening_lab/web/line-pages.mjs");
  assert.equal(gameLink({ url: "demo-7", opponent: "Icy Newt" }), "Your game against Icy Newt");
  assert.match(gameLink({ url: "https://www.chess.com/game/live/7", opponent: "x" }), /href="https:\/\/www.chess.com\/game\/live\/7"/);
  const game = { check: null, colour: "white", moves: ["d4"], opponent: "Icy Newt", name: "", outcome: "win", time: 1 };
  assert.doesNotMatch(gameHtml({ ...game, number: "demo-7" }), /chess\.com/);
  assert.match(gameHtml({ ...game, number: "7" }), /chess\.com\/game\/live\/7"/);
});
