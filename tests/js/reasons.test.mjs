// The Reasons in the browser must be the ones that the nightly report gives (reasons.py).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { positionAfter } from "../../src/chess_opening_lab/web/openings-model.mjs";
import { reasonsFor } from "../../src/chess_opening_lab/web/reasons.mjs";

const split = (text) => text.split(" ").filter(Boolean);

test("the browser gives the same Reasons as the nightly report", () => {
  const cases = JSON.parse(readFileSync(new URL("../reasons.json", import.meta.url), "utf8"));
  for (const { moves, san, following, reasons } of cases) {
    assert.deepEqual(reasonsFor(positionAfter(split(moves)), san, split(following)), reasons, `${moves} | ${san}`);
  }
});
