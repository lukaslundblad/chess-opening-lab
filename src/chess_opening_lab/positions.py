"""Identifying positions independently of the move order that reached them."""

from __future__ import annotations

import math

import chess

# A Player move is a Slip when it lowers their expected score by this much (0 to 1 scale).
# Lichess calls a drop of this size a mistake.
SLIP_DROP = 0.10


def position_key(board: chess.Board) -> str:
    """The position as FEN without move counters, so transpositions share one key."""
    return " ".join(board.fen(en_passant="legal").split(" ")[:4])


def expected_score(centipawns: int) -> float:
    """Expected score (0 to 1) for a side that the Evaluation puts `centipawns` ahead.

    Uses the same curve as Lichess, which maps engine centipawns to winning chances.
    """
    return 1 / (1 + math.exp(-0.00368208 * centipawns))
