from __future__ import annotations

from pathlib import Path

from chess_opening_lab.analysis_store import AnalysisStore
from chess_opening_lab.runner import analyse_pending
from chess_opening_lab.store import GameStore
from chess_opening_lab.transition import ANALYSIS_VERSION
from tests.conftest import FakeEvaluator, FakeTheory, make_game


def stores(tmp_path: Path, count: int) -> tuple[GameStore, AnalysisStore]:
    games = GameStore(tmp_path, "laselu")
    batch = [make_game("d4 d5 c4", uuid=f"g{i}") for i in range(count)]
    batch = [type(g)(**{**g.__dict__, "end_time": i}) for i, g in enumerate(batch)]
    games.save_month("2026-12", batch)
    return games, AnalysisStore(tmp_path, "laselu")


def test_analyses_newest_first_and_skips_done_games(tmp_path: Path) -> None:
    games, analyses = stores(tmp_path, 30)
    theory, evaluator = FakeTheory("d4 d5"), FakeEvaluator()
    checkpoints: list[int] = []

    first = analyse_pending(
        games,
        analyses,
        theory,
        evaluator,
        limit=27,
        checkpoint=lambda: checkpoints.append(1),
        log=lambda _: None,
    )
    assert first == 27
    assert len(checkpoints) == 2  # one full batch of 25, then the rest
    assert analyses.load()[0].uuid == "g29"

    second = analyse_pending(games, analyses, theory, evaluator, log=lambda _: None)
    assert second == 3
    assert sorted(a.uuid for a in analyses.load()) == sorted(f"g{i}" for i in range(30))


def test_stops_when_time_budget_is_used_and_saves_work(tmp_path: Path) -> None:
    games, analyses = stores(tmp_path, 10)
    ticks = iter(range(100))

    analysed = analyse_pending(
        games,
        analyses,
        FakeTheory("d4 d5"),
        FakeEvaluator(),
        max_seconds=4,
        clock=lambda: next(ticks),
        log=lambda _: None,
    )

    assert analysed == 3
    assert len(analyses.load()) == 3


def test_outdated_analyses_are_redone(tmp_path: Path) -> None:
    from dataclasses import replace

    games, analyses = stores(tmp_path, 3)
    theory, evaluator = FakeTheory("d4 d5"), FakeEvaluator()
    analyse_pending(games, analyses, theory, evaluator, log=lambda _: None)
    old = [replace(a, version=ANALYSIS_VERSION - 1) for a in analyses.load()]
    analyses.rewrite(old)

    redone = analyse_pending(games, analyses, theory, evaluator, log=lambda _: None)

    assert redone == 3
    assert len(analyses.load()) == 3
    assert {a.version for a in analyses.load()} == {ANALYSIS_VERSION}
