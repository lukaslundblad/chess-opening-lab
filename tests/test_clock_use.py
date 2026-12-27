from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime

import pytest

from chess_opening_lab.clock_page import control_name, render_clock_use
from chess_opening_lab.clock_use import MIN_GAMES, ClockUse, find_clock_use
from chess_opening_lab.games import Game
from chess_opening_lab.theory import BookExit
from chess_opening_lab.transition import GameAnalysis, Slip
from tests.conftest import make_game

NOW = datetime.fromtimestamp(1_700_000_000, UTC)
DAY = 86_400
# The knights go out and back, so that a Game of any length is legal.
ROUND = ("Nf3", "Nf6", "Ng1", "Ng8")


def clocked(
    number: int, own: float = 3, theirs: float = 1, moves: int = 24, **changes: object
) -> Game:
    """A Game as White of one minute, in which every move takes the same time."""
    pgn = []
    for ply in range(2 * moves):
        left = max(0.0, 60 - (ply // 2 + 1) * (theirs if ply % 2 else own))
        pgn.append(f"{ROUND[ply % 4]} {{[%clk 0:00:{left:04.1f}]}}")
    game = make_game(" ".join(pgn), uuid=f"g{number}")
    fields = {"time_control": "60", "end_time": game.end_time - 40 * DAY} | changes
    return replace(game, **fields)  # type: ignore[arg-type]


def lost_on_time(game: Game) -> Game:
    return replace(game, outcome="loss", pgn=f'[Termination "Opponent won on time"]\n\n{game.pgn}')


def use_of(games: list[Game], analyses: list[GameAnalysis] | None = None) -> ClockUse:
    use = find_clock_use(games, analyses or [], NOW)
    assert use is not None
    return use


def test_too_few_games_with_clock_times_say_nothing() -> None:
    games = [clocked(i) for i in range(MIN_GAMES - 1)]
    assert find_clock_use([], [], NOW) is None
    assert find_clock_use(games, [], NOW) is None
    old = clocked(99, end_time=1_600_000_000)
    without = replace(clocked(98), pgn="Nf3 Nf6")
    assert find_clock_use([*games, old, without], [], NOW) is None
    assert "fewer than 30 Games" in render_clock_use(None)


def test_the_clock_is_compared_with_the_opponents_in_the_most_played_time_control() -> None:
    games = [clocked(i, own=2) for i in range(MIN_GAMES)]
    games[0] = lost_on_time(games[0])
    games[1] = replace(games[1], outcome="loss")
    use = use_of([*games, clocked(99, time_control="180")])
    assert (use.base, use.increment, use.games) == (60, 0, MIN_GAMES)
    assert (use.losses, use.on_time) == (2, 1)
    assert len(use.own) == len(use.theirs) == 24
    assert (use.own[9], use.theirs[9]) == pytest.approx((40, 50))
    assert use.blocks[0] == pytest.approx(10 / 48)
    assert sum(use.blocks) == pytest.approx(1)
    page = render_clock_use(use)
    assert "50% of your losses are on time" in page
    assert "Games of 1 minute in the last year" in page
    assert "After move 20 you have 20 seconds left, and your opponents 40 seconds." in page
    assert "at least 40 seconds left after move 20" in page
    assert "After move 24 you have 12 seconds and your opponents 36." in page


def test_the_goal_is_counted_in_the_newest_games() -> None:
    slow = [clocked(i, own=2, outcome="loss") for i in range(MIN_GAMES)]
    later = NOW.timestamp() - DAY
    fast = [clocked(100 + i, own=0.5, end_time=int(later + i)) for i in range(4)]
    use = use_of([*slow, *fast])
    assert use.reached == (10, 4)
    assert use.scores is None  # four Games with enough time say too little
    page = render_clock_use(use)
    assert "You reached it in 4 of your 10 newest Games that got so far." in page
    assert "you scored" not in page
    assert "You don't lose on time" in page
    more = [clocked(200 + i, own=0.5, outcome="win") for i in range(20)]
    use = use_of([*slow, *more])
    assert use.scores == (1, 0)
    assert "you had that much, you scored 100%, and 0% in the others." in render_clock_use(use)


def test_someone_who_keeps_up_gets_no_goal_and_sees_a_trend() -> None:
    before = [clocked(i, own=2, theirs=2) for i in range(MIN_GAMES)]
    now = NOW.timestamp() - DAY
    recent = [clocked(100 + i, own=1, theirs=2, end_time=int(now)) for i in range(MIN_GAMES)]
    use = use_of([*before, *recent])
    assert use.trend == pytest.approx((40, 20))
    page = render_clock_use(use)
    assert "You keep up with your opponents" in page
    assert "In the last 30 days it was 40 seconds, more than the 20 seconds before that." in page
    assert "You haven't lost a game" in page


def test_long_thinks_are_judged_by_the_slips_after_the_opening() -> None:
    games, analyses = [], []
    # Every Game has another speed, and the slow ones go wrong.
    for i, own in enumerate((0.5, 1.5, 3, 5, 9)):
        for j in range(MIN_GAMES):
            game = clocked(100 * i + j, own=own, moves=6)
            exit_ = BookExit(
                ply=1, by="player", line=("Nf3", "Nf6"), exit_move_masters=0, last_theory_key=""
            )
            slips = (Slip(2, "Ng1", 0.2),) if own == 9 else ()
            games.append(game)
            analyses.append(GameAnalysis(game.uuid, exit_, slips=slips))
    use = use_of(games, analyses)
    assert [think.moves for think in use.thinks] == [5 * MIN_GAMES] * 5
    assert [think.mistakes for think in use.thinks] == pytest.approx([0, 0, 0, 0, 0.2])
    assert (use.thinks[0].low, use.thinks[-1].low, use.thinks[-1].high) == (0, 8, None)
    page = render_clock_use(use)
    assert "more than 8 seconds, 20% of your moves are still clear mistakes" in page
    assert "less than 1 second<" in page
    assert "2 to 4 seconds" in page
    # Without enough of each, nothing is said.
    assert use_of(games, analyses[:3]).thinks == ()


def test_known_positions_that_take_long_are_listed() -> None:
    use = use_of([clocked(i, own=3, moves=4) for i in range(MIN_GAMES)])
    # The knights come back once, so every Game has this position twice.
    assert (use.slow[0].times, use.slow[0].move, use.slow[0].chosen) == (60, "Ng1", 60)
    assert use.slow[0].seconds == pytest.approx(3)
    page = render_clock_use(use)
    assert "Positions you know but still think about" in page
    assert "60 times, 3 seconds each time. You played 2.Ng1 every time." in page
    quick = use_of([clocked(i, own=0.5, moves=4) for i in range(MIN_GAMES)])
    assert quick.slow == ()
    assert "still think about" not in render_clock_use(quick)


def test_time_controls_have_the_names_of_chess_com() -> None:
    assert control_name(60, 1) == "1 minute + 1 second"
    assert control_name(180, 2) == "3 minutes + 2 seconds"
    assert control_name(30, 0) == "30 seconds"
