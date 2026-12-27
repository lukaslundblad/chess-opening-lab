"""The Reasons for the Player's moves in their lines, for Practice to show."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

import chess

from chess_opening_lab.reasons import reasons_for
from chess_opening_lab.site_storage import read_site

# Practice says this much after a right move.
SHOWN_REASONS = 2


def saved_openings(site: str, password_hash: str = "") -> list[dict[str, Any]]:
    """The Saved Openings from the website's own storage. They are extra here, so when the
    site can't be reached the report goes on without them."""
    answer = read_site(site, "openings", password_hash)
    openings: list[dict[str, Any]] = (answer or {}).get("openings", [])
    return openings


def main_moves(site: str, password_hash: str = "") -> dict[str, str]:
    """The moves that the Player chose as their own, by position (pieces, side to move and
    castling), from the website's own storage."""
    answer = read_site(site, "main-moves", password_hash)
    mains: dict[str, str] = (answer or {}).get("mains", {})
    return mains


def line_reasons(openings: Iterable[dict[str, Any]]) -> dict[str, str]:
    """For each move of the Player's in the lines, why it is played. The key is the position
    (pieces, side to move and castling) and the move, as in line-reasons.mjs."""
    found: dict[str, str] = {}
    for opening in openings:
        own = 0 if opening["colour"] == "white" else 1
        for line in opening["lines"]:
            board = chess.Board()
            try:
                moves = [board.push_san(san) for san in line["moves"]]
            except ValueError:
                continue  # the page checks saved moves, but the report must not stop on one
            board.reset()
            for ply, move in enumerate(moves):
                if ply % 2 == own:
                    key = f"{' '.join(board.fen().split(' ')[:3])} {line['moves'][ply]}"
                    reasons = reasons_for(board, move, moves[ply + 1 :])
                    found.setdefault(key, " and ".join(reasons[:SHOWN_REASONS]))
                board.push(move)
    return found
