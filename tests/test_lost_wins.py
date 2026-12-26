from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta

from chess_opening_lab.clocks import lost_on_time, seconds_left, time_control
from chess_opening_lab.games import Game
from chess_opening_lab.lost_wins import MAX_LOST_WINS, find_lost_wins, losses_on_time
from tests.conftest import FakeEvaluator, make_game

NOW = datetime.fromtimestamp(1_700_000_000, UTC) + timedelta(days=1)
MOVES = "e4 e5 Nf3 Nc6 Bb5 a6"


def timed(moves: str, clocks: list[int], colour: str = "white", uuid: str = "g1") -> Game:
    """A Game lost on time, with the seconds left after each move."""
    text = " ".join(
        f"{san} {{[%clk 0:{left // 60:02}:{left % 60:02}]}}"
        for san, left in zip(moves.split(), clocks, strict=True)
    )
    pgn = f'[Termination "Opponent won on time"]\n\n{text} 0-1'
    game = make_game("", colour=colour, uuid=uuid, outcome="loss")
    return replace(game, pgn=pgn, time_control="60+1")


def test_the_clocks_are_read_from_the_pgn() -> None:
    game = timed("e4 e5", [61, 58])
    assert seconds_left(game) == [61, 58]
    assert time_control(game) == (60, 1)
    assert time_control(make_game("e4")) == (180, 0)
    assert time_control(replace(game, time_control="1/86400")) is None
    assert lost_on_time(game)
    assert not lost_on_time(replace(game, outcome="win"))
    assert not lost_on_time(make_game("e4", outcome="loss"))


def test_the_losses_on_time_are_the_last_years_newest_first() -> None:
    game = timed(MOVES, [30] * 6)
    old = replace(game, uuid="old", end_time=game.end_time - 400 * 86_400)
    newer = replace(game, uuid="newer", end_time=game.end_time + 60)
    mated = make_game("e4", uuid="mated", outcome="loss")
    on_time, losses = losses_on_time([old, game, mated, newer], NOW)
    assert [g.uuid for g in on_time] == ["newer", "g1"]
    assert losses == 3


def test_a_lost_win_starts_where_the_time_got_short() -> None:
    evaluator = FakeEvaluator({"e4 e5": 400, "e4 e5 Nf3 Nc6": 500, MOVES: 600})
    game = timed(MOVES, [50, 50, 25, 50, 12, 50])
    [found] = find_lost_wins([game], evaluator)
    # At 2.Nf3 there were 50 seconds left, and at 3.Bb5 only 25.
    assert found.fen.startswith("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w")
    assert (found.centipawns, found.seconds, found.increment) == (500, 25, 1)
    assert (found.move, found.lost_on, found.colour) == (3, 4, "white")


def test_a_lost_win_as_black_is_judged_from_blacks_side() -> None:
    evaluator = FakeEvaluator({"e4 e5 Nf3": -400})
    [found] = find_lost_wins([timed("e4 e5 Nf3 Nc6 Bb5", [50, 20, 50, 15, 50], "black")], evaluator)
    assert (found.centipawns, found.move, found.lost_on) == (400, 2, 3)


def test_positions_that_teach_nothing_are_left_out() -> None:
    clocks = [50, 50, 25, 50, 12, 50]
    for values in ({}, {"e4 e5 Nf3 Nc6": 250}, {"e4 e5 Nf3 Nc6": 2000}):
        assert find_lost_wins([timed(MOVES, clocks)], FakeEvaluator(values)) == []
    winning = FakeEvaluator({"e4 e5 Nf3 Nc6": 500})
    # Too little time to play on with, or no clock times at all.
    assert find_lost_wins([timed(MOVES, [50, 50, 5, 50, 4, 50])], winning) == []
    assert find_lost_wins([make_game(MOVES, outcome="loss")], winning) == []


def test_there_is_a_limited_number_of_them() -> None:
    evaluator = FakeEvaluator({"e4 e5 Nf3 Nc6": 500})
    games = [timed(MOVES, [50, 50, 25, 50, 12, 50], uuid=f"g{i}") for i in range(30)]
    assert len(find_lost_wins(games, evaluator)) == MAX_LOST_WINS
