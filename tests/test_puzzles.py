from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta

from chess_opening_lab.puzzles import find_puzzles
from chess_opening_lab.transition import GameAnalysis, Slip
from tests.conftest import FakeEvaluator, make_game

NOW = datetime.fromtimestamp(1_700_000_000, UTC) + timedelta(days=1)
# 2.Nf3 is right, and 2.Ke2 was played.
VALUES = {"e4 e5": 50, "e4 e5 Nf3": 50, "e4 e5 Nc3": 45, "e4 e5 Ke2": -200, "e4": 40}


def analysis(uuid: str = "g1", ply: int = 2, move: str = "Ke2") -> GameAnalysis:
    return GameAnalysis(uuid=uuid, exit=None, slips=(Slip(ply=ply, move=move, drop=0.2),))


def test_a_slip_becomes_a_position_with_every_good_answer() -> None:
    game = make_game("e4 e5 Ke2")
    [puzzle] = find_puzzles([game], [analysis()], FakeEvaluator(VALUES), NOW)
    assert puzzle.id == "g1-2"
    assert puzzle.fen.startswith("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w")
    assert (puzzle.played, puzzle.answers, puzzle.line) == ("Ke2", ("Nf3", "Nc3"), ("Nf3",))
    assert puzzle.before > 0.5 > puzzle.after
    assert puzzle.chance is None


def test_a_missed_chance_names_the_opponents_mistake() -> None:
    values = {**VALUES, "e4 e5": 300, "e4 e5 Nf3": 300, "e4 e5 Nc3": 0, "e4 e5 Ke2": 0}
    [puzzle] = find_puzzles([make_game("e4 e5 Ke2")], [analysis()], FakeEvaluator(values), NOW)
    assert (puzzle.chance, puzzle.answers) == ("e5", ("Nf3",))


def test_a_slip_as_black_is_judged_from_blacks_side() -> None:
    values = {"e4 e5": 20, "e4 f6": 250}
    game = make_game("e4 f6", colour="black")
    # Most first moves are worth 0 here, so there is nothing to find until they are bad.
    slip = analysis(ply=1, move="f6")
    assert find_puzzles([game], [slip], FakeEvaluator(values), NOW) == []
    values |= {
        f"e4 {san}": 150
        for san in [
            "a6",
            "a5",
            "b6",
            "b5",
            "c6",
            "c5",
            "d6",
            "d5",
            "e6",
            "f5",
            "g6",
            "g5",
            "h6",
            "h5",
        ]
    }
    values |= {f"e4 {san}": 150 for san in ["Na6", "Nc6", "Nf6", "Nh6"]}
    [puzzle] = find_puzzles([game], [slip], FakeEvaluator(values), NOW)
    assert (puzzle.answers, puzzle.colour) == (("e5",), "black")


def test_what_is_not_a_clear_slip_after_a_better_look_is_left_out() -> None:
    game = make_game("e4 e5 Ke2")
    assert find_puzzles([game], [analysis()], FakeEvaluator({}), NOW) == []


def test_bullet_and_old_games_are_left_out_and_positions_come_once() -> None:
    evaluator = FakeEvaluator(VALUES)
    game = make_game("e4 e5 Ke2")
    old = replace(game, end_time=game.end_time - 100 * 86_400)
    for other in (old, replace(game, time_class="bullet")):
        assert find_puzzles([other], [analysis()], evaluator, NOW) == []
    twins = [replace(game, uuid=f"g{i}", end_time=game.end_time + i) for i in range(3)]
    found = find_puzzles(twins, [analysis(g.uuid) for g in twins], evaluator, NOW)
    assert [p.id for p in found] == ["g2-2"]
