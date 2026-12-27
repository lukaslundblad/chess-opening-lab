from __future__ import annotations

import json
import re
from pathlib import Path

import chess
import pytest

from chess_opening_lab.analysis_store import AnalysisStore
from chess_opening_lab.demo import (
    DEMO_FILES,
    SAVED,
    StoredMasters,
    as_demo,
    build_demo,
    demo_start,
    link_games,
)
from chess_opening_lab.demo_games import DEMO_NOW, DEMO_PLAYER, OPPONENTS, make_games
from chess_opening_lab.model_games import TopGameStore
from chess_opening_lab.report import Report
from chess_opening_lab.site import render_overview
from chess_opening_lab.store import GameStore
from chess_opening_lab.top_games import site_files, watches_of
from chess_opening_lab.transition import ANALYSIS_VERSION, analyse_game
from chess_opening_lab.watches import WAITING
from tests.conftest import FakeEvaluator, FakeTheory
from tests.test_demo_games import THEORY, FirstMoves

DATA = Path(__file__).parent.parent / "demo"


def test_the_stored_games_are_the_made_up_ones_and_all_analysed() -> None:
    games = list(GameStore(DATA, DEMO_PLAYER).all_games())
    assert len(games) >= 500
    assert {game.opponent for game in games} <= set(OPPONENTS)
    assert max(game.end_time for game in games) <= DEMO_NOW.timestamp()
    analyses = AnalysisStore(DATA, DEMO_PLAYER).load()
    assert {a.uuid for a in analyses} == {game.uuid for game in games}
    # After raising ANALYSIS_VERSION: chess-opening-lab demo --make-games 900
    assert {a.version for a in analyses} == {ANALYSIS_VERSION}


def test_the_demo_folder_holds_nothing_else() -> None:
    folders = {p.name for p in (DATA / "games").iterdir()}
    assert folders == {DEMO_PLAYER.lower()}
    assert [p.stem for p in (DATA / "analysis").iterdir()] == [DEMO_PLAYER.lower()]
    for path in DATA.rglob("*"):
        if path.is_file():
            assert "laselu" not in path.read_text(encoding="utf-8").lower(), path


def test_unknown_positions_are_not_theory(tmp_path: Path) -> None:
    masters = StoredMasters(tmp_path)
    assert masters.master_move_counts(chess.Board()) == {}
    assert masters.master_continuations(chess.Board()) == []


def test_a_demo_page_loads_demo_js_first_and_says_what_it_is() -> None:
    page = as_demo(render_overview(DEMO_PLAYER, 1, 1), "https://example.org/code")
    scripts = re.findall(r'<script[^>]*src="([^"]+)"', page)
    assert scripts[0] == "demo.js"
    assert "Demo with made-up games." in page
    assert 'href="https://example.org/code"' in page
    assert "noindex" not in page


def test_a_changed_page_template_is_noticed() -> None:
    with pytest.raises(ValueError, match="head"):
        as_demo('<meta name="robots" content="noindex">\n<body>', "")


def test_a_link_to_a_made_up_game_opens_its_walkthrough() -> None:
    page = '<a href="demo-8">one Game</a> <a href="week.html">Week</a>'
    linked = link_games(page, {"demo-8": "walkthrough.html#demo-8/17"})
    assert (
        linked == '<a href="walkthrough.html#demo-8/17">one Game</a> <a href="week.html">Week</a>'
    )


def test_build_demo_writes_the_whole_site(tmp_path: Path) -> None:
    theory, evaluator = FakeTheory(*THEORY), FakeEvaluator()
    games = make_games(12, theory, FirstMoves(), log=lambda _: None)
    GameStore(tmp_path, DEMO_PLAYER).save_month("2026-12", games)
    AnalysisStore(tmp_path, DEMO_PLAYER).append(analyse_game(g, theory, evaluator) for g in games)
    out = tmp_path / "out"

    build_demo(tmp_path, out, evaluator, "https://example.org/code")

    for name in (*DEMO_FILES, "demo-start.json", "games.json", "openings.html"):
        assert (out / name).exists()
    pages = list(out.glob("*.html"))
    assert pages
    assert all('src="demo.js"' in page.read_text(encoding="utf-8") for page in pages)
    everything = "".join(
        p.read_text(encoding="utf-8") for p in out.iterdir() if p.suffix in (".html", ".json")
    )
    listed = json.loads((out / "demo-games-2026-12.json").read_text(encoding="utf-8"))
    assert [g["pgn"] for g in listed] == [g.pgn for g in games]
    assert listed[0]["url"] == f"made-up/{games[0].url}"
    assert DEMO_PLAYER in (listed[0]["white"]["username"], listed[0]["black"]["username"])
    assert "laselu" not in everything.lower()
    assert "workers.dev" not in everything


def test_the_first_visit_has_saved_openings_and_a_practice_log() -> None:
    lessons = [{"key": f"line:white:d{i}", "met": i} for i in range(20)]
    start = demo_start(Report(markdown="", lessons=lessons, puzzles=[{"id": "a-1"}] * 5))
    assert start["openings"] == SAVED
    assert SAVED
    entry = start["practice"]["line:white:d19"]
    assert set(entry) == {"level", "at", "right", "wrong", "first"}
    assert entry["first"] < entry["at"] < DEMO_NOW.timestamp() * 1000
    assert "mistake:a-1" in start["practice"]


def test_the_saved_openings_can_be_played() -> None:
    for opening in SAVED:
        for line in opening["lines"]:
            board = chess.Board()
            played = [""]
            for san in line["moves"]:
                board.push_san(san)
                played.append(f"{played[-1]} {san}".strip())
        assert opening["notes"]


def test_the_stored_top_games_are_enough_for_the_page() -> None:
    store = TopGameStore(DATA)
    seen = store.choice["seen"]
    assert len(seen) == 1
    assert len(store.picks()) == len(seen) + WAITING
    assert all(store.look(game_id) for game_id in store.picked)
    watches = watches_of(store.choice, {})
    games = list(GameStore(DATA, DEMO_PLAYER).all_games())
    files = site_files(store, watches, games, StoredMasters(DATA / "cache"), DEMO_NOW)
    index = files["top-games.json"]
    assert {game["watch"] for game in index["games"]} == {opening["id"] for opening in SAVED}
    assert all(group["players"] for group in index["players"])
    report = Report(markdown="", model_games=files)
    assert f"model:{seen[0]}" in demo_start(report)["practice"]
