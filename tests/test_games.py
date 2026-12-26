from __future__ import annotations

import pytest

from chess_opening_lab.games import Game, game_from_chesscom
from tests.conftest import PLAYER, chesscom_game


def test_player_as_white() -> None:
    game = game_from_chesscom(chesscom_game(), PLAYER)
    assert game is not None
    assert game.colour == "white"
    assert game.opponent == "Opponent"
    assert (game.player_rating, game.opponent_rating) == (1300, 1250)
    assert game.outcome == "win"


def test_player_as_black_with_different_username_case() -> None:
    raw = chesscom_game(
        white="Opponent", black="LaSeLu", white_result="win", black_result="checkmated"
    )
    game = game_from_chesscom(raw, PLAYER)
    assert game is not None
    assert game.colour == "black"
    assert game.outcome == "loss"


@pytest.mark.parametrize(
    "code", ["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]
)
def test_draw_codes(code: str) -> None:
    game = game_from_chesscom(chesscom_game(white_result=code, black_result=code), PLAYER)
    assert game is not None
    assert game.outcome == "draw"


@pytest.mark.parametrize("code", ["timeout", "resigned", "abandoned", "checkmated", "lose"])
def test_loss_codes(code: str) -> None:
    game = game_from_chesscom(chesscom_game(white_result=code, black_result="win"), PLAYER)
    assert game is not None
    assert game.outcome == "loss"


@pytest.mark.parametrize("time_class", ["bullet", "blitz", "rapid", "daily"])
def test_all_standard_time_classes_are_games(time_class: str) -> None:
    assert game_from_chesscom(chesscom_game(time_class=time_class), PLAYER) is not None


@pytest.mark.parametrize("rules", ["chess960", "bughouse", "crazyhouse", "kingofthehill"])
def test_variants_are_not_games(rules: str) -> None:
    assert game_from_chesscom(chesscom_game(rules=rules), PLAYER) is None


def test_custom_start_position_is_not_a_game() -> None:
    raw = chesscom_game(initial_setup="4k3/8/8/8/8/8/8/4K2R w K - 0 1")
    assert game_from_chesscom(raw, PLAYER) is None


def test_missing_initial_setup_is_standard() -> None:
    assert game_from_chesscom(chesscom_game(initial_setup=None), PLAYER) is not None


def test_game_without_the_player_is_not_a_game() -> None:
    assert game_from_chesscom(chesscom_game(white="a", black="b"), PLAYER) is None


def test_round_trips_through_dict() -> None:
    game = game_from_chesscom(chesscom_game(), PLAYER)
    assert game is not None
    assert Game.from_dict(game.to_dict()) == game
