from __future__ import annotations

from chess_opening_lab.transition import GameAnalysis, analyse_game
from tests.conftest import FakeEvaluator, FakeTheory, make_game

THEORY = FakeTheory("d4 d5 c4 e6 Nc3 Nf6")


def test_slips_are_player_moves_that_lose_ground() -> None:
    game = make_game("d4 d5 c4 e6 Nc3 c5 e3 Nf6 Qa4", colour="white")
    evaluator = FakeEvaluator(
        {
            "d4 d5 c4 e6 Nc3": 30,
            "d4 d5 c4 e6 Nc3 c5": 30,
            "d4 d5 c4 e6 Nc3 c5 e3": 20,
            "d4 d5 c4 e6 Nc3 c5 e3 Nf6": 20,
            "d4 d5 c4 e6 Nc3 c5 e3 Nf6 Qa4": -150,
        }
    )

    analysis = analyse_game(game, THEORY, evaluator)

    assert analysis.exit is not None
    assert analysis.exit.by == "opponent"
    assert [s.move for s in analysis.slips] == ["Qa4+"]
    assert analysis.transition_drop is not None
    assert analysis.transition_drop > 0.15
    assert not analysis.is_gift  # ...c5 handed White nothing


def test_gift_that_is_punished() -> None:
    game = make_game("d4 d5 c4 e6 Nc3 Bd6 c5 Be7", colour="white")
    evaluator = FakeEvaluator(
        {
            "d4 d5 c4 e6 Nc3": 30,
            "d4 d5 c4 e6 Nc3 Bd6": 120,
            "d4 d5 c4 e6 Nc3 Bd6 c5": 110,
            "d4 d5 c4 e6 Nc3 Bd6 c5 Be7": 110,
        }
    )
    analysis = analyse_game(game, THEORY, evaluator)
    assert analysis.gift_centipawns == 90
    assert analysis.is_gift
    assert analysis.punished is True


def test_own_exit_as_black() -> None:
    game = make_game("d4 d5 c4 e6 Nc3 Nf6 Bg5 Bb4", colour="black")
    analysis = analyse_game(game, FakeTheory("d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7"), FakeEvaluator())
    assert analysis.exit is not None
    assert analysis.exit.by == "player"
    assert analysis.gift_centipawns is None


def test_gift_that_is_not_punished() -> None:
    game = make_game("d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 Qa4 Nc6 e3", colour="black")
    theory = FakeTheory("d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3")
    evaluator = FakeEvaluator(
        {
            "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7": 30,
            "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 Qa4": -60,
            "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 Qa4 Nc6": 120,
            "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 Qa4 Nc6 e3": 120,
        }
    )
    analysis = analyse_game(game, theory, evaluator)
    assert analysis.exit is not None
    assert analysis.exit.by == "opponent"
    assert analysis.gift_centipawns == 90
    assert analysis.punished is False
    assert [s.move for s in analysis.slips] == ["Nc6"]


def test_game_that_stays_in_theory() -> None:
    analysis = analyse_game(make_game("d4 d5 c4"), THEORY, FakeEvaluator())
    assert analysis.exit is None
    assert analysis.transition_drop is None
    assert analysis.punished is None


def test_round_trips_through_dict() -> None:
    game = make_game("d4 d5 c4 e6 Nc3 c5 e3 Nf6 Qa4")
    analysis = analyse_game(game, THEORY, FakeEvaluator({"d4 d5 c4 e6 Nc3 c5 e3 Nf6 Qa4": -300}))
    assert GameAnalysis.from_dict(analysis.to_dict()) == analysis
