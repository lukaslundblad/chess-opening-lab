"""The Lichess masters database (https://lichess.org/api#tag/Opening-Explorer), cached."""

from __future__ import annotations

import io
import json
import time
from collections.abc import Callable
from functools import partial
from pathlib import Path
from typing import Any

import chess
import chess.pgn
import httpx

from chess_opening_lab.offline import NotCached
from chess_opening_lab.positions import position_key

EXPLORER_URL = "https://explorer.lichess.org/masters"
USER_AGENT = "chess-opening-lab/0.1 (chess game analysis)"


class _JsonCache:
    """A dict persisted as one JSON file, saved every `autosave` new entries."""

    def __init__(self, path: Path, autosave: int = 50) -> None:
        self.path = path
        self.data: dict[str, Any] = json.loads(path.read_text()) if path.exists() else {}
        self._autosave = autosave
        self._unsaved = 0

    def get_or_fetch(self, key: str, fetch: Callable[[], Any]) -> Any:
        if key not in self.data:
            self.data[key] = fetch()
            self._unsaved += 1
            if self._unsaved >= self._autosave:
                self.save()
        return self.data[key]

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, sort_keys=True, separators=(",", ":")))
        tmp.replace(self.path)
        self._unsaved = 0


class LichessMasters:
    """The Lichess masters database: a TheorySource and a supplier of Master Games.

    Answers are cached in JSON files under `cache_dir`, because the database rarely
    changes and Lichess rate-limits the API.
    """

    def __init__(
        self,
        token: str,
        cache_dir: Path,
        http: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._http = http or httpx.Client(timeout=30.0)
        self._headers = {"Authorization": f"Bearer {token}", "User-Agent": USER_AGENT}
        self._sleep = sleep
        self._moves = _JsonCache(cache_dir / "masters.json")
        self._top_games = _JsonCache(cache_dir / "masters-top-games.json", autosave=10)
        self._game_moves = _JsonCache(cache_dir / "masters-game-moves.json", autosave=10)
        # When on, answers come only from the caches; anything else raises NotCached.
        self.offline = False

    def master_move_counts(self, board: chess.Board) -> dict[str, int]:
        def fetch() -> dict[str, int]:
            data = self._get_json(board, moves=50, top_games=0)
            return {m["uci"]: m["white"] + m["draws"] + m["black"] for m in data["moves"]}

        raw: dict[str, int] = self._moves.get_or_fetch(position_key(board), fetch)
        return _standard_uci(board, raw)

    def master_continuations(self, board: chess.Board) -> list[list[str]]:
        """The moves (UCI) that top Master Games played after reaching this position."""

        def fetch_ids() -> list[str]:
            data = self._get_json(board, moves=0, top_games=15)
            return [g["id"] for g in data["topGames"]]

        key = position_key(board)
        continuations = []
        for game_id in self._top_games.get_or_fetch(key, fetch_ids):
            moves: list[str] = self._game_moves.get_or_fetch(
                game_id, partial(self._fetch_game_moves, game_id)
            )
            after = _moves_after(moves, key)
            if after:
                continuations.append(after)
        return continuations

    def save(self) -> None:
        for cache in (self._moves, self._top_games, self._game_moves):
            cache.save()

    def _get_json(self, board: chess.Board, *, moves: int, top_games: int) -> dict[str, Any]:
        params = {
            "fen": board.fen(),
            "moves": str(moves),
            "topGames": str(top_games),
            "recentGames": "0",
        }
        data: dict[str, Any] = self._get(EXPLORER_URL, params).json()
        return data

    def _fetch_game_moves(self, game_id: str) -> list[str]:
        pgn = self._get(f"{EXPLORER_URL}/pgn/{game_id}", {}).text
        game = chess.pgn.read_game(io.StringIO(pgn))
        return [] if game is None else [m.uci() for m in game.mainline_moves()]

    def _get(self, url: str, params: dict[str, str]) -> httpx.Response:
        if self.offline:
            raise NotCached(url)
        for _ in range(5):
            response = self._http.get(url, params=params, headers=self._headers)
            if response.status_code == 429:
                # Lichess asks clients to wait a full minute after a 429.
                self._sleep(60)
                continue
            response.raise_for_status()
            return response
        raise RuntimeError("Lichess kept rate-limiting the masters database")


def _standard_uci(board: chess.Board, counts: dict[str, int]) -> dict[str, int]:
    """Counts keyed by standard UCI.

    Lichess writes castling as the king taking its own rook (e1h1), while python-chess
    writes it as the king's two-square move (e1g1).
    """
    standard: dict[str, int] = {}
    for uci, n in counts.items():
        try:
            key = board.parse_uci(uci).uci()
        except ValueError:
            key = uci
        standard[key] = standard.get(key, 0) + n
    return standard


def _moves_after(moves: list[str], key: str) -> list[str]:
    """The moves played after the game first reached the position `key`."""
    board = chess.Board()
    for i, uci in enumerate(moves):
        if position_key(board) == key:
            return moves[i:]
        board.push_uci(uci)
    return []
