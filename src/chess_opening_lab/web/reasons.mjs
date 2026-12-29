// Why a move is played, read from the board by fixed rules: the same rules and words as
// reasons.py, for positions that the nightly report hasn't seen because the Player has just made
// them up. tests/reasons.json holds both to the same answers, so change them together.
import { PIECES } from "./board.mjs";
import { Chess, SQUARES } from "./chess.mjs";

export const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const CENTRE = ["d4", "e4", "d5", "e5"];
const MAX_REASONS = 3;
// How many of the side's next moves a move can be said to prepare.
const PREPARE_LOOKAHEAD = 2;

const enemyOf = (side) => (side === "w" ? "b" : "w");
const file = (square) => square.charCodeAt(0) - 97;
const rank = (square) => Number(square[1]);
// Counted from the side's own first rank, from 0.
const rankFor = (square, side) => (side === "w" ? rank(square) - 1 : 8 - rank(square));
const order = (square) => rank(square) * 8 + file(square);
export const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);
const squares = (names) => listed([...names].sort());

// The squares that the piece on `square` attacks, from a1 to h8.
export const attacks = (chess, square) => {
  const { color } = chess.get(square);
  return SQUARES.filter((other) => chess.attackers(other, color).includes(square)).sort((a, b) => order(a) - order(b));
};
const piecesOf = (chess, type, side) =>
  chess.board().flat().filter((piece) => piece?.type === type && piece.color === side).map((piece) => piece.square);
const pawnCover = (chess, side) =>
  new Set(SQUARES.filter((square) => chess.attackers(square, side).some((from) => chess.get(from).type === "p")));

// Why `san` is played in the position of `chess`, most telling first. `following` are the moves
// (SAN) of both sides after it, so that it can be said to prepare one.
export function reasonsFor(chess, san, following = []) {
  const after = new Chess(chess.fen());
  const move = after.move(san);
  const side = move.color;
  const castling = move.isKingsideCastle() || move.isQueensideCastle();
  const found = [];
  if (castling) {
    found.push("brings the king to safety");
    if (rooksConnected(after, side)) found.push("connects the rooks");
  } else if (move.captured) found.push(captureReason(chess, move));
  if (move.piece === "p" && !move.captured) found.push(...pawnReasons(chess, after, move));
  else if (move.piece !== "p" && !castling) found.push(...pieceReasons(chess, after, move));
  if (!castling) found.push(...openedLines(chess, after, move));
  found.push(...prepared(after, move, following));
  if (after.isCheck() && !found.length) found.push("gives check");
  if (!found.length) found.push(plainReason(move.piece));
  return [...new Set(found)].slice(0, MAX_REASONS);
}

// What is said when no rule applies. It only describes the move.
const plainReason = (type) => (type === "p" ? "advances the pawn" : `improves the ${PIECES[type]}`);
export const isPlain = (reason) => reason === "advances the pawn" || reason.startsWith("improves the ");

function captureReason(chess, move) {
  if (move.isEnPassant()) return "takes the pawn en passant";
  const { to, piece, captured, color } = move;
  const previous = chess.history({ verbose: true }).at(-1);
  if (previous?.to === to && previous.captured) return `takes back on ${to}`;
  const [own, name] = [PIECES[piece], PIECES[captured]];
  if (VALUES[captured] > VALUES[piece] || !chess.attackers(to, enemyOf(color)).length) return `wins the ${name} on ${to}`;
  if (VALUES[captured] === VALUES[piece]) {
    return captured === piece ? `trades ${own}s on ${to}` : `trades the ${own} for the ${name} on ${to}`;
  }
  if (chess.attackers(to, color).length > 1) return `takes the ${name} on ${to}`;
  return `gives the ${own} for the ${name} on ${to}`;
}

function pawnReasons(chess, after, { to, from, color: side }) {
  const enemy = enemyOf(side);
  const found = [];
  const attacked = attacks(after, to);
  const isPawn = (square) => after.get(square)?.type === "p" && after.get(square).color === enemy;
  const challenged = attacked.filter(isPawn);
  if (challenged.length) found.push(`challenges the pawn on ${squares(challenged)}`);
  const pieces = attacked.filter((square) => after.get(square)?.color === enemy && !"pk".includes(after.get(square).type));
  if (pieces.length) {
    const most = pieces.reduce((a, b) => (VALUES[after.get(b).type] > VALUES[after.get(a).type] ? b : a));
    found.push(`attacks the ${PIECES[after.get(most).type]} on ${most}`);
  }
  if (rankFor(to, side) >= 4) found.push("gains space");
  if (rankFor(to, side) >= 3 && isPassed(after, to, side) && !isPassed(chess, from, side)) found.push("creates a passed pawn");
  const cover = pawnCover(chess, side);
  const stopped = after.moves({ verbose: true })
    .filter((m) => attacked.includes(m.to) && !cover.has(m.to) && !m.captured && "pnb".includes(m.piece))
    .map((m) => (side === "w" ? `...${m.san}` : m.san));
  if (stopped.length) found.push(`stops ${[...new Set(stopped)].sort().slice(0, 2).join(" and ")}`);
  const supported = attacked.find((square) => after.get(square)?.color === side && after.get(square).type !== "k");
  if (supported && !challenged.length) found.push(`supports the ${PIECES[after.get(supported).type]} on ${supported}`);
  const centre = attacked.filter((square) => CENTRE.includes(square) && !cover.has(square) && !after.get(square));
  if (centre.length && !challenged.length) found.push(`controls ${squares(centre)}`);
  return found;
}

function pieceReasons(chess, after, { from, to, piece, color: side }) {
  const enemy = enemyOf(side);
  const name = PIECES[piece];
  const minor = piece === "n" || piece === "b";
  const found = [];
  if (minor && rankFor(from, side) === 0) found.push(`develops the ${name}`);
  const before = new Set(attacks(chess, from));
  const fresh = attacks(after, to).filter((square) => !before.has(square));
  const target = fresh.find((square) => isTarget(after, square, piece, side));
  if (target) found.push(`attacks the ${PIECES[after.get(target).type]} on ${target}`);
  const pinned = "brq".includes(piece) && pinnedBy(after, to, side);
  if (pinned) found.push(`pins the ${PIECES[after.get(pinned).type]} on ${pinned}`);
  if (minor && isOutpost(after, to, side)) found.push(`puts the ${name} on an outpost`);
  if (piece === "r" && file(to) !== file(from)) {
    const kind = fileKind(after, file(to), side, enemy);
    if (kind) found.push(`takes the ${kind} ${to[0]}-file`);
  }
  const centre = fresh.filter((square) => CENTRE.includes(square));
  if (centre.length) found.push(`controls ${squares(centre)}`);
  if (piece === "k") found.push("moves the king");
  return found;
}

// Whether an attack by a `piece` of `side` on a square threatens to win something there.
export function isTarget(chess, square, piece, side) {
  const target = chess.get(square);
  if (!target || target.color === side || target.type === "k") return false;
  return VALUES[target.type] > VALUES[piece] || !chess.attackers(square, enemyOf(side)).length;
}

// An own bishop that the move frees, such as a pawn opening its diagonal.
function openedLines(chess, after, { to, color }) {
  const opened = piecesOf(after, "b", color)
    .sort((a, b) => order(a) - order(b))
    .find((square) => square !== to && attacks(after, square).length - attacks(chess, square).length >= 2);
  return opened ? [`opens the bishop on ${opened}`] : [];
}

const CASTLING_PATHS = { g1: ["f1", "g1"], c1: ["b1", "c1", "d1"], g8: ["f8", "g8"], c8: ["b8", "c8", "d8"] };

// The side's next move, if this move makes room for it or supports its square.
function prepared(after, move, following) {
  const board = new Chess(after.fen());
  let own = 0;
  for (const san of following) {
    const mine = board.turn() === move.color;
    if (mine && ++own > PREPARE_LOOKAHEAD) break;
    if (mine && !board.get(move.to)) break;
    const reach = mine ? attacks(board, move.to) : [];
    let later;
    try {
      later = board.move(san);
    } catch {
      break;
    }
    if (!mine) continue;
    if (later.from === move.to) break;
    if (later.isKingsideCastle() || later.isQueensideCastle()) {
      if (CASTLING_PATHS[later.to].includes(move.from)) return ["makes room to castle"];
    } else if (later.to === move.from) return [`makes room for ${later.san}`];
    else if (reach.includes(later.to)) return [`prepares ${later.san}`];
  }
  return [];
}

function isPassed(chess, square, side) {
  return !piecesOf(chess, "p", enemyOf(side)).some(
    (pawn) => rankFor(pawn, side) > rankFor(square, side) && Math.abs(file(pawn) - file(square)) <= 1,
  );
}

// In the enemy half, guarded by an own pawn, and out of reach of every enemy pawn.
function isOutpost(chess, square, side) {
  if (rankFor(square, side) < 4 || rankFor(square, side) > 6) return false;
  if (!chess.attackers(square, side).some((from) => chess.get(from).type === "p")) return false;
  return !piecesOf(chess, "p", enemyOf(side)).some(
    (pawn) => rankFor(pawn, side) > rankFor(square, side) && Math.abs(file(pawn) - file(square)) === 1,
  );
}

function fileKind(chess, index, side, enemy) {
  const has = (colour) => piecesOf(chess, "p", colour).some((square) => file(square) === index);
  if (has(side)) return "";
  return has(enemy) ? "half-open" : "open";
}

function rooksConnected(chess, side) {
  const rooks = piecesOf(chess, "r", side);
  if (rooks.length !== 2 || rank(rooks[0]) !== rank(rooks[1])) return false;
  const [from, to] = rooks.map(file).sort((a, b) => a - b);
  return SQUARES.every((square) => rank(square) !== rank(rooks[0]) || file(square) <= from || file(square) >= to || !chess.get(square));
}

// An enemy piece that the slider on `square` pins to a more valuable piece behind it.
function pinnedBy(chess, square, side) {
  const slider = chess.get(square).type;
  const reach = attacks(chess, square);
  return reach.find((front) => {
    const target = chess.get(front);
    if (!target || target.color === side || target.type === "p" || target.type === "k") return false;
    const without = new Chess(chess.fen());
    without.remove(front);
    return attacks(without, square).some((behind) => {
      const back = without.get(behind);
      return !reach.includes(behind) && back && back.color !== side &&
        VALUES[back.type] > VALUES[target.type] && VALUES[back.type] > VALUES[slider];
    });
  });
}
