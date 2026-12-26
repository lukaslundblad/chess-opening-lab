"""The positions of the Named Lines: what they are called, and which one a Game reaches."""

from __future__ import annotations

from collections.abc import Sequence
from functools import cache
from importlib import resources

import chess

from chess_opening_lab.positions import position_key

# No Named Line is longer than this.
LONGEST_PLIES = 40


@cache
def named_positions() -> dict[str, str]:
    """The positions Named Lines end in, each with its name."""
    text = (resources.files("chess_opening_lab") / "web" / "known-lines.tsv").read_text("utf-8")
    positions: dict[str, str] = {}
    for row in text.splitlines()[1:]:
        board = chess.Board()
        _, name, pgn = row.split("\t")
        for word in pgn.split():
            if not word.endswith("."):
                board.push_san(word)
        positions.setdefault(position_key(board), name)
    return positions


def moves_to_named_position(moves: Sequence[chess.Move]) -> list[str]:
    """A Game's moves (SAN) up to the last position that a Named Line ends in, whatever move
    order led there. Empty if there is none."""
    positions = named_positions()
    board = chess.Board()
    sans, reached = [], 0
    for move in moves[:LONGEST_PLIES]:
        sans.append(board.san_and_push(move))
        if position_key(board) in positions:
            reached = len(sans)
    return sans[:reached]


def deepest_name(moves: Sequence[str]) -> tuple[str, int]:
    """The name of the last Named Line the moves go through, and how many moves lead to the
    first position with that name."""
    positions = named_positions()
    board = chess.Board()
    name, ply = "", 0
    for i, san in enumerate(moves, start=1):
        board.push_san(san)
        found = positions.get(position_key(board))
        if found and found != name:
            name, ply = found, i
    return name, ply
