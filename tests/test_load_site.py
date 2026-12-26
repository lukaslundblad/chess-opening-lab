"""The website that the load test runs against (see docs/load-test.md)."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from chess_opening_lab.analysis_store import AnalysisStore
from chess_opening_lab.demo_games import DEMO_PLAYER, make_games
from chess_opening_lab.site_password import password_hash
from chess_opening_lab.store import GameStore
from chess_opening_lab.transition import analyse_game
from tests.conftest import FakeEvaluator, FakeTheory
from tests.load import make_site as module
from tests.test_demo_games import THEORY, FirstMoves


class FakeStockfish(FakeEvaluator):
    def __init__(self, path: str, cache: Path) -> None:
        super().__init__()

    def close(self) -> None:
        pass


def test_it_is_the_locked_website_with_made_up_games(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(module, "Stockfish", FakeStockfish)
    theory, evaluator = FakeTheory(*THEORY), FakeEvaluator()
    data, out = tmp_path / "demo", tmp_path / "out"
    games = make_games(12, theory, FirstMoves(), log=lambda _: None)
    GameStore(data, DEMO_PLAYER).save_month("2026-12", games)
    AnalysisStore(data, DEMO_PLAYER).append(analyse_game(g, theory, evaluator) for g in games)
    before = sorted(data.rglob("*"))

    module.make_site(data, out, "stockfish")

    config = json.loads((out / "wrangler.jsonc").read_text())
    password = (out / "password.txt").read_text().strip()
    assert config["vars"]["PASSWORD_HASH"] == password_hash(password)
    assert config["vars"]["PLAYER"] == DEMO_PLAYER
    assert config["assets"]["run_worker_first"] is True
    assert (out / "worker.mjs").exists()
    assert "demo.js" not in (out / "site" / "index.html").read_text()
    # The password must not be where the Worker would serve it.
    assert not list((out / "site").rglob("password*"))
    assert sorted(data.rglob("*")) == before

    # Every file that the load test asks for is on the website.
    script = "import('./tests/load/load-test.mjs').then(m => console.log(JSON.stringify(m.PAGES)))"
    root = Path(__file__).parent.parent
    pages = json.loads(subprocess.check_output(["node", "-e", script], cwd=root, text=True))
    files = {address for page in pages.values() for address in page if "/api/" not in address}
    for address in files:
        name = {"/": "/index.html"}.get(address, address)
        name = name if "." in name else f"{name}.html"
        assert (out / "site" / name[1:]).exists(), address


def test_it_never_writes_over_something_else(tmp_path: Path) -> None:
    (tmp_path / "login.json").write_text("{}")
    with pytest.raises(SystemExit, match="isn't empty"):
        module.make_site(tmp_path / "demo", tmp_path, "stockfish")
