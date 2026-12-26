// Tests for what the Demo puts before every page.
const test = require("node:test");
const assert = require("node:assert/strict");
const { demoOffset, workerPath } = require("../../src/chess_opening_lab/web/demo.js");

const DAY = 86_400_000;

test("the clock starts at the Demo's day and runs on for a few days", () => {
  const demo = 1000 * DAY;
  const at = (started, now) => now + demoOffset(demo, started, now);
  assert.equal(at(2000 * DAY, 2000 * DAY), demo);
  assert.equal(at(2000 * DAY, 2003 * DAY), demo + 3 * DAY);
  assert.equal(at(2000 * DAY, 2400 * DAY), demo + 5 * DAY);
  assert.equal(at(2000 * DAY, 1999 * DAY), demo);
});

test("only requests for the Worker are caught, in whatever folder the Demo is", () => {
  const page = "https://someone.github.io/lab/practise.html#today";
  assert.equal(workerPath("api/practice", page), "/api/practice");
  assert.equal(workerPath("api/player-games?name=A+B&month=", page), "/api/player-games?name=A+B&month=");
  assert.equal(workerPath("api/openings", "http://localhost:8000/"), "/api/openings");
  for (const other of ["games.json", "https://example.org/lab/api/x", "https://someone.github.io/api/x"]) {
    assert.equal(workerPath(other, page), null);
  }
});
