// Tests for looking up an opponent.
import test from "node:test";
import assert from "node:assert/strict";
import { movesOfPgn, opponentsGames, recordOf } from "../../src/chess_opening_lab/web/opponent.mjs";

const pgn = `[Event "Live Chess"]\n[White "Ann"]\n\n1. e4 {[%clk 0:02:59]} 1... e6 {[%clk 0:02:58.9]} 2. d4 $1 d5 1-0\n`;
const game = (extra = {}) => ({
  end_time: 7, rules: "chess", pgn, white: { username: "Ann" }, black: { username: "Bob" }, ...extra,
});

test("the moves are read without numbers, clocks and the result", () => {
  assert.deepEqual(movesOfPgn(pgn), ["e4", "e6", "d4", "d5"]);
  assert.deepEqual(movesOfPgn(pgn, 3), ["e4", "e6", "d4"]);
  assert.deepEqual(movesOfPgn(""), []);
});

test("a game is seen from the Player's side of the board", () => {
  assert.deepEqual(recordOf(game(), "ann"), [7, "b", "draw", "ann", "", "e4 e6 d4 d5"]);
  assert.equal(recordOf(game(), "Bob")[1], "w");
});

test("the newest months are read, without variants", async (t) => {
  const asked = [];
  const answers = {
    "api/player-games?name=Ann&month=": { archives: ["https://x/2026/11", "https://x/2026/12"] },
    "api/player-games?name=Ann&month=2026%2F11": { games: [game()] },
    "api/player-games?name=Ann&month=2026%2F12": { games: [game({ end_time: 8 }), game({ rules: "chess960" }), game({ initial_setup: "8/8/8/8/8/8/8/K1k5 w - -" })] },
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    asked.push(url);
    return { ok: true, status: 200, json: async () => answers[url] };
  });
  assert.deepEqual((await opponentsGames("Ann")).map((r) => r[0]), [8, 7]);
  assert.deepEqual(asked.map((url) => url.slice(-2)), ["h=", "12", "11"]);
});

test("a name that doesn't exist and a lost connection say so", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => ({ ok: false, status: 404 }));
  await assert.rejects(opponentsGames("nobody"), /no player with that name/);
  mock.mock.mockImplementation(async () => { throw new TypeError("offline"); });
  await assert.rejects(opponentsGames("ann"), /couldn't be reached/);
});
