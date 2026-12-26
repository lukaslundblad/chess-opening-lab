from __future__ import annotations

import re

import pytest

from chess_opening_lab.exit_choice import ExitChoice
from chess_opening_lab.habits import Habit
from chess_opening_lab.solution import PracticeLine, Solution, Step, find_solution
from chess_opening_lab.solution_part import practice_entry, solution_part
from chess_opening_lab.transition import GameAnalysis, Slip
from tests.conftest import FakeEvaluator, assert_marks_can_be_played, make_game, without_marks
from tests.test_problem_lines import analysis

THEORY = ("d4", "d5", "c4", "dxc4")
EVALUATOR = FakeEvaluator(
    {
        "d4 d5 c4 dxc4 e3": 40,
        "d4 d5 c4 dxc4 a3": -20,
        "d4 d5 c4 dxc4 a3 Nf6 e3": 30,
        "d4 d5 c4 dxc4 a3 Nf6 Qa4+": -170,
    }
)


def choice(san: str, masters: int, played: int, value: int) -> ExitChoice:
    return ExitChoice(san, "", masters, 0.5, played, value)


def slipped(uuid: str, ply: int, move: str, drop: float) -> GameAnalysis:
    base = analysis(uuid, "d4 d5 c4 dxc4 a3", 0.2)
    return GameAnalysis(**{**base.__dict__, "slips": (Slip(ply, move, drop),)})


def solve(
    choices: list[ExitChoice], slips: dict[str, GameAnalysis], habits: list[Habit] | None = None
) -> Solution:
    games = [make_game("d4 d5 c4 dxc4 a3 Nf6 Qa4+ c6", uuid=uuid) for uuid in slips]
    return find_solution(
        THEORY, choices, habits or [], games, slips, EVALUATOR, (*THEORY, "a3", "Nf6"), ("e3",)
    )


def test_a_costly_exit_move_is_replaced_by_the_best_theory_move() -> None:
    choices = [choice("e3", 900, 0, 40), choice("Nf3", 900, 0, 30), choice("a3", 0, 3, -20)]
    solution = solve(choices, {"g": analysis("g", "d4 d5 c4 dxc4 a3", 0.2)})
    [step] = solution.steps
    assert (step.before, step.usual, step.better, step.times) == (THEORY, "a3", "e3", 3)
    assert (step.better_cp, step.usual_cp) == (40, -20)
    assert solution.to_dict() == {"b": "d4 d5 c4 dxc4", "m": "e3", "i": "a3"}


def test_a_slip_from_a_single_game_is_enough_and_the_costliest_move_comes_first() -> None:
    choices = [choice("e3", 900, 0, 40), choice("a3", 0, 1, -20)]
    solution = solve(choices, {"g": slipped("g", 6, "Qa4+", 0.2)})
    assert [(s.usual, s.better) for s in solution.steps] == [("Qa4+", "e3"), ("a3", "e3")]
    assert solution.steps[0].game_url == "https://www.chess.com/game/live/g"
    # The line to the Slip goes through 3.a3, so Practice starts at the position itself.
    slip, first = solution.practice()
    assert (slip.start, slip.moves[:7]) == (6, (*THEORY, "a3", "Nf6", "e3"))
    assert (first.start, first.moves[:5]) == (0, (*THEORY, "e3"))
    assert len(slip.moves) % 2 == len(first.moves) % 2 == 1  # both end with the Player's move


def test_a_slip_from_one_game_of_many_is_not_the_lines_problem() -> None:
    slips = {str(i): analysis(str(i), "d4 d5 c4 dxc4 a3", 0.2) for i in range(10)}
    assert solve([], {**slips, "0": slipped("0", 6, "Qa4+", 0.2)}).steps
    slips["10"] = analysis("10", "d4 d5 c4 dxc4 a3", 0.2)
    assert not solve([], {**slips, "0": slipped("0", 6, "Qa4+", 0.2)}).steps


def test_a_slip_that_the_comparison_does_not_confirm_is_left_out() -> None:
    solution = solve([], {"g": slipped("g", 4, "a3", 0.12)})
    # 3.a3 is worse than 3.e3, but only by about 0.055 in expected score: still confirmed.
    assert [s.usual for s in solution.steps] == ["a3"]
    level = find_solution(
        THEORY,
        [],
        [],
        [make_game("d4 d5 c4 dxc4 a3", uuid="g")],
        {"g": slipped("g", 4, "a3", 0.12)},
        FakeEvaluator(),
        (*THEORY, "a3", "Nf6"),
        ("e3",),
    )
    assert level.steps == ()


def test_a_habit_and_the_same_slip_are_one_step() -> None:
    habit = Habit(("a3", "Nf6"), 4, "", 2, "Qa4+", 2, "e3", 200, 0.18)
    slips = {"g": slipped("g", 6, "Qa4+", 0.2), "h": slipped("h", 6, "Qa4+", 0.2)}
    [step] = solve([], slips, [habit]).steps
    assert (step.usual, step.better, step.times, step.game_url) == ("Qa4+", "e3", 2, "")


def test_without_a_move_to_change_the_solution_is_how_to_go_on() -> None:
    solution = solve(
        [choice("e3", 900, 0, 0), choice("a3", 0, 3, -20)],
        {"g": analysis("g", "d4 d5 c4 dxc4 a3", 0.2)},
    )
    assert solution.steps == ()
    assert solution.to_dict() == {"b": "d4 d5 c4 dxc4 a3 Nf6", "m": "e3", "i": ""}
    assert solution.practice() == [PracticeLine((*THEORY, "a3", "Nf6", "e3"))]
    text = "\n".join(solution_part(solution, "laselu", "white", 3, "line-1", {}))
    assert "No single move is to blame" in text
    assert "**After 1.d4 d5 2.c4 dxc4 3.a3 Nf6, play 4.e3.**" in without_marks(text)
    assert Solution().to_dict() is None
    assert practice_entry(Solution(), "line-1", "", "white") is None


def test_the_part_shows_a_board_the_reasons_and_buttons_for_each_step() -> None:
    choices = [choice("e3", 900, 0, 40), choice("a3", 0, 1, -20)]
    solution = solve(choices, {"g": slipped("g", 6, "Qa4+", 0.2)})
    boards: dict[str, str] = {}
    lines = solution_part(solution, "laselu", "white", 1, "line-ab", boards)
    assert_marks_can_be_played("\n".join(lines))
    text = without_marks("\n".join(lines))
    assert "### How to solve it" in text
    assert "<b>Play 4.e3 instead of Qa4+.</b>" in text
    assert 'in <a href="https://www.chess.com/game/live/g">one Game</a>' in text
    assert "and it is 2.0 pawns worse." in text
    assert "Your opponent can answer 4..." in text
    assert set(boards) == {"line-ab-solution-1.svg", "line-ab-solution-2.svg"}
    assert 'href="openings.html#try/line-ab">Practise 2 lines</a>' in text
    assert text.count("%5BWhite") == 1  # only the line from the first move can be saved
    entry = practice_entry(solution, "line-ab", "Queen's Gambit", "white")
    assert entry is not None
    assert entry["id"] == "line-ab"
    assert [(line["id"], line["start"]) for line in entry["lines"]] == [
        ("line-ab-0", 6),
        ("line-ab-1", 0),
    ]
    # Practice says what the Player should stop playing, also when it starts at move one.
    assert entry["lines"][0]["instead"]["usual"] == "Qa4+"
    assert entry["lines"][1]["instead"] == {"ply": 4, "usual": "a3", "cost": 60}
    better = solution_part(solution, "laselu", "white", 1, "line-ab", {}, problem=False)
    assert "### What to play even better" in better


@pytest.mark.parametrize(
    ("better", "usual", "text"),
    [(50, -9_998, "allows a forced mate"), (9_997, 100, "misses a forced mate")],
)
def test_mates_are_not_counted_in_pawns(better: int, usual: int, text: str) -> None:
    solution = Solution((Step((), "e4", "d4", 2, better, usual),))
    page = without_marks("\n".join(solution_part(solution, "laselu", "white", 2, "line-1", {})))
    assert re.search(rf"You played e4 in 2 of your 2 Games, and it {text}\.", page)
