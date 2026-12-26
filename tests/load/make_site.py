"""Builds the website for the load test: the real one, with its Worker and a Site Password, but
from the Demo's made-up Games. Run it with an empty folder (see docs/load-test.md).
"""

from __future__ import annotations

import argparse
import shutil
import tempfile
from pathlib import Path

from chess_opening_lab.demo import build_demo
from chess_opening_lab.demo_games import DEMO_PLAYER
from chess_opening_lab.engine import Stockfish
from chess_opening_lab.locate import find_stockfish
from chess_opening_lab.site import web_file, wrangler_config, write_site
from chess_opening_lab.site_password import set_password, stored_hash


def make_site(games: Path, out: Path, stockfish: str) -> None:
    """Write to `out` what the nightly job writes to the `data` branch for Cloudflare, and the
    new password to `password.txt`."""
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        raise SystemExit(f"{out} isn't empty.")
    with tempfile.TemporaryDirectory() as temporary:
        # A copy, so that Stockfish's new answers don't end up in the Demo's data.
        data = Path(temporary) / "demo"
        shutil.copytree(games, data)
        engine = Stockfish(stockfish, data / "cache" / "evaluations.json")
        try:
            report = build_demo(data, Path(temporary) / "site", engine, "")
        finally:
            engine.close()
    write_site(report, out / "site")
    password = set_password(out)
    (out / "password.txt").write_text(password + "\n", encoding="utf-8")
    (out / "worker.mjs").write_text(web_file("worker.mjs"), encoding="utf-8")
    config = wrangler_config(player=DEMO_PLAYER, password_hash=stored_hash(out))
    (out / "wrangler.jsonc").write_text(config, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path, help="an empty folder for the website")
    parser.add_argument("--games", type=Path, default=Path("demo"), help="the Demo's data folder")
    args = parser.parse_args()
    stockfish = find_stockfish(None)
    if stockfish is None:
        raise SystemExit("Stockfish wasn't found.")
    make_site(args.games, args.out, str(stockfish))
    print(f"Wrote the website to {args.out}.")


if __name__ == "__main__":
    main()
