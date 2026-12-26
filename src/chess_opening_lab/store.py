"""On-disk store of a Player's Games: one JSON Lines file per month."""

from __future__ import annotations

import json
from collections.abc import Iterable, Iterator
from pathlib import Path

from chess_opening_lab.games import Game


class GameStore:
    def __init__(self, root: Path, player: str) -> None:
        self._dir = root / "games" / player.lower()

    def months(self) -> list[str]:
        """Months already stored, oldest first."""
        if not self._dir.exists():
            return []
        return sorted(p.stem for p in self._dir.glob("*.jsonl"))

    def save_month(self, month: str, games: Iterable[Game]) -> None:
        """Replace the stored Games for a month, ordered by when they ended."""
        self._dir.mkdir(parents=True, exist_ok=True)
        ordered = sorted(games, key=lambda g: (g.end_time, g.uuid))
        lines = [json.dumps(g.to_dict(), sort_keys=True) for g in ordered]
        path = self._dir / f"{month}.jsonl"
        tmp = path.with_suffix(".tmp")
        tmp.write_text("".join(line + "\n" for line in lines), encoding="utf-8")
        tmp.replace(path)

    def load_month(self, month: str) -> list[Game]:
        path = self._dir / f"{month}.jsonl"
        if not path.exists():
            return []
        with path.open(encoding="utf-8") as f:
            return [Game.from_dict(json.loads(line)) for line in f if line.strip()]

    def mark_synced(self, when: int) -> None:
        """Remember when the store was last brought up to date with chess.com (Unix time)."""
        self._dir.mkdir(parents=True, exist_ok=True)
        (self._dir / "synced.json").write_text(json.dumps({"synced_at": when}), encoding="utf-8")

    def synced_at(self) -> int | None:
        """When the store was last brought up to date with chess.com, if ever."""
        path = self._dir / "synced.json"
        if not path.exists():
            return None
        return int(json.loads(path.read_text(encoding="utf-8"))["synced_at"])

    def all_games(self) -> Iterator[Game]:
        """Every stored Game, oldest first."""
        for month in self.months():
            yield from self.load_month(month)
