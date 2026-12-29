// What Practice says about a move and a position. The looks are Stockfish's real answers.
import test from "node:test";
import assert from "node:assert/strict";
import {
  describePosition, explainAnswer, explainMove, explainSameAnswer, pointsOf, sameAnswer, standing, temptingMoves,
} from "../../src/chess_opening_lab/web/explain.mjs";

const split = (text) => text.split(" ").filter(Boolean);
// The line in which the Player asked why 4.Qb3 is bad.
const BEFORE = split("d4 d5 c4 Bf5 cxd5 Nf6");
const NF3 = { value: 90, line: split("f6d5 b1d2 d5f6 d1b3 d8c8 e2e4 f5e4 d2e4") };
const QB3 = { value: 1, line: split("d8d5 b3d5 f6d5 b1d2 d5b4 e2e4 f5d7 e1d1") };
const explain = (options) => explainMove({ before: BEFORE, colour: "white", wanted: "Nf3", ...options });

test("the standing is said in words and as a number", () => {
  assert.equal(standing(0), "It is about equal (0.0)");
  assert.equal(standing(-20), "It is about equal (-0.2)");
  assert.equal(standing(50), "You are a little better (+0.5)");
  assert.equal(standing(-150), "You are clearly worse (-1.5)");
  assert.equal(standing(400), "You are winning (+4.0)");
  assert.equal(standing(-10_000), "You get checkmated");
});

test("a worse move gets its idea, the answer to it, and what goes wrong", () => {
  const { kind, title, texts, line } = explain({ san: "Qb3", verdict: { good: false, cost: 89, best: NF3, own: QB3 } });
  assert.equal(kind, "bad");
  assert.equal(title, "4.Qb3 is 0.9 pawns worse");
  assert.equal(texts[0], "After 4.Nf3: you are clearly better (+0.9). After 4.Qb3: it is about equal (0.0).");
  assert.equal(texts[1], "The idea makes sense: it attacks the pawn on b7 and controls d5.");
  assert.match(texts[2], /^But Black answers 4\.\.\.Qxd5, which .*protects the pawn on b7 and offers to trade queens\.$/);
  assert.match(texts[3], /your king ends up on d1, and you can't castle any more\./);
  assert.deepEqual(line.slice(0, 3), ["Qxd5", "Qxd5", "Nxd5"]);
});

test("a move that the Player still has to find isn't given away", () => {
  const { texts } = explain({ san: "Qb3", secret: true, verdict: { good: false, cost: 89, best: NF3, own: QB3 } });
  assert.doesNotMatch(texts.join(" "), /Nf3/);
  assert.match(texts[0], /^After the move to find: /);
});

test("the better move is shown against the same answer", () => {
  assert.equal(sameAnswer(BEFORE, "Nf3", "Qxd5"), true);
  assert.equal(sameAnswer(BEFORE, "Nf3", "Qxb3"), false);
  const text = explainSameAnswer({ before: BEFORE, wanted: "Nf3", answer: "Qxd5", look: { value: 100, line: ["b1c3"] } });
  assert.match(text, /^After 4\.Nf3 you meet the same 4\.\.\.Qxd5 with 5\.Nc3, which develops the knight, attacks the queen on d5/);
});

test("a good move and the line's own are told with how play goes on", () => {
  const nc3 = { value: 65, line: split("f6d5 d1b3 d5c3 b2c3") };
  const good = explain({ san: "Nc3", verdict: { good: true, cost: 25, best: NF3, own: nc3 } });
  assert.equal(good.title, "4.Nc3 is good too");
  assert.match(good.texts.join(" "), /Then you go on with 5\.Qb3, which attacks the pawn on b7/);
  const right = explain({ san: "Nf3", verdict: { good: true, cost: 0, best: NF3, own: NF3 } });
  assert.equal(right.title, "4.Nf3 is the right move");
  assert.match(right.texts.join(" "), /It develops the knight and controls d4 and e5\./);
  const better = explain({ san: "Nc3", verdict: { good: true, cost: 0, best: { ...NF3, value: 20 }, own: nc3 } });
  assert.match(better.texts.join(" "), /Stockfish likes it even better than 4\.Nf3\./);
});

test("losing a piece and being mated are said as they are", () => {
  const lost = explain({ san: "Qd3", verdict: { good: false, cost: 850, best: NF3, own: { value: -760, line: split("f5d3 b1c3 d3a6 h2h4") } } });
  assert.match(lost.texts.join(" "), /4\.\.\.Bxd3, which wins the queen on d3.*In the line that follows, you lose a queen\./);
  const mated = explainMove({
    before: split("f3 e5"), colour: "white", wanted: "e4", san: "g4",
    verdict: { good: false, cost: 10_000, best: { value: -50, line: ["g8f6"] }, own: { value: -10_000, line: ["d8h4"] } },
  });
  assert.match(mated.texts[0], /After 2\.g4: you get checkmated\./);
  assert.match(mated.texts.at(-1), /But Black answers 2\.\.\.Qh4#/);
});

test("the Player can ask about another answer of the opponent's", () => {
  const { title, texts, line } = explainAnswer({ before: [...BEFORE, "Nf3"], colour: "white", san: "Qxd5", look: { value: 110, line: ["b1c3", "d5a5"] } });
  assert.equal(title, "What if Black plays 4...Qxd5?");
  assert.match(texts.join(" "), /Your best answer is 5\.Nc3, which develops the knight, attacks the queen on d5/);
  assert.deepEqual(line, ["Nc3", "Qa5"]);
});

test("a position is described after the best answer, with a plan", () => {
  // White is a pawn up on the board, but Black takes it back at once.
  const found = describePosition([...BEFORE, "Nf3"], "white", { value: -90, line: NF3.line });
  assert.equal(found.standing, "You are clearly better (+0.9)");
  assert.equal(found.first, "4...Nxd5");
  assert.deepEqual(found.own, ["Your pawn on d4 holds the centre, and Black has none there."]);
  assert.deepEqual(found.their, ["Black has more knights and bishops out: 2 against 1."]);
  assert.deepEqual(found.plan.map(({ san }) => san), ["5.Nbd2", "6.Qb3", "7.e4"]);
});

test("a piece that is taken back at once doesn't count as lost", () => {
  const moves = split("e4 e5 Nf3 Nc6 Bc4 Nd4 c3");
  const { first, their } = describePosition(moves, "white", { value: -50, line: split("d4f3 d1f3 g8f6 d2d4") });
  assert.equal(first, "4...Nxf3+ 5.Qxf3");
  assert.doesNotMatch(their.join(" "), /knight up/);
});

test("without Stockfish the board still speaks", () => {
  const found = describePosition([...BEFORE, "Nf3"], "white", null);
  assert.equal(found.standing, "");
  assert.deepEqual(found.plan, []);
  assert.ok(found.own.includes("You are a pawn up."));
});

test("the Position Points are the same for both colours", () => {
  const moves = split("e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O");
  const white = pointsOf(moves, "white");
  const black = pointsOf(moves, "black");
  assert.ok(white.own.includes("Your king has castled, and Black's hasn't."));
  assert.ok(white.own.includes("Black's pawns on the c-file are doubled."));
  assert.ok(white.their.includes("Black has both bishops, which get stronger when the position opens."));
  assert.ok(black.their.includes("White's king has castled, and yours hasn't."));
  assert.ok(black.their.includes("Your pawns on the c-file are doubled."));
  assert.ok(black.own.includes("You have both bishops, which get stronger when the position opens."));
});

test("the moves to look at look good, and don't just give a piece away", () => {
  const moves = temptingMoves(BEFORE, "Nf3");
  assert.ok(moves.includes("Qb3"));
  assert.ok(!moves.includes("Nf3") && !moves.includes("Qd3") && !moves.includes("Qc2"));
  assert.equal(temptingMoves(BEFORE, "Nf3", ["h4"])[0], "h4");
});
