"""Endgames: where they start in a Game, what type they are, and how the Player played them."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Game
from chess_opening_lab.positions import SLIP_DROP, expected_score
from chess_opening_lab.theory import game_moves

# How many plies of an Endgame are judged: 30 moves by each side.
ENDGAME_PLIES = 60
# The Player is winning at the Endgame's start at +2 pawns or more; Conversion is
# whether they then won.
WINNING_CENTIPAWNS = 200
# The Player can Hold an Endgame that starts between these Evaluations; Hold is
# whether they then avoided losing.
HOLDABLE_CENTIPAWNS = (-150, 50)
# Slips kept per Endgame for drills.
MAX_DRILL_SLIPS = 3


def is_endgame(board: chess.Board) -> bool:
    """Queens are off and each side has at most two other pieces."""
    if board.pieces(chess.QUEEN, chess.WHITE) or board.pieces(chess.QUEEN, chess.BLACK):
        return False
    for colour in (chess.WHITE, chess.BLACK):
        pieces = sum(
            len(board.pieces(piece, colour)) for piece in (chess.ROOK, chess.BISHOP, chess.KNIGHT)
        )
        if pieces > 2:
            return False
    return True


def endgame_type(board: chess.Board) -> str:
    """A name for the Endgame from the pieces left, such as 'Rook endgame'."""
    sides: list[tuple[int, frozenset[str]]] = []
    for colour in (chess.WHITE, chess.BLACK):
        side_minors = frozenset(
            kind
            for kind, piece in (("bishop", chess.BISHOP), ("knight", chess.KNIGHT))
            if board.pieces(piece, colour)
        )
        sides.append((len(board.pieces(chess.ROOK, colour)), side_minors))
    rooks = sides[0][0] + sides[1][0]
    minors = sides[0][1] | sides[1][1]
    if rooks == 0 and not minors:
        return "Pawn endgame"
    if not minors:
        return "Rook endgame"
    if rooks:
        return "Rook and minor piece endgame"
    if minors == {"bishop"}:
        return "Bishop endgame"
    if minors == {"knight"}:
        return "Knight endgame"
    if sides[0][1] != sides[1][1] and all(len(m) == 1 for _, m in sides):
        return "Bishop vs knight endgame"
    return "Minor piece endgame"


@dataclass(frozen=True)
class EndgameSlip:
    """A Slip in an Endgame, with what Stockfish would have played instead."""

    fen: str
    move: str
    best: str | None
    drop: float


@dataclass(frozen=True)
class EndgameAnalysis:
    """How the Player played an Endgame. Expected scores are from the Player's side.

    `slips` keeps only the costliest few, for drills; `slip_count` counts them all.
    """

    ply: int
    kind: str
    start_centipawns: int
    score_at_start: float
    score_at_end: float
    slip_count: int = 0
    slips: tuple[EndgameSlip, ...] = ()

    @property
    def drop(self) -> float:
        return self.score_at_start - self.score_at_end

    @property
    def was_winning(self) -> bool:
        return self.start_centipawns >= WINNING_CENTIPAWNS

    @property
    def was_holdable(self) -> bool:
        low, high = HOLDABLE_CENTIPAWNS
        return low <= self.start_centipawns < high

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> EndgameAnalysis:
        return cls(**{**data, "slips": tuple(EndgameSlip(**s) for s in data.get("slips", ()))})


def analyse_endgame(game: Game, evaluator: Evaluator) -> EndgameAnalysis | None:
    """Judge the Player's play from the first Endgame position, or None if none is reached."""
    moves = game_moves(game)
    board = chess.Board()
    start = None
    for ply, move in enumerate(moves):
        if is_endgame(board):
            start = ply
            break
        board.push(move)
    else:
        if moves and is_endgame(board):
            start = len(moves)
    if start is None:
        return None

    sign = 1 if game.colour == "white" else -1
    player_is_white = game.colour == "white"
    start_cp = sign * evaluator.evaluate(board)
    scores = [expected_score(start_cp)]
    kind = endgame_type(board)
    slips: list[EndgameSlip] = []
    for move in moves[start : start + ENDGAME_PLIES]:
        players_move = (board.turn == chess.WHITE) == player_is_white
        before = board.copy(stack=False)
        san = board.san(move)
        board.push(move)
        score = expected_score(sign * evaluator.evaluate(board))
        drop = scores[-1] - score
        if players_move and drop >= SLIP_DROP:
            slips.append(EndgameSlip(before.fen(), san, _san(before, evaluator), round(drop, 3)))
        scores.append(score)

    worst = sorted(slips, key=lambda s: -s.drop)[:MAX_DRILL_SLIPS]
    return EndgameAnalysis(
        ply=start,
        kind=kind,
        start_centipawns=start_cp,
        score_at_start=round(scores[0], 4),
        score_at_end=round(scores[-1], 4),
        slip_count=len(slips),
        slips=tuple(worst),
    )


def _san(board: chess.Board, evaluator: Evaluator) -> str | None:
    uci = evaluator.best_move(board)
    return None if uci is None else board.san(chess.Move.from_uci(uci))
