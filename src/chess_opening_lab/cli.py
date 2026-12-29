"""Command-line entry point: `chess-opening-lab <command>`."""

from __future__ import annotations

import argparse
import os
import shutil
import sys
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path

from chess_opening_lab.analysis_store import AnalysisStore
from chess_opening_lab.broadcasts import Broadcasts
from chess_opening_lab.chesscom import ChessComClient
from chess_opening_lab.demo import PUBLIC_CODE, build_demo, make_demo_data
from chess_opening_lab.engine import Stockfish
from chess_opening_lab.explorer import LichessMasters
from chess_opening_lab.games import Colour
from chess_opening_lab.line_reasons import main_moves, saved_openings
from chess_opening_lab.locate import find_stockfish
from chess_opening_lab.model_games import TopGameStore
from chess_opening_lab.report import build_report
from chess_opening_lab.runner import analyse_pending
from chess_opening_lab.site import SITE_URL, web_file, wrangler_config, write_site
from chess_opening_lab.site_password import set_password, stored_hash
from chess_opening_lab.store import GameStore
from chess_opening_lab.sync import sync_games
from chess_opening_lab.top_games import read_choice, site_files, update_top_games, watches_of
from chess_opening_lab.walkthroughs import WalkthroughStore, judge_newest

DEFAULT_PLAYER = "laselu"
# The named openings that are watched, next to the Saved Openings, until the Player changes the
# Watches on the website.
STARTING_WATCHES: dict[str, Colour] = {"Catalan Opening": "white"}
# New made-up Games need new study pages. Later builds take them from the stored answers.
NEW_DEMO_STUDY_MINUTES = 45

MISSING_TOKEN = """LICHESS_TOKEN is not set.

The master database needs a free Lichess API token (no permissions needed):
  1. Create one at https://lichess.org/account/oauth/token/create
  2. Set it for this terminal:
       PowerShell:  $env:LICHESS_TOKEN = "lip_..."
       bash/zsh:    export LICHESS_TOKEN=lip_..."""

MISSING_STOCKFISH = """Stockfish was not found.

Looked at --stockfish, the STOCKFISH_PATH variable, the PATH, the usual install
folders, and below your Desktop, Downloads and Documents folders.

Install it from https://stockfishchess.org/download/ and unzip it into one of those
folders, or pass its location, for example:
  chess-opening-lab analyse --stockfish "C:\\path\\to\\stockfish-windows-x86-64-avx2.exe"
"""


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="chess-opening-lab", description=__doc__)
    parser.add_argument("--player", default=DEFAULT_PLAYER, help="chess.com username")
    parser.add_argument("--data", type=Path, default=Path("data"), help="data directory")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("sync", help="download the Player's new Games from chess.com")
    analyse = commands.add_parser("analyse", help="find Book Exits and judge Transitions")
    analyse.add_argument("--limit", type=int, help="analyse at most this many new Games")
    analyse.add_argument(
        "--max-minutes", type=float, help="stop starting new Games after this many minutes"
    )
    analyse.add_argument("--stockfish", help="path to Stockfish (found automatically if left out)")
    walkthroughs = commands.add_parser(
        "walkthroughs", help="judge every move of the newest Games, for the Walkthrough"
    )
    walkthroughs.add_argument(
        "--stockfish", help="path to Stockfish (found automatically if left out)"
    )
    walkthroughs.add_argument(
        "--max-minutes", type=float, help="stop starting new Games after this many minutes"
    )
    top = commands.add_parser(
        "top-games", help="find top players' games in the Player's openings, and pick a few"
    )
    top.add_argument("--stockfish", help="path to Stockfish (found automatically if left out)")
    top.add_argument(
        "--max-minutes", type=float, help="stop looking for games after this many minutes"
    )
    top.add_argument(
        "--site-url",
        nargs="?",
        const=SITE_URL,
        help="read the Watches and the Saved Openings from the website",
    )
    report_command = commands.add_parser(
        "report", help="write REPORT.md and the website in the data directory"
    )
    report_command.add_argument(
        "--stockfish", help="path to Stockfish (found automatically if left out)"
    )
    report_command.add_argument(
        "--study-minutes",
        type=float,
        help="stop starting new study pages after this many minutes (the top ones are kept)",
    )
    report_command.add_argument(
        "--site-url",
        nargs="?",
        const=SITE_URL,
        help="also read the Saved Openings from the website, for the Reasons in Practice",
    )
    demo = commands.add_parser("demo", help="write the Demo's website, from the made-up Games")
    demo.add_argument("--games", type=Path, default=Path("demo"), help="the Demo's own data folder")
    demo.add_argument("--out", type=Path, default=Path("demo-site"), help="where the website goes")
    demo.add_argument("--repository", default=PUBLIC_CODE, help="address of the public code")
    demo.add_argument("--stockfish", help="path to Stockfish (found automatically if left out)")
    demo.add_argument(
        "--make-games",
        type=int,
        metavar="COUNT",
        help="first replace the made-up Games with COUNT new ones and analyse them",
    )
    commands.add_parser(
        "password", help="lock the website with a new Site Password, which is printed once"
    )
    args = parser.parse_args(argv)

    if args.command == "demo":
        return _demo(args.games, args.out, args.repository, args.stockfish, args.make_games)

    games = GameStore(args.data, args.player)
    analyses = AnalysisStore(args.data, args.player)

    if args.command == "sync":
        result = sync_games(args.player, ChessComClient(), games)
        print(
            f"Fetched {len(result.months_fetched)} month(s), "
            f"{result.new_games} new game(s) for {args.player}."
        )
    elif args.command == "analyse":
        token = os.environ.get("LICHESS_TOKEN")
        if not token:
            print(MISSING_TOKEN, file=sys.stderr)
            return 2
        stockfish = find_stockfish(args.stockfish)
        if stockfish is None:
            print(MISSING_STOCKFISH, file=sys.stderr)
            return 2
        print(f"Using Stockfish at {stockfish}.", flush=True)
        return _analyse(
            args.data, games, analyses, token, str(stockfish), args.limit, args.max_minutes
        )
    elif args.command == "walkthroughs":
        stockfish = find_stockfish(args.stockfish)
        if stockfish is None:
            print(MISSING_STOCKFISH, file=sys.stderr)
            return 2
        judge_newest(
            WalkthroughStore(args.data),
            games.all_games(),
            str(stockfish),
            max_seconds=None if args.max_minutes is None else args.max_minutes * 60,
            log=lambda message: print(message, flush=True),
        )
    elif args.command == "top-games":
        stockfish = find_stockfish(args.stockfish)
        if stockfish is None:
            print(MISSING_STOCKFISH, file=sys.stderr)
            return 2
        _top_games(args.data, games, str(stockfish), args.max_minutes, args.site_url)
    elif args.command == "report":
        stockfish = find_stockfish(args.stockfish)
        if stockfish is None:
            print(
                "Stockfish was not found, so the report leaves out its verdicts.",
                file=sys.stderr,
            )
        _report(
            args.data,
            args.player,
            games,
            analyses,
            os.environ.get("LICHESS_TOKEN"),
            None if stockfish is None else str(stockfish),
            args.study_minutes,
            args.site_url,
        )
    elif args.command == "password":
        print(f"The new Site Password, from the next report on: {set_password(args.data)}")
    return 0


def _demo(
    data: Path, out: Path, repository: str, stockfish_option: str | None, make: int | None
) -> int:
    stockfish = find_stockfish(stockfish_option)
    if stockfish is None:
        print(MISSING_STOCKFISH, file=sys.stderr)
        return 2
    if make is not None:
        token = os.environ.get("LICHESS_TOKEN")
        if not token:
            print(MISSING_TOKEN, file=sys.stderr)
            return 2
        make_demo_data(data, make, token, str(stockfish))
    engine = Stockfish(str(stockfish), data / "cache" / "evaluations.json")
    try:
        minutes = 0 if make is None else NEW_DEMO_STUDY_MINUTES
        report = build_demo(data, out, engine, repository, study_minutes=minutes)
    finally:
        engine.save()
        engine.close()
    print(f"Wrote the Demo with {len(report.studies)} study page(s) in {out}.")
    return 0


def _analyse(
    data: Path,
    games: GameStore,
    analyses: AnalysisStore,
    token: str,
    stockfish_path: str,
    limit: int | None,
    max_minutes: float | None,
) -> int:
    theory = LichessMasters(token, data / "cache")
    engine = Stockfish(stockfish_path, data / "cache" / "evaluations.json")

    def checkpoint() -> None:
        theory.save()
        engine.save()

    try:
        analyse_pending(
            games,
            analyses,
            theory,
            engine,
            limit=limit,
            max_seconds=None if max_minutes is None else max_minutes * 60,
            checkpoint=checkpoint,
            log=lambda message: print(message, flush=True),
        )
    finally:
        engine.close()
    return 0


def _top_games(
    data: Path,
    games: GameStore,
    stockfish_path: str,
    max_minutes: float | None,
    site_url: str | None,
) -> None:
    store = TopGameStore(data)
    if site_url:
        choice = read_choice(site_url, stored_hash(data))
        if choice is None:
            print("The Watches stay as they were.", file=sys.stderr)
        else:
            store.choice = choice
    token = os.environ.get("LICHESS_TOKEN")
    masters = LichessMasters(token, data / "cache") if token else None
    engine = Stockfish(stockfish_path, data / "cache" / "evaluations.json")
    try:
        update_top_games(
            store,
            watches_of(store.choice, STARTING_WATCHES),
            games.all_games(),
            store.choice.get("seen", []),
            engine,
            masters,
            datetime.now(UTC),
            wishes=store.choice.get("wishes", []),
            source=Broadcasts(),
            max_seconds=None if max_minutes is None else max_minutes * 60,
            log=lambda message: print(message, flush=True),
        )
    finally:
        engine.save()
        engine.close()
        if masters is not None:
            masters.save()


def _report(
    data: Path,
    player: str,
    games: GameStore,
    analyses: AnalysisStore,
    token: str | None,
    stockfish_path: str | None,
    study_minutes: float | None = None,
    site_url: str | None = None,
) -> None:
    login = stored_hash(data)
    masters = LichessMasters(token, data / "cache") if token else None
    if masters is None:
        print("LICHESS_TOKEN is not set, so the report has no Main Ideas.", file=sys.stderr)
    engine = (
        Stockfish(stockfish_path, data / "cache" / "evaluations.json") if stockfish_path else None
    )
    try:
        report = build_report(
            player,
            list(games.all_games()),
            analyses.load(),
            masters,
            evaluator=engine,
            synced_at=games.synced_at(),
            study_seconds=None if study_minutes is None else study_minutes * 60,
            saved=saved_openings(site_url, login) if site_url else [],
            mains=main_moves(site_url, login) if site_url else {},
        )
    finally:
        if engine is not None:
            engine.save()
            engine.close()
    store = TopGameStore(data)
    report.model_games = site_files(
        store,
        watches_of(store.choice, STARTING_WATCHES),
        list(games.all_games()),
        masters,
        datetime.now(UTC),
        STARTING_WATCHES,
    )
    report.walkthroughs = WalkthroughStore(data).load()
    if masters is not None:
        masters.save()
    (data / "REPORT.md").write_text(report.markdown, encoding="utf-8")
    for folder, files in (("drills", report.drills), ("boards", report.boards)):
        target = data / folder
        if target.exists():
            shutil.rmtree(target)
        target.mkdir(parents=True)
        for name, content in files.items():
            (target / name).write_text(content, encoding="utf-8")
    write_site(report, data / "site")
    config = wrangler_config(player=player, password_hash=login)
    (data / "wrangler.jsonc").write_text(config, encoding="utf-8")
    (data / "worker.mjs").write_text(web_file("worker.mjs"), encoding="utf-8")
    print(
        f"Wrote {data / 'REPORT.md'}, {len(report.drills)} drill file(s), "
        f"{len(report.boards)} board(s), {len(report.studies)} study page(s) and the website "
        f"in {data / 'site'}."
    )
