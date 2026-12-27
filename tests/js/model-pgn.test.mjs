// Tests for saving a Model Game with its comments.
import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "../../src/chess_opening_lab/web/chess.mjs";
import { fileName, modelPgn } from "../../src/chess_opening_lab/web/model-pgn.mjs";

const GAME = {
  colour: "black", outcome: "win", white: 'Ann "A" White', black: "Bo Black", names: ["White", "Müller Lö"], ratings: [2650, 2600],
  event: "Open", date: "2026-12-01", url: "https://lichess.org/x", moves: ["e4", "e6", "d4", "d5", "f3"],
  kinds: ["good", "best", "good", "strong", "mistake"],
  notes: {
    1: { text: "It prepares {...d5}.", rare: "A rare choice.", you: "You play 1...c5.", way: "You know the way." },
    4: { text: "Better was 3.Nc3.", line: { from: 4, moves: ["Nc3", "Nf6", "Bg5"] } },
  },
  intro: ["A short game."], lessons: ["Take the centre."], habits: ["You seldom play ...f5."],
};

test("the file has the moves, the comments and the better lines, but nothing about the Player", () => {
  const pgn = modelPgn(GAME);
  assert.match(pgn, /\[White "Ann 'A' White"\]/);
  assert.match(pgn, /\[Date "2026\.12\.01"\]/);
  assert.match(pgn, /\{ A short game\. \} 1\. e4 e6 \{ It prepares \.\.\.d5\. A rare choice\. \} 2\. d4 d5 \$1 3\. f3 \$2 \{ Better was 3\.Nc3\. What to take with you: Take the centre\. \} \(3\. Nc3 Nf6 4\. Bg5\) 0-1\n$/);
  assert.doesNotMatch(pgn, /You/);
  assert.equal(modelPgn({ ...GAME, outcome: "draw" }).trim().endsWith("1/2-1/2"), true);
});

test("a chess program can read it", () => {
  const chess = new Chess();
  chess.loadPgn(modelPgn(GAME));
  assert.deepEqual(chess.history(), GAME.moves);
  const after = { ...GAME, notes: { 0: { text: "Hello." } } };
  assert.match(modelPgn(after), /1\. e4 \{ Hello\. \} 1\.\.\. e6 2\. d4/);
});

test("the file is named after the players", () => {
  assert.equal(fileName(GAME), "white-muller-lo-2026-12-01.pgn");
});
