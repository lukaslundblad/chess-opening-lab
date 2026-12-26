"""Solutions: what to play instead in a Problem Line.

A Line goes wrong at its exit move, at a Habit, or at a Slip that only one Game had. Each
is judged against the better move in that same position (see docs/adr/0004), and the ones that
cost the most come first.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.exit_choice import SAME_CENTIPAWNS, ExitChoice, choice_cost
from chess_opening_lab.games import Game
from chess_opening_lab.habits import Habit
from chess_opening_lab.positions import expected_score, position_key
from chess_opening_lab.study import board_after
from chess_opening_lab.theory import game_moves
from chess_opening_lab.transition import GameAnalysis

MAX_STEPS = 3
# A move only says something about the Line when at least this share of its Games had it.
MIN_SHARE = 0.1
# How many of the Slips that look costliest are compared with Stockfish's best move.
CHECKED_SLIPS = 4
# A Slip only counts if the comparison still finds this much to win. It is half of what makes a
# Slip, because the two searches never agree exactly.
CONFIRMED_DROP = 0.05
# What Practice asks for after the better move, ending with a move by the Player.
AFTER_PLIES = 4
# How much of Stockfish's answer to the Player's move is shown.
ANSWER_PLIES = 3


@dataclass(frozen=True)
class Step:
    """One move to change: `better` instead of `usual`, after `before` (all in SAN)."""

    before: tuple[str, ...]
    usual: str
    better: str
    times: int
    better_cp: int  # from the Player's side
    usual_cp: int
    after: tuple[str, ...] = ()  # Stockfish's Best Line after the better move
    answer: tuple[str, ...] = ()  # and after the usual one
    game_url: str = ""  # the Game, if only one had it
    is_exit: bool = False  # whether the move to change is the exit move

    @property
    def drop(self) -> float:
        return expected_score(self.better_cp) - expected_score(self.usual_cp)

    @property
    def impact(self) -> float:
        return self.drop * self.times


@dataclass(frozen=True)
class PracticeLine:
    """Moves to practise, asked for from the ply `start` on."""

    moves: tuple[str, ...]
    start: int = 0
    instead: dict[str, Any] | None = None  # see instead_of


def instead_of(before: Sequence[str], usual: str, cost_cp: int) -> dict[str, Any]:
    """The usual move that a line to practise replaces, after the moves `before`, and how many
    centipawns worse it is. Practice says so, instead of only that the move is wrong."""
    return {"ply": len(before), "usual": usual, "cost": cost_cp}


@dataclass(frozen=True)
class Solution:
    """The moves to change, the most important first. Without any, `plan` is how Stockfish goes
    on after `plan_after`: no single move is to blame."""

    steps: tuple[Step, ...] = ()
    plan_after: tuple[str, ...] = ()
    plan: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any] | None:
        """The most important move for the website's table: b the moves before it, m the move,
        i the move it replaces, if any."""
        if self.steps:
            step = self.steps[0]
            return {"b": " ".join(step.before), "m": step.better, "i": step.usual}
        if self.plan:
            return {"b": " ".join(self.plan_after), "m": self.plan[0], "i": ""}
        return None

    def practice(self) -> list[PracticeLine]:
        """The lines to practise. The Opening is learnt from the first move, and a position
        later on is practised by itself, because the moves up to it were not all good ones."""
        if not self.steps:
            whole = (*self.plan_after, *self.plan)
            return [PracticeLine(whole)] if self.plan else []
        return [
            PracticeLine(
                # Up to the Player's last move: Stockfish's line can be cut short.
                (*step.before, step.better, *step.after[: len(step.after) // 2 * 2]),
                0 if step.is_exit else len(step.before),
                instead_of(step.before, step.usual, step.better_cp - step.usual_cp),
            )
            for step in self.steps
        ]


def find_solution(
    theory_moves: Sequence[str],
    choices: Sequence[ExitChoice],
    habits: Sequence[Habit],
    games: Sequence[Game],
    analyses: Mapping[str, GameAnalysis],
    evaluator: Evaluator,
    plan_after: Sequence[str] = (),
    plan: Sequence[str] = (),
) -> Solution:
    """The Solution of one Line. `choices` and `habits` are the ones on its study page, and
    `plan` is Stockfish's Best Line there, starting with a move by the Player."""
    found: dict[tuple[str, str], Step] = {}

    def add(step: Step) -> None:
        key = (position_key(board_after(step.before)), step.usual)
        found.setdefault(key, step)

    exit_step = _exit_step(tuple(theory_moves), choices, evaluator)
    if exit_step:
        add(exit_step)
    for habit in habits:
        if habit.costly:
            before = (*theory_moves, *habit.path)
            add(_compare(before, habit.move, habit.best, habit.times, evaluator))
    slips = [slip for slip in _slips(games, analyses) if slip[2] >= MIN_SHARE * len(games)]
    for before, usual, times, url in slips[:CHECKED_SLIPS]:
        if (position_key(board_after(before)), usual) in found:
            continue
        best = evaluator.best_lines(board_after(before), 1)
        if not best:
            continue
        better = board_after(before).san(chess.Move.from_uci(best[0][1][0]))
        step = _compare(before, usual, better, times, evaluator)
        if better != usual and step.drop >= CONFIRMED_DROP:
            add(replace(step, game_url=url))

    shared = [step for step in found.values() if step.times >= MIN_SHARE * len(games)]
    steps = sorted(shared, key=lambda s: (-s.impact, len(s.before)))[:MAX_STEPS]
    if not steps:
        return Solution(plan_after=tuple(plan_after), plan=tuple(plan))
    return Solution(steps=tuple(steps))


def _exit_step(
    theory_moves: tuple[str, ...], choices: Sequence[ExitChoice], evaluator: Evaluator
) -> Step | None:
    """The usual exit move against the best Theory move, if it costs as much as part 1 of the
    study page calls a difference."""
    played = [c for c in choices if c.player_games and not c.is_theory]
    theory = [c for c in choices if c.is_theory]
    cost = choice_cost(list(choices))
    if cost is None or cost < SAME_CENTIPAWNS:
        return None
    usual = max(played, key=lambda c: c.player_games)
    best = max(theory, key=lambda c: c.value_cp or 0)
    return replace(
        _compare(theory_moves, usual.san, best.san, usual.player_games, evaluator),
        better_cp=best.value_cp or 0,
        usual_cp=usual.value_cp or 0,
        is_exit=True,
    )


def _slips(
    games: Sequence[Game], analyses: Mapping[str, GameAnalysis]
) -> list[tuple[tuple[str, ...], str, int, str]]:
    """The Slips of the Games by position and move, the costliest together first: the moves
    before it, the move, in how many Games, and the Game's address if it is only one."""
    groups: dict[tuple[str, str], list[tuple[tuple[str, ...], float, Game]]] = {}
    for game in games:
        slips = {slip.ply: slip for slip in analyses[game.uuid].slips}
        board = chess.Board()
        path: list[str] = []
        for ply, move in enumerate(game_moves(game)):
            san = board.san(move)
            if ply in slips:
                key = (position_key(board), san)
                groups.setdefault(key, []).append((tuple(path), slips[ply].drop, game))
            path.append(san)
            board.push(move)
    ranked = sorted(groups.items(), key=lambda item: -sum(drop for _, drop, _ in item[1]))
    return [
        (members[0][0], san, len(members), members[0][2].url if len(members) == 1 else "")
        for (_, san), members in ranked
    ]


def _compare(
    before: tuple[str, ...], usual: str, better: str, times: int, evaluator: Evaluator
) -> Step:
    """The two moves, each judged by a search of the position after it."""
    better_cp, after = _search((*before, better), evaluator)
    usual_cp, answer = _search((*before, usual), evaluator)
    sign = 1 if len(before) % 2 == 0 else -1
    return Step(
        before,
        usual,
        better,
        times,
        sign * better_cp,
        sign * usual_cp,
        after[:AFTER_PLIES],
        answer[:ANSWER_PLIES],
    )


def _search(sans: Sequence[str], evaluator: Evaluator) -> tuple[int, tuple[str, ...]]:
    """The Evaluation after the moves (White's side) and how Stockfish goes on."""
    board = board_after(sans)
    lines = evaluator.best_lines(board, 1)
    if not lines:
        return evaluator.evaluate(board), ()
    value, line = lines[0]
    return value, tuple(board.san_and_push(chess.Move.from_uci(uci)) for uci in line)
