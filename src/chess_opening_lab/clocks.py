"""The clock times that chess.com writes into a Game's PGN."""

from __future__ import annotations

import re

from chess_opening_lab.games import Game

_CLOCK = re.compile(r"\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]")
_TIME_CONTROL = re.compile(r"(\d+)(?:\+(\d+))?")


def time_control(game: Game) -> tuple[int, int] | None:
    """The starting time and the increment in seconds; None for daily Games, which have days
    per move instead."""
    match = _TIME_CONTROL.fullmatch(game.time_control)
    if not match or int(match[1]) == 0:
        return None
    return int(match[1]), int(match[2] or 0)


def seconds_left(game: Game) -> list[float]:
    """The time left on the clock of the side that moved, after every move of both sides."""
    return [int(h) * 3600 + int(m) * 60 + float(s) for h, m, s in _CLOCK.findall(game.pgn)]


def lost_on_time(game: Game) -> bool:
    return game.outcome == "loss" and 'won on time"]' in game.pgn
