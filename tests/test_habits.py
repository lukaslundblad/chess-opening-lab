from __future__ import annotations

from chess_opening_lab.habits import find_habits
from chess_opening_lab.theory import BookExit
from tests.conftest import FakeEvaluator, make_game


def exit_at(ply: int, line: str) -> BookExit:
    return BookExit(
        ply=ply, by="player", line=tuple(line.split()), exit_move_masters=0, last_theory_key=""
    )


def test_habits_are_judged_in_the_same_position() -> None:
    # After 1.d4 c5 2.c4 cxd4 the Player always recaptures with the queen, which is the
    # best move there, then always plays 4.Qd1, which is worse than 4.Qd3.
    moves = "d4 c5 c4 cxd4 Qxd4 Nc6 Qd1 e5"
    games = [make_game(moves, uuid=f"g{i}") for i in range(4)]
    exits = {g.uuid: exit_at(2, "d4 c5 c4") for g in games}
    evaluator = FakeEvaluator(
        {
            "d4 c5 c4 cxd4 Qxd4": 50,
            "d4 c5 c4 cxd4 Qxd4 Nc6 Qd3": 40,
            "d4 c5 c4 cxd4 Qxd4 Nc6 Qd1": -60,
        }
    )

    habits = find_habits(games, exits, evaluator)

    assert [(h.path, h.move, h.best, h.games) for h in habits] == [
        (("c4", "cxd4"), "Qxd4", "Qxd4", 4),
        (("c4", "cxd4", "Qxd4", "Nc6"), "Qd1", "Qd3", 4),
    ]
    recapture, retreat = habits
    assert recapture.cost_cp == 0 and not recapture.costly
    assert retreat.cost_cp == 100 and retreat.costly


def test_positions_reached_by_few_games_are_left_out() -> None:
    games = [make_game("d4 c5 c4 cxd4 Qxd4", uuid="g0")] + [
        make_game("d4 c5 c4 Nf6 Nc3", uuid=f"g{i}") for i in range(1, 4)
    ]
    exits = {g.uuid: exit_at(2, "d4 c5 c4") for g in games}
    habits = find_habits(games, exits, FakeEvaluator())
    assert [h.path for h in habits] == [("c4", "Nf6")]
