// A Model Game with its comments as a PGN file, to keep it in a study on Lichess or elsewhere.
// What the Player does in the same positions stays out, because a study can be public.
const SIGNS = { strong: "$1", inaccuracy: "$6", mistake: "$2" };
const RESULTS = { white: { win: "1-0", loss: "0-1" }, black: { win: "0-1", loss: "1-0" } };

// Not every program reads an escaped quote in a tag.
const tag = (name, value) => `[${name} "${String(value).replaceAll('"', "'").replaceAll("\\", "")}"]`;
const comment = (text) => (text ? `{ ${text.replace(/[{}]/g, "").replace(/\s+/g, " ").trim()} }` : "");
const number = (ply, always) => (ply % 2 ? (always ? `${(ply + 1) / 2}...` : "") : `${ply / 2 + 1}.`);

// Moves from a ply on, such as "12... Nf6 13. O-O".
const line = (from, moves) => moves.map((san, i) => `${number(from + i, i === 0)} ${san}`.trim()).join(" ");

export function modelPgn(game) {
  const { moves, notes, kinds, intro, lessons, colour, outcome } = game;
  const result = RESULTS[colour][outcome] ?? "1/2-1/2";
  const tags = [
    ["Event", game.event], ["Site", game.url], ["Date", game.date.replaceAll("-", ".")], ["Round", "?"],
    ["White", game.white], ["Black", game.black], ["Result", result],
    ["WhiteElo", game.ratings[0]], ["BlackElo", game.ratings[1]],
  ];
  const out = [comment(intro.join(" "))];
  let interrupted = true; // whether a black move needs its number, as after a comment
  for (const [ply, san] of moves.entries()) {
    const note = notes[ply] ?? {};
    // The lessons belong to the last move: after a better line, not every program reads a comment.
    const end = ply === moves.length - 1 && lessons.length ? `What to take with you: ${lessons.join(" ")}` : "";
    const said = [note.text, note.rare, end].filter(Boolean).join(" ");
    const better = note.line ? `(${line(note.line.from, note.line.moves)})` : "";
    const after = [SIGNS[kinds[ply]], comment(said), better].filter(Boolean);
    out.push(number(ply, interrupted), san, ...after);
    interrupted = Boolean(said || better);
  }
  out.push(result);
  return `${tags.map(([name, value]) => tag(name, value)).join("\n")}\n\n${out.filter(Boolean).join(" ")}\n`;
}

const plain = (name) => name.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
export const fileName = ({ names, date }) => `${names.map(plain).join("-")}-${date}.pgn`;

export function savePgn(game) {
  const address = URL.createObjectURL(new Blob([modelPgn(game)], { type: "application/x-chess-pgn" }));
  const link = Object.assign(document.createElement("a"), { href: address, download: fileName(game) });
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}
