// What is good and bad about a position, and why one move is better than another, in words. It
// is worked out by fixed rules from the board and from Stockfish's lines (see docs/adr/0024).
// Only rules, without the page.
import { PIECES } from "./board.mjs";
import { Chess } from "./chess.mjs";
import { colourName, movesText } from "./html.mjs";
import { howMuchWorse, MATE } from "./move-judge.mjs";
import { moveLabel, positionAfter } from "./openings-model.mjs";
import { isPlain, isTarget, listed, reasonsFor, VALUES } from "./reasons.mjs";
import { winnings } from "./walkthrough.mjs";

const HOMES = { w: { n: ["b1", "g1"], b: ["c1", "f1"] }, b: { n: ["b8", "g8"], b: ["c8", "f8"] } };
const CENTRE = ["d4", "e4", "d5", "e5"];
const NUMBERS = ["no", "a", "two", "three", "four", "five"];
// How far a line of Stockfish's is followed. Its later moves are little more than a guess.
export const LINE_PLIES = 10;
// One piece more or less out can be only the order of the moves.
const LATE = 2;
// The moves of the Player's own that a plan names.
const PLAN_MOVES = 3;
const MAX_POINTS = 4;
// The most captures in a row that are followed before the Position Points are counted.
const MOST_SETTLED = 5;
// A worse move that costs less than this (centipawns) can still have a sound idea.
const SOUND = 150;
// Stockfish likes a move better than the line's when it is worth this much more.
const BETTER = 30;

const sideOf = (colour) => colour[0];
const enemyOf = (side) => (side === "w" ? "b" : "w");
const opponentOf = (colour) => colourName(colour === "white" ? "black" : "white");

// "clearly better", and the Evaluation (centipawns, from the Player's side) as a number.
export function standing(value) {
  if (Math.abs(value) >= MATE) return value > 0 ? "You can force checkmate" : "You get checkmated";
  const size = Math.abs(value);
  const pawns = (size / 100).toFixed(1);
  const number = `${pawns === "0.0" ? "" : value > 0 ? "+" : "-"}${pawns}`;
  if (size < 30) return `It is about equal (${number})`;
  const much = size < 80 ? "a little " : size < 200 ? "clearly " : "";
  return `You are ${much}${size >= 200 ? (value > 0 ? "winning" : "losing") : value > 0 ? "better" : "worse"} (${number})`;
}

// Stockfish's line (UCI) from a position, in SAN.
export function sansOf(moves, line) {
  const chess = positionAfter(moves);
  return line.slice(0, LINE_PLIES).map(
    (uci) => chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san,
  );
}

// The Reasons worth telling. That a piece's move comes to a square another one looks at says
// little, and Stockfish may never play it.
const tellingReasons = (moves, san, following) =>
  reasonsFor(positionAfter(moves), san, following).filter((reason) => !isPlain(reason) && !/^prepares ([A-Z]|.x)/.test(reason));

// "attacks the pawn on b7 and controls d5", or nothing when the board gives no Reason.
export const reasonText = (moves, san, following = []) => listed(tellingReasons(moves, san, following)) ?? "";

// ---------------------------------------------------------------------------------------
// Position Points

const isolated = (pawns, pawn) => !pawns.some((other) => Math.abs(other.charCodeAt(0) - pawn.charCodeAt(0)) === 1);

// What can be counted for one side.
function countSide(chess, side) {
  const pieces = chess.board().flat().filter((piece) => piece?.color === side);
  const at = (type) => pieces.filter((piece) => piece.type === type).map((piece) => piece.square);
  const pawns = at("p");
  const castled = chess.history({ verbose: true }).some((m) => m.color === side && (m.isKingsideCastle() || m.isQueensideCastle()));
  const rights = chess.getCastlingRights(side);
  return {
    count: Object.fromEntries(Object.keys(VALUES).map((type) => [type, at(type).length])),
    centre: pawns.filter((square) => CENTRE.includes(square)).sort(),
    out: ["n", "b"].flatMap((type) => at(type).filter((square) => !HOMES[side][type].includes(square))).length,
    king: castled ? 2 : rights.k || rights.q ? 1 : 0,
    home: at("k")[0],
    isolated: pawns.filter((pawn) => isolated(pawns, pawn)).sort(),
    doubled: [...new Set(pawns.map((pawn) => pawn[0]).filter((file, i, files) => files.indexOf(file) !== i))].sort(),
  };
}

// What `own` has more of than `their`: { net, more, less } with the net in pawns.
function material(own, their) {
  const names = (a, b) => Object.keys(VALUES).filter((type) => type !== "k" && a.count[type] > b.count[type])
    .map((type) => [a.count[type] - b.count[type], PIECES[type]])
    .map(([n, name]) => `${NUMBERS[n] ?? n} ${name}${n > 1 ? "s" : ""}`);
  const worth = ({ count }) => Object.entries(VALUES).reduce((sum, [type, value]) => sum + (type === "k" ? 0 : count[type] * value), 0);
  return { net: worth(own) - worth(their), more: names(own, their), less: names(their, own) };
}

// What one side has that the other doesn't. `you` is whether it is the Player's.
function sidePoints(own, their, you, them) {
  const points = [];
  const [I, my, other, have] = you ? ["You", "Your", them, "have"] : [them, `${them}'s`, "you", "has"];
  const { net, more, less } = material(own, their);
  if (net > 0) {
    points.push(less.length ? `${I} ${have} ${listed(more)} for ${listed(less)}.` : `${I} ${you ? "are" : "is"} ${listed(more)} up.`);
  }
  if (own.centre.length > their.centre.length) {
    const many = own.centre.length > 1;
    const others = their.centre.length
      ? `${other} ${you ? "has" : "have"} only ${NUMBERS[their.centre.length].replace(/^a$/, "one")}`
      : `${other} ${you ? "has" : "have"} none there`;
    points.push(`${my} pawn${many ? "s" : ""} on ${listed(own.centre)} hold${many ? "" : "s"} the centre, and ${others}.`);
  }
  if (own.out > their.out) points.push(`${I} ${have} more knights and bishops out: ${own.out} against ${their.out}.`);
  if (own.king === 2 && their.king < 2) points.push(`${my} king has castled, and ${you ? `${them}'s` : "yours"} hasn't.`);
  if (own.king && !their.king && their.count.q + own.count.q) points.push(`${you ? `${them}'s` : "Your"} king can't castle any more.`);
  if (own.count.b === 2 && their.count.b < 2) points.push(`${I} ${have} both bishops, which get stronger when the position opens.`);
  const weak = their.isolated.filter((pawn) => !own.isolated.some((mine) => mine[0] === pawn[0]));
  const theirs = you ? `${them}'s` : "Your";
  if (weak.length === 1) points.push(`${theirs} pawn on ${weak[0]} is isolated: no other pawn can protect it.`);
  if (weak.length > 1) points.push(`${theirs} pawns on ${listed(weak)} are isolated: no other pawn can protect them.`);
  const doubled = their.doubled.filter((file) => !own.doubled.includes(file));
  if (doubled.length) points.push(`${theirs} pawns on the ${listed(doubled)}-file${doubled.length > 1 ? "s" : ""} are doubled.`);
  return points.slice(0, MAX_POINTS);
}

// The Position Points of both sides after `moves`: { own, their }, each a list of sentences.
export function pointsOf(moves, colour) {
  const chess = positionAfter(moves);
  const [own, their] = [countSide(chess, sideOf(colour)), countSide(chess, enemyOf(sideOf(colour)))];
  const them = opponentOf(colour);
  return { own: sidePoints(own, their, true, them), their: sidePoints(their, own, false, them) };
}

// ---------------------------------------------------------------------------------------
// A position

// What the Player has when their line is over, and what to do with it. `look` is Stockfish's
// (see move-judge.mjs), or null: then only the board speaks. The Points are those after the
// opponent's best answer and the captures that follow, because a pawn that is about to fall is
// no Point. `first` are the moves up to there.
export function describePosition(moves, colour, look) {
  const mine = positionAfter(moves).turn() === sideOf(colour);
  const line = look ? sansOf(moves, look.line) : [];
  let settled = mine || !line.length ? 0 : 1;
  while (line[settled]?.includes("x") && settled < MOST_SETTLED) settled += 1;
  const first = line.slice(0, settled);
  const plan = [];
  for (let i = mine ? 0 : 1; i < line.length && plan.length < PLAN_MOVES; i += 2) {
    const before = [...moves, ...line.slice(0, i)];
    plan.push({ san: moveLabel(line[i], before.length), why: reasonText(before, line[i], line.slice(i + 1)) });
  }
  return {
    standing: look ? standing(mine ? look.value : -look.value) : "",
    first: first.length ? movesText(first, moves.length) : "",
    ...pointsOf([...moves, ...first], colour),
    plan,
  };
}

// ---------------------------------------------------------------------------------------
// A move

const labelled = (moves, san) => moveLabel(san, moves.length);

// What the opponent's answer does about what the move attacked.
function answered(before, move, after, answer) {
  const [from, to] = [positionAfter(before), positionAfter(after)];
  const played = from.move(move);
  if (answer.to === played.to) return [];
  const threatened = from.board().flat()
    .filter((piece) => piece && piece.color !== played.color)
    .map((piece) => piece.square)
    .filter((square) => from.attackers(square, played.color).includes(played.to) && isTarget(from, square, played.piece, played.color));
  const saved = threatened.filter((square) => square !== answer.from && !isTarget(to, square, played.piece, played.color));
  return saved.map((square) => `protects the ${PIECES[from.get(square).type]} on ${square}`).slice(0, 1);
}

function offersQueens(after, answer) {
  const chess = positionAfter(after);
  const queen = chess.board().flat().find((piece) => piece?.type === "q" && piece.color === chess.turn());
  return answer.piece === "q" && queen && chess.attackers(queen.square, answer.color).includes(answer.to) &&
    chess.attackers(answer.to, answer.color).length > 0;
}

// What goes wrong in the line after a worse move that doesn't after the better one. Both are
// followed equally far.
function consequences(before, colour, own, best) {
  const chess = positionAfter(before);
  const fen = chess.fen();
  const plies = Math.min(own.line.length, best.line.length, LINE_PLIES);
  const [first, second] = [own, best].map(({ line }) => line.slice(0, plies));
  const [mine, better] = [winnings(fen, first, colour), winnings(fen, second, colour)];
  const out = [];
  if (mine.net < better.net) {
    if (mine.net < 0) out.push(`You lose ${mine.words}.`);
    else if (better.net > 0) out.push(`You miss the chance to win ${better.words}.`);
  }
  const [a, b] = [first, second].map((line) => {
    const end = positionAfter([...before, ...sansOf(before, line)]);
    return { own: countSide(end, sideOf(colour)), their: countSide(end, enemyOf(sideOf(colour))) };
  });
  const them = opponentOf(colour);
  if (!a.own.king && b.own.king) out.push(`Your king ends up on ${a.own.home}, and you can't castle any more.`);
  const ahead = ({ own: x, their: y }, key) => (key === "out" ? x.out - y.out : x[key].length - y[key].length);
  if (ahead(b, "out") - ahead(a, "out") >= LATE) out.push(`${them} gets their knights and bishops out faster than you.`);
  if (ahead(a, "centre") < ahead(b, "centre")) {
    out.push(a.their.centre.length ? `${them} gets more of the centre.` : "You get less of the centre.");
  }
  const weak = a.own.isolated.filter((pawn) => !b.own.isolated.some((other) => other[0] === pawn[0]));
  if (weak.length) out.push(`Your pawn on ${weak[0]} becomes isolated: no other pawn can protect it.`);
  return out.slice(0, 3);
}

// Why `san` is good or bad after `before`, compared with `wanted`. `verdict` comes from
// MoveJudge.compare. With `secret` the answer isn't given away, because the Player still has to
// find it. Returns { kind, title, texts, line }, with the line that Stockfish expects in SAN.
export function explainMove({ before, colour, wanted, san, verdict, secret = false }) {
  const { best, own, cost, good } = verdict;
  const after = [...before, san];
  const line = sansOf(after, own.line);
  const label = labelled(before, san);
  const them = opponentOf(colour);
  const right = san === wanted;
  const kind = right ? "right" : good ? "good" : "bad";
  const title = right ? `${label} is the ${secret ? "move to find" : "right move"}`
    : good ? `${label} is good too` : `${label} is ${howMuchWorse(cost)}`;
  const texts = [];
  if (kind === "bad") {
    const instead = secret ? "the move to find" : labelled(before, wanted);
    texts.push(`After ${instead}: ${lower(standing(best.value))}. After ${label}: ${lower(standing(own.value))}.`);
  } else texts.push(`${standing(own.value)}.`);
  const idea = reasonText(before, san, line);
  if (idea) texts.push(kind === "bad" && cost < SOUND ? `The idea makes sense: it ${idea}.` : `It ${idea}.`);
  if (kind === "good" && !secret && own.value - best.value >= BETTER) texts.push(`Stockfish likes it even better than ${labelled(before, wanted)}.`);
  const [answer, next] = line;
  if (answer) {
    const move = positionAfter(after).move(answer);
    const played = [...after, answer];
    const does = [
      ...tellingReasons(after, answer, line.slice(1)).slice(0, 2),
      ...answered(before, san, played, move),
      ...(offersQueens(played, move) ? ["offers to trade queens"] : []),
    ];
    const what = does.length ? `, which ${listed(does)}` : "";
    texts.push(`${kind === "bad" ? `But ${them} answers` : `${them}'s best answer is`} ${labelled(after, answer)}${what}.`);
    if (kind !== "bad" && next) {
      const why = reasonText(played, next, line.slice(2));
      texts.push(`Then you go on with ${labelled(played, next)}${why ? `, which ${why}` : ""}.`);
    }
  }
  if (kind === "bad") {
    const uci = (move, rest) => ({ line: [uciOf(before, move), ...rest] });
    const found = Math.abs(own.value) >= MATE ? [] : consequences(before, colour, uci(san, own.line), uci(wanted, best.line));
    if (found.length) texts.push(`In the line that follows, ${lower(found.join(" "))}`);
    else if (Math.abs(own.value) < MATE) texts.push("Nothing is lost at once: your pieces just end up less well placed. Go on through the line to see it.");
  }
  return { kind, title, texts, line };
}

// How the better move meets the answer that worked against the worse one, when it can be played
// there too. `look` is Stockfish's at that position, with the Player to move.
export function explainSameAnswer({ before, wanted, answer, look }) {
  const played = [...before, wanted, answer];
  const [reply] = sansOf(played, look.line);
  if (!reply) return "";
  const why = reasonText(played, reply);
  return `After ${labelled(before, wanted)} you meet the same ${labelled([...before, wanted], answer)} with ${labelled(played, reply)}${why ? `, which ${why}` : ""}.`;
}

// Whether that answer can be played after the better move.
export function sameAnswer(before, wanted, answer) {
  const chess = positionAfter([...before, wanted]);
  return Boolean(answer) && chess.moves().includes(answer);
}

// What to do about another answer of the opponent's, which the Player tried for them. `look` is
// Stockfish's after it.
export function explainAnswer({ before, colour, san, look }) {
  const after = [...before, san];
  const line = sansOf(after, look.line);
  const does = reasonText(before, san, line);
  const texts = [`${standing(look.value)}.`];
  if (does) texts.push(`${opponentOf(colour)}'s move ${does}.`);
  if (line.length) {
    const why = reasonText(after, line[0], line.slice(1));
    texts.push(`Your best answer is ${labelled(after, line[0])}${why ? `, which ${why}` : ""}.`);
  }
  return { kind: "", title: `What if ${opponentOf(colour)} plays ${labelled(before, san)}?`, texts, line };
}

function uciOf(moves, san) {
  const { from, to, promotion = "" } = positionAfter(moves).move(san);
  return `${from}${to}${promotion}`;
}

const lower = (text) => (/^(White|Black)\b/.test(text) ? text : text[0].toLowerCase() + text.slice(1));

// ---------------------------------------------------------------------------------------
// Moves to try

// Moves that look good by their Reasons. Whether they are is for Stockfish to say.
const TEMPTING = [[/^(wins|attacks|pins|takes|gives check)/, 3], [/^(trades|challenges|develops|brings)/, 2]];

// Whether a move just puts the piece where it is taken for nothing. Nobody has to try that.
function givesAway(chess, san) {
  const after = new Chess(chess.fen());
  const { to, piece, captured, color } = after.move(san);
  if (captured && VALUES[captured] >= VALUES[piece]) return false;
  return after.attackers(to, enemyOf(color)).some((from) => isTarget(after, to, after.get(from).type, enemyOf(color)));
}

export function temptingMoves(moves, wanted, first = [], most = 4) {
  const chess = positionAfter(moves);
  const legal = chess.moves();
  const pull = (san) => reasonsFor(chess, san)
    .map((reason) => TEMPTING.find(([pattern]) => pattern.test(reason))?.[1] ?? (isPlain(reason) ? 0 : 0.5))
    .reduce((sum, n) => sum + n, 0);
  const others = legal.filter((san) => san !== wanted && !first.includes(san) && !givesAway(chess, san))
    .map((san) => ({ san, pull: pull(san) }))
    .sort((a, b) => b.pull - a.pull)
    .map(({ san }) => san);
  return [...first.filter((san) => san !== wanted && legal.includes(san)), ...others].slice(0, most);
}
