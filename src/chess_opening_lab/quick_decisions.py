"""Quick Decisions: positions where the Player thought for long although several moves were
equally good, to be decided again in a few seconds."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from typing import Any

import chess

from chess_opening_lab.clocks import seconds_spent, time_control
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.positions import expected_score
from chess_opening_lab.puzzles import AS_GOOD, COMPARED_MOVES
from chess_opening_lab.theory import game_moves

RECENT = timedelta(days=90)
# A long think takes this share of the starting time: 8 seconds in a Game of one minute.
LONG = 8 / 60
# After the opening, and before the Player only has seconds left anyway.
FIRST_PLY, LAST_PLY = 16, 50
MAX_FOUND = 40
# How many positions Stockfish looks at at most, two for each Game so that they differ.
MAX_CHECKED = 70
PER_GAME = 2
# With this many good moves among the best, there was nothing to find.
MIN_GOOD = 3
# Nothing is decided any more outside of these expected scores.
OPEN_SCORES = (0.15, 0.85)


@dataclass(frozen=True)
class QuickDecision:
    id: str
    fen: str
    start: str  # the position before the opponent's last move
    before: str  # and that move
    colour: Colour
    played: str
    seconds: float
    good: tuple[str, ...]  # the best first
    opponent: str
    time: int
    url: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def find_quick_decisions(
    games: Sequence[Game], evaluator: Evaluator, now: datetime
) -> list[QuickDecision]:
    """The newest Quick Decisions, from Games of every time control with a clock."""
    since = (now - RECENT).timestamp()
    found: list[QuickDecision] = []
    checked = 0
    for game in sorted(games, key=lambda game: -game.end_time):
        if game.end_time < since:
            break
        for ply, seconds in _long_thinks(game):
            if checked == MAX_CHECKED or len(found) == MAX_FOUND:
                return found
            checked += 1
            decision = _decision(game, ply, seconds, evaluator)
            if decision:
                found.append(decision)
    return found


def _long_thinks(game: Game) -> list[tuple[int, float]]:
    """The Player's longest thinks after the opening: which move (ply), and for how long."""
    control, spent = time_control(game), seconds_spent(game)
    if control is None:
        return []
    own = 0 if game.colour == "white" else 1
    long = [
        (ply, spent[ply])
        for ply in range(FIRST_PLY + own, min(LAST_PLY, len(spent)), 2)
        if spent[ply] >= LONG * control[0]
    ]
    return sorted(long, key=lambda think: -think[1])[:PER_GAME]


def _decision(game: Game, ply: int, seconds: float, evaluator: Evaluator) -> QuickDecision | None:
    moves = game_moves(game)
    if ply >= len(moves):
        return None
    board = chess.Board()
    for move in moves[: ply - 1]:
        board.push(move)
    start = board.fen()
    before = board.san_and_push(moves[ply - 1])
    sign = 1 if game.colour == "white" else -1
    lines = [
        (expected_score(sign * centipawns), line[0])
        for centipawns, line in evaluator.best_lines(board, COMPARED_MOVES)
    ]
    if not lines or not OPEN_SCORES[0] <= lines[0][0] <= OPEN_SCORES[1]:
        return None
    good = [uci for score, uci in lines if lines[0][0] - score <= AS_GOOD]
    if len(good) < MIN_GOOD:
        return None
    return QuickDecision(
        id=f"{game.uuid[:8]}-{ply}",
        fen=board.fen(),
        start=start,
        before=before,
        colour=game.colour,
        played=board.san(moves[ply]),
        seconds=round(seconds, 1),
        good=tuple(board.san(chess.Move.from_uci(uci)) for uci in good),
        opponent=game.opponent,
        time=game.end_time,
        url=game.url,
    )
