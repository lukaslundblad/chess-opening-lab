from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime

from chess_opening_lab.clocks import seconds_spent
from chess_opening_lab.games import Game
from chess_opening_lab.quick_decisions import find_quick_decisions
from tests.conftest import FakeEvaluator, make_game

NOW = datetime.fromtimestamp(1_700_000_000, UTC)
DAY = 86_400
ROUND = ("Nf3", "Nf6", "Ng1", "Ng8")
OPENING = " ".join(ROUND * 4)


def thinking(long: dict[int, float], number: int = 1, plies: int = 24) -> Game:
    """A Game of one minute as White, with one second for each move but the `long` ones."""
    left, pgn = [60.0, 60.0], []
    for ply in range(plies):
        left[ply % 2] -= long.get(ply, 1)
        pgn.append(f"{ROUND[ply % 4]} {{[%clk 0:00:{left[ply % 2]:04.1f}]}}")
    return replace(
        make_game(" ".join(pgn), uuid=f"{number:08d}-rest"),
        time_control="60",
        end_time=1_700_000_000 - number * DAY,
    )


def test_a_long_think_among_equal_moves_is_a_quick_decision() -> None:
    game = thinking({4: 20, 16: 8, 17: 20, 18: 7})
    assert seconds_spent(game)[16:19] == [8, 20, 7]
    # The one in the opening, the opponent's and the short one don't count.
    [found] = find_quick_decisions([game], FakeEvaluator(), NOW)
    assert (found.id, found.played, found.before, found.seconds) == ("00000001-16", "Nf3", "Ng8", 8)
    assert len(found.good) == 4
    assert found.fen.split()[1] == "w"


def test_a_position_with_one_good_move_or_nothing_to_play_for_is_left_out() -> None:
    game = thinking({16: 20})
    only = FakeEvaluator({f"{OPENING} e4": 300})
    assert find_quick_decisions([game], only, NOW) == []
    lost = FakeEvaluator({OPENING: -900})
    assert find_quick_decisions([game], lost, NOW) == []


def test_the_newest_games_come_first_with_two_positions_each() -> None:
    games = [thinking({16: 9, 18: 12, 20: 10}, number) for number in (3, 1, 100)]
    found = find_quick_decisions(games, FakeEvaluator(), NOW)
    assert [decision.id for decision in found] == [
        "00000001-18",
        "00000001-20",
        "00000003-18",
        "00000003-20",
    ]
    daily = replace(thinking({16: 20}), time_control="1/86400")
    assert find_quick_decisions([daily, make_game(OPENING)], FakeEvaluator(), NOW) == []
