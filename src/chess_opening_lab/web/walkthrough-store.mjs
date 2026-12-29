// Walkthroughs that don't have to be judged again: the ones that came with the website (see
// docs/adr/0023), and the ones that this browser has done itself.
const PREFIX = "walkthrough:";
// The numbers of the Games that this browser keeps, the last one done at the end.
const LIST = "walkthroughs";
const KEPT = 50;

async function load(path) {
  const response = await fetch(path, { cache: "no-cache" }).catch(() => null);
  return response?.ok ? response.json() : null;
}

export class WalkthroughStore {
  // `storage()` gives the browser's storage. It can be full or turned off, and then everything
  // still works without it.
  constructor(storage = () => localStorage, read = load) {
    Object.assign(this, { storage, read, ready: null });
  }

  // Fills a Walkthrough that was judged before, and says whether there was one.
  async restore(walk) {
    const { number } = walk.game;
    this.ready ??= this.read("walkthroughs.json");
    if ((await this.ready)?.includes(number) && walk.restore(await this.read(`walkthroughs/${number}.json`))) return true;
    try {
      return walk.restore(JSON.parse(this.storage().getItem(PREFIX + number)));
    } catch {
      return false;
    }
  }

  keep(walk) {
    const { number } = walk.game;
    try {
      const storage = this.storage();
      const kept = JSON.parse(storage.getItem(LIST) ?? "[]").filter((other) => other !== number);
      while (kept.length >= KEPT) storage.removeItem(PREFIX + kept.shift());
      storage.setItem(LIST, JSON.stringify([...kept, number]));
      storage.setItem(PREFIX + number, JSON.stringify(walk));
    } catch {
      // It is judged again the next time.
    }
  }
}
