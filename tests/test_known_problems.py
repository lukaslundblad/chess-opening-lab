"""The weekly check for libraries with known security problems, without asking OSV."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import ModuleType

import httpx
import pytest

from chess_opening_lab.site import REPOSITORY

ROOT = Path(__file__).parent.parent


def load_script() -> ModuleType:
    path = ROOT / ".github" / "scripts" / "known_problems.py"
    spec = importlib.util.spec_from_file_location("known_problems", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


script = load_script()


def osv(known: dict[str, str]) -> httpx.Client:
    """Stands in for OSV: `known` has the id of a problem by the library's name."""

    def answer(request: httpx.Request) -> httpx.Response:
        names = [query["package"]["name"] for query in json.loads(request.content)["queries"]]
        results = [{"vulns": [{"id": known[n]}]} if n in known else {} for n in names]
        return httpx.Response(200, json={"results": results})

    return httpx.Client(transport=httpx.MockTransport(answer))


def test_it_asks_about_every_library_and_the_copies_on_the_website() -> None:
    browser_lock = ROOT / "tests" / "browser" / "package-lock.json"
    found = script.libraries((ROOT / "uv.lock").read_text(), browser_lock.read_text())
    names = {name for _, name, _ in found}
    assert {"httpx", "chess", "markdown", "chess.js", "stockfish"} <= names
    assert "@playwright/test" in names
    assert "" not in names
    assert "chess-opening-lab" not in names


def test_a_known_problem_is_reported_for_the_right_library() -> None:
    found = [("PyPI", "one", "1.0"), ("PyPI", "two", "2.0")]
    problems = script.known_problems(found, osv({"jinja2": "PYSEC-1", "two": "PYSEC-2"}))
    assert problems == {("PyPI", "two", "2.0"): ["PYSEC-2"]}
    assert script.known_problems(found, osv({"jinja2": "PYSEC-1"})) == {}


def test_an_answer_without_the_problem_that_is_always_there_is_not_trusted() -> None:
    with pytest.raises(SystemExit, match="can't be trusted"):
        script.known_problems([("PyPI", "one", "1.0")], osv({}))


def test_the_versions_of_the_copies_are_those_of_the_files() -> None:
    web = ROOT / "src" / "chess_opening_lab" / "web"
    chess = (web / "chess.mjs").read_text().splitlines()[0]
    assert f"chess.js {script.COPIED['chess.js']} " in chess
    major = script.COPIED["stockfish"].split(".")[0]
    assert (web / "stockfish" / f"stockfish-{major}-lite-single.js").exists()


def test_the_check_runs_every_week_and_only_in_the_players_own_repository() -> None:
    text = (ROOT / ".github" / "workflows" / "known-problems.yml").read_text()
    assert '- cron: "23 6 * * 1"' in text
    assert f"    if: github.repository == '{REPOSITORY}'\n" in text
    assert "contents: write" not in text
    assert "secrets" not in text
