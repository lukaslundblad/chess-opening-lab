"""Ranking Problem Lines: Lines the Player reaches often and then handles badly."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass

from chess_opening_lab.games import Game
from chess_opening_lab.transition import GameAnalysis

# A Line counts as reached often from this many Games on.
MIN_GAMES = 3


@dataclass(frozen=True)
class ProblemLine:
    """Games grouped by the Theory moves before the Player's Own Exit.

    `theory_moves` is the Line without its exit move, so Games that leave the same
    Opening Position in different ways are counted together.
    """

    colour: str
    theory_moves: tuple[str, ...]
    games: int
    average_drop: float
    slips: int
    score: float
    exit_moves: dict[str, int]
    game_uuids: tuple[str, ...] = ()
    # The part of `average_drop` that the exit move itself causes.
    exit_drop: float = 0.0

    @property
    def priority(self) -> float:
        """How much studying this Line is worth: frequency times how badly it goes."""
        return self.games * self.average_drop


def rank_problem_lines(
    games: Iterable[Game], analyses: Iterable[GameAnalysis], min_games: int = MIN_GAMES
) -> list[ProblemLine]:
    by_uuid = {g.uuid: g for g in games}
    groups: dict[tuple[str, tuple[str, ...]], list[tuple[Game, GameAnalysis]]] = defaultdict(list)
    for analysis in analyses:
        game = by_uuid.get(analysis.uuid)
        if game is None or analysis.exit is None or analysis.exit.by != "player":
            continue
        if analysis.transition_drop is None:
            continue
        groups[(game.colour, analysis.exit.line[:-1])].append((game, analysis))

    lines = []
    for (colour, theory_moves), members in groups.items():
        if len(members) < min_games:
            continue
        exit_moves: dict[str, int] = defaultdict(int)
        for _, a in members:
            assert a.exit is not None
            exit_moves[a.exit.line[-1]] += 1
        points = {"win": 1.0, "draw": 0.5, "loss": 0.0}
        lines.append(
            ProblemLine(
                colour=colour,
                theory_moves=theory_moves,
                games=len(members),
                average_drop=sum(a.transition_drop or 0 for _, a in members) / len(members),
                slips=sum(len(a.slips) for _, a in members),
                score=sum(points[g.outcome] for g, _ in members) / len(members),
                exit_moves=dict(sorted(exit_moves.items(), key=lambda kv: -kv[1])),
                game_uuids=tuple(g.uuid for g, _ in members),
                exit_drop=sum(
                    (a.score_before_exit or 0) - (a.score_after_exit or 0) for _, a in members
                )
                / len(members),
            )
        )
    return sorted(lines, key=lambda line: line.priority, reverse=True)


@dataclass(frozen=True)
class GiftLine:
    """Games where the opponent left Theory with the same Gift move."""

    colour: str
    line: tuple[str, ...]
    games: int
    punished: int

    @property
    def missed(self) -> int:
        return self.games - self.punished


def rank_gift_lines(
    games: Iterable[Game], analyses: Iterable[GameAnalysis], min_games: int = 2
) -> list[GiftLine]:
    """Gifts grouped by Line, the most often un-Punished first."""
    colours = {g.uuid: g.colour for g in games}
    groups: dict[tuple[str, tuple[str, ...]], list[GameAnalysis]] = defaultdict(list)
    for analysis in analyses:
        if analysis.is_gift and analysis.exit is not None and analysis.uuid in colours:
            groups[(colours[analysis.uuid], analysis.exit.line)].append(analysis)
    lines = [
        GiftLine(colour, line, len(members), sum(1 for a in members if a.punished))
        for (colour, line), members in groups.items()
        if len(members) >= min_games
    ]
    return sorted(lines, key=lambda g: (-g.missed, -g.games, g.line))
