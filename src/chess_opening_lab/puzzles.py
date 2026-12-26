"""Puzzles: positions from the Player's newest Games where a Slip has a clearly better answer."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from typing import Any

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.positions import SLIP_DROP, expected_score
from chess_opening_lab.theory import game_moves
from chess_opening_lab.transition import GameAnalysis

RECENT = timedelta(days=90)
MAX_PUZZLES = 40
# How many of the newest Slips get a deep look at most. Some turn out not to be a Puzzle.
MAX_CHECKED = 80
# The moves compared in a position, and how much expected score one may give away and still be
# a right answer. When every one of them is right, there is nothing to find.
COMPARED_MOVES = 4
AS_GOOD = 0.03
SHOWN_PLIES = 5


@dataclass(frozen=True)
class Puzzle:
    """A position to play again: the Player is to move, and `played` is their Slip."""

    id: str
    fen: str
    colour: Colour
    played: str
    answers: tuple[str, ...]  # the best move first
    line: tuple[str, ...]  # how play goes on after the best move, which it starts with
    before: float  # the expected score with the best move
    after: float  # and with the Slip
    chance: str | None  # the opponent's bad move right before it, for a Missed Chance
    opponent: str
    time: int
    url: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def find_puzzles(
    games: Sequence[Game], analyses: Sequence[GameAnalysis], evaluator: Evaluator, now: datetime
) -> list[Puzzle]:
    """The newest Puzzles. Bullet Games are left out: their Slips come from the clock."""
    since = (now - RECENT).timestamp()
    slips = {analysis.uuid: analysis.slips for analysis in analyses}
    recent = [
        (game, slip.ply)
        for game in sorted(games, key=lambda game: -game.end_time)
        if game.end_time >= since and game.time_class != "bullet"
        for slip in slips.get(game.uuid, ())
    ]
    found: list[Puzzle] = []
    seen: set[str] = set()
    for game, ply in recent[:MAX_CHECKED]:
        puzzle = _puzzle(game, ply, evaluator)
        if puzzle is not None and puzzle.fen not in seen:
            seen.add(puzzle.fen)
            found.append(puzzle)
        if len(found) == MAX_PUZZLES:
            break
    return found


def _puzzle(game: Game, ply: int, evaluator: Evaluator) -> Puzzle | None:
    moves = game_moves(game)
    sign = 1 if game.colour == "white" else -1
    board = chess.Board()
    for move in moves[: ply - 1]:
        board.push(move)
    chance = None
    if ply > 0:
        earlier = expected_score(sign * evaluator.evaluate(board))
        chance = board.san(moves[ply - 1])
        board.push(moves[ply - 1])
        if expected_score(sign * evaluator.evaluate(board)) - earlier < SLIP_DROP:
            chance = None

    lines = [
        (expected_score(sign * centipawns), line)
        for centipawns, line in evaluator.best_lines(board, COMPARED_MOVES)
    ]
    if not lines:
        return None
    before, best = lines[0]
    right_moves = [line[0] for score, line in lines if before - score <= AS_GOOD]
    played = board.san(moves[ply])
    fen = board.fen()
    board.push(moves[ply])
    after = expected_score(sign * evaluator.evaluate(board))
    board.pop()
    if (
        moves[ply].uci() in right_moves
        or before - after < SLIP_DROP
        or len(right_moves) == COMPARED_MOVES
    ):
        return None
    shown = []
    probe = board.copy(stack=False)
    for uci in best[:SHOWN_PLIES]:
        shown.append(probe.san(chess.Move.from_uci(uci)))
        probe.push_uci(uci)
    return Puzzle(
        id=f"{game.uuid[:8]}-{ply}",
        fen=fen,
        colour=game.colour,
        played=played,
        answers=tuple(board.san(chess.Move.from_uci(uci)) for uci in right_moves),
        line=tuple(shown),
        before=round(before, 3),
        after=round(after, 3),
        chance=chance,
        opponent=game.opponent,
        time=game.end_time,
        url=game.url,
    )
