from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime

from chess_opening_lab.games import Game
from chess_opening_lab.week import find_week, render_week
from tests.conftest import FakeEvaluator, make_game

NOW = datetime.fromtimestamp(1_700_000_000, UTC)
DAY = 86_400


def played(
    days_ago: float, outcome: str = "win", rating: int = 1500, on_time: bool = False
) -> Game:
    game = make_game("e4 e5 Nf3", outcome=outcome)
    pgn = game.pgn + ('\n[Termination "Opponent won on time"]' if on_time else "")
    end = int(NOW.timestamp() - days_ago * DAY)
    return replace(game, end_time=end, player_rating=rating, opponent_rating=rating, pgn=pgn)


def test_too_few_games_are_no_week() -> None:
    assert find_week([], None, NOW) is None
    assert find_week([played(1)] * 4 + [played(8)] * 9, None, NOW) is None
    assert "fewer than 5 Games" in render_week(None)


def test_the_week_starts_from_the_rating_before_it() -> None:
    games = [played(9, rating=1480), *(played(5 - i, rating=1490 + 10 * i) for i in range(5))]
    bullet = [replace(played(1, rating=900), time_class="bullet")]
    week = find_week([*games, *bullet], None, NOW)
    assert week is not None
    assert (week.time_class, week.start_rating, week.ratings[-1]) == ("blitz", 1480, 1530)
    page = render_week(week)
    assert "Up 50 points this week" in page
    assert "5 blitz Games in the last seven days: 5 won, 0 lost\nand 0 drawn" in page
    assert "from 1480 to 1530" in page


def test_more_losses_on_time_are_worse_and_come_next() -> None:
    before = [played(20 + i, "loss") for i in range(5)]
    recent = [played(1, "loss", on_time=i < 3) for i in range(5)]
    week = find_week([*before, *recent], None, NOW)
    assert week is not None
    [change] = week.changes
    assert (change.now, change.before, change.worse, change.better) == (0.6, 0, True, False)
    assert week.practise_next == ("practise.html#clock", "Beat the clock")
    page = render_week(week)
    assert "Worse: losing on time" in page
    assert "3 of your 5 losses were on time, 60%" in page
    assert "The same rating as a week ago" in page


def test_the_openings_of_the_week_are_compared_with_par() -> None:
    url = '[ECOUrl "https://www.chess.com/openings/{}"]'
    french = [replace(g, pgn=url.format("French-Defense")) for g in [played(2)] * 4]
    slav = [replace(g, pgn=url.format("Slav-Defense")) for g in [played(1, "loss")] * 4]
    rare = [replace(played(3, "loss"), pgn=url.format("Benoni-Defense"))]
    week = find_week([*rare, *french, *slav], None, NOW)
    assert week is not None and week.best is not None and week.worst is not None
    assert (week.best.name, week.best.score, week.best.par) == ("French Defense", 1, 0.5)
    assert (week.worst.name, week.worst.games) == ("Slav Defense", 4)
    assert "Hardest opening: Slav Defense" in render_week(week)


def test_a_week_is_not_compared_without_a_year_before_it() -> None:
    week = find_week([played(1, "loss")] * 25, FakeEvaluator(), NOW)
    assert week is not None
    assert week.changes == ()
    assert week.practise_next[0] == "practise.html#today"
