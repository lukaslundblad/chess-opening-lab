"""Checks that the map of the code in docs/how-it-works.md matches the files."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).parent.parent
PACKAGE = ROOT / "src" / "chess_opening_lab"


def code_map() -> str:
    text = (ROOT / "docs" / "how-it-works.md").read_text(encoding="utf-8")
    return text.split("## How the code fits together\n", 1)[1].split("\n## ", 1)[0]


def test_the_code_map_names_every_module_and_no_others() -> None:
    modules = {p.name for p in PACKAGE.iterdir() if p.suffix in (".py", ".mjs")} - {"__init__.py"}
    scripts = {p.name for p in (PACKAGE / "web").iterdir() if p.suffix in (".js", ".mjs")}
    rows = "\n".join(line for line in code_map().splitlines() if line.startswith("|"))
    assert set(re.findall(r"`([\w-]+\.(?:py|js|mjs))`", rows)) == modules | scripts


def anchors(page: Path) -> set[str]:
    """The addresses GitHub gives a page's headings."""
    headings = re.findall(r"^#+ (.+)$", page.read_text(encoding="utf-8"), re.MULTILINE)
    return {re.sub(r"[^\w\- ]", "", heading.lower()).replace(" ", "-") for heading in headings}


def test_every_link_between_the_docs_leads_somewhere() -> None:
    pages = [*ROOT.glob("*.md"), *(ROOT / "docs").rglob("*.md")]
    assert len(pages) > 10
    for page in pages:
        for link in re.findall(r"\]\(([^)\s]+)\)", page.read_text(encoding="utf-8")):
            if link.startswith(("http://", "https://")):
                continue
            path, _, anchor = link.partition("#")
            target = page.parent / path if path else page
            assert target.exists(), f"{page.name} links to {link}"
            assert not anchor or anchor in anchors(target), f"{page.name} links to {link}"
