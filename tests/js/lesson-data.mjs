// A Lesson as the nightly report writes it, and the Frequent Opening it belongs to.
export const SLAV = {
  id: "games-slav",
  name: "Slav Defense",
  colour: "white",
  notes: {},
  lines: [{ id: "a", name: "", moves: ["d4", "d5", "c4", "c6", "Nc3"] }],
};

export const BISHOP_LESSON = {
  colour: "white",
  line: "d4 d5 c4 c6 Nc3",
  key: "lesson:white:rn1qkbnr/pp2pppp/2p5/3p1b2/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq",
  moves: ["d4", "d5", "c4", "c6", "Nc3", "Bf5", "Qb3", "Qb6", "Qxb6"],
  start: 5,
  met: 40,
  steps: [
    { ply: 6, why: "attacks the pawn on b7", source: "stockfish", also: ["cxd5"], usual: "Nf3", times: 7, games: 13, cost: 75 },
    { ply: 8, why: "", source: "stockfish", also: [], usual: "", times: 0, games: 0, cost: 0 },
  ],
  replies: [{ ply: 5, times: 12, games: 40 }],
  next: [{ san: "cxd5", why: "trades pawns on d5" }],
};
