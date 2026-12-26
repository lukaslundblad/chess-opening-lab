from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta

import chess
import pytest

from chess_opening_lab.games import Game
from chess_opening_lab.offline import NotCached
from chess_opening_lab.strengths import (
    MIN_CHOICE_GAMES,
    Comparison,
    Fix,
    OpeningChoice,
    common_replies,
    find_choices,
    find_fixes,
    find_rules,
    find_style,
    par,
    read_openings,
    strengths,
    weaknesses,
)
from tests.conftest import FakeEvaluator, make_game

# make_game's Games end at this time.
PLAYED = datetime.fromtimestamp(1_700_000_000, UTC)
NOW = PLAYED + timedelta(days=1)


def played(
    moves: str, wins: int, losses: int, colour: str = "white", *, days_ago: int = 0
) -> list[Game]:
    end_time = int((PLAYED - timedelta(days=days_ago)).timestamp())
    return [
        replace(
            make_game(moves, colour=colour, uuid=f"{moves}-{days_ago}-{i}", outcome=outcome),
            end_time=end_time,
        )
        for i, outcome in enumerate(["win"] * wins + ["loss"] * losses)
    ]


def choices(games: list[Game]) -> dict[str, OpeningChoice]:
    return {" ".join(c.path): c for c in find_choices(read_openings(games), NOW)}


def shown(found: list[OpeningChoice]) -> list[str]:
    return [" ".join(choice.path) for choice in found]


def test_par_is_what_the_ratings_promise() -> None:
    game = make_game("e4")
    assert par(game) == 0.5
    assert par(replace(game, opponent_rating=1700)) == pytest.approx(1 / 11)
    assert par(replace(game, opponent_rating=900)) == pytest.approx(10 / 11)


def test_a_choice_needs_enough_games_and_some_of_them_recent() -> None:
    assert choices(played("e4 e5", 30, MIN_CHOICE_GAMES - 31)) == {}
    assert list(choices(played("e4 e5", 30, MIN_CHOICE_GAMES - 30))) == ["e4"]
    old = played("e4 e5", 30, 30, days_ago=400)
    assert choices(old + played("e4 e5", 5, 4)) == {}
    found = choices(old + played("e4 e5", 5, 5))["e4"]
    assert (found.games, found.recent_games, found.recent_score) == (70, 10, 0.5)


def test_only_the_players_own_moves_are_choices() -> None:
    assert list(choices(played("e4 e5 Nf3", 30, 30))) == ["e4", "e4 e5 Nf3"]
    assert list(choices(played("e4 e5 Nf3", 30, 30, "black"))) == ["e4 e5"]


def test_choices_that_reach_the_same_position_count_together() -> None:
    games = played("d4 d5 c4 e6 Nc3", 20, 10) + played("c4 e6 d4 d5 Nc3", 25, 10)
    found = choices(games)
    assert found["c4 e6 d4 d5 Nc3"].games == 65
    assert "d4 d5 c4 e6 Nc3" not in found


def test_a_strength_and_a_weakness_are_judged_against_par() -> None:
    good, bad = played("e4 e5", 40, 20), played("d4 d5", 20, 40)
    found = find_choices(read_openings(good + bad), NOW)
    assert shown(strengths(found)) == ["e4"]
    assert shown(weaknesses(found)) == ["d4"]
    assert all(choice.is_clear for choice in found)
    # The same results against far stronger opponents are as good as the ratings promise.
    harder = [replace(game, opponent_rating=1420) for game in bad]
    assert weaknesses(find_choices(read_openings(harder), NOW)) == []


def test_a_result_that_could_be_luck_is_an_early_sign_and_a_smaller_one_is_not_shown() -> None:
    [early] = strengths(find_choices(read_openings(played("e4 e5", 36, 25)), NOW))
    assert not early.is_clear
    assert strengths(find_choices(read_openings(played("e4 e5", 33, 28)), NOW)) == []


def test_the_last_year_can_contradict_an_old_result() -> None:
    good = played("e4 e5", 50, 10, days_ago=400) + played("e4 e5", 3, 9)
    bad = played("d4 d5", 10, 50, days_ago=400) + played("d4 d5", 9, 3)
    found = find_choices(read_openings(good + bad), NOW)
    assert strengths(found) == []
    assert weaknesses(found) == []


def test_the_same_opening_is_listed_once() -> None:
    found = find_choices(read_openings(played("e4 e5 Nf3 Nc6 Bb5", 50, 10)), NOW)
    assert len(found) == 3
    assert len(strengths(found)) == 1


def test_the_opponents_answers_are_sorted_by_how_common_they_are() -> None:
    games = played("e4 e5", 20, 20) + played("e4 c5", 30, 20) + played("e4 d5", 1, 0)
    openings = read_openings(games)
    [choice] = find_choices(openings, NOW)
    assert common_replies(openings, choice, 2) == ["c5", "e5"]


def test_a_fix_is_a_usual_move_that_costs_enough_in_the_last_year() -> None:
    # After 1.e4 e5, 2.Qh5 gives away a whole pawn against 2.Nf3.
    evaluator = FakeEvaluator({"e4 e5": 50, "e4 e5 Nf3": 50, "e4 e5 Qh5": -50})
    [fix] = find_fixes(read_openings(played("e4 e5 Qh5", 2, 2)), evaluator, NOW)
    assert (fix.moves, fix.usual, fix.best) == (("e4", "e5"), "Qh5", "Nf3")
    assert (fix.games, fix.cost_cp) == (4, 100)
    for too_few in (played("e4 e5 Qh5", 1, 1), played("e4 e5 Qh5", 9, 9, days_ago=400)):
        assert find_fixes(read_openings(too_few), evaluator, NOW) == []


def test_a_fix_for_black_is_judged_from_blacks_side() -> None:
    evaluator = FakeEvaluator({"e4 g5": 100, "e4 e5": -10})
    [fix] = find_fixes(read_openings(played("e4 g5", 2, 2, "black")), evaluator, NOW)
    assert (fix.colour, fix.usual, fix.best, fix.cost_cp) == ("black", "g5", "e5", 110)


def test_a_small_difference_is_not_a_fix() -> None:
    evaluator = FakeEvaluator({"e4 e5": 50, "e4 e5 Nf3": 50, "e4 e5 Qh5": 25})
    assert find_fixes(read_openings(played("e4 e5 Qh5", 2, 2)), evaluator, NOW) == []


def fix(moves: str, best: str, games: int = 5, colour: str = "white") -> Fix:
    path = tuple(moves.split())
    return Fix(colour, path, games, "a3", best, 50, frozenset())  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("first", "second", "best", "title"),
    [
        (
            "d4 d5 c4 Nf6",
            "d4 d5 c4 Bf5",
            "cxd5",
            "Can't a pawn take back? Then capture on d5.",
        ),
        (
            "d4 d5 c4 Nf6 Nc3 Bf5",
            "d4 d5 c4 c6 Nc3 Bf5",
            "Qb3",
            "Is the pawn on b7 unprotected? Play the queen to b3.",
        ),
        (
            "d4 g6",
            "d4 b6",
            "e4",
            "Is no enemy pawn guarding e4? Put your pawn there, next to d4.",
        ),
        (
            "e4 d5 Nf3 Nf6",
            "e4 d5 Nc3 Nf6",
            "e5",
            "Does a pawn attack yours on e4? Push it to e5.",
        ),
    ],
)
def test_fixes_with_one_cause_become_a_rule(first: str, second: str, best: str, title: str) -> None:
    [rule] = find_rules([fix(first, best), fix(second, best, games=7)])
    assert rule.title == title
    assert rule.games == 12
    # The one met most often comes first.
    assert rule.fixes[0].moves == tuple(second.split())


def test_a_rule_needs_two_positions_enough_games_and_the_same_cause() -> None:
    assert find_rules([fix("d4 g6", "e4", games=50)]) == []
    assert find_rules([fix("d4 g6", "e4", 3), fix("d4 b6", "e4", 3)]) == []
    # In the second position a pawn can take back, so capturing there is not the same Rule.
    assert find_rules([fix("d4 d5 c4 Nf6", "cxd5"), fix("d4 d5 c4 e6", "cxd5")]) == []
    # A move without a cause that can be seen on the board teaches nothing general.
    assert find_rules([fix("d4 d5", "Nf3"), fix("d4 e6", "Nf3")]) == []


SHUFFLE = " ".join(["Nf3 Nf6 Ng1 Ng8"] * 11)


class KnownPositions(FakeEvaluator):
    """Only answers offline, and not for positions with a piece on a3."""

    offline = False

    def evaluate(self, board: chess.Board) -> int:
        if not self.offline:
            raise AssertionError("The style may only use cached Evaluations")
        if board.piece_at(chess.A3):
            raise NotCached
        return super().evaluate(board)


def test_the_style_compares_both_sides_of_the_same_games() -> None:
    # Every Nf3 lowers the Evaluation from +3 to 0, so half of White's moves are clear
    # mistakes. None of Black's are.
    evaluator = KnownPositions({"": 300, "Nf3 Nf6 Ng1": 300})
    games = played(SHUFFLE, 10, 10)
    style = find_style(games, evaluator, NOW)
    assert style is not None
    assert style.games == 20
    assert style.mistakes_early == Comparison(0.5, 0)
    assert style.mistakes_late == Comparison(0.5, 0)
    assert style.clock_used is None
    assert evaluator.offline is False
    assert find_style(games[:19], evaluator, NOW) is None
    assert find_style(games, None, NOW) is None


def test_the_style_skips_positions_without_an_evaluation() -> None:
    assert find_style(played("a3 a6 Nf3", 10, 10), KnownPositions(), NOW) is None


def test_the_style_compares_the_used_time() -> None:
    # Of 3 minutes, White has 1:00 left after 20 moves and Black 2:15.
    clocks = "".join(
        f"{san} {{[%clk 0:0{'1:00' if i % 2 == 0 else '2:15.0'}]}} "
        for i, san in enumerate(SHUFFLE.split())
    )
    games = [replace(game, pgn=clocks, colour="black") for game in played(SHUFFLE, 10, 10)]
    style = find_style(games, KnownPositions(), NOW)
    assert style is not None
    assert style.clock_used == Comparison(0.25, 1 - 60 / 180)
    # A daily Game has no clock that says anything here.
    daily = [replace(game, time_control="1/86400") for game in games]
    unclocked = find_style(daily, KnownPositions(), NOW)
    assert unclocked is not None
    assert unclocked.clock_used is None
