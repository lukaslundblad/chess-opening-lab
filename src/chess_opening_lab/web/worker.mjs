// The Cloudflare Worker in front of the website: serves the static files, lets the page's
// "Fetch new Games" button count the Games waiting on chess.com and start the update job on
// GitHub, and stores the Player's Saved Openings (see docs/adr/0006).
// The GitHub token is a Cloudflare secret (GITHUB_TOKEN), never part of the page
// (see docs/adr/0005). With a Site Password, all of it is only for who is logged in
// (see docs/adr/0016).

const API = "https://api.github.com";
// A new fetch is refused while one runs or for a few minutes after one started.
const MIN_SECONDS_BETWEEN_FETCHES = 600;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function github(env, path, init = {}) {
  return fetch(`${API}/repos/${env.REPOSITORY}${path}`, {
    ...init,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "user-agent": "chess-opening-lab",
      "x-github-api-version": "2022-11-28",
    },
  });
}

async function latestRun(env) {
  const response = await github(env, `/actions/workflows/${env.WORKFLOW}/runs?per_page=1`);
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const runs = (await response.json()).workflow_runs;
  return runs.length ? runs[0] : null;
}

async function fetchGames(env, nowMs) {
  if (!env.GITHUB_TOKEN) return json({ state: "not-set-up" }, 503);
  const run = await latestRun(env);
  if (run && run.status !== "completed") return json({ state: "running" });
  if (run && run.event === "workflow_dispatch") {
    const age = (nowMs - Date.parse(run.created_at)) / 1000;
    if (age < MIN_SECONDS_BETWEEN_FETCHES) return json({ state: "running" });
  }
  const response = await github(env, `/actions/workflows/${env.WORKFLOW}/dispatches`, {
    method: "POST",
    body: JSON.stringify({ ref: "main", inputs: { quick: "true" } }),
  });
  if (!response.ok) return json({ state: "error", github: response.status }, 502);
  return json({ state: "started" });
}

async function fetchStatus(env) {
  if (!env.GITHUB_TOKEN) return json({ state: "not-set-up" }, 503);
  const run = await latestRun(env);
  if (!run) return json({ status: "none" });
  // The run's steps, so the page can show which one is going.
  let steps = [];
  const response = await github(env, `/actions/runs/${run.id}/jobs`);
  if (response.ok) {
    const job = (await response.json()).jobs?.[0];
    steps = (job?.steps || []).map((step) => ({
      name: step.name,
      status: step.status,
      started_at: step.started_at,
      completed_at: step.completed_at,
    }));
  }
  return json({
    status: run.status,
    conclusion: run.conclusion,
    started: run.created_at,
    finished: run.status === "completed" ? run.updated_at : null,
    steps,
  });
}

// chess.com's public API: how many Games ended after `since` (Unix seconds). Only standard
// chess counts, as in games.py.
const CHESS_COM = "https://api.chess.com/pub/player";
const TIME_CLASSES = new Set(["bullet", "blitz", "rapid", "daily"]);
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

async function chessCom(url) {
  const response = await fetch(url, { headers: { "user-agent": "chess-opening-lab" } });
  if (!response.ok) throw new Error(`chess.com answered ${response.status}`);
  return response.json();
}

async function newGames(env, since) {
  const player = env.PLAYER.toLowerCase();
  const { archives } = await chessCom(`${CHESS_COM}/${player}/games/archives`);
  const sinceMonth = new Date(since * 1000).toISOString().slice(0, 7).replace("-", "/");
  const months = archives.filter((url) => url.slice(-7) >= sinceMonth);
  let count = 0;
  for (const url of months) {
    const { games } = await chessCom(url);
    count += games.filter(
      (g) =>
        g.end_time > since &&
        g.rules === "chess" &&
        TIME_CLASSES.has(g.time_class) &&
        (!g.initial_setup || g.initial_setup === START),
    ).length;
  }
  return json({ count });
}

// One of the Player's newest Games by the id in its chess.com link, for a Game that isn't on
// the site yet. chess.com has no public way to ask for a single game, so this looks through
// the two newest months.
// What chess.com's public list says about any player: their months, or one month's games. It is
// passed on unread, because a busy month is too much for the free plan's time to work with.
async function playerGames(name, month) {
  if (!/^[\w-]{1,40}$/.test(name) || (month && !/^\d{4}\/\d{2}$/.test(month))) {
    return json({ message: "That name can't be on chess.com." }, 400);
  }
  const url = `${CHESS_COM}/${name.toLowerCase()}/games/${month || "archives"}`;
  const response = await fetch(url, { headers: { "user-agent": "chess-opening-lab" } });
  if (!response.ok) return json({ message: "Not found." }, response.status === 404 ? 404 : 502);
  return new Response(response.body, { headers: { "content-type": "application/json" } });
}

async function findGame(env, id) {
  const { archives } = await chessCom(`${CHESS_COM}/${env.PLAYER.toLowerCase()}/games/archives`);
  for (const url of archives.slice(-2).reverse()) {
    const { games } = await chessCom(url);
    const game = games.find((g) => g.uuid === id || g.url.endsWith(`/${id}`));
    if (game && game.rules === "chess") return json({ pgn: game.pgn });
  }
  return json({ message: "Not among the newest Games." }, 404);
}

// ---------------------------------------------------------------------------------------
// Saved Openings

const MAX_OPENINGS = 200;
const MAX_LINES = 200;
const MAX_MOVES = 120;
const MAX_NAME = 100;
const MAX_NOTE = 1000;
const MAX_BODY = 300_000;
const ID = /^[a-z0-9-]{1,40}$/;
const SAN = /^(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#]?$/;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value, max) => typeof value === "string" && value.length <= max;
const areMoves = (moves) =>
  Array.isArray(moves) && moves.length <= MAX_MOVES && moves.every((m) => isText(m, 10) && SAN.test(m));

// A Saved Opening with only the known fields, or null if something in it is wrong. Whether the
// moves are legal is checked by the page, which has the rules of chess.
function validOpening(value, id) {
  if (!isObject(value) || value.id !== id || !Number.isInteger(value.version)) return null;
  if (!isText(value.name, MAX_NAME) || !value.name.trim()) return null;
  if (value.colour !== "white" && value.colour !== "black") return null;
  if (!Array.isArray(value.lines) || value.lines.length > MAX_LINES || !isObject(value.notes)) return null;
  for (const line of value.lines) {
    if (!isObject(line) || !isText(line.id, 40) || !ID.test(line.id)) return null;
    if (!isText(line.name, MAX_NAME) || !areMoves(line.moves) || !line.moves.length) return null;
  }
  for (const [moves, note] of Object.entries(value.notes)) {
    if (!isText(note, MAX_NOTE) || (moves && !areMoves(moves.split(" ")))) return null;
  }
  const { names } = value;
  if (names !== undefined && !isObject(names)) return null;
  for (const [moves, name] of Object.entries(names ?? {})) {
    if (!isText(name, MAX_NAME) || !name.trim() || !areMoves(moves.split(" "))) return null;
  }
  return {
    id,
    version: value.version,
    name: value.name.trim(),
    colour: value.colour,
    lines: value.lines.map((line) => ({ id: line.id, name: line.name, moves: line.moves })),
    names,
    notes: value.notes,
  };
}

// The Frequent Openings and lines the Player deleted: an opening's id, or "colour:moves".
const MAX_REMOVED = 1000;
const isRemoved = (entry) => {
  if (!isText(entry, 1000)) return false;
  const [colour, moves] = entry.split(":");
  return moves === undefined
    ? ID.test(entry)
    : (colour === "white" || colour === "black") && entry === `${colour}:${moves}` && areMoves(moves.split(" "));
};

// The Practice log: one entry per line or exercise, with how well the Player knows it.
const MAX_ENTRIES = 5000;
const MAX_LOG_BATCH = 100;
const isCount = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

const MODEL_ID = /^[A-Za-z0-9]{1,20}$/;

function isLogKey(key) {
  if (!isText(key, 1000)) return false;
  const [kind, name, moves] = key.split(":");
  // A Lesson of a frequent line is known by the position it starts from.
  if (kind === "lesson") {
    return key === `lesson:${name}:${moves}` && /^(white|black)$/.test(name) && POSITION.test(moves);
  }
  if (kind === "line") {
    return key === `line:${name}:${moves}` && /^(white|black)$/.test(name) && areMoves(moves.split(" "));
  }
  // A Model Game has the id that Lichess gave it, with capitals.
  if (kind === "model") return key === `model:${name}` && MODEL_ID.test(name);
  // A Recall is the game and the ply of the move.
  if (kind === "guess") {
    const [game, ply] = (name ?? "").split("-");
    return key === `guess:${game}-${ply}` && MODEL_ID.test(game) && /^\d{1,3}$/.test(ply);
  }
  return key === `${kind}:${name}` && /^(win|mistake|quick)$/.test(kind) && ID.test(name);
}

// An entry with only the known fields, or null if something in it is wrong.
function logEntry(value) {
  if (!isObject(value)) return null;
  const { level, at, right, wrong, first } = value;
  if (!isCount(level, 6) || !isCount(at, 1e14) || !isCount(right, 1e6) || !isCount(wrong, 1e6)) return null;
  if (first === undefined) return { level, at, right, wrong }; // from a page of before it existed
  return isCount(first, 1e14) ? { level, at, right, wrong, first } : null;
}

// The Main Moves: a position as the pieces, the side to move and castling, and a move.
const MAX_MAINS = 500;
const POSITION = /^[pnbrqkPNBRQK1-8/]{15,80} [wb] (-|[KQkq]{1,4})$/;

// The Watches: the Saved Openings and the named openings in which the Player follows what top
// players do, and how many Model Games wait at a time. Both are null until the Player chooses.
const MAX_WATCHES = 30;
const MAX_WAITING = 20;

function validWatches(value) {
  if (!isObject(value) || !Array.isArray(value.watches) || value.watches.length > MAX_WATCHES) return null;
  const { waiting } = value;
  if (waiting !== null && (!isCount(waiting, MAX_WAITING) || !waiting)) return null;
  const watches = value.watches.map((watch) => {
    if (!isObject(watch)) return null;
    const { opening, name, colour } = watch;
    if (opening !== undefined) return isText(opening, 40) && ID.test(opening) ? { opening } : null;
    return isText(name, MAX_NAME) && name.trim() && /^(white|black)$/.test(colour) ? { name, colour } : null;
  });
  return watches.every(Boolean) ? { watches, waiting } : null;
}

// The Wishes: the ids of the top players' games that the Player asked comments for.
const MAX_WISHES = 10;
const GAME_ID = /^[A-Za-z0-9]{8}$/;
const isWishes = (games) => games.length <= MAX_WISHES && games.every((id) => isText(id, 8) && GAME_ID.test(id));

// The Followed Players, by the names that the tournaments give them.
const MAX_PLAYERS = 30;
const isPlayers = (names) => names.length <= MAX_PLAYERS && names.every((name) => isText(name, MAX_NAME) && name.trim());

// The Favourites: the Games the Player saved, by the number in their chess.com link.
const MAX_FAVOURITES = 500;
const GAME_NUMBER = /^[\w-]{1,40}$/;

// A Favourite with only the known fields, or null if something in it is wrong.
function validFavourite(value, number) {
  if (!isObject(value) || value.number !== number) return null;
  const { time, colour, opponent, outcome, opening, kind } = value;
  if (!isCount(time, 1e11) || !["white", "black"].includes(colour) || !["win", "loss", "draw"].includes(outcome)) return null;
  if (!isText(opponent, MAX_NAME) || !opponent || !isText(opening, 200) || !TIME_CLASSES.has(kind)) return null;
  return { number, time, colour, opponent, outcome, opening, kind };
}

// The Favourite Openings: the ids of the ones the Player put at the top of My openings. A
// Frequent Opening can be one without being stored itself.
const MAX_FAVOURITE_OPENINGS = 300;

// The one Durable Object that holds every Saved Opening, one stored value each, and what the
// Player deleted from the Frequent Openings (see docs/adr/0008). It also holds the Practice log
// (see docs/adr/0010), the Main Moves, the Favourites, the Favourite Openings, and the Watches, Wishes and Followed
// Players (see docs/adr/0021). `version`
// counts the saves, so a page with an old copy can't overwrite a newer one.
export class OpeningsStore {
  constructor(ctx) {
    this.storage = ctx.storage;
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/removed-openings") return this.changeRemoved(request);
    if (pathname === "/api/practice") return this.practiceLog(request);
    if (pathname === "/api/main-moves") return this.mainMoves(request);
    if (pathname === "/api/watches") return this.watches(request);
    if (pathname === "/api/wishes") return this.list(request, "wishes", "games", isWishes);
    if (pathname === "/api/players") return this.list(request, "players", "names", isPlayers);
    if (pathname === "/api/favourite-openings") return this.favouriteOpenings(request);
    if (/^\/api\/favourites(\/|$)/.test(pathname)) return this.favourites(request, pathname);
    const id = pathname.slice("/api/openings".length).replace(/^\//, "");
    if (!id) {
      if (request.method !== "GET") return json({ message: "Not allowed." }, 405);
      const openings = [...(await this.storage.list({ prefix: "opening:" })).values()];
      const [removed, favourites] = [await this.storage.get("removed"), await this.storage.get("favourite-openings")];
      return json({ openings, removed: removed ?? [], favourites: favourites ?? [] });
    }
    if (!ID.test(id)) return json({ message: "That address is wrong." }, 400);
    const key = `opening:${id}`;
    if (request.method === "DELETE") {
      await this.storage.delete(key);
      return json({ deleted: id });
    }
    if (request.method !== "PUT") return json({ message: "Not allowed." }, 405);
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ message: "The opening is too big." }, 413);
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Handled as an opening that can't be read.
    }
    const opening = validOpening(parsed, id);
    if (!opening) return json({ message: "The opening couldn't be read." }, 400);
    const stored = await this.storage.get(key);
    if ((stored?.version ?? 0) !== opening.version) {
      return json({ message: "It was changed somewhere else." }, 409);
    }
    if (!stored && (await this.storage.list({ prefix: "opening:" })).size >= MAX_OPENINGS) {
      return json({ message: `There is room for ${MAX_OPENINGS} openings.` }, 400);
    }
    opening.version += 1;
    // A page that was open since before Variations had names doesn't send any.
    opening.names ??= stored?.names ?? {};
    await this.storage.put(key, opening);
    return json(opening);
  }

  // GET is the whole log, and POST puts in the entries it is sent: { key: entry }.
  async practiceLog(request) {
    const prefix = "practice:";
    const stored = await this.storage.list({ prefix });
    if (request.method === "GET") {
      return json({ log: Object.fromEntries([...stored].map(([key, entry]) => [key.slice(prefix.length), entry])) });
    }
    if (request.method !== "POST") return json({ message: "Not allowed." }, 405);
    const sent = await request.json().catch(() => null);
    const entries = isObject(sent) ? Object.entries(sent).map(([key, value]) => [key, logEntry(value)]) : [];
    if (!entries.length || entries.length > MAX_LOG_BATCH || !entries.every(([key, entry]) => entry && isLogKey(key))) {
      return json({ message: "That couldn't be read." }, 400);
    }
    const added = entries.filter(([key]) => !stored.has(`${prefix}${key}`)).length;
    if (stored.size + added > MAX_ENTRIES) return json({ message: "The Practice log is full." }, 400);
    for (const [key, entry] of entries) await this.storage.put(`${prefix}${key}`, entry);
    return json({ stored: entries.length });
  }

  // GET is every Main Move, and POST { position, san } sets one, or forgets it without a move.
  async mainMoves(request) {
    const mains = (await this.storage.get("mains")) ?? {};
    if (request.method === "GET") return json({ mains });
    if (request.method !== "POST") return json({ message: "Not allowed." }, 405);
    const { position, san } = (await request.json().catch(() => null)) ?? {};
    if (!isText(position, 100) || !POSITION.test(position) || (san !== null && !areMoves([san]))) {
      return json({ message: "That couldn't be read." }, 400);
    }
    if (san === null) delete mains[position];
    else mains[position] = san;
    if (Object.keys(mains).length > MAX_MAINS) return json({ message: "There are too many main moves." }, 400);
    await this.storage.put("mains", mains);
    return json({ mains });
  }

  // GET is what the Player chose, and PUT { watches, waiting } replaces it.
  async watches(request) {
    if (request.method === "GET") return json((await this.storage.get("watches")) ?? { watches: null, waiting: null });
    if (request.method !== "PUT") return json({ message: "Not allowed." }, 405);
    const chosen = validWatches(await request.json().catch(() => null));
    if (!chosen) return json({ message: "That couldn't be read." }, 400);
    await this.storage.put("watches", chosen);
    return json(chosen);
  }

  // GET is every Favourite, PUT /api/favourites/<number> adds one, and DELETE takes it away.
  async favourites(request, pathname) {
    const number = pathname.slice("/api/favourites".length).replace(/^\//, "");
    const prefix = "favourite:";
    if (!number) {
      if (request.method !== "GET") return json({ message: "Not allowed." }, 405);
      return json({ games: [...(await this.storage.list({ prefix })).values()] });
    }
    if (!GAME_NUMBER.test(number)) return json({ message: "That address is wrong." }, 400);
    const key = `${prefix}${number}`;
    if (request.method === "DELETE") {
      await this.storage.delete(key);
      return json({ deleted: number });
    }
    if (request.method !== "PUT") return json({ message: "Not allowed." }, 405);
    const game = validFavourite(await request.json().catch(() => null), number);
    if (!game) return json({ message: "The game couldn't be read." }, 400);
    const stored = await this.storage.list({ prefix });
    if (!stored.has(key) && stored.size >= MAX_FAVOURITES) {
      return json({ message: `There is room for ${MAX_FAVOURITES} favourite games.` }, 400);
    }
    await this.storage.put(key, game);
    return json(game);
  }

  // POST { id, favourite } adds one Favourite Opening or takes it away. GET /api/openings has them all.
  async favouriteOpenings(request) {
    if (request.method !== "POST") return json({ message: "Not allowed." }, 405);
    const { id, favourite } = (await request.json().catch(() => null)) ?? {};
    if (!isText(id, 40) || !ID.test(id) || typeof favourite !== "boolean") {
      return json({ message: "That couldn't be read." }, 400);
    }
    const others = ((await this.storage.get("favourite-openings")) ?? []).filter((other) => other !== id);
    const favourites = favourite ? [...others, id] : others;
    if (favourites.length > MAX_FAVOURITE_OPENINGS) {
      return json({ message: `There is room for ${MAX_FAVOURITE_OPENINGS} favourite openings.` }, 400);
    }
    await this.storage.put("favourite-openings", favourites);
    return json({ favourites });
  }

  // A stored list: GET is { [field]: the list }, and PUT with the same replaces it.
  async list(request, key, field, isValid) {
    if (request.method === "GET") return json({ [field]: (await this.storage.get(key)) ?? [] });
    if (request.method !== "PUT") return json({ message: "Not allowed." }, 405);
    const list = (await request.json().catch(() => null))?.[field];
    if (!Array.isArray(list) || !isValid(list)) return json({ message: "That couldn't be read." }, 400);
    await this.storage.put(key, list);
    return json({ [field]: list });
  }

  // POST adds what the Player deleted, and DELETE forgets all of it.
  async changeRemoved(request) {
    if (request.method === "DELETE") {
      await this.storage.delete("removed");
      return json({ removed: [] });
    }
    if (request.method !== "POST") return json({ message: "Not allowed." }, 405);
    const added = await request.json().catch(() => null);
    if (!Array.isArray(added) || !added.every(isRemoved)) {
      return json({ message: "That couldn't be read." }, 400);
    }
    const stored = (await this.storage.get("removed")) ?? [];
    // The oldest are forgotten first: their lines have most likely gone out of use.
    const removed = [...new Set([...stored, ...added])].slice(-MAX_REMOVED);
    await this.storage.put("removed", removed);
    return json({ removed });
  }
}

// ---------------------------------------------------------------------------------------
// The login. PASSWORD_HASH is the hash of the Site Password (see site_password.py). Without it
// the website is open, so a copy of the project works before it is set up.

const LOGIN_SECONDS = 180 * 86_400;
const bytes = (text) => new TextEncoder().encode(text);
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

// A phone may add capitals or spaces, so those don't count.
const hashOf = async (password) =>
  hex(await crypto.subtle.digest("SHA-256", bytes(password.toLowerCase().replace(/[^a-z0-9]/g, ""))));

// A signature only this Worker can make. A new password makes every earlier one worthless.
async function sign(env, text) {
  const hmac = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", bytes(env.PASSWORD_HASH), hmac, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, bytes(text)));
}

// Compares signatures of the texts, so the time it takes says nothing about them.
const same = async (env, a, b) => (await sign(env, a)) === (await sign(env, b));

// The Player's browser has a cookie with the time it ends, signed. The nightly job sends the hash.
async function isLoggedIn(request, env) {
  const cookie = /(?:^|;\s*)login=(\d{1,12})\.([0-9a-f]{64})(?:;|$)/.exec(request.headers.get("cookie") ?? "");
  if (cookie && Number(cookie[1]) * 1000 > Date.now() && (await same(env, cookie[2], await sign(env, cookie[1])))) {
    return true;
  }
  const bearer = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "");
  return Boolean(bearer) && same(env, bearer[1], env.PASSWORD_HASH);
}

// Stands in for every page until the password is typed. It needs no other file, and says
// nothing about whose site it is.
const loginPage = (message = "") =>
  new Response(
    `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Log in</title>
<style>
  :root { color-scheme: dark; }
  body { background: #15171a; color: #eceae6; margin: 0; padding: 18vh 1.2rem; font: 16px/1.5 system-ui, sans-serif; }
  form { display: grid; gap: .7rem; max-width: 22rem; margin: 0 auto; }
  h1 { font-size: 1.8rem; margin: 0; }
  p { margin: 0; color: #ef6b5f; }
  input, button { font: inherit; min-height: 2.9rem; border-radius: 6px; padding: 0 .8rem; }
  input { background: #1e2125; color: inherit; border: 1px solid #737983; }
  button { background: #5cc77f; color: #10261a; font-weight: 600; border: 0; }
</style>
<form method="post">
<h1>Chess Opening Lab</h1>
<input type="text" name="username" value="chess" autocomplete="username" hidden>
<label for="password">Password</label>
<input type="password" id="password" name="password" autocomplete="current-password" required autofocus>
<button type="submit">Log in</button>
<p role="alert">${message}</p>
</form>
</html>
`,
    { status: 401, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );

// The login form is the only thing read from someone who isn't logged in, so it has to be short.
const MAX_LOGIN_BYTES = 4096;

// The text of a request, or null when it is longer than `max` bytes. It stops reading there.
async function shortText(request, max) {
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > max) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

// The form is sent to the address that was asked for, which then opens.
async function logIn(request, env, url) {
  const form = await shortText(request, MAX_LOGIN_BYTES).catch(() => null);
  const password = new URLSearchParams(form ?? "").get("password");
  if (!isText(password, 200) || !(await same(env, await hashOf(password), env.PASSWORD_HASH))) {
    return loginPage("That isn't the password. Try again.");
  }
  const until = String(Math.floor(Date.now() / 1000) + LOGIN_SECONDS);
  const cookie = `login=${until}.${await sign(env, until)}; Path=/; Max-Age=${LOGIN_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
  // Without the host, an address such as "//other.example" would lead away from the website.
  return new Response(null, { status: 303, headers: { location: `${url.origin}${url.pathname}${url.search}`, "set-cookie": cookie } });
}

// ---------------------------------------------------------------------------------------
// What every answer tells the browser (see docs/adr/0020)

// Only the website's own files may run, so text that ended up in a page as code would do
// nothing. The pages have styles of their own, and Stockfish is WebAssembly.
const CONTENT_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SAFETY_HEADERS = {
  "content-security-policy": CONTENT_POLICY,
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), geolocation=(), microphone=()",
  "referrer-policy": "same-origin",
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
};

function withSafetyHeaders(response) {
  const safe = new Response(response.body, response); // the answer for a file can't be changed
  for (const [name, value] of Object.entries(SAFETY_HEADERS)) safe.headers.set(name, value);
  return safe;
}

// Whether a page of another website sent this. Browsers always say where a change comes from,
// and the nightly job sends nothing.
function isFromElsewhere(request, url) {
  const origin = request.headers.get("origin");
  return !["GET", "HEAD"].includes(request.method) && origin !== null && origin !== url.origin;
}

async function respond(request, env) {
  const url = new URL(request.url);
  const isApi = url.pathname.startsWith("/api/");
  if (!env.PASSWORD_HASH || (await isLoggedIn(request, env))) {
    if (isApi && isFromElsewhere(request, url)) return json({ message: "Not allowed from another website." }, 403);
    return answer(request, env);
  }
  if (isApi) {
    return json({ state: "logged-out", message: "You are logged out. Reload the page to log in." }, 401);
  }
  return request.method === "POST" ? logIn(request, env, url) : loginPage();
}

export default {
  fetch: async (request, env) => withSafetyHeaders(await respond(request, env)),
};

async function answer(request, env) {
  const { pathname } = new URL(request.url);
  try {
    if (pathname === "/api/fetch-games") {
      if (request.method !== "POST") return json({ state: "error" }, 405);
      return await fetchGames(env, Date.now());
    }
    if (pathname === "/api/fetch-status") return await fetchStatus(env);
    if (pathname === "/api/new-games") {
      const since = Number(new URL(request.url).searchParams.get("since"));
      if (!Number.isFinite(since) || since <= 0) return json({ state: "error" }, 400);
      return await newGames(env, since);
    }
    if (pathname === "/api/player-games") {
      const { searchParams } = new URL(request.url);
      return await playerGames(searchParams.get("name") || "", searchParams.get("month") || "");
    }
    if (pathname === "/api/game") {
      const id = new URL(request.url).searchParams.get("id") || "";
      if (!/^[0-9a-f-]{6,40}$/.test(id)) return json({ state: "error" }, 400);
      return await findGame(env, id);
    }
    if (
      pathname === "/api/openings" ||
      pathname.startsWith("/api/openings/") ||
      pathname === "/api/removed-openings" ||
      pathname === "/api/favourite-openings" ||
      pathname === "/api/favourites" ||
      pathname.startsWith("/api/favourites/") ||
      pathname === "/api/practice" ||
      pathname === "/api/main-moves" ||
      pathname === "/api/watches" ||
      pathname === "/api/wishes" ||
      pathname === "/api/players"
    ) {
      return await env.OPENINGS.get(env.OPENINGS.idFromName("openings")).fetch(request);
    }
  } catch (error) {
    return json({ state: "error", message: String(error) }, 502);
  }
  return env.ASSETS.fetch(request);
}
