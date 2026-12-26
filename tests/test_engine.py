from __future__ import annotations

import shutil
from pathlib import Path

import chess
import pytest

from chess_opening_lab.engine import Stockfish

STOCKFISH = shutil.which("stockfish") or shutil.which("/usr/games/stockfish")


@pytest.mark.skipif(STOCKFISH is None, reason="Stockfish is not installed")
def test_stockfish_evaluates_from_whites_side_and_caches(tmp_path: Path) -> None:
    assert STOCKFISH is not None
    cache = tmp_path / "evals.json"
    engine = Stockfish(STOCKFISH, cache, seconds_per_position=0.05)
    try:
        # A queen up is clearly winning, whoever is to move. Stockfish's exact number
        # varies with time and hardware (494 on a CI runner), so only the side is checked.
        assert engine.evaluate(chess.Board("4k3/8/8/8/8/8/8/3QK3 b - - 0 1")) > 200
        assert engine.evaluate(chess.Board("3qk3/8/8/8/8/8/8/4K3 w - - 0 1")) < -200
        mated = chess.Board("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3")
        assert engine.evaluate(mated) == -10_000
        engine.save()
    finally:
        engine.close()
    assert cache.exists()


@pytest.mark.skipif(STOCKFISH is None, reason="Stockfish is not installed")
def test_best_line_and_move_values_are_deep_and_cached(tmp_path: Path) -> None:
    assert STOCKFISH is not None
    cache = tmp_path / "evals.json"
    # White mates with Qd8 in one; a quiet king move mates later at best, so it is worth less.
    board = chess.Board("6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1")
    engine = Stockfish(STOCKFISH, cache)
    try:
        assert engine.best_line(board, 1) == ["d1d8"]
        assert engine.move_value(board, "d1d8") > 9_000
        assert engine.move_value(board, "g1f1") < engine.move_value(board, "d1d8")
        engine.save()
    finally:
        engine.close()
    assert (tmp_path / "deep.json").exists()
    reopened = Stockfish(STOCKFISH, cache)
    try:
        assert reopened.best_line(board, 1) == ["d1d8"]
    finally:
        reopened.close()


@pytest.mark.skipif(STOCKFISH is None, reason="Stockfish is not installed")
def test_offline_stockfish_answers_only_from_its_cache(tmp_path: Path) -> None:
    from chess_opening_lab.offline import NotCached

    assert STOCKFISH is not None
    engine = Stockfish(STOCKFISH, tmp_path / "evals.json", seconds_per_position=0.05)
    try:
        cached = engine.evaluate(chess.Board())
        engine.offline = True
        assert engine.evaluate(chess.Board()) == cached
        after_e4 = chess.Board()
        after_e4.push_san("e4")
        for ask in (
            lambda: engine.evaluate(after_e4),
            lambda: engine.best_move(after_e4),
            lambda: engine.best_line(after_e4, 2),
            lambda: engine.move_value(after_e4, "e7e5"),
        ):
            with pytest.raises(NotCached):
                ask()
    finally:
        engine.close()
