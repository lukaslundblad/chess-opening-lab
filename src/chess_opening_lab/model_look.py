"""Stockfish's look at a Model Game: how good every position is, and what else could be played."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.positions import expected_score

# How many moves are compared in every position, and how much of each line is kept.
COMPARED = 3
KEPT_PLIES = 10


@dataclass(frozen=True)
class Look:
    """`lines` holds Stockfish's best moves in every position of the game, the best first: the
    Evaluation (centipawns from White's side) and the line (UCI). The last position can have
    none, because the game is over."""

    moves: tuple[str, ...]
    lines: tuple[tuple[tuple[int, tuple[str, ...]], ...], ...]

    def value(self, position: int) -> int:
        """The Evaluation after `position` moves, from White's side."""
        lines = self.lines[position]
        if lines:
            return lines[0][0]
        board = chess.Board()
        for san in self.moves:
            board.push_san(san)
        if board.is_checkmate():
            return -10_000 if board.turn == chess.WHITE else 10_000
        return 0

    def score(self, position: int, colour: str) -> float:
        """The expected score of a side after `position` moves."""
        return self.expected(self.value(position), colour)

    @staticmethod
    def expected(value: int, colour: str) -> float:
        """An Evaluation from White's side as the expected score of a side."""
        score = expected_score(value)
        return score if colour == "white" else 1 - score

    def cost(self, ply: int) -> float:
        """How much expected score the move at `ply` gave away, for the side that played it."""
        mover = "black" if ply % 2 else "white"
        if self.is_best(ply):
            return 0.0
        return max(0.0, self.score(ply, mover) - self.score(ply + 1, mover))

    def is_best(self, ply: int) -> bool:
        board = self.board(ply)
        lines = self.lines[ply]
        return bool(lines) and board.parse_san(self.moves[ply]).uci() == lines[0][1][0]

    def lead(self, ply: int) -> float:
        """How much worse the second-best move is, for the side to move."""
        lines = self.lines[ply]
        if len(lines) < 2:
            return 0.0
        first, second = (expected_score(value) for value, _ in lines[:2])
        return first - second if ply % 2 == 0 else second - first

    def board(self, ply: int) -> chess.Board:
        """The position before the move at `ply`."""
        board = chess.Board()
        for san in self.moves[:ply]:
            board.push_san(san)
        return board

    def to_dict(self) -> dict[str, Any]:
        return {
            "lines": [[[value, " ".join(line)] for value, line in lines] for lines in self.lines]
        }

    @classmethod
    def from_dict(cls, moves: Sequence[str], data: dict[str, Any]) -> Look:
        return cls(
            tuple(moves),
            tuple(
                tuple((value, tuple(line.split())) for value, line in lines)
                for lines in data["lines"]
            ),
        )


def look_at(moves: Sequence[str], evaluator: Evaluator) -> Look:
    """Ask Stockfish about every position of a game."""
    board = chess.Board()
    lines = []
    for san in (*moves, None):
        lines.append(
            tuple(
                (value, tuple(line[:KEPT_PLIES]))
                for value, line in evaluator.best_lines(board, COMPARED)
                if line
            )
        )
        if san:
            board.push_san(san)
    return Look(tuple(moves), tuple(lines))
