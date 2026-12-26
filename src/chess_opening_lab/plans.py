"""Plans: the few moves the Player can aim for once a Frequent Opening's line is over."""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Any

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.frequent_openings import RECENT, FrequentLine, FrequentOpening
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.ideas import Occurrence, idea_occurrences
from chess_opening_lab.positions import position_key
from chess_opening_lab.reasons import reasons_for
from chess_opening_lab.study import board_after
from chess_opening_lab.theory import game_moves

MAX_PLANS = 10
# A line this long is past the first moves that every opening shares.
MIN_LINE_PLIES = 5
# Stockfish's Best Line is looked at against this many of the opponents' usual replies.
REPLIES = 3
PLAN_PLIES = 9
MAX_STEPS = 4


@dataclass(frozen=True)
class Step:
    """One Idea of a Plan, as an arrow from where the piece stands when the line ends."""

    idea: str
    origin: str
    target: str
    why: str


@dataclass(frozen=True)
class Plan:
    id: str  # the Frequent Opening's
    name: str
    colour: Colour
    moves: tuple[str, ...]
    games: int
    steps: tuple[Step, ...]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def find_plans(
    openings: Sequence[FrequentOpening],
    games: Sequence[Game],
    evaluator: Evaluator,
    now: datetime,
) -> list[Plan]:
    """A Plan for the most played line of each of the first Frequent Openings."""
    since = (now - RECENT).timestamp()
    recent = [game for game in games if game.end_time >= since]
    plans = []
    for opening in openings[:MAX_PLANS]:
        line = _usual_line(opening)
        steps = plan_steps(line.moves, opening.colour, _replies(line, opening, recent), evaluator)
        if len(steps) >= 2:
            plans.append(
                Plan(
                    id=opening.to_dict()["id"],
                    name=opening.name,
                    colour=opening.colour,
                    moves=line.moves,
                    games=line.games,
                    steps=tuple(steps),
                )
            )
    return plans


def _usual_line(opening: FrequentOpening) -> FrequentLine:
    long = [line for line in opening.lines if len(line.moves) >= MIN_LINE_PLIES]
    return max(long or opening.lines, key=lambda line: line.games)


def _replies(line: FrequentLine, opening: FrequentOpening, games: Sequence[Game]) -> list[str]:
    """What opponents played most after the line, by whatever moves it was reached."""
    key = position_key(board_after(line.moves))
    replies: Counter[str] = Counter()
    for game in games:
        moves = game_moves(game)
        ply = len(line.moves)
        if game.colour != opening.colour or len(moves) <= ply:
            continue
        board = chess.Board()
        for move in moves[:ply]:
            board.push(move)
        if position_key(board) == key:
            replies[board.san(moves[ply])] += 1
    return [san for san, _ in replies.most_common(REPLIES)]


def plan_steps(
    moves: Sequence[str], colour: Colour, replies: Sequence[str], evaluator: Evaluator
) -> list[Step]:
    """The Player's Ideas that come back most in Stockfish's Best Lines after the replies, in
    the order they usually happen. A capture answers one reply, so it only counts as part of
    the Plan when it comes back."""
    side = chess.WHITE if colour == "white" else chess.BLACK
    base = board_after(moves)
    found: dict[str, list[tuple[Occurrence, chess.Square]]] = {}
    options: Sequence[str | None] = replies or [None]
    for reply in options:
        board = base.copy(stack=False)
        played = [] if reply is None else [board.push_san(reply)]
        line = evaluator.best_line(board, PLAN_PLIES)
        path = [*played, *(chess.Move.from_uci(uci) for uci in line)]
        origins = _origins(path)
        for idea, occurrence in idea_occurrences(base, [m.uci() for m in path], side).items():
            if not idea.startswith("Target "):
                found.setdefault(idea, []).append((occurrence, origins[occurrence.ply]))
    wanted = {
        idea: seen for idea, seen in found.items() if len(seen) > 1 or " takes on " not in idea
    }

    def usual_ply(idea: str) -> float:
        return sum(occurrence.ply for occurrence, _ in wanted[idea]) / len(wanted[idea])

    # In a Plan, a piece goes to one square and a square gets one piece: the first of these is
    # the one that comes back most.
    chosen: list[str] = []
    taken: set[tuple[str, chess.Square]] = set()
    for idea in sorted(wanted, key=lambda idea: (-len(wanted[idea]), usual_ply(idea))):
        occurrence, origin = wanted[idea][0]
        ends = {("from", origin), ("to", occurrence.move.to_square)}
        if len(chosen) < MAX_STEPS and not ends & taken:
            chosen.append(idea)
            taken |= ends
    steps = []
    for idea in sorted(chosen, key=usual_ply):
        occurrence, origin = wanted[idea][0]
        steps.append(
            Step(
                idea=idea,
                origin=chess.square_name(origin),
                target=chess.square_name(occurrence.move.to_square),
                why=", ".join(reasons_for(occurrence.board, occurrence.move)),
            )
        )
    return steps


def _origins(path: Sequence[chess.Move]) -> list[chess.Square]:
    """For each move, where its piece stood before the first one."""
    start_of: dict[chess.Square, chess.Square] = {}
    origins = []
    for move in path:
        origin = start_of.pop(move.from_square, move.from_square)
        origins.append(origin)
        start_of[move.to_square] = origin
    return origins
