from __future__ import annotations

import chess

from chess_opening_lab.exit_choice import choice_cost, exit_choices
from tests.conftest import FakeEvaluator


def test_masters_moves_then_the_players_exit_judged_from_the_players_side() -> None:
    board = chess.Board()
    board.push_san("d4")
    board.push_san("c5")
    counts = {"d4d5": 6844, "c2c3": 721, "e2e3": 673, "c2c4": 3}
    evaluator = FakeEvaluator({"d4 c5 d5": 65, "d4 c5 c3": 5, "d4 c5 e3": 25, "d4 c5 c4": -5})

    choices = exit_choices(board, counts, {"c4": 40}, evaluator)

    assert [(c.san, c.is_theory, c.player_games, c.value_cp) for c in choices] == [
        ("d5", True, 0, 65),
        ("c3", True, 0, 5),
        ("e3", True, 0, 25),
        ("c4", False, 40, -5),
    ]
    assert round(choices[0].master_share, 2) == 0.83
    assert choice_cost(choices) == 70


def test_values_are_from_black_side_for_black() -> None:
    board = chess.Board()
    board.push_san("e4")
    evaluator = FakeEvaluator({"e4 c5": 30, "e4 a6": 90})
    choices = exit_choices(board, {"c7c5": 100}, {"a6": 2}, evaluator)
    assert [(c.san, c.value_cp) for c in choices] == [("c5", -30), ("a6", -90)]
    assert choice_cost(choices) == 60


def test_without_stockfish_there_is_no_cost() -> None:
    board = chess.Board()
    choices = exit_choices(board, {"e2e4": 100}, {"a3": 2})
    assert choices[1].value_cp is None
    assert choice_cost(choices) is None
