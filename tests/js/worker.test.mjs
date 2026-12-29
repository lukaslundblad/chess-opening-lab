// Tests for the Cloudflare Worker behind the Fetch button and the Saved Openings (run with `node --test "tests/js/*.test.*"`).
import test from "node:test";
import assert from "node:assert/strict";
import worker, { OpeningsStore } from "../../src/chess_opening_lab/web/worker.mjs";

const ENV = {
  GITHUB_TOKEN: "secret",
  REPOSITORY: "owner/repo",
  WORKFLOW: "nightly.yml",
  ASSETS: { fetch: async () => new Response("static file") },
};

function mockGitHub(runs, calls) {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", headers: init.headers, body: init.body });
    if (url.includes("/dispatches")) return new Response(null, { status: 204 });
    return Response.json({ workflow_runs: runs });
  };
}

const post = (path) => new Request(`https://site.example${path}`, { method: "POST" });
const get = (path) => new Request(`https://site.example${path}`);

test("the Fetch button starts a quick run with the secret token", async () => {
  const calls = [];
  mockGitHub([{ status: "completed", event: "schedule", created_at: "2026-12-22T03:00:00Z" }], calls);
  const response = await worker.fetch(post("/api/fetch-games"), ENV);
  assert.deepEqual(await response.json(), { state: "started" });
  const dispatch = calls.find((c) => c.url.endsWith("/actions/workflows/nightly.yml/dispatches"));
  assert.ok(dispatch);
  assert.equal(dispatch.method, "POST");
  assert.equal(dispatch.headers.authorization, "Bearer secret");
  assert.deepEqual(JSON.parse(dispatch.body), { ref: "main", inputs: { quick: "true" } });
});

test("no second run starts while one is going or just started", async () => {
  const calls = [];
  mockGitHub([{ status: "in_progress", event: "schedule", created_at: "2026-12-22T03:00:00Z" }], calls);
  let answer = await (await worker.fetch(post("/api/fetch-games"), ENV)).json();
  assert.equal(answer.state, "running");
  mockGitHub([{ status: "completed", event: "workflow_dispatch", created_at: new Date().toISOString() }], calls);
  answer = await (await worker.fetch(post("/api/fetch-games"), ENV)).json();
  assert.equal(answer.state, "running");
  assert.ok(!calls.some((c) => c.url.includes("/dispatches")));
});

test("without the secret the page is told the button isn't set up", async () => {
  const response = await worker.fetch(post("/api/fetch-games"), { ...ENV, GITHUB_TOKEN: "" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { state: "not-set-up" });
});

test("only POST starts a fetch, and the status says how the latest run went", async () => {
  const calls = [];
  mockGitHub([{ status: "completed", conclusion: "success", created_at: "2026-12-22T03:00:00Z" }], calls);
  assert.equal((await worker.fetch(get("/api/fetch-games"), ENV)).status, 405);
  const status = await (await worker.fetch(get("/api/fetch-status"), ENV)).json();
  assert.equal(status.status, "completed");
  assert.equal(status.conclusion, "success");
  assert.equal(status.started, "2026-12-22T03:00:00Z");
});

test("every other path is a static file", async () => {
  const response = await worker.fetch(get("/index.html"), ENV);
  assert.equal(await response.text(), "static file");
});

test("the status lists the run's steps, so the page can show which one is going", async () => {
  globalThis.fetch = async (url) => {
    if (url.endsWith("/jobs")) {
      return Response.json({
        jobs: [{ steps: [{ name: "Run sync", status: "completed", started_at: "a", completed_at: "b", number: 7 }] }],
      });
    }
    return Response.json({
      workflow_runs: [{ id: 9, status: "in_progress", conclusion: null, created_at: "c", updated_at: "d" }],
    });
  };
  const status = await (await worker.fetch(get("/api/fetch-status"), ENV)).json();
  assert.deepEqual(status, {
    status: "in_progress",
    conclusion: null,
    started: "c",
    finished: null,
    steps: [{ name: "Run sync", status: "completed", started_at: "a", completed_at: "b" }],
  });
});

test("new games are counted on chess.com from the month of the last fetch", async () => {
  const asked = [];
  const since = Date.UTC(2026, 11, 21, 18, 0) / 1000;
  globalThis.fetch = async (url) => {
    asked.push(url);
    if (url.endsWith("/archives")) {
      return Response.json({
        archives: ["/games/2026/10", "/games/2026/11", "/games/2026/12"].map(
          (m) => `https://api.chess.com/pub/player/laselu${m}`,
        ),
      });
    }
    const game = (end, extra = {}) => ({ end_time: end, rules: "chess", time_class: "blitz", ...extra });
    return Response.json({
      games: [
        game(since - 60),
        game(since + 60),
        game(since + 120),
        game(since + 180, { rules: "chess960" }),
        game(since + 240, { initial_setup: "8/8/8/8/8/8/8/K6k w - - 0 1" }),
      ],
    });
  };
  const answer = await (await worker.fetch(get(`/api/new-games?since=${since}`), { ...ENV, PLAYER: "Laselu" })).json();
  assert.deepEqual(answer, { count: 2 });
  assert.deepEqual(asked, [
    "https://api.chess.com/pub/player/laselu/games/archives",
    "https://api.chess.com/pub/player/laselu/games/2026/12",
  ]);
  assert.equal((await worker.fetch(get("/api/new-games?since=x"), ENV)).status, 400);
});

test("one of the newest Games is found by either id in its link", async () => {
  const uuid = "00aa11bb-22cc-33dd-44ee-55ff66007788";
  globalThis.fetch = async (url) =>
    Response.json(
      url.endsWith("/archives")
        ? { archives: ["https://x/2026/10", "https://x/2026/11", "https://x/2026/12"] }
        : url.endsWith("/12")
          ? { games: [{ uuid, url: "https://www.chess.com/game/live/123456789012", rules: "chess", pgn: "1. d4 *" }] }
          : { games: [] },
    );
  const env = { ...ENV, PLAYER: "laselu" };
  for (const id of [uuid, "123456789012"]) {
    assert.deepEqual(await (await worker.fetch(get(`/api/game?id=${id}`), env)).json(), { pgn: "1. d4 *" });
  }
  assert.equal((await worker.fetch(get("/api/game?id=456789012"), env)).status, 404);
  assert.equal((await worker.fetch(get("/api/game?id=../x"), env)).status, 400);
});

// The part of a Durable Object's storage that OpeningsStore uses.
function openingsEnv() {
  const values = new Map();
  const storage = {
    get: async (key) => structuredClone(values.get(key)),
    put: async (key, value) => void values.set(key, structuredClone(value)),
    delete: async (key) => values.delete(key),
    list: async ({ prefix }) => new Map([...values].filter(([key]) => key.startsWith(prefix))),
  };
  const store = new OpeningsStore({ storage });
  return { ...ENV, OPENINGS: { idFromName: (name) => name, get: () => store } };
}

const OPENING = {
  id: "caro",
  version: 0,
  name: "Caro-Kann",
  colour: "black",
  lines: [{ id: "l1", name: "", moves: ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4", "Nf6", "Nxf6+", "exf6"] }],
  notes: { "e4 c6": "Prepares d5" },
};
const put = (body, id = "caro") =>
  new Request(`https://site.example/api/openings/${id}`, {
    method: "PUT",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("a Saved Opening is stored, listed, changed and deleted", async () => {
  const env = openingsEnv();
  const saved = await (await worker.fetch(put({ ...OPENING, extra: "dropped" }), env)).json();
  assert.deepEqual(saved, { ...OPENING, names: {}, version: 1 });
  const again = await worker.fetch(put({ ...saved, name: "Caro" }), env);
  assert.equal((await again.json()).version, 2);
  const { openings } = await (await worker.fetch(get("/api/openings"), env)).json();
  assert.deepEqual(openings.map((o) => o.name), ["Caro"]);
  const gone = new Request("https://site.example/api/openings/caro", { method: "DELETE" });
  assert.equal((await worker.fetch(gone, env)).status, 200);
  assert.deepEqual(await (await worker.fetch(get("/api/openings"), env)).json(), { openings: [], removed: [], favourites: [] });
});

test("what the Player deleted from the Frequent Openings is remembered until it is brought back", async () => {
  const env = openingsEnv();
  const send = (method, body) =>
    worker.fetch(
      new Request("https://site.example/api/removed-openings", { method, body: body && JSON.stringify(body) }),
      env,
    );
  await worker.fetch(put(OPENING), env);
  await send("POST", ["games-abc", "black:e4 e6 d4 d5"]);
  assert.deepEqual(await (await send("POST", ["games-abc", "white:d4"])).json(), {
    removed: ["games-abc", "black:e4 e6 d4 d5", "white:d4"],
  });
  const all = await (await worker.fetch(get("/api/openings"), env)).json();
  assert.equal(all.removed.length, 3);
  assert.equal(all.openings.length, 1);
  for (const bad of ["x", [1], ["<b>"], ["red:e4"], ["black:"], ["black:e4:e5"], ["black:<b>"]]) {
    assert.equal((await send("POST", bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await send("PUT", [])).status, 405);
  assert.deepEqual(await (await send("DELETE")).json(), { removed: [] });
  assert.equal((await (await worker.fetch(get("/api/openings"), env)).json()).openings.length, 1);
});

test("names of Variations are stored, and a page that doesn't know them keeps them", async () => {
  const env = openingsEnv();
  const names = { "e4 c6 d4 d5": "Main" };
  await worker.fetch(put({ ...OPENING, names }), env);
  const old = await (await worker.fetch(put({ ...OPENING, version: 1 }), env)).json();
  assert.deepEqual(old.names, names);
  const cleared = await (await worker.fetch(put({ ...old, names: {} }), env)).json();
  assert.deepEqual(cleared.names, {});
});

test("a Main Move is stored, changed and forgotten", async () => {
  const env = openingsEnv();
  const send = (body) =>
    worker.fetch(new Request("https://site.example/api/main-moves", { method: "POST", body: JSON.stringify(body) }), env);
  const position = "rnbqkbnr/pppp1ppp/4p3/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq";
  assert.deepEqual(await (await send({ position, san: "d5" })).json(), { mains: { [position]: "d5" } });
  await send({ position, san: "f5" });
  assert.deepEqual(await (await worker.fetch(get("/api/main-moves"), env)).json(), { mains: { [position]: "f5" } });
  for (const wrong of [null, {}, { position, san: "<b>" }, { position: "x", san: "d5" }, { position }]) {
    assert.equal((await send(wrong)).status, 400, JSON.stringify(wrong));
  }
  assert.deepEqual(await (await send({ position, san: null })).json(), { mains: {} });
});

test("the Watches are what the Player chose last", async () => {
  const env = openingsEnv();
  const send = (body, method = "PUT") =>
    worker.fetch(new Request("https://site.example/api/watches", { method, body: JSON.stringify(body) }), env);
  const stored = async () => (await worker.fetch(get("/api/watches"), env)).json();
  assert.deepEqual(await stored(), { watches: null, waiting: null });
  const chosen = { watches: [{ opening: "abc-1" }, { name: "King's Indian Defense", colour: "black" }], waiting: 3 };
  assert.deepEqual(await (await send({ ...chosen, more: 1 })).json(), chosen);
  assert.deepEqual(await stored(), chosen);
  assert.equal((await send({ watches: [], waiting: null })).status, 200);
  const wrong = [
    null, {}, { watches: null, waiting: null }, { ...chosen, waiting: 0 }, { ...chosen, waiting: 21 },
    { watches: [null], waiting: 5 }, { watches: [{ opening: "../x" }], waiting: 5 },
    { watches: [{ name: " ", colour: "white" }], waiting: 5 }, { watches: [{ name: "Catalan", colour: "red" }], waiting: 5 },
    { watches: Array(31).fill({ opening: "a" }), waiting: 5 },
  ];
  for (const body of wrong) assert.equal((await send(body)).status, 400, JSON.stringify(body));
  assert.equal((await send(chosen, "POST")).status, 405);
  assert.deepEqual(await stored(), { watches: [], waiting: null });
});

test("the Wishes are at most ten ids of games", async () => {
  const env = openingsEnv();
  const send = (body, method = "PUT") =>
    worker.fetch(new Request("https://site.example/api/wishes", { method, body: JSON.stringify(body) }), env);
  const stored = async () => (await worker.fetch(get("/api/wishes"), env)).json();
  assert.deepEqual(await stored(), { games: [] });
  assert.deepEqual(await (await send({ games: ["AbCd1234"], more: 1 })).json(), { games: ["AbCd1234"] });
  for (const body of [null, {}, { games: "AbCd1234" }, { games: ["short"] }, { games: ["../../ab"] }, { games: [1] }, { games: Array(11).fill("AbCd1234") }]) {
    assert.equal((await send(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await send({ games: [] }, "POST")).status, 405);
  assert.deepEqual(await stored(), { games: ["AbCd1234"] });
});

test("the Followed Players are at most thirty names", async () => {
  const env = openingsEnv();
  const send = (body, method = "PUT") =>
    worker.fetch(new Request("https://site.example/api/players", { method, body: JSON.stringify(body) }), env);
  const stored = async () => (await worker.fetch(get("/api/players"), env)).json();
  assert.deepEqual(await stored(), { names: [] });
  assert.deepEqual(await (await send({ names: ["Ann Example"], more: 1 })).json(), { names: ["Ann Example"] });
  for (const body of [null, {}, { names: "Ann" }, { names: [" "] }, { names: [1] }, { names: ["x".repeat(500)] }, { names: Array(31).fill("Ann") }]) {
    assert.equal((await send(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await send({ names: [] }, "POST")).status, 405);
  assert.deepEqual(await stored(), { names: ["Ann Example"] });
});

test("the Favourites are added and taken away one by one", async () => {
  const env = openingsEnv();
  const send = (number, method, body) =>
    worker.fetch(new Request(`https://site.example/api/favourites${number}`, { method, body: body && JSON.stringify(body) }), env);
  const stored = async () => (await (await worker.fetch(get("/api/favourites"), env)).json()).games;
  const game = { number: "123", time: 1_798_000_000, colour: "white", opponent: "Opp", outcome: "win", opening: "", kind: "blitz" };
  assert.deepEqual(await stored(), []);
  assert.deepEqual(await (await send("/123", "PUT", { ...game, more: 1 })).json(), game);
  await send("/demo-8", "PUT", { ...game, number: "demo-8" });
  assert.deepEqual(await stored(), [game, { ...game, number: "demo-8" }]);
  const wrong = [
    null, {}, { ...game, number: "124" }, { ...game, time: "now" }, { ...game, colour: "red" }, { ...game, outcome: "won" },
    { ...game, opponent: "" }, { ...game, opponent: "x".repeat(101) }, { ...game, opening: null }, { ...game, kind: "chess960" },
  ];
  for (const body of wrong) assert.equal((await send("/123", "PUT", body)).status, 400, JSON.stringify(body));
  assert.equal((await send("/a%20b", "PUT", game)).status, 400);
  assert.equal((await send("", "PUT", game)).status, 405);
  assert.equal((await send("/123", "POST", game)).status, 405);
  assert.equal((await send("/123", "DELETE")).status, 200);
  assert.deepEqual(await stored(), [{ ...game, number: "demo-8" }]);
});

test("the Favourite Openings are added and taken away one by one", async () => {
  const env = openingsEnv();
  const send = (body, method = "POST") =>
    worker.fetch(new Request("https://site.example/api/favourite-openings", { method, body: JSON.stringify(body) }), env);
  const stored = async () => (await (await worker.fetch(get("/api/openings"), env)).json()).favourites;
  await send({ id: "mine", favourite: true });
  assert.deepEqual(await (await send({ id: "games-abc", favourite: true })).json(), { favourites: ["mine", "games-abc"] });
  await send({ id: "mine", favourite: true });
  assert.deepEqual(await stored(), ["games-abc", "mine"]);
  await send({ id: "games-abc", favourite: false });
  assert.deepEqual(await stored(), ["mine"]);
  for (const body of [null, {}, { id: "mine" }, { id: "A b", favourite: true }, { id: 5, favourite: true }, { id: "mine", favourite: 1 }]) {
    assert.equal((await send(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await send({ id: "mine", favourite: true }, "PUT")).status, 405);
  for (let i = 1; i < 300; i += 1) assert.equal((await send({ id: `o${i}`, favourite: true })).status, 200);
  assert.equal((await send({ id: "one-more", favourite: true })).status, 400);
  assert.equal((await send({ id: "mine", favourite: true })).status, 200); // one that is there already
});

test("there is room for 500 Favourites", async () => {
  const env = openingsEnv();
  const send = (number) => {
    const game = { number, time: 1, colour: "black", opponent: "Opp", outcome: "loss", opening: "", kind: "rapid" };
    return worker.fetch(new Request(`https://site.example/api/favourites/${number}`, { method: "PUT", body: JSON.stringify(game) }), env);
  };
  for (let i = 0; i < 500; i += 1) assert.equal((await send(`${i}`)).status, 200);
  assert.equal((await send("500")).status, 400);
  assert.equal((await send("7")).status, 200); // one that is there already
});

test("a Model Game can be in the Practice Log", async () => {
  const env = openingsEnv();
  const entry = { level: 2, at: 1, right: 1, wrong: 0, first: 1 };
  const send = (key) =>
    worker.fetch(new Request("https://site.example/api/practice", { method: "POST", body: JSON.stringify({ [key]: entry }) }), env);
  assert.equal((await send("model:baRcYKhe")).status, 200);
  assert.equal((await send("quick:54e1e3fd-24")).status, 200);
  assert.equal((await send("guess:baRcYKhe-21")).status, 200);
  for (const key of ["guess", "guess:baRcYKhe", "guess:baRcYKhe-x", "guess:a-1-2", "guess:a-1:2", "model:", "model:a b", "model:a:b", "win:baRcYKhe", "quick:A_b"]) assert.equal((await send(key)).status, 400, key);
});

test("the Practice Log keeps the newest entry of each line and exercise", async () => {
  const env = openingsEnv();
  const send = (body) =>
    worker.fetch(new Request("https://site.example/api/practice", { method: "POST", body: JSON.stringify(body) }), env);
  const stored = async () => (await (await worker.fetch(get("/api/practice"), env)).json()).log;
  assert.deepEqual(await stored(), {});
  const entry = { level: 2, at: 1_798_000_000_000, right: 1, wrong: 0 };
  const line = "line:black:e4 c6";
  assert.equal((await send({ [line]: entry, "win:ab12cd34": { ...entry, extra: "x" } })).status, 200);
  assert.deepEqual(await stored(), { [line]: entry, "win:ab12cd34": entry });
  const lesson = "lesson:white:rnbqkbnr/pppp1ppp/4p3/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq";
  assert.equal((await send({ [lesson]: entry })).status, 200);
  assert.deepEqual((await stored())[lesson], entry);
  await send({ [line]: { ...entry, level: 3, first: 5 } });
  assert.deepEqual((await stored())[line], { ...entry, level: 3, first: 5 });
  // The openings are listed without it.
  assert.deepEqual((await (await worker.fetch(get("/api/openings"), env)).json()).openings, []);

  for (const wrong of [
    {},
    [entry],
    { [line]: { ...entry, level: 7 } },
    { [line]: { ...entry, at: "now" } },
    { [line]: { ...entry, first: -1 } },
    { "line:black:e4 zz": entry },
    { "line:red:e4": entry },
    { [lesson.replace("white", "red")]: entry },
    { "lesson:white:e4 e6": entry },
    { "win:<b>": entry },
    { "other:ab12": entry },
    { "win:ab12:e4": entry },
  ]) {
    assert.equal((await send(wrong)).status, 400, JSON.stringify(wrong));
  }
  assert.equal(Object.keys(await stored()).length, 3);
});

test("a save on top of an old version is refused and changes nothing", async () => {
  const env = openingsEnv();
  await worker.fetch(put(OPENING), env);
  assert.equal((await worker.fetch(put({ ...OPENING, name: "Old tab" }), env)).status, 409);
  const { openings } = await (await worker.fetch(get("/api/openings"), env)).json();
  assert.equal(openings[0].name, "Caro-Kann");
  // One deleted elsewhere doesn't come back either.
  assert.equal((await worker.fetch(put({ ...OPENING, id: "gone", version: 3 }, "gone"), env)).status, 409);
});

test("only well-formed Saved Openings are stored", async () => {
  const env = openingsEnv();
  const bad = [
    "not json",
    "null",
    { ...OPENING, id: "other" },
    { ...OPENING, name: "  " },
    { ...OPENING, name: "x".repeat(101) },
    { ...OPENING, colour: "red" },
    { ...OPENING, lines: [{ id: "l1", name: "", moves: ["<img>"] }] },
    { ...OPENING, lines: [{ id: '"><b', name: "", moves: ["e4"] }] },
    { ...OPENING, lines: [{ id: "l1", name: "", moves: [] }] },
    { ...OPENING, notes: { "<b>": "x" } },
    { ...OPENING, names: { "e4 c6": "" } },
    { ...OPENING, names: { "<b>": "x" } },
    { ...OPENING, names: [] },
    { ...OPENING, notes: { e4: "x".repeat(1001) } },
  ];
  for (const body of bad) {
    assert.equal((await worker.fetch(put(body), env)).status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal((await worker.fetch(put("x".repeat(300_001)), env)).status, 413);
  assert.equal((await worker.fetch(put(OPENING, "BAD_ID"), env)).status, 400);
  assert.equal((await worker.fetch(post("/api/openings"), env)).status, 405);
  assert.equal((await worker.fetch(post("/api/openings/caro"), env)).status, 405);
});

test("another player's games are passed on from chess.com, and nothing else is", async (t) => {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    asked.push(url);
    return url.includes("nobody") ? new Response("", { status: 404 }) : new Response('{"games":[]}');
  });
  const ask = (query) => worker.fetch(get(`/api/player-games?${query}`), {});
  assert.deepEqual(await (await ask("name=Ann-1&month=2026/12")).json(), { games: [] });
  assert.equal((await ask("name=nobody")).status, 404);
  assert.deepEqual(asked, [
    "https://api.chess.com/pub/player/ann-1/games/2026/12",
    "https://api.chess.com/pub/player/nobody/games/archives",
  ]);
  for (const query of ["", "name=a/b", "name=ann&month=../x"]) assert.equal((await ask(query)).status, 400);
  assert.equal(asked.length, 2);
});

// ---------------------------------------------------------------------------------------
// The Site Password

// The hash of "abcde-fghij", as in tests/test_site_password.py.
const HASH = "72399361da6a7754fec986dca5b7cbaf1c810a28ded4abaf56b2106d06cb78b0";
const LOCKED = { ...ENV, PASSWORD_HASH: HASH };

const typed = (password, path = "/", env = LOCKED) =>
  worker.fetch(
    new Request(`https://site.example${path}`, { method: "POST", body: new URLSearchParams({ password }) }),
    env,
  );
const withHeader = (path, headers, env = LOCKED) =>
  worker.fetch(new Request(`https://site.example${path}`, { headers }), env);
const cookieOf = (response) => response.headers.get("set-cookie").split(";")[0];

test("without logging in, nothing but the login page comes out", async () => {
  const untouched = { fetch: () => assert.fail("a file or the storage was asked for") };
  const env = { ...LOCKED, ASSETS: untouched, OPENINGS: { get: () => untouched, idFromName: () => "" } };
  globalThis.fetch = () => assert.fail("another site was asked");
  const paths = ["/", "/index.html", "/games.json", "/openings", "/boards/a.svg", "/nav.js", "//games.json", "/%61pi/openings"];
  for (const path of paths) {
    for (const method of ["GET", "HEAD", "PUT", "POST", "DELETE"]) {
      const response = await worker.fetch(new Request(`https://site.example${path}`, { method }), env);
      assert.equal(response.status, 401, `${method} ${path}`);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
  }
  for (const path of ["/api/openings", "/api/practice", "/api/game?id=abcdef", "/api/fetch-status", "/api/player-games?name=a"]) {
    const response = await worker.fetch(get(path), env);
    assert.equal(response.status, 401, path);
    assert.equal((await response.json()).state, "logged-out");
  }
  assert.equal((await worker.fetch(post("/api/fetch-games"), env)).status, 401);
});

test("the right password opens the page that was asked for, and the cookie keeps it open", async () => {
  const response = await typed(" Abcde Fghij ", "/line-ab12.html?x=1");
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "https://site.example/line-ab12.html?x=1");
  assert.match(response.headers.get("set-cookie"), /; HttpOnly; Secure; SameSite=Lax$/);
  const page = await withHeader("/games.json", { cookie: `other=1; ${cookieOf(response)}` });
  assert.equal(await page.text(), "static file");
});

test("the login never leads to another website", async () => {
  const response = await typed("abcde-fghij", "//other.example/");
  assert.equal(new URL(response.headers.get("location")).host, "site.example");
});

test("a wrong password is refused", async () => {
  for (const password of ["", "abcde-fghik", HASH, "x".repeat(300)]) {
    const response = await typed(password);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.match(await response.text(), /That isn't the password/);
  }
});

test("a cookie that is changed, too old or from an earlier password doesn't count", async () => {
  const cookie = cookieOf(await typed("abcde-fghij"));
  const [until, signature] = cookie.slice("login=".length).split(".");
  for (const bad of [`login=${Number(until) + 1}.${signature}`, `login=${until}.${"0".repeat(64)}`, `login=${until}.`, "login="]) {
    assert.equal((await withHeader("/", { cookie: bad })).status, 401, bad);
  }
  assert.equal((await withHeader("/", { cookie }, { ...LOCKED, PASSWORD_HASH: "ab".repeat(32) })).status, 401);
  const now = Date.now;
  Date.now = () => now() + 181 * 86_400_000;
  try {
    assert.equal((await withHeader("/", { cookie })).status, 401);
  } finally {
    Date.now = now;
  }
});

test("the nightly job gets in with the hash", async () => {
  assert.equal((await withHeader("/games.json", { authorization: `Bearer ${HASH}` })).status, 200);
  assert.equal((await withHeader("/games.json", { authorization: `Bearer ${"0".repeat(64)}` })).status, 401);
});

test("a login form that is too long is refused without reading all of it", async () => {
  let sent = 0;
  const body = new ReadableStream({
    pull(controller) {
      sent += 1;
      if (sent > 1000) controller.close();
      else controller.enqueue(new Uint8Array(1024).fill(97));
    },
  });
  const request = new Request("https://site.example/", { method: "POST", body, duplex: "half" });
  assert.equal((await worker.fetch(request, LOCKED)).status, 401);
  assert.ok(sent < 20, `${sent} KB were read`);
});

// ---------------------------------------------------------------------------------------
// Protection in the browser

test("every answer carries the safety headers, whoever asks and whatever for", async () => {
  const login = await typed("abcde-fghij");
  const cookie = cookieOf(login);
  const answers = {
    "login page": await worker.fetch(get("/"), LOCKED),
    "login": login,
    "refusal": await worker.fetch(get("/api/openings"), LOCKED),
    "file": await withHeader("/games.json", { cookie }),
    "open website": await worker.fetch(get("/api/fetch-status"), { ...ENV, GITHUB_TOKEN: "" }),
  };
  for (const [name, { headers }] of Object.entries(answers)) {
    const policy = headers.get("content-security-policy");
    assert.match(policy, /default-src 'self'/, name);
    assert.match(policy, /frame-ancestors 'none'/, name);
    assert.doesNotMatch(policy, /https?:/, `${name}: no other website is needed, not even for the font`);
    assert.doesNotMatch(/script-src[^;]*/.exec(policy)[0], /unsafe-inline|'unsafe-eval'|https?:|\*/, name);
    assert.equal(headers.get("x-content-type-options"), "nosniff", name);
  }
});

test("a file keeps its own status and headers", async () => {
  const file = new Response(null, { status: 304, headers: { etag: '"a"' } });
  const response = await worker.fetch(get("/games.json"), { ...ENV, ASSETS: { fetch: async () => file } });
  assert.equal(response.status, 304);
  assert.equal(response.headers.get("etag"), '"a"');
});

test("another website can't change anything through a browser that is logged in", async () => {
  const env = { ...openingsEnv(), PASSWORD_HASH: HASH };
  const cookie = cookieOf(await typed("abcde-fghij"));
  const save = (origin) =>
    worker.fetch(
      new Request("https://site.example/api/openings/caro", {
        method: "PUT", body: JSON.stringify(OPENING), headers: { cookie, ...(origin && { origin }) },
      }),
      env,
    );
  for (const origin of ["https://other.example", "https://site.example.other.example", "http://site.example", "null"]) {
    assert.equal((await save(origin)).status, 403, origin);
  }
  assert.equal((await save("https://site.example")).status, 200);
});
