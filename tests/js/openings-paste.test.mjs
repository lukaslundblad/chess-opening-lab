// Tests for reading what the Player copies or shares from chess.com.
import test from "node:test";
import assert from "node:assert/strict";
import {
  closestOpening,
  gameId,
  movesToPosition,
  readPaste,
} from "../../src/chess_opening_lab/web/openings-paste.mjs";
import { branchPly, lineLabel, parsePgn, positionAfter } from "../../src/chess_opening_lab/web/openings-model.mjs";

// Copied from chess.com's analysis: a whole game with nested side variations.
const ANALYSIS = `[White "MadeUpPlayer"]
[Black "laselu"]
[Result "1-0"]
[WhiteElo "1596"]
[BlackElo "1643"]

1. e4 e6 2. d4 d5 3. Nc3 Nf6 4. e5 Ng8 5. f4 c5 6. Nf3 Nh6 7. Bd3 Nc6 ( 7... c4 8. Be2 Nc6 9. Be3 Bb4 ) ( 7... Nf5 8. Bxf5 exf5 ) 8. Be3 Ng4 ( 8... c4 9. Be2 Bb4 10. a3 Bxc3+ 11. bxc3 Nf5 12. Bf2 Qa5 13. Qd2 ( 13. g4 ) 13... h5 14. O-O Bd7 15. Rfb1 O-O-O 16. Rb2 Nce7 17. Rab1 b6 ) 9. Bg1 cxd4 10. Nxd4 Nxd4 11. Qxg4 Nc6 12. O-O-O Bd7 13. Nb5 a6 14. Nd4 Nxd4 15. Bxd4 Bb5 16. f5 h5 17. Qg3 Bxd3 18. Rxd3 exf5 19. Rf1 g6 20. e6 Bh6+ 21. Kb1 f4 22. exf7+ Kxf7 23. Rxf4+ Bxf4 24. Qxf4+ Ke6 25. Re3+ Kd7 26. Qf7+ Kc6 27. Re6+ Kb5 28. Qxb7+ Kc4 29. Qb3+ Kxd4 30. Qc3# 1-0`;

test("an analysed game gives the game and each side variation on its own", () => {
  const { lines, colour, name, game } = readPaste(ANALYSIS, "laselu");
  assert.equal(colour, "black");
  assert.equal(name, "Game against MadeUpPlayer");
  assert.equal(game, true);
  assert.deepEqual(
    lines.map((l, i) => [lineLabel(lines, i), branchPly(lines, i), l.moves.length, l.moves.at(-1)]),
    [
      ["Main line", 0, 59, "Qc3#"],
      ["Line with 8...c4", 15, 34, "b6"],
      ["Line with 13.g4", 24, 25, "g4"],
      ["Line with 7...c4", 13, 18, "Bb4"],
      ["Line with 7...Nf5", 13, 16, "exf5"],
    ],
  );
});

test("a game link is known in every form chess.com uses", () => {
  const uuid = "00aa11bb-22cc-33dd-44ee-55ff66007788";
  for (const [link, id] of [
    ["https://www.chess.com/game/live/123456789012", "123456789012"],
    ["Check out this #chess game: a vs b - https://www.chess.com/live/game/123456789012", "123456789012"],
    ["https://www.chess.com/analysis/game/live/123456789012/review?move=3", "123456789012"],
    ["https://www.chess.com/sv/game/daily/123456789?tab=x", "123456789"],
    [`https://www.chess.com/game/live/${uuid}`, uuid],
  ]) {
    assert.equal(gameId(link), id);
    assert.deepEqual(readPaste(link, "laselu"), { link: id });
  }
  assert.throws(() => readPaste("https://www.chess.com/a/2bXy", "laselu"), /copy the PGN/);
  assert.equal(readPaste("  \n", "laselu"), null);
});

test("chess.com's own PGN gives the opening, and its Link tag doesn't hide the moves", () => {
  const read = readPaste(
    '[White "Laselu"]\n[Black "x"]\n[Result "*"]\n[ECOUrl "https://www.chess.com/openings/Queens-Pawn-Opening-Horwitz-Defense-2.c4-c5-3.d5"]\n[Link "https://www.chess.com/game/live/123456789012"]\n\n1. d4 {[%clk 0:03:01.9]} 1... e6 {[%clk 0:02:59.6]} *',
    "laselu",
  );
  assert.equal(read.opening, "Queens Pawn Opening Horwitz Defense");
  assert.equal(read.colour, "white");
  assert.equal(read.game, false);
  assert.deepEqual(read.lines[0].moves, ["d4", "e6"]);
  assert.deepEqual(read.notes, {});
});

test("piece symbols and invisible characters in copied moves are read", () => {
  assert.deepEqual(readPaste("\u200B1.e4 e5 2.♘f3 ♞c6 3.♗b5", "x").lines[0].moves, ["e4", "e5", "Nf3", "Nc6", "Bb5"]);
});

test("a line from the middle of a game is joined to a known line that reaches its position", () => {
  const known = [{ moves: ["d4", "d5"] }, { moves: ["e4", "e6", "d4", "d5", "Nc3"] }];
  const fen = positionAfter(["e4", "e6", "d4", "d5"]).fen().replace(" - 0", " d6 0");
  const pgn = `[SetUp "1"]\n[FEN "${fen}"]\n\n3. e5 c5 *`;
  const read = readPaste(pgn, "x", (f) => movesToPosition(known, f));
  assert.deepEqual(read.lines[0].moves, ["e4", "e6", "d4", "d5", "e5", "c5"]);
  assert.throws(() => parsePgn(pgn), /middle of a game/);
});

test("the Saved Opening that a line continues is suggested", () => {
  const french = { id: "f", colour: "black", lines: [{ moves: ["e4", "e6", "d4", "d5", "Nc3", "Nf6"] }] };
  const caro = { id: "c", colour: "black", lines: [{ moves: ["e4", "c6", "d4", "d5"] }] };
  const moves = ["e4", "e6", "d4", "d5", "e5"];
  assert.equal(closestOpening([caro, french], moves, "black"), french);
  assert.equal(closestOpening([caro, french], moves, undefined), french);
  assert.equal(closestOpening([caro, french], moves, "white"), null);
  assert.equal(closestOpening([caro], moves, "black"), null);
});
