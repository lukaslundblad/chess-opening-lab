"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const { currentSection, needsStop, overviewAddress } = require("../../src/chess_opening_lab/web/nav.js");

test("the section being read is the last one whose heading has passed the bar", () => {
  assert.equal(currentSection([300, 900, 1500], 70, false), -1);
  assert.equal(currentSection([48, 900, 1500], 70, false), 0);
  assert.equal(currentSection([-900, 48, 700], 70, false), 1);
});

test("at the bottom of the page it is the last section, however short", () => {
  assert.equal(currentSection([-900, 48, 700], 70, true), 2);
});

test("the way back to the overview keeps its filters", () => {
  assert.equal(overviewAddress("?period=7d&opening=french"), "index.html?period=7d&opening=french");
  assert.equal(overviewAddress(null), "index.html");
});

test("only a table that can be scrolled, with nothing to stop at in it, gets a stop for Tab", () => {
  assert.equal(needsStop({ scrollWidth: 700, clientWidth: 390 }, false), true);
  assert.equal(needsStop({ scrollWidth: 700, clientWidth: 390 }, true), false);
  assert.equal(needsStop({ scrollWidth: 390, clientWidth: 390 }, false), false);
});
