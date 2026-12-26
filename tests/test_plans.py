from __future__ import annotations

from datetime import UTC, datetime, timedelta

import chess

from chess_opening_lab.frequent_openings import FrequentLine, FrequentOpening
from chess_opening_lab.plans import find_plans, plan_steps
from chess_opening_lab.positions import position_key
from tests.conftest import FakeEvaluator, make_game

NOW = datetime.fromtimestamp(1_700_000_000, UTC) + timedelta(days=1)


class ScriptedEvaluator(FakeEvaluator):
    """Its Best Lines are given: the moves to a position, and how play goes on from there."""

    def __init__(self, lines: dict[str, str]) -> None:
        super().__init__()
        self.lines: dict[str, list[str]] = {}
        for before, after in lines.items():
            board = chess.Board()
            for san in before.split():
                board.push_san(san)
            key = position_key(board)
            self.lines[key] = [board.push_san(san).uci() for san in after.split()]

    def best_line(self, board: chess.Board, plies: int) -> list[str]:
        return self.lines.get(position_key(board), [])[:plies]


EVALUATOR = ScriptedEvaluator(
    {
        "d4 d5 c4 e6": "Nc3 Nf6 Bg5 Be7 e3 O-O Nf3",
        "d4 d5 c4 c6": "Nf3 Nf6 Nc3 e6 e3 Nbd7 Bd3",
        "d4 d5 c4 dxc4": "e3 b5 a4 c6 axb5 cxb5 Nf3",
    }
)


def test_a_plan_is_what_comes_back_against_the_usual_replies() -> None:
    steps = plan_steps(("d4", "d5", "c4"), "white", ["e6", "c6", "dxc4"], EVALUATOR)
    # In all three: Nf3 and e3. In two: Nc3. Then the first of the others. 5.axb5 answers one
    # reply only, so it is left out.
    assert [(s.idea, s.origin, s.target) for s in steps] == [
        ("Knight to c3", "b1", "c3"),
        ("Bishop to g5", "c1", "g5"),
        ("Pawn to e3", "e2", "e3"),
        ("Knight to f3", "g1", "f3"),
    ]
    assert steps[0].why.startswith("develops the knight")


def test_a_piece_has_one_step_and_its_arrow_starts_where_it_stands_now() -> None:
    evaluator = ScriptedEvaluator({"d4 d5": "Bf4 Nf6 Bg3 e6 Nf3"})
    steps = plan_steps(("d4",), "white", ["d5"], evaluator)
    assert [(s.idea, s.origin) for s in steps] == [("Bishop to f4", "c1"), ("Knight to f3", "g1")]


def test_a_square_is_the_goal_of_one_piece() -> None:
    evaluator = ScriptedEvaluator({"d4 d5": "Nf3 Nf6 Nbd2 e6 e3 c5 Nb3 b6 Bd2"})
    steps = plan_steps(("d4",), "white", ["d5"], evaluator)
    assert [s.idea for s in steps] == ["Knight to f3", "Knight to d2", "Pawn to e3"]


def test_without_replies_stockfish_plays_both_sides() -> None:
    evaluator = ScriptedEvaluator({"d4": "d5 c4 e6 Nc3"})
    steps = plan_steps(("d4",), "white", [], evaluator)
    assert [s.idea for s in steps] == ["Pawn to c4", "Knight to c3"]


def test_plans_are_for_the_most_played_line_that_is_long_enough() -> None:
    opening = FrequentOpening(
        "Queen's Gambit",
        "white",
        [
            FrequentLine(("d4", "d5", "c4"), 30),
            FrequentLine(("d4", "d5", "c4", "e6", "Nc3"), 12),
            FrequentLine(("d4", "d5", "c4", "c6", "Nc3"), 7),
        ],
    )
    evaluator = ScriptedEvaluator({"d4 d5 c4 e6 Nc3 Nf6": "Bg5 Be7 e3 O-O Nf3"})
    # The same position by another move order counts too.
    games = [
        make_game("d4 d5 c4 e6 Nc3 Nf6 Bg5", uuid="a"),
        make_game("c4 e6 d4 d5 Nc3 Nf6 Nf3", uuid="b"),
        make_game("d4 d5 c4 e6 Nc3 c5", uuid="c", colour="black"),
    ]
    [plan] = find_plans([opening], games, evaluator, NOW)
    assert (plan.moves, plan.games) == (("d4", "d5", "c4", "e6", "Nc3"), 12)
    assert plan.id == opening.to_dict()["id"]
    assert [s.idea for s in plan.steps] == ["Bishop to g5", "Pawn to e3", "Knight to f3"]


def test_an_opening_without_a_plan_is_left_out() -> None:
    opening = FrequentOpening("Any", "white", [FrequentLine(("d4",), 9)])
    assert find_plans([opening], [], ScriptedEvaluator({}), NOW) == []
