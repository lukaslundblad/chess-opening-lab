"""The website: an overview that filters the Games by Period and Opening, a study page per
Problem Line, a Strengths page, a Practise page, an Endgames page, the top players' games, the
My openings page for the Player's Saved Openings, the Favourites, and their boards and drill files.

Cloudflare publishes the `site/` folder of the `data` branch through a small Worker
(see docs/adr/0003, 0005 and 0006).
"""

from __future__ import annotations

import html
import json
import re
import shutil
from datetime import UTC, datetime
from importlib import resources
from pathlib import Path

import chess.svg
import markdown

from chess_opening_lab.report import Report

TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>{title}</title>
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="preload" href="fonts/figtree.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="board.css">
<style>
  /* Figtree as Google Fonts splits it: the second file is only loaded for letters outside
     Western Europe. Until it arrives, Arial takes the same room, so that nothing moves. */
  @font-face {{ font-family: Figtree; font-weight: 300 900; font-display: swap;
    src: url(fonts/figtree.woff2) format("woff2");
    unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304,
      U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF,
      U+FFFD; }}
  @font-face {{ font-family: Figtree; font-weight: 300 900; font-display: swap;
    src: url(fonts/figtree-ext.woff2) format("woff2");
    unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF,
      U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F,
      U+A720-A7FF; }}
  @font-face {{ font-family: "Figtree room"; font-weight: 300 500;
    src: local("Arial"), local("Liberation Sans");
    size-adjust: 99.8%; ascent-override: 95%; descent-override: 25%; line-gap-override: 0%; }}
  @font-face {{ font-family: "Figtree room"; font-weight: 501 900;
    src: local("Arial Bold"), local("Arial-BoldMT"), local("Liberation Sans Bold");
    size-adjust: 95.5%; ascent-override: 99%; descent-override: 26%; line-gap-override: 0%; }}
  :root {{ color-scheme: dark; --bg: #15171a; --ink: #eceae6; --accent: #5cc77f;
          --bad: #ef6b5f; --muted: #a4a7ad; --line: #2c2f34; --card: #1e2125;
          --wood: #b58863; --band: #3a2b1f; --field: #737983;
          --side: max(1rem, env(safe-area-inset-left), env(safe-area-inset-right)); }}
  * {{ box-sizing: border-box; min-width: 0; }}
  body {{ background: var(--bg); color: var(--ink); margin: 0;
         font: 16px/1.55 Figtree, "Figtree room", system-ui, -apple-system, "Segoe UI",
           sans-serif; }}
  /* What the keyboard goes to never ends up under the bars that stay in place. */
  html {{ scroll-padding-top: 4rem; }}
  :focus-visible {{ outline: 2px solid #fff; outline-offset: 2px; }}
  [tabindex="-1"]:not(button):focus {{ outline: none; }}
  .tabs a:focus-visible, .sections a:focus-visible, table:focus-visible {{ outline-offset: -2px; }}
  .unseen, .skip:not(:focus) {{ position: absolute; width: 1px; height: 1px; overflow: hidden;
                               clip-path: inset(50%); white-space: nowrap; }}
  .skip:focus {{ position: absolute; top: .5rem; left: .5rem; z-index: 20; padding: .6rem 1rem;
                border-radius: 6px; background: var(--accent); color: #10261a; font-weight: 600; }}
  main {{ max-width: 1100px; margin: 0 auto; padding: 0 var(--side) 4rem; }}
  header {{ background: var(--band); color: #f6efe6; padding: 1.5rem var(--side); }}
  header > div {{ max-width: 1100px; margin: 0 auto; }}
  h1 {{ font-size: clamp(2rem, 5vw, 3rem); line-height: 1.05; margin: 0 0 .5rem;
       font-weight: 800; }}
  header p {{ margin: 0; color: #e2d5c6; }}
  .back {{ display: inline-block; margin-bottom: .6rem; color: #e2d5c6; font-weight: 600;
          text-decoration: none; }}
  nav a {{ text-decoration: none; font-weight: 600; white-space: nowrap; }}
  .tabs {{ background: var(--band); border-bottom: 1px solid #ffffff1f; }}
  .tabs > div {{ max-width: 1100px; margin: 0 auto; padding: 0 var(--side); display: flex;
                gap: 1.6rem; }}
  .tabs a {{ display: flex; align-items: center; gap: .45rem; padding: .7rem 0; color: #cdbfb0;
            border-bottom: 3px solid transparent; }}
  .tabs a[aria-current] {{ color: #fff; border-color: var(--accent); }}
  .tabs svg {{ width: 1.25rem; height: 1.25rem; fill: none; stroke: currentColor;
              stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }}
  .sections {{ position: sticky; top: 0; z-index: 2; background: var(--bg);
              border-bottom: 1px solid var(--line); }}
  .sections > div {{ max-width: 1100px; margin: 0 auto; padding: 0 var(--side); display: flex;
                    gap: 1.4rem; overflow-x: auto; scrollbar-width: none; }}
  .sections a {{ flex: none; padding: .7rem 0 .55rem; color: var(--muted);
                border-bottom: 3px solid transparent; }}
  .sections a[aria-current] {{ color: var(--ink); border-color: var(--accent); }}
  h2 {{ font-size: 1.8rem; line-height: 1.15; margin: 2.5rem 0 .5rem; padding-top: 1.5rem;
       border-top: 1px solid var(--line); }}
  main > h2:first-child {{ border-top: 0; margin-top: 1.5rem; }}
  h3, h2.part {{ font-size: 1.2rem; line-height: inherit; margin: 2rem 0 .8rem; padding-top: .6rem;
       border-top: 2px solid var(--wood); }}
  table {{ border-collapse: collapse; width: 100%; display: block; overflow-x: auto; }}
  th, td {{ padding: .4rem .6rem; border-bottom: 1px solid var(--line); text-align: left;
           white-space: nowrap; vertical-align: top; }}
  th {{ font-weight: 600; color: var(--muted); font-size: .85rem; }}
  tr:has(.you) td {{ background: color-mix(in srgb, var(--bad) 14%, transparent); }}
  .you {{ font-weight: 700; }}
  .bad {{ color: var(--bad); font-weight: 600; }}
  .ok {{ color: var(--accent); font-weight: 600; }}
  img {{ max-width: 100%; height: auto; border-radius: 6px; margin: .5rem 0; }}
  em {{ color: var(--muted); }}
  a {{ color: var(--accent); }}
  .row {{ display: flex; flex-wrap: wrap; gap: 1.5rem; align-items: flex-start; }}
  .row > div:first-child {{ flex: 0 1 360px; }}
  .row > div:last-child {{ flex: 1 1 320px; }}
  .ideas {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
           gap: 1rem; }}
  .ideas figure {{ margin: 0; background: var(--card); border-radius: 8px; padding: .6rem; }}
  .ideas img {{ margin: 0 0 .3rem; }}
  .ideas figcaption {{ font-size: .95rem; }}
  .ideas small {{ color: var(--muted); }}
  .solution > div {{ display: grid; grid-template-columns: minmax(8rem, 240px) 1fr; gap: 1.2rem;
                    align-items: start; background: var(--card); border-radius: 12px;
                    padding: 1rem; margin-bottom: 1rem; }}
  .solution img {{ display: block; width: 100%; margin: 0; }}
  .solution p {{ margin: 0 0 .5rem; }}
  .actions {{ display: flex; flex-wrap: wrap; gap: .5rem; }}
  .button {{ display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem;
            border-radius: 6px; background: var(--accent); color: #10261a; font-weight: 600;
            text-decoration: none; }}
  .button.quiet {{ background: var(--bg); color: var(--ink); border: 1px solid #ffffff2b; }}
  .line {{ width: min(58vw, 24rem); white-space: normal; }}
  code {{ background: var(--card); padding: 0 .25rem; border-radius: 4px; }}
  .filters {{ display: flex; flex-wrap: wrap; gap: .8rem 1.2rem; align-items: end;
             background: var(--card); border-radius: 8px; padding: .9rem 1rem;
             margin-top: 1.5rem; }}
  .filters label {{ display: flex; flex-direction: column; gap: .25rem; color: var(--muted);
                   font-size: .85rem; font-weight: 600; }}
  .filters label:has(#opening) {{ flex: 1 1 260px; }}
  select, input {{ font: inherit; color: var(--ink); background: var(--bg);
                  border: 1px solid var(--field); border-radius: 6px; padding: .45rem .6rem; }}
  input[type=search] {{ width: 100%; }}
  .opening {{ display: block; min-width: 11rem; white-space: normal; font-weight: 600; }}
  #games-out td:nth-child(4) {{ white-space: normal; min-width: 11rem; }}
  [hidden] {{ display: none !important; }}
  .fetch {{ display: flex; flex-wrap: wrap; gap: .6rem 1rem; align-items: center;
           margin-top: .8rem; padding: .7rem 1rem; border-radius: 8px;
           border: 1px solid var(--wood); }}
  button {{ font: inherit; font-weight: 600; background: var(--accent); color: #10261a;
           border: 0; border-radius: 6px; padding: .45rem .9rem; cursor: pointer; }}
  button:disabled {{ opacity: .5; cursor: default; }}
  [data-favourite] button {{ background: var(--card); color: var(--ink); white-space: nowrap;
                            border: 1px solid var(--line); }}
  [data-favourite] button[aria-pressed="true"] {{ color: var(--accent);
                                                border-color: var(--accent); }}
  [data-favourite] .bad {{ display: block; white-space: normal; }}
  progress {{ flex: 1 1 100%; height: .6rem; accent-color: var(--accent); }}
  @media (max-width: 760px) {{
    header {{ padding: 1.1rem var(--side); }}
    h1 {{ font-size: 1.6rem; line-height: 1.15; margin-bottom: .3rem; overflow-wrap: anywhere; }}
    main {{ padding-bottom: calc(6rem + env(safe-area-inset-bottom)); }}
    /* The pages move to a bar at the bottom, within reach of the thumb. */
    html {{ scroll-padding-bottom: 5rem; }}
    .tabs {{ position: fixed; inset: auto 0 0; z-index: 5; background: var(--card);
            border: 0; border-top: 1px solid var(--line);
            padding-bottom: env(safe-area-inset-bottom); }}
    .tabs > div {{ gap: 0; padding: 0; }}
    .tabs a {{ flex: 1 1 0; flex-direction: column; justify-content: center; gap: .15rem;
              min-height: 3.5rem; padding: .3rem .1rem; border: 0; color: var(--muted);
              font-size: .72rem; }}
    .tabs a[aria-current] {{ color: var(--accent); }}
    .tabs svg {{ width: 1.5rem; height: 1.5rem; }}
    .solution > div {{ grid-template-columns: 1fr; }}
    .solution img {{ max-width: 300px; }}
    .sections > div {{ justify-content: space-between; gap: .8rem; }}
    .sections a {{ font-size: .9rem; padding: .8rem 0 .65rem; }}
  }}
  /* Six labels next to each other on small phones. */
  @media (max-width: 399px) {{ .tabs a {{ font-size: .66rem; padding-inline: 0; }} }}
  @media (max-width: 359px) {{ .tabs a {{ font-size: .58rem; }} }}
</style>
{preloads}</head>
<body>
<a class="skip" href="#content">Skip to the content</a>
<nav class="tabs" aria-label="Pages"><div>{tabs}</div></nav>
<header><div>{back}<h1>{title}</h1><p>{subtitle}</p></div></header>
{sections}<main id="content" tabindex="-1">
{body}
</main>
<script src="nav.js"></script>
<script type="module" src="preview.mjs"></script>
</body>
</html>
"""


# The site's pages, in the order of the tab bar: address, label and icon (24x24 SVG content).
# On a phone the bar sits at the bottom of the screen, and six is as many as it has room for.
TABS = (
    ("index.html", "Report", '<path d="M4 20h16M7 16v-5M12 16V5M17 16V9"/>'),
    ("strengths.html", "Strengths", '<path d="M4 17l5-5 4 3 7-8M15 7h5v5"/>'),
    (
        "openings.html",
        "My openings",
        '<path d="M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14"/>',
    ),
    (
        "practise.html",
        "Practise",
        '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12h.01"/>',
    ),
    (
        "recommendations.html",
        "Explore",
        '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    ),
    (
        "favourites.html",
        "Favourites",
        '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>',
    ),
)


def render_markdown_page(
    text: str, *, tab: str = "index.html", back: tuple[str, str] | None = None
) -> str:
    """A page from Markdown: its first heading and line go into the header, its second-level
    headings into the section bar. `tab` is the page of the tab bar it belongs to, and `back`
    a link (address, label) above the title to the page it was opened from."""
    converter = markdown.Markdown(extensions=["tables", "toc", "md_in_html"])
    body = converter.convert(text)
    tokens = getattr(converter, "toc_tokens", [])
    headings = tokens[0]["children"] if len(tokens) == 1 else tokens
    links = [(f"#{h['id']}", _nav_label(h["name"])) for h in headings]
    title = tokens[0]["name"] if tokens else "Chess Opening Lab"
    # The title and the line under it move into the page header.
    subtitle = ""
    intro = re.match(r"\s*<h1[^>]*>.*?</h1>\s*(?:<p>(.*?)</p>)?", body, re.S)
    if intro:
        subtitle = intro.group(1) or ""
        body = body[intro.end() :]
    # A page about one Line has only parts, which come right under its title.
    if "<h2" not in body:
        body = body.replace("<h3", '<h2 class="part"').replace("</h3>", "</h2>")
    return _page(html.escape(title), subtitle, links, body, tab=tab, back=back)


def render_overview(player: str, analysed: int, total: int, updated: int = 0) -> str:
    """The overview page. app.js fills it from games.json for the chosen Period and Opening.
    `updated` is shown in UTC until app.js knows the visitor's time zone, so that the line under
    the title has its full length from the start."""
    links = [
        ("#problem-lines", "Problem Lines"),
        ("#strengths", "Strengths"),
        ("#games", "Games"),
        ("#gifts", "Gifts"),
        ("#endgames", "Endgames"),
    ]
    time = datetime.fromtimestamp(updated, UTC)
    subtitle = (
        f'Updated <span id="updated">{time.day} {time:%b %Y, %H:%M}</span>. '
        f"{analysed:,} of {total:,} fetched Games analysed."
    )
    return _page(
        f"Opening report for {html.escape(player)}",
        subtitle,
        links,
        OVERVIEW_BODY,
        tab="index.html",
    )


def render_openings_page(player: str) -> str:
    """The My openings page. openings.mjs fills it with the Saved Openings from the Worker."""
    subtitle = "Openings you have saved or play often, to look through and practise."
    body = OPENINGS_BODY.replace("PLAYER", html.escape(player))
    return _page("My openings", subtitle, [], body, tab="openings.html")


def render_strengths_page(body: str) -> str:
    """The Strengths page, around the HTML from strengths_page.py."""
    return _page(
        "Strengths and weaknesses",
        "What to play because it works for you, and what to practise because it doesn't.",
        [("#openings", "Your openings"), ("#rules", "Rules")],
        body,
        tab="strengths.html",
    )


def render_practise_page(player: str) -> str:
    """The Practise page. practise.mjs fills it with the exercises."""
    subtitle = "Exercises from your own games."
    body = PRACTISE_BODY.replace("PLAYER", html.escape(player))
    return _page("Practise", subtitle, [], body, tab="practise.html")


def render_top_games_page() -> str:
    """The top players' games, which top-games.mjs fills. It is opened from the Practise page."""
    subtitle = "What strong players do in the openings that you play, with comments on their moves."
    back = ("practise.html", "Practise")
    return _page("Top players' games", subtitle, [], TOP_GAMES_BODY, tab="practise.html", back=back)


def render_week_page(body: str) -> str:
    """The Week in Short, around the HTML from week.py. It is opened from the report."""
    subtitle = "What went better, what went worse, and what to practise next."
    return _page(
        "Your week in short", subtitle, [], body, tab="index.html", back=("index.html", "Report")
    )


def render_clock_page(body: str) -> str:
    """Clock Use, around the HTML from clock_page.py. It is opened from the report."""
    subtitle = "Where your time goes, and how to have more of it at the end."
    return _page("Your clock", subtitle, [], body, tab="index.html", back=("index.html", "Report"))


def render_map_page() -> str:
    """The Opening Map, which opening-map.mjs draws. It is opened from the Strengths page."""
    subtitle = "Your games of the last year, move by move, against what the ratings promise."
    back = ("strengths.html", "Strengths")
    return _page("Opening map", subtitle, [], MAP_BODY, tab="strengths.html", back=back)


def render_walkthrough_page(player: str) -> str:
    """The Walkthrough, which walkthrough-page.mjs fills. It is opened from the report."""
    subtitle = "One of your games, move by move: what was good, what wasn't, and why."
    body = WALKTHROUGH_BODY.replace("PLAYER", html.escape(player))
    back = ("index.html", "Report")
    return _page("Walk through a game", subtitle, [], body, tab="index.html", back=back)


def render_favourites_page() -> str:
    """The Favourites page. favourites-page.mjs fills it with the Games the Player saved."""
    subtitle = "The games you liked best, saved so that you can go back to them."
    return _page("Favourite games", subtitle, [], FAVOURITES_BODY, tab="favourites.html")


def pieces_svg() -> str:
    """The chess pieces of the board diagrams in one file, for the boards drawn in the browser."""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg"><defs>'
        + "".join(chess.svg.PIECES.values())
        + "</defs></svg>\n"
    )


def _page(
    title: str,
    subtitle: str,
    links: list[tuple[str, str]],
    body: str,
    *,
    tab: str,
    back: tuple[str, str] | None = None,
) -> str:
    """A whole page. `links` are the sections of the page itself, and never other pages:
    those are in the tab bar. A page opened from a tab's page has a `back` link."""
    # "page" is the page itself, "true" a page above it (nav.js relies on the difference).
    current = "true" if back else "page"
    tabs = "".join(
        f'<a href="{href}"{f' aria-current="{current}"' if href == tab else ""}>'
        f'<svg viewBox="0 0 24 24" aria-hidden="true">{icon}</svg>{label}</a>'
        for href, label, icon in TABS
    )
    sections = ""
    if links:
        anchors = " ".join(
            f'<a href="{html.escape(href)}">{html.escape(label)}</a>' for href, label in links
        )
        sections = f'<nav class="sections" aria-label="On this page"><div>{anchors}</div></nav>\n'
    back_link = ""
    if back:
        back_link = f'<a class="back" href="{html.escape(back[0])}">← {html.escape(back[1])}</a>'
    return TEMPLATE.format(
        title=title,
        subtitle=subtitle,
        tabs=tabs,
        back=back_link,
        sections=sections,
        body=body,
        preloads=(_GAMES_FIRST if 'src="app.js"' in body else "")
        + "".join(f'<link rel="modulepreload" href="{name}">\n' for name in _modules_of(body)),
    )


# app.js is the last thing on the overview, and can't do anything without this file.
_GAMES_FIRST = '<link rel="preload" href="games.json" as="fetch" crossorigin>\n'


def _modules_of(body: str) -> list[str]:
    """The modules that a page's script imports, and the ones those import. Without being told,
    a browser only finds them one level at a time, with a trip to the server for each."""
    found = re.findall(r'<script type="module" src="([^"]+)"', body)
    for name in found:
        # The list grows while it is read.
        imports = re.findall(r'^(?:import|\}) [^;]*?"\./([\w-]+\.mjs)";', web_file(name), re.M)
        found += [module for module in dict.fromkeys(imports) if module not in found]
    return found


# The study parts' headings are long; the section bar shows these instead.
_PART_LABELS = {
    "1 · The masters' main line": "Main line",
    "How to solve it": "Solution",
    "What to play even better": "Better moves",
    "1 · ": "Your choice",
    "2 · ": "The masters",
    "3 · ": "Your moves",
    "4 · ": "Stockfish",
}


def _nav_label(heading: str) -> str:
    """A short label for the section bar: 'Study Problem Line 1: Old Benoni Defense
    (1.d4 c5)' becomes 'Line 1: Old Benoni Defense'."""
    for prefix, short in _PART_LABELS.items():
        if heading.startswith(prefix):
            return short
    label = heading.removeprefix("Study Problem ")
    if "(" in label and not label.startswith("("):
        label = label[: label.index("(")].rstrip()
    return label


def write_site(report: Report, out_dir: Path) -> None:
    """Write the overview, its data and script, a page per Problem Line, the Strengths page,
    the Practise and Endgames pages, the My openings and Favourites pages, the Recommendations
    with a page per New Opening, boards/ and drills/ into `out_dir`, replacing what was there."""
    if out_dir.exists():
        shutil.rmtree(out_dir)
    for folder, files in (("boards", report.boards), ("drills", report.drills)):
        (out_dir / folder).mkdir(parents=True)
        for name, content in files.items():
            (out_dir / folder / name).write_text(content, encoding="utf-8")
    games = report.data.get("games", [])
    overview = render_overview(
        report.data.get("player", ""),
        sum(1 for g in games if g["a"]),
        len(games),
        report.data.get("updated", 0),
    )
    (out_dir / "index.html").write_text(overview, encoding="utf-8")
    (out_dir / "games.json").write_text(
        json.dumps(report.data, separators=(",", ":")), encoding="utf-8"
    )
    for name in ("app.js", *SHARED_FILES):
        (out_dir / name).write_text(web_file(name), encoding="utf-8")
    (out_dir / "endgames.html").write_text(
        render_markdown_page(
            report.endgames, tab="practise.html", back=("practise.html", "Practise")
        ),
        encoding="utf-8",
    )
    (out_dir / "openings.html").write_text(
        render_openings_page(report.data.get("player", "")), encoding="utf-8"
    )
    (out_dir / "pieces.svg").write_text(pieces_svg(), encoding="utf-8")
    (out_dir / "practise.html").write_text(
        render_practise_page(report.data.get("player", "")), encoding="utf-8"
    )
    (out_dir / "lost-wins.json").write_text(
        json.dumps(report.lost_wins, separators=(",", ":")), encoding="utf-8"
    )
    (out_dir / "plans.json").write_text(
        json.dumps(report.plans, separators=(",", ":")), encoding="utf-8"
    )
    (out_dir / "reasons.json").write_text(
        json.dumps(report.reasons, separators=(",", ":")), encoding="utf-8"
    )
    (out_dir / "puzzles.json").write_text(
        json.dumps(report.puzzles, separators=(",", ":")), encoding="utf-8"
    )
    (out_dir / "quick-decisions.json").write_text(
        json.dumps(report.quick, separators=(",", ":")), encoding="utf-8"
    )
    (out_dir / "usual-moves.json").write_text(
        json.dumps(report.usual_moves, separators=(",", ":")), encoding="utf-8"
    )
    (out_dir / "lessons.json").write_text(
        json.dumps(report.lessons, separators=(",", ":")), encoding="utf-8"
    )
    for name in (
        *OPENINGS_FILES,
        *PRACTISE_FILES,
        *MAP_FILES,
        *WALKTHROUGH_FILES,
        *TOP_GAMES_FILES,
        *FAVOURITES_FILES,
    ):
        (out_dir / name).write_text(web_file(name), encoding="utf-8")
    (out_dir / "top-games.html").write_text(render_top_games_page(), encoding="utf-8")
    for name, content in report.model_games.items():
        (out_dir / name).write_text(
            json.dumps(content, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
    (out_dir / "strengths.html").write_text(
        render_strengths_page(report.strengths.body), encoding="utf-8"
    )
    (out_dir / "week.html").write_text(render_week_page(report.week), encoding="utf-8")
    (out_dir / "clock.html").write_text(render_clock_page(report.clock), encoding="utf-8")
    (out_dir / "map.html").write_text(render_map_page(), encoding="utf-8")
    (out_dir / "walkthrough.html").write_text(
        render_walkthrough_page(report.data.get("player", "")), encoding="utf-8"
    )
    (out_dir / "walkthroughs.json").write_text(
        json.dumps(sorted(report.walkthroughs)), encoding="utf-8"
    )
    (out_dir / "walkthroughs").mkdir()
    for number, walkthrough in report.walkthroughs.items():
        (out_dir / "walkthroughs" / f"{number}.json").write_text(
            json.dumps(walkthrough, separators=(",", ":")), encoding="utf-8"
        )
    (out_dir / "favourites.html").write_text(render_favourites_page(), encoding="utf-8")
    (out_dir / "strengths.css").write_text(web_file("strengths.css"), encoding="utf-8")
    (out_dir / "clock.css").write_text(web_file("clock.css"), encoding="utf-8")
    (out_dir / "week.css").write_text(web_file("week.css"), encoding="utf-8")
    (out_dir / "practice.json").write_text(
        json.dumps(report.strengths.practice, separators=(",", ":")), encoding="utf-8"
    )
    recommendations = report.recommendations
    if recommendations is not None:
        (out_dir / "recommendations.html").write_text(
            render_markdown_page(recommendations.markdown, tab="recommendations.html"),
            encoding="utf-8",
        )
        for slug, (_, markdown_text) in recommendations.pages.items():
            (out_dir / f"try-{slug}.html").write_text(
                render_markdown_page(
                    markdown_text,
                    tab="recommendations.html",
                    back=("recommendations.html", "Recommendations"),
                ),
                encoding="utf-8",
            )
    (out_dir / "game-moves.json").write_text(
        json.dumps(report.openings, separators=(",", ":")), encoding="utf-8"
    )
    (out_dir / "frequent-openings.json").write_text(
        json.dumps(report.frequent, separators=(",", ":")), encoding="utf-8"
    )
    for folder in ("stockfish", "fonts"):
        with resources.as_file(resources.files("chess_opening_lab") / "web" / folder) as files_in:
            shutil.copytree(files_in, out_dir / folder)
    for page in report.studies.values():
        (out_dir / f"line-{page.slug}.html").write_text(
            render_markdown_page(page.markdown, back=("index.html", "Opening report")),
            encoding="utf-8",
        )
        if page.practice:
            (out_dir / f"line-{page.slug}.json").write_text(
                json.dumps(page.practice, separators=(",", ":")), encoding="utf-8"
            )


def web_file(name: str) -> str:
    """A file from the web/ folder next to this module, such as a page script or the Worker."""
    return (resources.files("chess_opening_lab") / "web" / name).read_text(encoding="utf-8")


OVERVIEW_BODY = """<form class="filters">
<label>Period <select id="period" aria-label="Period"></select></label>
<label hidden>Date <input type="date" id="day"></label>
<label>Opening <input type="search" id="opening" list="openings"
  placeholder="Type any opening or moves, e.g. Sicilian or 1.e4 c5"></label>
<datalist id="openings"></datalist>
</form>
<p><a href="walkthrough.html#latest">Walk through your latest game</a>,
<a href="practise.html#today">practise for a few minutes today</a>, read
<a href="week.html">your week in short</a>, or see
<a href="clock.html">where your time goes</a>.</p>
<div id="fetch" class="fetch" hidden><span class="fetch-text"></span>
<button type="button">Fetch new games</button>
<progress max="1" value="0" hidden aria-label="Fetch progress"></progress></div>
<p id="fetched" class="fetch" role="status" hidden></p>
<div id="summary"><p><em>Loading your Games…</em></p></div>
<div id="report" hidden>
<h2 id="problem-lines">Problem Lines</h2>
<p>Lines you reach often and then handle badly once Theory ends. <em>Drop</em> is how much
your expected score falls over the 15 moves after you leave Theory. Below each Line is
the move that helps most, and its study page shows why and lets you practise it. Both use all
your Games in the Line.</p>
<div id="lines-out"></div>
<h2 id="strengths">Strengths</h2>
<p>What already goes well. <em>Gain</em> is the opposite of a drop: how much your expected score
rises after you leave Theory, or during an Endgame. Your score can still be low where the Games
were lost later on. <a href="strengths.html">Openings that win and lose you points</a></p>
<div id="strengths-out"></div>
<h2 id="games">Games</h2>
<p>Walk through a Game to see every move judged, the good and the bad ones.</p>
<div id="games-out"></div>
<h2 id="gifts">Gifts from opponents</h2>
<div id="gifts-out"></div>
<h2 id="endgames">Endgames</h2>
<p>An Endgame starts once the queens are off and each side has at most two other pieces.
Bullet Games are kept apart, because their Endgames are mostly decided by the clock.
<a href="endgames.html">Drills for your costliest Endgames</a></p>
<div id="endgames-out"></div>
</div>
<noscript><p>This page needs JavaScript to show your Games.</p></noscript>
<script src="app.js"></script>
<script type="module" src="favourites.mjs"></script>"""


OPENINGS_BODY = """<link rel="stylesheet" href="openings.css">
<div id="openings-app" data-player="PLAYER"><p><em>Loading your openings…</em></p></div>
<noscript><p>This page needs JavaScript to show your openings.</p></noscript>
<script type="module" src="openings.mjs"></script>"""
OPENINGS_FILES = (
    "openings.css",
    "openings.mjs",
    "openings-model.mjs",
    "openings-paste.mjs",
    "line-finder.mjs",
    "openings-frequent.mjs",
    "openings-search.mjs",
    "known-lines.tsv",
    "engine.mjs",
    "board-input.mjs",
    "focus.mjs",
    "html.mjs",
    "line-reasons.mjs",
    "opponent.mjs",
    "openings-list.mjs",
    "lessons.mjs",
    "line-practice.mjs",
    "move-judge.mjs",
    "trial.mjs",
    "explain.mjs",
    "reasons.mjs",
    "lost-win.mjs",
    "main-moves.mjs",
    "practice-log.mjs",
)
PRACTISE_BODY = """<link rel="stylesheet" href="openings.css">
<link rel="stylesheet" href="practise.css">
<link rel="stylesheet" href="walkthrough.css">
<link rel="stylesheet" href="top-games.css">
<div id="practise-app" data-player="PLAYER"></div>
<noscript><p>This page needs JavaScript for its exercises.</p></noscript>
<script type="module" src="practise.mjs"></script>"""
PRACTISE_FILES = (
    "practise.css",
    "practise.mjs",
    "clock-exercise.mjs",
    "today.mjs",
    "puzzle-exercise.mjs",
    "quick-round.mjs",
    "speed-round.mjs",
    "listening.mjs",
    "line-check.mjs",
    "line-pages.mjs",
)
MAP_BODY = """<link rel="stylesheet" href="openings.css">
<link rel="stylesheet" href="opening-map.css">
<div id="map-app"><p><em>Loading your Games…</em></p></div>
<noscript><p>This page needs JavaScript to draw the map.</p></noscript>
<script type="module" src="opening-map.mjs"></script>"""
MAP_FILES = ("opening-map.css", "opening-map.mjs")
WALKTHROUGH_BODY = """<link rel="stylesheet" href="openings.css">
<link rel="stylesheet" href="practise.css">
<link rel="stylesheet" href="walkthrough.css">
<div id="walk-app" data-player="PLAYER"></div>
<noscript><p>This page needs JavaScript to go through a game.</p></noscript>
<script type="module" src="walkthrough-page.mjs"></script>"""
WALKTHROUGH_FILES = (
    "walkthrough.css",
    "walkthrough.mjs",
    "walkthrough-view.mjs",
    "walkthrough-page.mjs",
    "walkthrough-store.mjs",
)
TOP_GAMES_BODY = """<link rel="stylesheet" href="openings.css">
<link rel="stylesheet" href="practise.css">
<link rel="stylesheet" href="walkthrough.css">
<link rel="stylesheet" href="top-games.css">
<div id="top-games-app"><p><em>Loading the games…</em></p></div>
<noscript><p>This page needs JavaScript to show the games.</p></noscript>
<script type="module" src="top-games.mjs"></script>"""
TOP_GAMES_FILES = (
    "top-games.css",
    "top-games.mjs",
    "model-game.mjs",
    "showing.mjs",
    "model-pgn.mjs",
    "top-moves.mjs",
    "sparring.mjs",
    "watches.mjs",
)
FAVOURITES_BODY = """<link rel="stylesheet" href="openings.css">
<link rel="stylesheet" href="practise.css">
<link rel="stylesheet" href="walkthrough.css">
<div id="favourites-app"><p><em>Loading your favourite games…</em></p></div>
<noscript><p>This page needs JavaScript to show your favourite games.</p></noscript>
<script type="module" src="favourites-page.mjs"></script>"""
# The star button is also on the overview and the Walkthrough.
FAVOURITES_FILES = ("favourites.mjs", "favourites-page.mjs")
# What every page loads: the navigation, and the Previews with their board.
SHARED_FILES = ("nav.js", "preview.mjs", "board.mjs", "board.css", "chess.mjs", "icon.svg")


# The Cloudflare Worker's name; Cloudflare's build checks that the config names it.
WORKER_NAME = "chess-analysis"
DEFAULT_PLAYER = "laselu"
REPOSITORY = "lukaslundblad/chess-analysis"
SITE_URL = "https://chess-analysis.luklundblad.workers.dev"


def wrangler_config(
    worker_name: str = WORKER_NAME, player: str = DEFAULT_PLAYER, password_hash: str = ""
) -> str:
    """Cloudflare Workers config that serves the `site/` folder as static files.

    Written to the root of the `data` branch, next to worker.mjs, where Cloudflare's Git
    build runs `npx wrangler deploy`. With the hash of a Site Password, every file goes through
    the Worker, which asks for it (see docs/adr/0016).
    """
    config = {
        "name": worker_name,
        "compatibility_date": "2026-12-01",
        "main": "worker.mjs",
        "assets": {
            "directory": "./site",
            "binding": "ASSETS",
            "not_found_handling": "404-page",
            "run_worker_first": True if password_hash else ["/api/*"],
        },
        # No extra addresses for older versions, which may be from before the Site Password.
        "preview_urls": False,
        # The Saved Openings' storage. Cloudflare creates it on the first deploy.
        "durable_objects": {"bindings": [{"name": "OPENINGS", "class_name": "OpeningsStore"}]},
        "exports": {"OpeningsStore": {"type": "durable-object", "storage": "sqlite"}},
        # The token that lets the Fetch button start the job is set in Cloudflare's dashboard.
        # keep_vars stops a deploy from removing it even if it was saved as a plain variable.
        "vars": {
            "REPOSITORY": REPOSITORY,
            "WORKFLOW": "nightly.yml",
            "PLAYER": player,
            "PASSWORD_HASH": password_hash,
        },
        "keep_vars": True,
    }
    return json.dumps(config, indent=2) + "\n"
