"""Lost Wins: Games the Player was winning and lost on time, to be won again on the clock."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from typing import Any

import chess

from chess_opening_lab.clocks import lost_on_time, seconds_left, time_control
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.theory import game_moves

RECENT = timedelta(days=365)
# The Player's lead, in centipawns: clearly winning, but with something left to do.
WINNING = 300
WON_ALREADY = 1000
# The exercise starts when the time got short, so that using it well is the point of it.
SHORT_OF_TIME = 30
LEAST_SECONDS = 10
MAX_LOST_WINS = 20
# A Game costs a quick Evaluation for each move the Player made while short of time.
MAX_CHECKED = 80


@dataclass(frozen=True)
class LostWin:
    """A position to win again: the Player is to move, with the time they really had."""

    id: str
    fen: str
    colour: Colour
    centipawns: int  # the Player's lead
    seconds: int
    increment: int
    move: int  # the number of the move to be played
    lost_on: int  # the number of the move they ran out of time on
    opponent: str
    time: int
    url: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def losses_on_time(games: Sequence[Game], now: datetime) -> tuple[list[Game], int]:
    """The last year's Games lost on time, newest first, and how many were lost in all."""
    since = (now - RECENT).timestamp()
    lost = [game for game in games if game.end_time >= since and game.outcome == "loss"]
    on_time = [game for game in lost if lost_on_time(game)]
    return sorted(on_time, key=lambda game: -game.end_time), len(lost)


def find_lost_wins(on_time: Sequence[Game], evaluator: Evaluator) -> list[LostWin]:
    """The newest Lost Wins among Games lost on time."""
    found: list[LostWin] = []
    for game in on_time[:MAX_CHECKED]:
        lost_win = _lost_win(game, evaluator)
        if lost_win is not None:
            found.append(lost_win)
        if len(found) == MAX_LOST_WINS:
            break
    return found


def _lost_win(game: Game, evaluator: Evaluator) -> LostWin | None:
    """The first position where the Player was winning and their time had got short."""
    control, clocks = time_control(game), seconds_left(game)
    moves = game_moves(game)
    if control is None or len(clocks) < len(moves):
        return None
    sign = 1 if game.colour == "white" else -1
    board = chess.Board()
    for ply, move in enumerate(moves):
        # On their turn, the Player has the time that was left after their last move.
        if ply >= 2 and (ply % 2 == 0) == (sign == 1):
            seconds = clocks[ply - 2]
            if seconds < LEAST_SECONDS:
                return None
            lead = sign * evaluator.evaluate(board) if seconds <= SHORT_OF_TIME else 0
            if WINNING <= lead < WON_ALREADY:
                return LostWin(
                    id=game.uuid[:8],
                    fen=board.fen(),
                    colour=game.colour,
                    centipawns=lead,
                    seconds=round(seconds),
                    increment=control[1],
                    move=board.fullmove_number,
                    lost_on=len(moves) // 2 + 1,
                    opponent=game.opponent,
                    time=game.end_time,
                    url=game.url,
                )
        board.push(move)
    return None
