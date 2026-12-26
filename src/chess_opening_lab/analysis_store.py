"""On-disk store of GameAnalyses: one JSON Lines file per Player, appended to.

A Game can be analysed again (after ANALYSIS_VERSION changes); the newest line wins.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from pathlib import Path

from chess_opening_lab.transition import GameAnalysis


class AnalysisStore:
    def __init__(self, root: Path, player: str) -> None:
        self._path = root / "analysis" / f"{player.lower()}.jsonl"

    def load(self) -> list[GameAnalysis]:
        if not self._path.exists():
            return []
        latest: dict[str, GameAnalysis] = {}
        with self._path.open(encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    analysis = GameAnalysis.from_dict(json.loads(line))
                    latest[analysis.uuid] = analysis
        return list(latest.values())

    def rewrite(self, analyses: Iterable[GameAnalysis]) -> None:
        """Replace the file with exactly these GameAnalyses, one line each."""
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_suffix(".tmp")
        with tmp.open("w", encoding="utf-8") as f:
            for analysis in analyses:
                f.write(json.dumps(analysis.to_dict(), sort_keys=True) + "\n")
        tmp.replace(self._path)

    def append(self, analyses: Iterable[GameAnalysis]) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        with self._path.open("a", encoding="utf-8") as f:
            for analysis in analyses:
                f.write(json.dumps(analysis.to_dict(), sort_keys=True) + "\n")
