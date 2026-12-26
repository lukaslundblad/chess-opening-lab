"""The Reasons for the Player's moves in their lines, for Practice to show."""

from __future__ import annotations

import sys
from collections.abc import Iterable
from typing import Any

import chess
import httpx

from chess_opening_lab.reasons import reasons_for

# Practice says this much after a right move.
SHOWN_REASONS = 2


def _login(password_hash: str) -> dict[str, str]:
    """What the website lets the nightly job in with, if it has a Site Password."""
    return {"authorization": f"Bearer {password_hash}"} if password_hash else {}


def saved_openings(site: str, password_hash: str = "") -> list[dict[str, Any]]:
    """The Saved Openings from the website's own storage. They are extra here, so when the
    site can't be reached the report goes on without them."""
    try:
        response = httpx.get(f"{site}/api/openings", headers=_login(password_hash), timeout=20)
        response.raise_for_status()
        openings: list[dict[str, Any]] = response.json()["openings"]
    except (httpx.HTTPError, ValueError, KeyError) as error:
        print(f"Left out the Reasons for Saved Openings: {error}", file=sys.stderr)
        return []
    return openings


def main_moves(site: str, password_hash: str = "") -> dict[str, str]:
    """The moves that the Player chose as their own, by position (pieces, side to move and
    castling), from the website's own storage."""
    try:
        response = httpx.get(f"{site}/api/main-moves", headers=_login(password_hash), timeout=20)
        response.raise_for_status()
        mains: dict[str, str] = response.json()["mains"]
    except (httpx.HTTPError, ValueError, KeyError) as error:
        print(f"Left out the Main Moves: {error}", file=sys.stderr)
        return {}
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
