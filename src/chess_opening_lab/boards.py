"""Board diagrams as SVG, with arrows for the moves that matter."""

from __future__ import annotations

from collections.abc import Sequence

import chess
import chess.pgn
import chess.svg

GOOD = "#2e9e4f"  # what masters or Stockfish play
BAD = "#d9473b"  # what the Player played
SIZE = 360
SMALL = 240


def board_svg(
    board: chess.Board,
    *,
    flipped: bool = False,
    good: Sequence[chess.Move] = (),
    bad: Sequence[chess.Move] = (),
    size: int = SIZE,
) -> str:
    arrows = [chess.pgn.Arrow(m.from_square, m.to_square, color=GOOD) for m in good]
    arrows += [chess.pgn.Arrow(m.from_square, m.to_square, color=BAD) for m in bad if m not in good]
    return (
        chess.svg.board(
            board, orientation=chess.BLACK if flipped else chess.WHITE, arrows=arrows, size=size
        )
        + "\n"
    )


def parse_moves(board: chess.Board, moves: Sequence[str]) -> list[chess.Move]:
    """Moves given in SAN or UCI that are legal on the board; others are skipped."""
    parsed = []
    for text in moves:
        for parse in (board.parse_san, board.parse_uci):
            try:
                parsed.append(parse(text))
                break
            except ValueError:
                continue
    return parsed
