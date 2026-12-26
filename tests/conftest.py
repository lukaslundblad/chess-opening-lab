from __future__ import annotations

import re
from typing import Any

import chess

from chess_opening_lab.games import Game
from chess_opening_lab.positions import position_key

PLAYER = "laselu"


def chesscom_game(
    uuid: str = "g1",
    *,
    white: str = PLAYER,
    black: str = "Opponent",
    white_result: str = "win",
    black_result: str = "resigned",
    rules: str = "chess",
    time_class: str = "blitz",
    end_time: int = 1_700_000_000,
    initial_setup: str | None = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
) -> dict[str, Any]:
    """A chess.com game record shaped like the real API's."""
    record: dict[str, Any] = {
        "url": f"https://www.chess.com/game/live/{uuid}",
        "pgn": '[Event "Live Chess"]\n\n1. d4 d5 2. c4 1-0',
        "time_control": "180",
        "end_time": end_time,
        "rated": True,
        "uuid": uuid,
        "time_class": time_class,
        "rules": rules,
        "white": {"rating": 1300, "result": white_result, "username": white},
        "black": {"rating": 1250, "result": black_result, "username": black},
    }
    if initial_setup is not None:
        record["initial_setup"] = initial_setup
    return record


def make_game(sans: str, *, colour: str = "white", uuid: str = "g1", outcome: str = "win") -> Game:
    """A Game whose moves are the given space-separated SAN moves."""
    return Game(
        uuid=uuid,
        url=f"https://www.chess.com/game/live/{uuid}",
        end_time=1_700_000_000,
        time_class="blitz",
        time_control="180",
        rated=True,
        colour=colour,  # type: ignore[arg-type]
        opponent="Opponent",
        player_rating=1300,
        opponent_rating=1300,
        outcome=outcome,  # type: ignore[arg-type]
        pgn=sans,
    )


class FakeTheory:
    """A TheorySource where each given Line was played by `games` Master Games."""

    def __init__(self, *lines: str, games: int = 100) -> None:
        self.counts: dict[str, dict[str, int]] = {}
        for line in lines:
            board = chess.Board()
            for san in line.split():
                move = board.parse_san(san)
                moves = self.counts.setdefault(position_key(board), {})
                moves[move.uci()] = moves.get(move.uci(), 0) + games
                board.push(move)

    def master_move_counts(self, board: chess.Board) -> dict[str, int]:
        return self.counts.get(position_key(board), {})


class FakeEvaluator:
    """Evaluates positions reached by given SAN prefixes; everything else is 0.

    Its best move is the highest-valued legal move, or the first in UCI order on a tie.
    """

    def __init__(self, evaluations: dict[str, int] | None = None) -> None:
        self.by_key: dict[str, int] = {}
        for sans, cp in (evaluations or {}).items():
            board = chess.Board()
            for san in sans.split():
                board.push_san(san)
            self.by_key[position_key(board)] = cp

    def evaluate(self, board: chess.Board) -> int:
        return self.by_key.get(position_key(board), 0)

    def best_move(self, board: chess.Board) -> str | None:
        sign = 1 if board.turn == chess.WHITE else -1
        moves = sorted(
            board.legal_moves, key=lambda m: (-sign * self.move_value(board, m.uci()), m.uci())
        )
        return moves[0].uci() if moves else None

    def best_line(self, board: chess.Board, plies: int) -> list[str]:
        board = board.copy(stack=False)
        line: list[str] = []
        while len(line) < plies:
            move = self.best_move(board)
            if move is None:
                break
            line.append(move)
            board.push_uci(move)
        return line

    def best_lines(self, board: chess.Board, count: int) -> list[tuple[int, list[str]]]:
        sign = 1 if board.turn == chess.WHITE else -1
        moves = [(self.move_value(board, m.uci()), [m.uci()]) for m in board.legal_moves]
        best = sorted(moves, key=lambda move: (-sign * move[0], move[1]))[:count]
        given = self.by_key.get(position_key(board))
        # The best move is worth what the position is, if that was given.
        return best if given is None else [(given, best[0][1]), *best[1:]]

    def move_value(self, board: chess.Board, move: str) -> int:
        after = board.copy(stack=False)
        after.push_uci(move)
        return self.evaluate(after)


_MARK = re.compile(
    r'<span data-before="([^"]*)"(?: data-fen="([^"]*)")? data-colour="\w+">(.*?)</span>'
)


def without_marks(text: str) -> str:
    """The text without the marks that preview.mjs reads."""
    return _MARK.sub(r"\3", text)


def assert_marks_can_be_played(text: str) -> None:
    """Every marked move is legal after the moves before it."""
    marks = _MARK.findall(text)
    assert marks
    for before, fen, moves in marks:
        board = chess.Board(fen or chess.STARTING_FEN)
        for word in [*before.split(), *moves.split()]:
            board.push_san(re.sub(r"^\d+\.+", "", word))
