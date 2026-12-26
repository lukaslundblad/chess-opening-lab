from __future__ import annotations

import chess
import pytest

from chess_opening_lab.endgames import (
    EndgameAnalysis,
    analyse_endgame,
    endgame_type,
    is_endgame,
)
from tests.conftest import FakeEvaluator, make_game


@pytest.mark.parametrize(
    ("fen", "expected"),
    [
        ("4k3/8/8/8/8/8/8/4K3 w - - 0 1", True),
        ("r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1", True),
        ("r3k2r/8/8/8/8/8/8/R2QK2R w - - 0 1", False),  # a queen is on
        ("r1b1k2r/8/8/8/8/8/8/R3K2R w - - 0 1", False),  # Black has three pieces
        (chess.STARTING_FEN, False),
    ],
)
def test_is_endgame(fen: str, expected: bool) -> None:
    assert is_endgame(chess.Board(fen)) is expected


@pytest.mark.parametrize(
    ("fen", "kind"),
    [
        ("4k3/4p3/8/8/8/8/4P3/4K3 w - - 0 1", "Pawn endgame"),
        ("r3k3/8/8/8/8/8/8/R3K3 w - - 0 1", "Rook endgame"),
        ("4k3/8/8/8/8/8/8/R1B1K3 w - - 0 1", "Rook and minor piece endgame"),
        ("2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1", "Bishop endgame"),
        ("1n2k3/8/8/8/8/8/8/1N2K3 w - - 0 1", "Knight endgame"),
        ("1n2k3/8/8/8/8/8/8/2B1K3 w - - 0 1", "Bishop vs knight endgame"),
        ("1nb1k3/8/8/8/8/8/8/2B1K3 w - - 0 1", "Minor piece endgame"),
    ],
)
def test_endgame_type(fen: str, kind: str) -> None:
    assert endgame_type(chess.Board(fen)) == kind


# A game that trades down into an Endgame (rook and knight against bishop and knight).
TRADES = (
    "c3 d5 g3 g6 f3 a6 d3 Bf5 Bd2 Bxd3 Bc1 Bxb1 a4 c6 Bf4 Ba2 Qxd5 Bxd5 Bxb8 Qxb8 "
    "Bg2 Bxf3 Bxf3 Qxg3+ hxg3 h5 Bxh5 Rxh5 Rxh5 gxh5 Nf3 b5 axb5 axb5 Rxa8+"
)


def test_no_endgame_in_a_short_game() -> None:
    assert analyse_endgame(make_game("e4 e5 Nf3"), FakeEvaluator()) is None


def test_endgame_start_and_kind() -> None:
    game = make_game(TRADES + " Kd7 Ra7+", colour="white")
    analysis = analyse_endgame(game, FakeEvaluator())
    assert analysis is not None
    assert analysis.ply == len(TRADES.split())
    assert analysis.kind == "Rook and minor piece endgame"
    assert analysis.slip_count == 0
    assert not analysis.was_winning
    assert analysis.was_holdable


def test_a_slip_in_the_endgame_is_recorded_with_the_better_move() -> None:
    game = make_game(TRADES + " Kd7 Ra7+", colour="black")
    # Black (the Player) is winning at the start, then 35...Kd7 throws it away.
    evaluator = FakeEvaluator({TRADES: -250, TRADES + " Kd7": 100, TRADES + " Kd7 Ra7+": 100})
    analysis = analyse_endgame(game, evaluator)
    assert analysis is not None
    assert analysis.was_winning
    assert analysis.slip_count == 1
    slip = analysis.slips[0]
    assert slip.move == "Kd7"
    assert slip.best is not None
    assert EndgameAnalysis.from_dict(analysis.to_dict()) == analysis
