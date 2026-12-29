// Tests for the Walkthroughs that don't have to be judged again.
import test from "node:test";
import assert from "node:assert/strict";
import { WalkthroughStore } from "../../src/chess_opening_lab/web/walkthrough-store.mjs";

class Items extends Map {
  getItem = (key) => this.get(key) ?? null;
  setItem = (key, value) => this.set(key, value);
  removeItem = (key) => this.delete(key);
}
const walkOf = (number) => ({
  game: { number },
  taken: null,
  restore(stored) {
    this.taken = stored;
    return Boolean(stored);
  },
  toJSON: () => ({ from: `browser ${number}` }),
});
const nothing = async () => null;

test("a Walkthrough that came with the website is used first, and only asked for when there is one", async () => {
  const asked = [];
  const files = { "walkthroughs.json": ["7"], "walkthroughs/7.json": { from: "website" } };
  const read = async (path) => {
    asked.push(path);
    return files[path] ?? null;
  };
  const items = new Items();
  const store = new WalkthroughStore(() => items, read);
  store.keep(walkOf("7"));
  store.keep(walkOf("8"));
  const seven = walkOf("7");
  assert.equal(await store.restore(seven), true);
  assert.deepEqual(seven.taken, { from: "website" });
  const eight = walkOf("8");
  assert.equal(await store.restore(eight), true);
  assert.deepEqual(eight.taken, { from: "browser 8" });
  assert.equal(await store.restore(walkOf("9")), false);
  assert.deepEqual(asked, ["walkthroughs.json", "walkthroughs/7.json"]);
});

test("the browser keeps the last fifty", async () => {
  const items = new Items();
  const store = new WalkthroughStore(() => items, nothing);
  for (let i = 0; i < 52; i += 1) store.keep(walkOf(String(i)));
  store.keep(walkOf("51"));
  assert.equal(items.size, 51);
  assert.equal(await store.restore(walkOf("1")), false);
  assert.equal(await store.restore(walkOf("2")), true);
});

test("without storage in the browser, nothing is kept and nothing stops", async () => {
  const store = new WalkthroughStore(() => { throw new Error("turned off"); }, nothing);
  store.keep(walkOf("1"));
  assert.equal(await store.restore(walkOf("1")), false);
});
