"""Tests for judging the newest Games before they are opened."""

from __future__ import annotations

import re
import shutil
import stat
import sys
from dataclasses import replace
from importlib.resources import files
from pathlib import Path

import pytest

from chess_opening_lab import walkthroughs
from chess_opening_lab.games import Game
from chess_opening_lab.walkthroughs import VERSION, WalkthroughStore, judge_newest
from tests.conftest import make_game

STORED = {"version": VERSION, "moves": "e4", "quick": [], "long": [], "others": []}

# Answers every question with the first legal move, and even chances.
FAKE_STOCKFISH = f"""#!{sys.executable}
import sys
import chess

for line in sys.stdin:
    words = line.split()
    if words[0] == "position":
        board = chess.Board(" ".join(words[2:]))
    elif words[0] == "go":
        move = next(iter(board.legal_moves)).uci()
        print(f"info depth 9 seldepth 9 multipv 1 score cp 0 nodes 1 pv {{move}}")
        print(f"bestmove {{move}}", flush=True)
"""


@pytest.fixture
def stockfish(tmp_path: Path) -> str:
    path = tmp_path / "stockfish"
    path.write_text(FAKE_STOCKFISH)
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return str(path)


def game(number: int, sans: str = "1. e4 e5 2. Nf3 *") -> Game:
    return replace(make_game(sans, uuid=str(number)), end_time=number)


def test_the_newest_games_are_judged_once(tmp_path: Path, stockfish: str) -> None:
    store = WalkthroughStore(tmp_path)
    games = [game(1), game(2), game(3, "*")]
    assert judge_newest(store, games, stockfish, at_once=2, log=lambda _: None) == 2
    stored = store.load()
    assert sorted(stored) == ["1", "2"]  # nothing was played in the third
    assert stored["1"]["version"] == VERSION
    assert stored["1"]["moves"] == "e4 e5 Nf3"
    assert len(stored["1"]["quick"]) == 4
    assert judge_newest(store, games, "not asked", log=lambda _: None) == 0


def test_only_the_newest_are_judged_and_old_ones_are_forgotten(
    tmp_path: Path, stockfish: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(walkthroughs, "NEWEST", 1)
    monkeypatch.setattr(walkthroughs, "KEPT", 2)
    store = WalkthroughStore(tmp_path)
    for number in ("1", "2"):
        store.save(number, STORED)
    judge_newest(store, [game(1), game(2), game(3)], stockfish, log=lambda _: None)
    assert sorted(store.load()) == ["2", "3"]


def test_no_new_game_is_started_when_the_time_is_up(tmp_path: Path, stockfish: str) -> None:
    store = WalkthroughStore(tmp_path)
    assert judge_newest(store, [game(1)], stockfish, max_seconds=0, log=lambda _: None) == 0


def test_a_stockfish_that_stops_is_an_error(tmp_path: Path) -> None:
    program = shutil.which("true")
    assert program
    with pytest.raises(RuntimeError):
        judge_newest(WalkthroughStore(tmp_path), [game(1)], program, log=lambda _: None)


def test_without_node_the_website_does_the_work(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(shutil, "which", lambda _: None)
    said: list[str] = []
    assert judge_newest(WalkthroughStore(tmp_path), [game(1)], "x", log=said.append) == 0
    assert "Node was not found" in said[0]


def test_a_walkthrough_from_older_rules_is_judged_again(tmp_path: Path) -> None:
    store = WalkthroughStore(tmp_path)
    store.save("1", {**STORED, "version": VERSION - 1})
    assert store.load() == {}
    with pytest.raises(ValueError):
        store.save("../1", STORED)


def test_the_website_and_the_store_have_the_same_version() -> None:
    script = (files("chess_opening_lab") / "web" / "walkthrough.mjs").read_text()
    match = re.search(r"export const VERSION = (\d+);", script)
    assert match and int(match[1]) == VERSION
