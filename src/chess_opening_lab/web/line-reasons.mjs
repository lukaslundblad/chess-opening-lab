// Why a move of a line is played, for Practice to say after a right answer. The nightly report
// works the Reasons out (see line_reasons.py), and for a line saved today Practice reads them from
// the board itself (see explain.mjs).
import { positionsOf } from "./main-moves.mjs";

let reasons = {};

// Practice works without them, so nothing waits for this and a failure is not shown.
export async function loadReasons() {
  const response = await fetch("reasons.json", { cache: "no-cache" }).catch(() => null);
  if (response?.ok) reasons = await response.json().catch(() => ({}));
}

export const reasonFor = (moves, ply, known = reasons) => known[`${positionsOf(moves)[ply]} ${moves[ply]}`] ?? "";
