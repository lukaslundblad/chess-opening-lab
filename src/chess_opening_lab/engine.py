"""Evaluations from Stockfish, cached by position."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Protocol

import chess
import chess.engine

from chess_opening_lab.offline import NotCached
from chess_opening_lab.positions import position_key

# Best Lines and move values are few and shown to the Player, so Stockfish searches them
# deeper than the quick Evaluations used for every move of every Game.
DEEP_DEPTH = 24
# How long Stockfish may compare several moves of one position with each other.
COMPARING_SECONDS = 0.6


class Evaluator(Protocol):
    def evaluate(self, board: chess.Board) -> int:
        """The Evaluation in centipawns from White's side; mates count as ±10,000."""
        ...

    def best_move(self, board: chess.Board) -> str | None:
        """The move (UCI) Stockfish prefers, or None if the game is over."""
        ...

    def best_line(self, board: chess.Board, plies: int) -> list[str]:
        """Stockfish's Best Line (UCI) from the position, at most `plies` moves long."""
        ...

    def best_lines(self, board: chess.Board, count: int) -> list[tuple[int, list[str]]]:
        """The best `count` moves, the best first: the Evaluation (White's side) and line (UCI)."""
        ...

    def move_value(self, board: chess.Board, move: str) -> int:
        """A deep Evaluation (centipawns, White's side) of playing `move` (UCI) here."""
        ...


class Stockfish:
    def __init__(self, path: str, cache_path: Path, seconds_per_position: float = 0.1) -> None:
        self._engine = chess.engine.SimpleEngine.popen_uci(path)
        threads = max(1, min(4, os.cpu_count() or 1))
        self._engine.configure({"Threads": threads, "Hash": 256})
        self._limit = chess.engine.Limit(time=seconds_per_position)
        self._cache_path = cache_path
        self._cache: dict[str, int] = (
            json.loads(cache_path.read_text()) if cache_path.exists() else {}
        )
        self._best_path = cache_path.with_name("best-moves.json")
        self._best: dict[str, str] = (
            json.loads(self._best_path.read_text()) if self._best_path.exists() else {}
        )
        self._deep_path = cache_path.with_name("deep.json")
        self._deep: dict[str, Any] = (
            json.loads(self._deep_path.read_text()) if self._deep_path.exists() else {}
        )
        # When on, answers come only from the caches; anything else raises NotCached.
        self.offline = False

    def _analyse(self, board: chess.Board, limit: chess.engine.Limit, **kwargs: Any) -> Any:
        if self.offline:
            raise NotCached(board.fen())
        return self._engine.analyse(board, limit, **kwargs)

    def evaluate(self, board: chess.Board) -> int:
        if board.is_game_over():
            return _terminal_score(board)
        key = position_key(board)
        if key not in self._cache:
            info = self._analyse(board, self._limit)
            self._cache[key] = info["score"].white().score(mate_score=10_000) or 0
        return self._cache[key]

    def best_move(self, board: chess.Board) -> str | None:
        if board.is_game_over():
            return None
        key = position_key(board)
        if key not in self._best:
            info = self._analyse(board, self._limit)
            pv = info.get("pv") or []
            if not pv:
                return None
            self._best[key] = pv[0].uci()
            self._cache.setdefault(key, info["score"].white().score(mate_score=10_000) or 0)
        return self._best[key]

    def best_line(self, board: chess.Board, plies: int) -> list[str]:
        key = f"{position_key(board)} line"
        line: list[str] = list(self._deep.get(key, []))
        if len(line) < plies:
            probe = board.copy(stack=False)
            line = []
            while len(line) < plies and not probe.is_game_over():
                info = self._analyse(probe, chess.engine.Limit(depth=DEEP_DEPTH))
                pv = info.get("pv") or []
                if not pv:
                    break
                for move in pv[: plies - len(line)]:
                    line.append(move.uci())
                    probe.push(move)
            self._deep[key] = line
        return line[:plies]

    def best_lines(self, board: chess.Board, count: int) -> list[tuple[int, list[str]]]:
        if board.is_game_over():
            return []
        key = f"{position_key(board)} best {count}"
        if key not in self._deep:
            limit = chess.engine.Limit(time=COMPARING_SECONDS)
            infos = self._analyse(board, limit, multipv=count)
            self._deep[key] = [
                [
                    info["score"].white().score(mate_score=10_000) or 0,
                    [move.uci() for move in info["pv"][:6]],
                ]
                for info in infos
                if info.get("pv")
            ]
        return [(centipawns, line) for centipawns, line in self._deep[key]]

    def move_value(self, board: chess.Board, move: str) -> int:
        key = f"{position_key(board)} {move}"
        if key not in self._deep:
            info = self._analyse(
                board,
                chess.engine.Limit(depth=DEEP_DEPTH),
                root_moves=[chess.Move.from_uci(move)],
            )
            self._deep[key] = info["score"].white().score(mate_score=10_000) or 0
        value: int = self._deep[key]
        return value

    def save(self) -> None:
        for path, data in (
            (self._cache_path, self._cache),
            (self._best_path, self._best),
            (self._deep_path, self._deep),
        ):
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, sort_keys=True, separators=(",", ":")))
            tmp.replace(path)

    def close(self) -> None:
        self._engine.quit()


def _terminal_score(board: chess.Board) -> int:
    if board.is_checkmate():
        return -10_000 if board.turn == chess.WHITE else 10_000
    return 0
