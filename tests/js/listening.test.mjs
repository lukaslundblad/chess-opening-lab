// Tests for listening to a line.
import test from "node:test";
import assert from "node:assert/strict";
import { Listening, spoken, spokenText } from "../../src/chess_opening_lab/web/listening.mjs";

const line = { id: "1", name: "Main", moves: ["e4", "e6", "d4"] };
const item = { line, opening: { id: "o", name: "French", colour: "black", notes: {}, lines: [line] } };

test("moves are read as words", () => {
  assert.equal(spoken("e4"), "pawn to e 4");
  assert.equal(spoken("Nxf6+"), "knight takes f 6, check");
  assert.equal(spoken("Nbd7"), "knight from b to d 7");
  assert.equal(spoken("R1xe2"), "rook from 1 takes e 2");
  assert.equal(spoken("exd8=Q#"), "pawn takes d 8, becomes a queen, checkmate");
  assert.equal(spoken("O-O"), "castles");
  assert.equal(spoken("O-O-O+"), "castles queenside, check");
});

test("the moves in a comment are read as words too", () => {
  assert.equal(spokenText("After 12...Nxf6+ White has e5 and ...c5 is bad."), "After knight takes f 6, check White has e 5 and pawn to c 5 is bad.");
  assert.equal(spokenText("Better was 3.O-O! Bd3 or cxd5."), "Better was castles bishop to d 3 or pawn takes d 5.");
  assert.equal(spokenText("A bishop on the a-file, move 12."), "A bishop on the a-file, move 12.");
});

test("a line is read to its end, with a pause before the Player's moves", async () => {
  const heard = [];
  const listening = new Listening(item, {
    redraw: () => {}, hush: () => {}, speak: async (text) => heard.push(text), wait: async (ms) => heard.push(ms),
  });
  await listening.start();
  assert.deepEqual(heard, ["White: pawn to e 4.", 700, 3000, "You: pawn to e 6.", 700, "White: pawn to d 4.", 700]);
  assert.equal(listening.playing, false);
});

test("stopping ends the reading at once", async () => {
  const heard = [];
  let hushed = 0;
  const listening = new Listening(item, {
    redraw: () => {}, hush: () => { hushed += 1; }, wait: async () => {},
    speak: async (text) => { heard.push(text); listening.stop(); },
  });
  await listening.start();
  assert.deepEqual([heard.length, hushed, listening.playing], [1, 1, false]);
  assert.match(listening.html(), /data-action="listen">Listen/);
});
