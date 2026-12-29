"""Walkthroughs that are ready before a Game is opened (see docs/adr/0023).

judge-games.mjs judges the newest Games with the same rules as the website, and each one is kept
in `walkthroughs/` in the data folder until it is no longer among the newest.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from collections.abc import Callable, Iterable, Sequence
from importlib import resources
from pathlib import Path
from typing import Any

from chess_opening_lab.games import Game
from chess_opening_lab.theory import game_moves

# As many as the Walkthrough page lists.
NEWEST = 30
# Games that were judged while they were new stay ready for longer.
KEPT = 200
# The same as VERSION in walkthrough.mjs.
VERSION = 1
# Used when no time is given.
NO_LIMIT_SECONDS = 24 * 3600


def number_of(game: Game) -> str:
    """The last part of the Game's address, which the website knows it by."""
    return game.url.rstrip("/").rsplit("/", 1)[-1]


class WalkthroughStore:
    def __init__(self, data: Path) -> None:
        self._dir = data / "walkthroughs"

    def load(self) -> dict[str, dict[str, Any]]:
        """Every stored Walkthrough that the website can still use, by the Game's number."""
        found = {}
        for path in sorted(self._dir.glob("*.json")):
            stored = json.loads(path.read_text(encoding="utf-8"))
            if stored["version"] == VERSION:
                found[path.stem] = stored
        return found

    def save(self, number: str, walkthrough: dict[str, Any]) -> None:
        if not re.fullmatch(r"[\w-]+", number):
            raise ValueError(f"not a Game's number: {number!r}")
        self._dir.mkdir(parents=True, exist_ok=True)
        path = self._dir / f"{number}.json"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(walkthrough, separators=(",", ":")), encoding="utf-8")
        tmp.replace(path)

    def keep_only(self, numbers: Iterable[str]) -> None:
        kept = set(numbers)
        for path in self._dir.glob("*.json"):
            if path.stem not in kept:
                path.unlink()


def judge_newest(
    store: WalkthroughStore,
    games: Iterable[Game],
    stockfish: str,
    *,
    max_seconds: float | None = None,
    at_once: int = 0,
    log: Callable[[str], None] = print,
) -> int:
    """Judge the newest Games that aren't stored yet, the newest first, and return how many were
    judged. `at_once` is the number of Games judged side by side: 0 for one per processor."""
    newest = sorted(games, key=lambda g: g.end_time, reverse=True)[:KEPT]
    store.keep_only(number_of(g) for g in newest)
    known = store.load()
    waiting = [g for g in newest[:NEWEST] if number_of(g) not in known and any(game_moves(g))]
    if not waiting:
        log("Every one of the newest Games is judged already.")
        return 0
    node = shutil.which("node")
    if node is None:
        log("Node was not found, so no Games are judged beforehand. The website still does it.")
        return 0
    judged = _run(store, waiting, [node, stockfish], max_seconds, at_once)
    log(f"Judged {judged} of {len(waiting)} waiting Game(s) for the Walkthrough.")
    return judged


def _run(
    store: WalkthroughStore,
    games: Sequence[Game],
    programs: Sequence[str],
    max_seconds: float | None,
    at_once: int,
) -> int:
    node, stockfish = programs
    seconds = NO_LIMIT_SECONDS if max_seconds is None else max_seconds
    script = resources.files("chess_opening_lab") / "judge-games.mjs"
    judged = 0
    with resources.as_file(script) as path, tempfile.TemporaryFile("w+", encoding="utf-8") as given:
        for game in games:
            entry = {"number": number_of(game), "colour": game.colour, "pgn": game.pgn}
            given.write(json.dumps(entry) + "\n")
        given.seek(0)
        command = [node, str(path), stockfish, str(at_once), str(seconds)]
        with subprocess.Popen(
            command, stdin=given, stdout=subprocess.PIPE, text=True, encoding="utf-8"
        ) as process:
            assert process.stdout is not None
            # Each one is stored at once, so that a run that is stopped keeps what it has.
            for line in process.stdout:
                done = json.loads(line)
                store.save(done["number"], done["walkthrough"])
                judged += 1
    if process.returncode:
        raise RuntimeError("Stockfish or Node stopped while judging the newest Games")
    return judged
