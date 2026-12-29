from __future__ import annotations

import json
import re
from importlib.resources import files
from pathlib import Path
from xml.etree import ElementTree

import chess

from chess_opening_lab.report import Report, StudyPage
from chess_opening_lab.site import (
    FAVOURITES_FILES,
    MAP_FILES,
    OPENINGS_FILES,
    PRACTISE_FILES,
    SHARED_FILES,
    TABS,
    TOP_GAMES_FILES,
    WALKTHROUGH_FILES,
    pieces_svg,
    render_favourites_page,
    render_map_page,
    render_markdown_page,
    render_openings_page,
    render_overview,
    render_practise_page,
    render_strengths_page,
    render_walkthrough_page,
    web_file,
    write_site,
)
from chess_opening_lab.strengths_page import StrengthsPage

MARKDOWN = """# Opening report for laselu

## Problem Lines

| # | Line |
|---|---|
| 1 | 1.d4 c5 |

![board](boards/problem-line-1.svg)

## Endgames

Text with a [drill](drills/endgame-1.pgn).
"""


def test_render_html_has_tables_navigation_and_relative_links() -> None:
    page = render_markdown_page(MARKDOWN)
    assert "<title>Opening report for laselu</title>" in page
    assert '<a href="#problem-lines">Problem Lines</a>' in page
    assert '<a href="#endgames">Endgames</a>' in page
    assert "<table>" in page
    assert 'src="boards/problem-line-1.svg"' in page
    assert 'href="drills/endgame-1.pgn"' in page
    assert '<meta name="robots" content="noindex">' in page


def test_write_site_writes_the_overview_its_data_and_a_page_per_line(tmp_path: Path) -> None:
    out = tmp_path / "site"
    (out / "boards").mkdir(parents=True)
    (out / "boards" / "stale.svg").write_text("old")
    report = Report(
        markdown=MARKDOWN,
        boards={"line-abc.svg": "<svg/>"},
        drills={"endgame-1.pgn": "*"},
        studies={
            "white:d4 c5": StudyPage(
                "abc", "1.d4 c5", "# 1.d4 c5\n\n## Part\n", practice={"id": "line-abc"}
            )
        },
        endgames="# Endgames for laselu\n\nFrom all 1 analysed Games.\n",
        data={"player": "laselu", "games": [{"a": True}, {"a": False}], "studies": {}},
        openings=[[1, "w", "win", "Opp", "", "d4"]],
        frequent=[{"id": "games-1"}],
        lessons=[{"key": "lesson-1"}],
        walkthroughs={"7": {"version": 1}},
        usual_moves={"position": "c5"},
        plans=[{"id": "games-1"}],
        lost_wins={"losses": 1, "onTime": 0, "games": []},
        strengths=StrengthsPage(body="<p>Keep playing it</p>", practice=[{"id": "strength-1"}]),
    )

    write_site(report, out)

    overview = (out / "index.html").read_text()
    assert "1 of 2 fetched Games analysed" in overview
    assert '<script src="app.js"></script>' in overview
    assert (out / "app.js").read_text().startswith("// The overview page")
    assert json.loads((out / "games.json").read_text())["player"] == "laselu"
    study = (out / "line-abc.html").read_text()
    assert '<a class="back" href="index.html">← Opening report</a>' in study
    assert json.loads((out / "line-abc.json").read_text()) == {"id": "line-abc"}
    assert (out / "nav.js").read_text().startswith("// The navigation")
    assert "<h1>1.d4 c5</h1>" in study
    endgames = (out / "endgames.html").read_text()
    assert "<h1>Endgames for laselu</h1>" in endgames
    assert '<a class="back" href="practise.html">← Practise</a>' in endgames
    assert json.loads((out / "plans.json").read_text()) == [{"id": "games-1"}]
    assert json.loads((out / "usual-moves.json").read_text()) == {"position": "c5"}
    assert json.loads((out / "lessons.json").read_text()) == [{"key": "lesson-1"}]
    assert json.loads((out / "puzzles.json").read_text()) == []
    assert json.loads((out / "walkthroughs.json").read_text()) == ["7"]
    assert json.loads((out / "walkthroughs" / "7.json").read_text()) == {"version": 1}
    assert json.loads((out / "quick-decisions.json").read_text()) == []
    assert 'href="index.html">← Report</a>' in (out / "week.html").read_text()
    assert (out / "week.css").exists()
    assert 'href="index.html">← Report</a>' in (out / "clock.html").read_text()
    assert (out / "clock.css").exists()
    assert json.loads((out / "lost-wins.json").read_text())["losses"] == 1
    assert (out / "boards" / "line-abc.svg").read_text() == "<svg/>"
    assert (out / "drills" / "endgame-1.pgn").read_text() == "*"
    assert not (out / "boards" / "stale.svg").exists()
    for name in (
        "openings.html",
        "openings.css",
        "openings.mjs",
        "practise.html",
        *PRACTISE_FILES,
        "walkthrough.html",
        *WALKTHROUGH_FILES,
        "favourites.html",
        *FAVOURITES_FILES,
        *SHARED_FILES,
    ):
        assert (out / name).read_text()
    assert json.loads((out / "game-moves.json").read_text()) == [[1, "w", "win", "Opp", "", "d4"]]
    assert json.loads((out / "frequent-openings.json").read_text()) == [{"id": "games-1"}]
    assert "<p>Keep playing it</p>" in (out / "strengths.html").read_text()
    assert (out / "strengths.css").read_text()
    assert json.loads((out / "practice.json").read_text()) == [{"id": "strength-1"}]
    assert (out / "known-lines.tsv").read_text().startswith("eco\tname\tpgn\n")
    # The engine's script loads the .wasm next to it, and its licence must go with it.
    engine = out / "stockfish"
    assert (engine / "stockfish-19-lite-single.wasm").read_bytes().startswith(b"\0asm")
    assert (engine / "stockfish-19-lite-single.js").exists()
    assert "GNU GENERAL PUBLIC LICENSE" in (engine / "Copying.txt").read_text()
    assert "Redistribution and use" in (out / "chess.mjs").read_text()
    # The Worker tells the browser to run nothing but the website's own files (see docs/adr/0020).
    for page in out.glob("*.html"):
        text = page.read_text()
        assert not re.search(r"<script(?![^>]*\ssrc=\"[\w.-]+\")", text), page.name
        assert not re.search(r"<[^>]+\son\w+=", text), page.name
        assert "javascript:" not in text, page.name


def test_the_pages_own_scripts_write_no_event_handlers_into_the_page() -> None:
    web = Path(__file__).parent.parent / "src" / "chess_opening_lab" / "web"
    for script in (*web.glob("*.mjs"), *web.glob("*.js")):
        assert not re.search(r"<[a-z][^>]*\son[a-z]+=", script.read_text()), script.name


def test_the_my_openings_page_is_linked_and_loads_its_script() -> None:
    assert '<a href="openings.html"><svg' in render_overview("laselu", 1, 1)
    page = render_openings_page("laselu")
    assert '<div id="openings-app" data-player="laselu">' in page
    assert '<script type="module" src="openings.mjs"></script>' in page


def test_every_module_the_page_imports_is_written() -> None:
    written = {
        *OPENINGS_FILES,
        *PRACTISE_FILES,
        *MAP_FILES,
        *WALKTHROUGH_FILES,
        *TOP_GAMES_FILES,
        *FAVOURITES_FILES,
        *SHARED_FILES,
    }
    for name in written:
        for imported in re.findall(r'(?:from |import\()"\./([\w.-]+)"', web_file(name)):
            assert imported in written


def test_every_page_can_show_previews() -> None:
    for page in (
        render_overview("laselu", 1, 1),
        render_openings_page("laselu"),
        render_strengths_page(""),
        render_practise_page("laselu"),
        render_walkthrough_page("laselu"),
        render_markdown_page(MARKDOWN),
    ):
        assert '<link rel="stylesheet" href="board.css">' in page
        assert '<script type="module" src="preview.mjs"></script>' in page


def test_no_page_asks_another_website_for_its_font() -> None:
    page = render_overview("laselu", 1, 1)
    assert "fonts.googleapis.com" not in page
    font = files("chess_opening_lab") / "web" / "fonts"
    for name in re.findall(r"(?:href=\"|url\()fonts/([\w-]+\.woff2)", page):
        assert (font / name).is_file()
    assert (font / "OFL.txt").is_file()


def test_a_page_names_all_its_modules_at_the_top() -> None:
    head = render_practise_page("laselu").split("</head>")[0]
    named = re.findall(r'<link rel="modulepreload" href="([^"]+)">', head)
    assert named[0] == "practise.mjs"
    assert {"focus.mjs", "chess.mjs", "lessons.mjs"} < set(named)
    assert len(named) == len(set(named))
    for name in named:
        for imported in re.findall(r'from "\./([\w.-]+)"', web_file(name)):
            assert imported in named
    # The report stays light: its one module imports nothing.
    overview = render_overview("laselu", 1, 1)
    assert re.findall(r'<link rel="modulepreload" href="([^"]+)">', overview) == ["favourites.mjs"]


def test_the_headings_of_a_page_go_down_one_level_at_a_time() -> None:
    page = render_markdown_page("# 1.d4 c5\n\nIntro\n\n### How to solve it\n\nText\n")
    assert '<h2 class="part" id="how-to-solve-it">How to solve it</h2>' in page
    assert "</h3>" not in page
    assert "<h3" in render_markdown_page("# Title\n\n## Part\n\n### Smaller\n")


def test_every_page_can_be_skipped_to_its_content() -> None:
    page = render_strengths_page("")
    assert page.index('href="#content"') < page.index('<nav class="tabs"')
    assert '<main id="content" tabindex="-1">' in page


def test_every_named_line_can_be_played() -> None:
    rows = web_file("known-lines.tsv").splitlines()[1:]
    assert len(rows) > 3000
    for row in rows:
        _, name, pgn = row.split("\t")
        board = chess.Board()
        for word in pgn.split():
            if not word.endswith("."):
                board.push_san(word)
        assert name and board.move_stack


def test_the_board_on_my_openings_has_every_piece() -> None:
    ids = {element.get("id") for element in ElementTree.fromstring(pieces_svg()).iter()}
    for colour in ("white", "black"):
        for piece in ("pawn", "knight", "bishop", "rook", "queen", "king"):
            assert f"{colour}-{piece}" in ids


def test_the_overview_has_the_period_menu_opening_search_and_fetch_button() -> None:
    page = render_overview("laselu", 10, 12)
    assert '<select id="period"' in page
    assert '<input type="date" id="day">' in page
    assert '<input type="search" id="opening" list="openings"' in page
    assert '<div id="fetch" class="fetch" hidden>' in page
    for section in ("lines-out", "strengths-out", "games-out", "gifts-out", "endgames-out"):
        assert f'id="{section}"' in page


def test_wrangler_config_serves_the_site_folder() -> None:
    from chess_opening_lab.site import wrangler_config

    config = json.loads(wrangler_config())
    assert config["name"] == "chess-analysis"
    assert config["assets"]["directory"] == "./site"
    # The Worker answers the Fetch button; every other path is a static file.
    assert config["main"] == "worker.mjs"
    assert config["assets"]["run_worker_first"] == ["/api/*"]
    assert config["keep_vars"] is True
    # The Saved Openings' storage must name the class the Worker exports, on the free backend.
    assert config["durable_objects"]["bindings"] == [
        {"name": "OPENINGS", "class_name": "OpeningsStore"}
    ]
    assert config["exports"] == {"OpeningsStore": {"type": "durable-object", "storage": "sqlite"}}
    assert "export class OpeningsStore" in web_file("worker.mjs")
    assert config["vars"] == {
        "REPOSITORY": "lukaslundblad/chess-analysis",
        "WORKFLOW": "nightly.yml",
        "PLAYER": "laselu",
        "PASSWORD_HASH": "",
    }


def test_with_a_site_password_the_worker_stands_in_front_of_every_file() -> None:
    from chess_opening_lab.site import wrangler_config

    config = json.loads(wrangler_config(password_hash="ab" * 32))
    assert config["assets"]["run_worker_first"] is True
    assert config["preview_urls"] is False
    assert config["vars"]["PASSWORD_HASH"] == "ab" * 32


def test_the_site_is_dark() -> None:
    page = render_markdown_page(MARKDOWN)
    assert "color-scheme: dark" in page
    assert "background: var(--bg)" in page


def test_the_title_moves_into_the_header_and_side_by_side_blocks_render() -> None:
    md = (
        "# Opening report for laselu\n\nUpdated today.\n\n## Part\n\n"
        '<div class="row" markdown="1">\n<div markdown="1">\n\n**bold**\n\n</div>\n</div>\n'
    )
    page = render_markdown_page(md)
    assert "<header><div><h1>Opening report for laselu</h1><p>Updated today.</p>" in page
    assert page.count("<h1>") == 1
    assert "<strong>bold</strong>" in page


def test_navigation_labels_are_short() -> None:
    md = "# Report\n\n## Study Problem Line 1: Old Benoni Defense (1.d4 c5)\n\n## Endgames\n"
    page = render_markdown_page(md)
    assert ">Line 1: Old Benoni Defense</a>" in page
    assert ">Endgames</a>" in page


def test_study_pages_link_back_and_shorten_the_part_headings() -> None:
    md = "# 1.d4 c5\n\n## 1 · Your choice where Theory ends\n\n## 4 · If you keep 2.c4: x\n"
    page = render_markdown_page(md, back=("index.html", "Opening report"))
    assert '<a class="back" href="index.html">← Opening report</a>' in page
    assert ">Your choice</a>" in page
    assert ">Stockfish</a>" in page
    # The Report tab is marked, but as a page above this one, so pressing it opens the report.
    assert '<a href="index.html" aria-current="true">' in page


def test_every_page_has_the_same_tabs_and_marks_its_own() -> None:
    pages = {
        "index.html": render_overview("laselu", 1, 1),
        "strengths.html": render_strengths_page(""),
        "openings.html": render_openings_page("laselu"),
        "practise.html": render_practise_page("laselu"),
        "recommendations.html": render_markdown_page("# Ideas\n", tab="recommendations.html"),
        "favourites.html": render_favourites_page(),
    }
    assert list(pages) == [href for href, _, _ in TABS]
    for own, page in pages.items():
        tabs = page.split('<nav class="tabs"')[1].split("</nav>")[0]
        assert re.findall(r'<a href="([^"]+)"', tabs) == list(pages)
        assert re.findall(r'<a href="([^"]+)" aria-current="page"', tabs) == [own]


def test_the_map_belongs_to_the_strengths_page() -> None:
    page = render_map_page()
    assert '<a class="back" href="strengths.html">← Strengths</a>' in page
    assert '<a href="strengths.html" aria-current="true">' in page


def test_the_walkthrough_belongs_to_the_report() -> None:
    page = render_walkthrough_page("laselu")
    assert '<a class="back" href="index.html">← Report</a>' in page
    assert '<div id="walk-app" data-player="laselu">' in page
    assert 'href="walkthrough.html#latest"' in render_overview("laselu", 1, 1)


def test_the_star_button_is_on_every_page_that_lists_the_players_games() -> None:
    assert '<script type="module" src="favourites.mjs"></script>' in render_overview("x", 1, 1)
    for page in (render_walkthrough_page("x"), render_favourites_page()):
        assert '<link rel="modulepreload" href="favourites.mjs">' in page


def test_the_section_bar_only_links_within_the_page() -> None:
    sections = render_overview("laselu", 1, 1).split('<nav class="sections"')[1].split("</nav>")[0]
    links = re.findall(r'href="([^"]+)"', sections)
    assert links == ["#problem-lines", "#strengths", "#games", "#gifts", "#endgames"]
    # A page without sections has no empty bar.
    assert '<nav class="sections"' not in render_openings_page("laselu")


def test_write_site_writes_the_recommendations_and_a_page_per_new_opening(
    tmp_path: Path,
) -> None:
    from chess_opening_lab.recommendations_page import Recommendations

    report = Report(
        markdown=MARKDOWN,
        data={"player": "laselu", "games": [], "studies": {}},
        recommendations=Recommendations(
            markdown="# Opening recommendations for laselu\n\n## New lines in your openings\n",
            pages={
                "abc": (
                    "Sicilian Defense (1.e4 c5)",
                    "# Sicilian Defense (1.e4 c5)\n\n### 1 · The masters' main line\n",
                )
            },
        ),
    )
    write_site(report, tmp_path / "site")
    page = (tmp_path / "site" / "recommendations.html").read_text()
    assert "<h1>Opening recommendations for laselu</h1>" in page
    assert '<a href="recommendations.html" aria-current="page">' in page
    opening = (tmp_path / "site" / "try-abc.html").read_text()
    assert '<a class="back" href="recommendations.html">← Recommendations</a>' in opening
    assert ">Main line</a>" in opening
