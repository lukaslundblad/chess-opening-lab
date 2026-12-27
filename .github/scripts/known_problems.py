#!/usr/bin/env python3
"""Asks OSV, the free public database of security problems, about every library the project uses,
and fails when one has a known problem (see docs/security-review.md).

    uv run python .github/scripts/known_problems.py

Dependabot's alerts read uv.lock too, but not the libraries that are copied into web/.
"""

from __future__ import annotations

import json
import sys
import tomllib
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).parent.parent.parent
OSV = "https://api.osv.dev/v1/querybatch"
# The website's own copies, by their names on npm. Change the version together with the file.
COPIED = {"chess.js": "1.4.0", "stockfish": "19.0.2"}
# An old version with a well-known problem. If OSV doesn't report it, the check itself is broken.
CANARY = ("PyPI", "jinja2", "2.4.1")

Library = tuple[str, str, str]  # ecosystem, name and version


def libraries(lock: str, browser_lock: str) -> list[Library]:
    """Everything in uv.lock that comes from PyPI, what the Browser Tests install from npm, and
    the website's copies."""
    packages = tomllib.loads(lock)["package"]
    python = [("PyPI", p["name"], p["version"]) for p in packages if "registry" in p["source"]]
    installed = json.loads(browser_lock)["packages"]
    browser = [
        ("npm", path.rpartition("node_modules/")[2], package["version"])
        for path, package in installed.items()
        if path
    ]
    return python + browser + [("npm", name, version) for name, version in COPIED.items()]


def known_problems(found: list[Library], http: httpx.Client) -> dict[Library, list[str]]:
    """The ids of the known problems, for each library that has any."""
    asked = [CANARY, *found]
    queries = [
        {"package": {"ecosystem": ecosystem, "name": name}, "version": version}
        for ecosystem, name, version in asked
    ]
    response = http.post(OSV, json={"queries": queries})
    response.raise_for_status()
    results: list[dict[str, Any]] = response.json()["results"]
    problems = {
        library: [problem["id"] for problem in result["vulns"]]
        for library, result in zip(asked, results, strict=True)
        if result.get("vulns")
    }
    if not problems.pop(CANARY, None):
        raise SystemExit(
            "OSV didn't report a problem that is known, so this check can't be trusted."
        )
    return problems


def main() -> None:
    found = libraries(
        (ROOT / "uv.lock").read_text(encoding="utf-8"),
        (ROOT / "tests" / "browser" / "package-lock.json").read_text(encoding="utf-8"),
    )
    with httpx.Client(timeout=30) as http:
        problems = known_problems(found, http)
    for (_, name, version), ids in problems.items():
        links = ", ".join(f"https://osv.dev/vulnerability/{i}" for i in ids)
        print(f"::error::{name} {version} has a known security problem: {links}")
    if problems:
        sys.exit(1)
    print(f"No known security problems in {len(found)} libraries.")


if __name__ == "__main__":
    main()
