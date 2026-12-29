// What the Worker does on the real site, for the Demo: the same OpeningsStore, but its storage
// is the visitor's own browser. Nothing a visitor does leaves their browser.
import { OpeningsStore } from "./worker.mjs";

const PREFIX = "chess-opening-lab-demo:store:";
const SEEDED = "seeded";

const json = (body, status = 200) => Response.json(body, { status });

// The part of a Durable Object's storage that OpeningsStore uses, on top of localStorage.
export class BrowserStorage {
  constructor(items) {
    this.items = items;
  }

  async get(key) {
    const text = this.items.getItem(PREFIX + key);
    return text === null ? undefined : JSON.parse(text);
  }

  async put(key, value) {
    this.items.setItem(PREFIX + key, JSON.stringify(value));
  }

  async delete(key) {
    this.items.removeItem(PREFIX + key);
  }

  async list({ prefix }) {
    const keys = Array.from({ length: this.items.length }, (_, i) => this.items.key(i))
      .filter((key) => key.startsWith(PREFIX + prefix))
      .sort();
    return new Map(keys.map((key) => [key.slice(PREFIX.length), JSON.parse(this.items.getItem(key))]));
  }
}

// For a browser that doesn't let the page store anything: kept until the page is left.
export class MemoryItems {
  map = new Map();
  get length() {
    return this.map.size;
  }
  key = (i) => [...this.map.keys()][i];
  getItem = (key) => this.map.get(key) ?? null;
  setItem = (key, value) => void this.map.set(key, value);
  removeItem = (key) => void this.map.delete(key);
}

// What the made-up player had already saved and practised, on a visitor's first visit.
export async function seed(storage, start) {
  if (await storage.get(SEEDED)) return;
  for (const opening of start.openings) await storage.put(`opening:${opening.id}`, opening);
  for (const [key, entry] of Object.entries(start.practice)) await storage.put(`practice:${key}`, entry);
  await storage.put("mains", start.mains);
  await storage.put(SEEDED, true);
}

// A made-up opponent's Games in the shape of chess.com's list, from their Games against the
// Demo's player (the records of game-moves.json).
export function opponentsList(records, name, month) {
  const theirs = records.filter(([, , , opponent]) => opponent.toLowerCase() === name.trim().toLowerCase());
  if (!theirs.length) return null;
  if (!month) return { archives: ["games/0000/00"] };
  return {
    games: theirs.map(([time, colour, , opponent, , moves]) => ({
      end_time: time,
      rules: "chess",
      pgn: moves,
      white: { username: colour === "w" ? "" : opponent },
      black: { username: colour === "w" ? opponent : "" },
    })),
  };
}

// The made-up player's own Games of a month, each month in its own file.
async function playersList({ months }, month) {
  if (!month) return { archives: months.map((name) => `games/${name.replace("-", "/")}`) };
  const name = month.replace("/", "-");
  return { games: months.includes(name) ? await file(`demo-games-${name}.json`) : [] };
}

function browserItems() {
  try {
    localStorage.setItem(`${PREFIX}test`, "1");
    localStorage.removeItem(`${PREFIX}test`);
    return localStorage;
  } catch {
    return new MemoryItems();
  }
}

const file = (name) => fetch(new URL(name, import.meta.url)).then((response) => response.json());

let store = null;
function openStore() {
  store ??= (async () => {
    const storage = new BrowserStorage(browserItems());
    await seed(storage, await file("demo-start.json"));
    return new OpeningsStore({ storage });
  })();
  return store;
}

// The answer to a request for the Worker. `path` starts with /api/.
export async function answer(path, init = {}) {
  const url = new URL(path, "https://demo.invalid");
  if (/^\/api\/((openings|favourites)(\/.*)?|removed-openings|favourite-openings|practice|main-moves|watches|wishes|players)$/.test(url.pathname)) {
    const { method, body, headers } = init;
    try {
      return await (await openStore()).fetch(new Request(url, { method, body, headers }));
    } catch {
      return json({ message: "Your browser has no room to save this." }, 507);
    }
  }
  if (url.pathname === "/api/player-games") {
    const { searchParams } = url;
    const [name, month] = [searchParams.get("name"), searchParams.get("month")];
    const start = await file("demo-start.json");
    if (name.trim().toLowerCase() === start.player.toLowerCase()) return json(await playersList(start, month));
    const list = opponentsList(await file("game-moves.json"), name, month);
    return list ? json(list) : json({ message: "The demo only knows its made-up opponents, such as Keen Raven." }, 403);
  }
  // There are never new Games, and the job that fetches them can't be started from here.
  if (url.pathname === "/api/new-games") return json({ count: 0 });
  return json({ state: "not-set-up", message: "Not in the demo." }, 404);
}
