"""Analysing the Games that have no GameAnalysis yet, within a time budget."""

from __future__ import annotations

import time
from collections.abc import Callable

from chess_opening_lab.analysis_store import AnalysisStore
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.store import GameStore
from chess_opening_lab.theory import TheorySource
from chess_opening_lab.transition import ANALYSIS_VERSION, analyse_game

BATCH_SIZE = 25


def analyse_pending(
    games: GameStore,
    analyses: AnalysisStore,
    theory: TheorySource,
    evaluator: Evaluator,
    *,
    limit: int | None = None,
    max_seconds: float | None = None,
    checkpoint: Callable[[], None] = lambda: None,
    clock: Callable[[], float] = time.monotonic,
    log: Callable[[str], None] = print,
) -> int:
    """Analyse new Games, newest first, saving every batch. Returns how many were analysed.

    Stops early once `max_seconds` have passed, so a scheduled job can save its work
    before it is cut off. `checkpoint` is called after each batch is saved.
    """
    existing = analyses.load()
    current = [a for a in existing if a.version == ANALYSIS_VERSION]
    if len(current) < len(existing):
        # Drop outdated analyses so those Games are analysed again.
        analyses.rewrite(current)
    done = {a.uuid for a in current}
    todo = [g for g in games.all_games() if g.uuid not in done]
    todo.reverse()
    if limit is not None:
        todo = todo[:limit]

    start = clock()
    batch = []
    analysed = 0
    for game in todo:
        if max_seconds is not None and clock() - start >= max_seconds:
            log(f"Time budget used up after {analysed} Games.")
            break
        batch.append(analyse_game(game, theory, evaluator))
        analysed += 1
        if len(batch) == BATCH_SIZE:
            analyses.append(batch)
            checkpoint()
            batch = []
            log(f"Analysed {analysed}/{len(todo)} Games.")
    if batch:
        analyses.append(batch)
        checkpoint()
    log(f"Analysed {analysed} Games; {len(todo) - analysed} left in this run's queue.")
    return analysed
