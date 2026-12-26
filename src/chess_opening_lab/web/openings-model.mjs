// The rules behind the My openings page, without anything on screen: reading and writing PGN,
// adding and removing Saved Lines, and checking moves during Practice.
//
// A Saved Opening is { id, version, name, colour, lines: [{ id, name, moves }], names, notes }.
// `moves` are in SAN from the starting position. `notes` maps the moves that lead to a
// position, joined by spaces, to the Note there, so Saved Lines that share moves share Notes.
// `names` maps the moves of a Variation to its name in the same way.
import { Chess } from "./chess.mjs";

// The Worker refuses anything above these.
export const MAX_LINES = 200;
const MAX_MOVES = 120;
const MAX_NOTE = 1000;

export const noteKey = (moves) => moves.join(" ");
export const newId = () => crypto.randomUUID();

const startsWith = (moves, prefix) => prefix.every((san, i) => moves[i] === san);

// "3.Nf3" or "3...Nf6" for the move at a ply (0 is White's first move).
export function moveLabel(san, ply) {
  return `${Math.floor(ply / 2) + 1}${ply % 2 ? "..." : "."}${san}`;
}

export function positionAfter(moves) {
  const chess = new Chess();
  for (const san of moves) chess.move(san);
  return chess;
}

export function commonMoves(lines) {
  if (!lines.length) return [];
  const [first, ...rest] = lines.map((line) => line.moves);
  let length = first.length;
  for (const moves of rest) {
    let i = 0;
    while (i < length && moves[i] === first[i]) i++;
    length = i;
  }
  return first.slice(0, length);
}

// How many moves a line shares with the lines above it: where it branches off.
export function branchPly(lines, index) {
  const above = lines.slice(0, index);
  return Math.max(0, ...above.map((other) => commonMoves([lines[index], other]).length));
}

// The name of a line in a PGN, or else the move where it leaves the lines above it.
export function lineLabel(lines, index) {
  const { name, moves } = lines[index];
  if (name) return name;
  const shared = branchPly(lines, index);
  if (index === 0 || shared >= moves.length) return index === 0 ? "Main line" : `Line ${index + 1}`;
  return `Line with ${moveLabel(moves[shared], shared)}`;
}

// The Saved Lines as a tree, so that moves they share appear once. A node holds the moves from
// `from` up to `to`. It is a Saved Line of its own (`line`) or a Variation: a shared start, or a
// named one, with what continues from it in `children`. `lines` are all the lines in it.
export function lineTree({ lines, names = {} }, from = 0) {
  const groups = new Map();
  for (const line of lines) {
    const san = line.moves[from];
    groups.set(san, [...(groups.get(san) || []), line]);
  }
  return [...groups.values()].map((group) => {
    let to = Math.max(from, commonMoves(group).length);
    for (let ply = from + 1; ply < to; ply++) {
      if (names[noteKey(group[0].moves.slice(0, ply))]) to = ply;
    }
    const moves = group[0].moves.slice(0, to);
    if (group.length === 1 && to === group[0].moves.length) {
      return { from, to, moves, lines: group, line: group[0], children: [] };
    }
    return { from, to, moves, lines: group, children: lineTree({ lines: group, names }, to) };
  });
}

// The position that stands for an opening in the list: where most of its lines still agree.
export function typicalMoves(opening) {
  const [most] = lineTree(opening).sort((a, b) => b.lines.length - a.lines.length);
  return most ? most.moves : [];
}

// The tree as the page shows it. Named Variations come first, each with its moves from the
// start, so that the Player finds one by its name and not by the moves that lead to it. What
// is in none of them follows. Without names it is the plain tree.
export function openingTree(opening) {
  const { names = {} } = opening;
  const named = [];
  const collect = (nodes) => {
    for (const node of nodes) {
      if (!node.line && names[noteKey(node.moves)]) named.push({ ...node, from: 0 });
      else collect(node.children);
    }
  };
  const tree = lineTree(opening);
  collect(tree);
  if (!named.length) return tree;
  const others = opening.lines.filter((line) => !named.some((node) => node.lines.includes(line)));
  if (others.length === 1) {
    const [line] = others;
    const label = nodeLabel(opening, pathTo(opening, line.id, tree).at(-1));
    return [...named, { from: 0, to: line.moves.length, moves: line.moves, lines: others, line, children: [], label }];
  }
  const rest = lineTree({ lines: others });
  if (rest.length === 1) rest[0].label = "Other lines";
  return [...named, ...rest];
}

// The nodes that lead to a Saved Line, from the first moves to the line's own.
export function pathTo(opening, lineId, tree = openingTree(opening)) {
  const path = [];
  let nodes = tree;
  while (nodes.length) {
    const next = nodes.find((node) => node.lines.some((line) => line.id === lineId));
    if (!next) break;
    path.push(next);
    nodes = next.children;
  }
  return path;
}

// A name the Player gave, or else the move that sets the line or Variation apart.
export function nodeLabel(opening, { from, moves, lines, line, label }) {
  const name = (line ? line.name : opening.names?.[noteKey(moves)]) || label;
  if (name) return name;
  if (lines.length === opening.lines.length && from === 0) return line ? "Main line" : "Shared moves";
  if (from >= moves.length) return "Ends here";
  return `${line ? "Line" : "Lines"} with ${moveLabel(moves[from], from)}`;
}

// A Saved Line's label on its own, away from the tree, so it starts with its named Variations.
export function fullLabel(opening, lineId) {
  return pathTo(opening, lineId)
    .filter((node) => node.line || opening.names?.[noteKey(node.moves)])
    .map((node) => nodeLabel(opening, node))
    .join(": ");
}

// Add moves as a Saved Line. A line that continues an existing one extends it, and the old
// line's name stays with its moves as the name of a Variation. Moves that are already covered
// change nothing, except that a name for them names the Variation. Returns the Saved Opening
// and the id of the line that holds the moves.
export function addLine(opening, moves, name = "") {
  const { lines, names = {} } = opening;
  const key = noteKey(moves);
  const covering = lines.find((line) => startsWith(line.moves, moves));
  if (covering) {
    const isNew = name && covering.moves.length > moves.length && !names[key];
    const named = isNew ? { ...opening, names: { ...names, [key]: name } } : opening;
    return { opening: named, id: covering.id, added: Boolean(isNew) };
  }
  const shorter = lines.find((line) => startsWith(moves, line.moves));
  if (shorter) {
    const longer = { ...shorter, moves, name };
    const kept = shorter.name ? { ...names, [noteKey(shorter.moves)]: shorter.name } : names;
    const extended = lines.map((l) => (l === shorter ? longer : l));
    return { opening: { ...opening, lines: extended, names: kept }, id: longer.id, added: true };
  }
  const line = { id: newId(), name, moves };
  return { opening: { ...opening, lines: [...lines, line], names }, id: line.id, added: true };
}

// Remove a Saved Line. When it was the only one left in a named Variation, the Variation's own
// moves stay as a line, because the Player saved those too.
export function removeLine(opening, lineId) {
  const { names = {} } = opening;
  const removed = opening.lines.find((line) => line.id === lineId);
  const others = opening.lines.filter((line) => line !== removed);
  const variation = pathTo(opening, lineId)
    .filter((node) => !node.line && names[noteKey(node.moves)])
    .at(-1);
  let lines = others;
  if (variation?.lines.length === 1) {
    const rest = { ...removed, name: names[noteKey(variation.moves)], moves: variation.moves };
    lines = opening.lines.map((line) => (line === removed ? rest : line));
  }
  return { ...opening, lines, names: pruneNames(lines, names), notes: pruneNotes(lines, opening.notes) };
}

// Drop names of Variations that no Saved Line continues any more.
function pruneNames(lines, names) {
  const continued = (key) => {
    const moves = key.split(" ");
    return lines.some((line) => line.moves.length > moves.length && startsWith(line.moves, moves));
  };
  return Object.fromEntries(Object.entries(names).filter(([key]) => continued(key)));
}

// Drop Notes at positions no Saved Line reaches any more.
export function pruneNotes(lines, notes) {
  const reached = new Set([""]);
  for (const { moves } of lines) moves.forEach((_, i) => reached.add(noteKey(moves.slice(0, i + 1))));
  return Object.fromEntries(Object.entries(notes).filter(([key]) => reached.has(key)));
}

export function mergeImport(opening, imported) {
  let merged = opening;
  for (const line of imported.lines) merged = addLine(merged, line.moves, line.name).opening;
  if (merged.lines.length > MAX_LINES) throw new Error(`An opening can hold at most ${MAX_LINES} lines.`);
  return { ...merged, notes: { ...imported.notes, ...opening.notes } };
}

// ---------------------------------------------------------------------------------------
// PGN

const TOKEN =
  /\{([^}]*)\}|;([^\n]*)|\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]|(\()|(\))|(\$\d+)|(1-0|0-1|1\/2-1\/2|\*)|(\d+\s*\.+|\d+(?=\s))|([^\s(){};[\]]+)|(\S)/g;

// Lichess and chess.com put arrows and clocks in comments, as in [%cal Gd2d4].
const cleanComment = (text) => text.replace(/\[%[^\]]*\]/g, "").replace(/\s+/g, " ").trim();

const START = new Chess().fen();
const FIGURINES = "♔♕♖♗♘♙♚♛♜♝♞♟";

// Copied text can have piece symbols, invisible characters and typographic dashes in it.
const plainMoves = (text) =>
  text
    .replace(/[♔-♟]\uFE0E?/g, (symbol) => ["K", "Q", "R", "B", "N", ""][FIGURINES.indexOf(symbol[0]) % 6])
    .replace(/[\u200B-\u200F\u2060\uFEFF]/g, "")
    .replace(/½[-–]½/g, "1/2-1/2")
    .replace(/\b([0O])[–—](?=[0O])/g, "$1-");

// The pieces, the side to move and castling. Programs write the rest of a FEN differently.
export const samePosition = (a, b) =>
  a.trim().split(/\s+/).slice(0, 3).join(" ") === b.trim().split(/\s+/).slice(0, 3).join(" ");

// Every line in a PGN, or in plain moves such as "1.e4 c6 2.d4 d5": each variation becomes a
// line of its own, and comments become Notes. Several games in one PGN are all read. Lines are
// cut where the Worker's limit is, so that a whole long game can be pasted. A PGN that starts
// from another position needs `movesTo`, which gives the moves that lead to a FEN, or null.
export function parsePgn(source, movesTo = () => null) {
  const text = plainMoves(source);
  const lines = [];
  const notes = {};
  let root, node, stack, pending, chapter, started;
  const begin = () => {
    root = { moves: [], children: [], fen: START };
    node = root;
    stack = [];
    pending = "";
    chapter = "";
    started = false;
  };
  const addNote = (target, comment) => {
    const key = noteKey(target.moves);
    if (!notes[key]) notes[key] = comment;
    else if (!notes[key].includes(comment)) notes[key] += ` ${comment}`;
  };
  const finish = () => {
    let name = chapter;
    const walk = (at) => {
      if (!at.children.length && at !== root) {
        lines.push({ name, moves: at.moves.slice(0, MAX_MOVES) });
        name = "";
      }
      at.children.forEach(walk);
    };
    walk(root);
    begin();
  };
  const play = (raw) => {
    const san = raw.replace(/[!?]+$/, "");
    if (!san || /^(e\.?p\.?|--|Z0)$/.test(san)) return;
    const chess = new Chess(node.fen);
    let move;
    try {
      move = chess.move(san);
    } catch {
      const after = node.moves.length
        ? `after ${moveLabel(node.moves.at(-1), node.moves.length - 1)}`
        : "as the first move";
      throw new Error(`“${raw.slice(0, 20)}” can't be played ${after}.`);
    }
    let next = node.children.find((child) => child.moves.at(-1) === move.san);
    if (!next) {
      next = { parent: node, moves: [...node.moves, move.san], children: [], fen: chess.fen() };
      node.children.push(next);
    }
    node = next;
    started = true;
    if (pending) addNote(node, pending);
    pending = "";
  };

  begin();
  let afterOpen = false;
  for (const match of text.matchAll(TOKEN)) {
    const [, braces, semicolon, tag, value, open, close, nag, result, number, word, other] = match;
    const comment = braces ?? semicolon;
    if (comment !== undefined) {
      const cleaned = cleanComment(comment);
      // A comment that opens a variation is about the move that follows it.
      if (cleaned && afterOpen) pending = cleaned;
      else if (cleaned) addNote(node, cleaned);
      continue;
    }
    if (nag || number) continue;
    afterOpen = false;
    if (tag) {
      if (started) finish();
      if (tag.toLowerCase() === "fen" && !samePosition(value, START)) {
        const moves = movesTo(value);
        if (!moves) {
          throw new Error("This line starts from a position in the middle of a game. Copy it from the first move.");
        }
        root = { moves, children: [], fen: value };
        node = root;
      }
      if (tag === "ChapterName") chapter = value.replace(/\\(.)/g, "$1").slice(0, 100);
    } else if (open) {
      if (!node.parent) throw new Error("A variation starts before the first move.");
      stack.push(node);
      node = node.parent;
      afterOpen = true;
    } else if (close) {
      if (!stack.length) throw new Error("There is a “)” without a “(”.");
      node = stack.pop();
      pending = "";
    } else if (result) {
      if (!stack.length) finish();
    } else if (other) {
      throw new Error(`Couldn't read “${other}”.`);
    } else {
      // "1.e4" is read as a number and a move, so a word is always a move.
      play(word);
    }
  }
  if (stack.length) throw new Error("There is a “(” without a “)”.");
  finish();
  if (!lines.length) throw new Error("There are no moves in that text.");
  if (lines.length > MAX_LINES) throw new Error(`That is more than ${MAX_LINES} lines.`);
  for (const key of Object.keys(notes)) notes[key] = notes[key].slice(0, MAX_NOTE);
  return { lines, notes };
}

const tagValue = (text) => text.replace(/[\\"]/g, "\\$&");

// One PGN game per Saved Line, which Lichess and chess.com studies import as chapters.
export function toPgn(opening) {
  const comment = (moves) => {
    const note = opening.notes[noteKey(moves)];
    return note ? ` {${note.replace(/\}/g, ")").replace(/\s+/g, " ")}}` : "";
  };
  return opening.lines
    .map((line) => {
      const tags = [
        ["Event", opening.name],
        ["ChapterName", fullLabel(opening, line.id).slice(0, 100)],
        ["Orientation", opening.colour],
        ["Result", "*"],
      ].map(([tag, value]) => `[${tag} "${tagValue(value)}"]`);
      const moves = line.moves.map((san, i) => moveLabel(san, i) + comment(line.moves.slice(0, i + 1)));
      return `${tags.join("\n")}\n\n${comment([]).trim()} ${moves.join(" ")} *\n`.replace("\n\n ", "\n\n");
    })
    .join("\n");
}

// ---------------------------------------------------------------------------------------
// Practice

export function isPlayersTurn(colour, ply) {
  return (ply % 2 === 0) === (colour === "white");
}

// How a move the Player tries compares with the Saved Line being practised: "right",
// "other-line" when it belongs to another Saved Line from the same moves, or "wrong".
export function judgeMove(lines, line, ply, san) {
  if (line.moves[ply] === san) return "right";
  const before = line.moves.slice(0, ply);
  const elsewhere = lines.some((l) => l.moves[ply] === san && startsWith(l.moves, before));
  return elsewhere ? "other-line" : "wrong";
}

export function shuffled(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
