"""Theory and the Book Exit: where a Game leaves what Master Games have played."""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Literal, Protocol

import chess
import chess.pgn

from chess_opening_lab.games import Game
from chess_opening_lab.positions import position_key

# A position counts as Theory while at least this many Master Games have reached it.
MIN_MASTER_GAMES = 20

ExitBy = Literal["player", "opponent"]


class TheorySource(Protocol):
    def master_move_counts(self, board: chess.Board) -> dict[str, int]:
        """How many Master Games played each move (UCI) from this position."""
        ...


@dataclass(frozen=True)
class BookExit:
    """Where a Game left Theory.

    `line` is the Line: every move (SAN) up to and including the exit move.
    `ply` is the index of the exit move in the Game (0 is White's first move).
    """

    ply: int
    by: ExitBy
    line: tuple[str, ...]
    exit_move_masters: int
    last_theory_key: str


def game_moves(game: Game) -> list[chess.Move]:
    parsed = chess.pgn.read_game(io.StringIO(game.pgn))
    if parsed is None:
        return []
    return list(parsed.mainline_moves())


def find_book_exit(
    game: Game, source: TheorySource, min_master_games: int = MIN_MASTER_GAMES
) -> BookExit | None:
    """The first move of the Game that leaves Theory, or None if it never does."""
    board = chess.Board()
    line: list[str] = []
    for ply, move in enumerate(game_moves(game)):
        counts = source.master_move_counts(board)
        masters = counts.get(move.uci(), 0)
        if masters < min_master_games:
            mover_is_white = board.turn == chess.WHITE
            player_is_white = game.colour == "white"
            return BookExit(
                ply=ply,
                by="player" if mover_is_white == player_is_white else "opponent",
                line=(*line, board.san(move)),
                exit_move_masters=masters,
                last_theory_key=position_key(board),
            )
        line.append(board.san(move))
        board.push(move)
    return None
