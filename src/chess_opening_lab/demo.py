"""The Demo: the whole website for a made-up player, as files that need no server.

The Games in the `demo/` folder come from demo_games.py, and their analysis and every answer
from the masters database are stored next to them, so building the Demo needs no token and never
asks chess.com or Lichess for anything (see docs/adr/0014).
"""

from __future__ import annotations

import html
import json
import re
import shutil
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import chess

from chess_opening_lab.analysis_store import AnalysisStore
from chess_opening_lab.broadcasts import Broadcasts
from chess_opening_lab.demo_games import DEMO_NOW, DEMO_PLAYER, QuickStockfish, make_games
from chess_opening_lab.engine import Evaluator, Stockfish
from chess_opening_lab.explorer import LichessMasters
from chess_opening_lab.games import Game
from chess_opening_lab.model_games import Found, Rarity, TopGameStore
from chess_opening_lab.offline import NotCached
from chess_opening_lab.report import Report, build_report
from chess_opening_lab.role_models import role_models
from chess_opening_lab.runner import analyse_pending
from chess_opening_lab.site import web_file, write_site
from chess_opening_lab.store import GameStore
from chess_opening_lab.top_games import site_files, update_top_games, watches_of
from chess_opening_lab.watches import WAITING

# demo-api.mjs takes the storage of the Saved Openings from the Worker.
DEMO_FILES = ("demo.js", "demo-api.mjs", "worker.mjs")
DAY_MS = 86_400_000
# Where the line at the top of the Demo sends people who want to see the code.
PUBLIC_CODE = "https://github.com/lukaslundblad/chess-opening-lab"

_ADVANCE = "e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5"
_EXCHANGE = "e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6"
_CLASSICAL = "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6"
_DECLINED = "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3"
_SLAV = "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3"
# What the made-up player has written down on My openings.
SAVED: list[dict[str, Any]] = [
    {
        "id": "demo-caro-kann",
        "version": 1,
        "name": "My Caro-Kann",
        "colour": "black",
        "lines": [
            {"id": "advance", "name": "Advance", "moves": _ADVANCE.split()},
            {"id": "exchange", "name": "Exchange", "moves": _EXCHANGE.split()},
            {"id": "classical", "name": "Classical", "moves": _CLASSICAL.split()},
        ],
        "names": {},
        "notes": {
            "e4 c6 d4 d5 e5 Bf5": "Get the bishop out before playing ...e6.",
            _CLASSICAL: "The h-pawn is coming, so the bishop needs a square on h7.",
        },
    },
    {
        "id": "demo-queens-gambit",
        "version": 1,
        "name": "Queen's Gambit",
        "colour": "white",
        "lines": [
            {"id": "declined", "name": "Declined", "moves": _DECLINED.split()},
            {"id": "slav", "name": "Slav", "moves": _SLAV.split()},
        ],
        "names": {},
        "notes": {"d4 d5 c4": "Not a real gambit: White nearly always gets the pawn back."},
    },
]


class StoredMasters:
    """The masters database as far as `demo/` has its answers. What it doesn't have counts as
    not in Theory. It only comes up after the Games' own Theory moves, which are all stored."""

    def __init__(self, cache_dir: Path) -> None:
        self._masters = LichessMasters("", cache_dir)
        self._masters.offline = True

    def master_move_counts(self, board: chess.Board) -> dict[str, int]:
        try:
            return self._masters.master_move_counts(board)
        except NotCached:
            return {}

    def master_continuations(self, board: chess.Board) -> list[list[str]]:
        try:
            return self._masters.master_continuations(board)
        except NotCached:
            return []


def make_demo_data(data: Path, count: int, token: str, stockfish: str) -> None:
    """Replace the made-up Games in `data` with `count` new ones, and analyse them."""
    for folder in ("games", "analysis"):
        shutil.rmtree(data / folder, ignore_errors=True)
    masters = LichessMasters(token, data / "cache")
    chooser = QuickStockfish(stockfish)
    try:
        games = make_games(count, masters, chooser)
    finally:
        chooser.close()
        masters.save()
    store = GameStore(data, DEMO_PLAYER)
    months: dict[str, list[Game]] = {}
    for game in games:
        month = f"{datetime.fromtimestamp(game.end_time, UTC):%Y-%m}"
        months.setdefault(month, []).append(game)
    for month, played in months.items():
        store.save_month(month, played)
    engine = Stockfish(stockfish, data / "cache" / "evaluations.json")
    try:
        analyse_pending(store, AnalysisStore(data, DEMO_PLAYER), masters, engine)
        make_demo_top_games(data, engine, Broadcasts())
    finally:
        engine.save()
        engine.close()
        masters.save()


def make_demo_top_games(data: Path, engine: Evaluator, source: Broadcasts) -> None:
    """Find Model Games for the made-up player's openings. Only the picked games and those of
    the Role Models are kept, because the Demo doesn't need the others."""
    shutil.rmtree(data / "top-games", ignore_errors=True)
    store = TopGameStore(data)
    store.choice = {"watches": None, "waiting": WAITING + 1, "openings": SAVED, "seen": []}
    watches = watches_of(store.choice, {})
    games = list(GameStore(data, DEMO_PLAYER).all_games())
    masters = StoredMasters(data / "cache")
    update_top_games(store, watches, games, [], engine, masters, DEMO_NOW, source=source)
    groups = role_models(store.pool.values(), watches.watches, Rarity(masters), DEMO_NOW)
    shown = {(group["watch"], player["name"]) for group in groups for player in group["players"]}
    store.pool = {
        key: found if found.game.id in store.picked else _without_clocks(found)
        for key, found in store.pool.items()
        if found.game.id in store.picked or (found.watch, found.model) in shown
    }
    # They have been through one of them.
    store.choice |= {"waiting": WAITING, "seen": sorted(store.picked)[:1]}
    store.months = {}
    store.rounds = {}
    store.save()


def _without_clocks(found: Found) -> Found:
    return replace(found, game=replace(found.game, clocks=()))


def build_demo(
    data: Path, out: Path, evaluator: Evaluator, repository: str, *, study_minutes: float = 0
) -> Report:
    """Write the Demo's website to `out`. `repository` is the address of its public code.
    Without `study_minutes`, only the study pages whose answers are stored are built, so that it
    takes about a minute."""
    games = GameStore(data, DEMO_PLAYER)
    report = build_report(
        DEMO_PLAYER,
        list(games.all_games()),
        AnalysisStore(data, DEMO_PLAYER).load(),
        StoredMasters(data / "cache"),
        evaluator=evaluator,
        now=DEMO_NOW,
        synced_at=int(DEMO_NOW.timestamp()),
        study_seconds=study_minutes * 60,
        saved=SAVED,
    )
    store = TopGameStore(data)
    report.model_games = site_files(
        store,
        watches_of(store.choice, {}),
        list(games.all_games()),
        StoredMasters(data / "cache"),
        DEMO_NOW,
    )
    write_site(report, out)
    for name in DEMO_FILES:
        (out / name).write_text(web_file(name), encoding="utf-8")
    months = {month: [as_chesscom(g) for g in games.load_month(month)] for month in games.months()}
    start = demo_start(report) | {"player": DEMO_PLAYER, "months": sorted(months)}
    files = {"demo-start.json": start} | {f"demo-games-{m}.json": g for m, g in months.items()}
    for name, content in files.items():
        (out / name).write_text(json.dumps(content, separators=(",", ":")), encoding="utf-8")
    walkthroughs = {game.url: walkthrough_address(game) for game in games.all_games()}
    for page in out.glob("*.html"):
        text = link_games(page.read_text(encoding="utf-8"), walkthroughs)
        page.write_text(as_demo(text, repository), encoding="utf-8")
    return report


def as_chesscom(game: Game) -> dict[str, Any]:
    """A made-up Game as chess.com would list it, for the Walkthrough."""
    result = {"win": "win", "draw": "agreed", "loss": "resigned"}[game.outcome]
    player = {"username": DEMO_PLAYER, "result": result}
    opponent = {"username": game.opponent}
    white, black = (player, opponent) if game.colour == "white" else (opponent, player)
    return {
        "url": f"made-up/{game.url}",
        "end_time": game.end_time,
        "rules": "chess",
        "time_class": game.time_class,
        "time_control": game.time_control,
        "pgn": game.pgn,
        "white": white,
        "black": black,
    }


def walkthrough_address(game: Game) -> str:
    """Where walkthrough-page.mjs goes through a made-up Game."""
    return f"walkthrough.html#{game.url}/{game.end_time}"


def link_games(page: str, walkthroughs: dict[str, str]) -> str:
    """The page with its links to made-up Games, which chess.com doesn't have, going to their
    Walkthrough instead."""
    return re.sub(r'href="([^"]+)"', lambda m: f'href="{walkthroughs.get(m[1], m[1])}"', page)


def as_demo(page: str, repository: str) -> str:
    """A page of the website as one of the Demo: demo.js comes before every other script, and a
    line at the top says that the Games are made up."""
    now = int(DEMO_NOW.timestamp() * 1000)
    script = f'<head>\n<script src="demo.js" data-now="{now}"></script>\n{_ABOUT}{_STYLE}'
    # The project's own site is only for its owner, but the Demo is there to be found.
    page = _once(page, '<meta name="robots" content="noindex">\n', "")
    page = _once(page, "<head>", script)
    banner = _BANNER.format(repository=html.escape(repository))
    return _once(page, '<nav class="tabs"', banner + '\n<nav class="tabs"')


def _once(page: str, old: str, new: str) -> str:
    if page.count(old) != 1:
        raise ValueError(f"A page of the website should have {old!r} once.")
    return page.replace(old, new)


_ABOUT = """<meta name="description" content="A personal chess opening coach, shown with made-up
games: which openings cost points, what to play instead, and practice from memory.">
"""
# The Fetch button's box is left out, because no new Games can come.
_STYLE = """<style>
  .demo { background: #1f3a2a; color: #e8f5ec; font-size: .92rem; }
  .demo p { max-width: 1100px; margin: 0 auto; padding: .55rem var(--side); }
  .demo a { color: inherit; font-weight: 600; }
  .demo button { background: none; color: inherit; padding: 0; text-decoration: underline; }
  #fetch { display: none !important; }
</style>"""
_BANNER = """<aside class="demo" aria-label="About this demo"><p><b>Demo with made-up games.</b>
Try anything: what you save stays in your own browser.
<a href="{repository}">See the code</a> or
<button type="button" data-demo-reset>start over</button>.</p></aside>"""


def demo_start(report: Report) -> dict[str, Any]:
    """What a visitor finds on their first visit: the Saved Openings, and a Practice Log of
    someone who has practised for a few weeks."""
    now = int(DEMO_NOW.timestamp() * 1000)
    keys = [lesson["key"] for lesson in sorted(report.lessons, key=lambda x: -x["met"])]
    # (level, days ago, right, wrong): some known, some being learned, and some due today.
    history = ((4, 9, 5, 1), (3, 8, 4, 0), (2, 3, 2, 1), (1, 1, 1, 2), (4, 4, 6, 1), (2, 1, 1, 0))
    practice = {}
    for key, (level, days, right, wrong) in zip(dict.fromkeys(keys), history * 2, strict=False):
        practice[key] = _entry(now, level, days, right, wrong)
    for puzzle in report.puzzles[2:8]:
        practice[f"mistake:{puzzle['id']}"] = _entry(now, 2, 2, 1, 0)
    for game in report.model_games.get("top-games.json", {}).get("games", []):
        if game["seen"]:
            practice[f"model:{game['id']}"] = _entry(now, 2, 2, 1, 0)
            for guess in report.model_games[f"model-{game['id']}.json"]["guesses"][:1]:
                practice[f"guess:{game['id']}-{guess['ply']}"] = _entry(now, 0, 2, 0, 1)
    return {"openings": SAVED, "practice": practice, "mains": {}}


def _entry(now: int, level: int, days: int, right: int, wrong: int) -> dict[str, int]:
    first = now - (days + 30) * DAY_MS
    return {"level": level, "at": now - days * DAY_MS, "right": right, "wrong": wrong} | {
        "first": first
    }
