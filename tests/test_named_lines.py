from __future__ import annotations

from chess_opening_lab.named_lines import moves_to_named_position
from chess_opening_lab.theory import game_moves
from tests.conftest import make_game


def named(moves: str) -> str:
    return " ".join(moves_to_named_position(game_moves(make_game(moves))))


def test_the_moves_stop_at_the_last_named_position() -> None:
    assert named("e4 e6 a3 a6 h3 h6") == "e4 e6"


def test_another_move_order_reaches_the_same_named_position() -> None:
    # The Queen's Gambit Declined by way of the English.
    assert named("c4 e6 d4 d5 a3 h6") == "c4 e6 d4 d5"


def test_a_game_without_moves_has_no_named_position() -> None:
    assert named("") == ""
