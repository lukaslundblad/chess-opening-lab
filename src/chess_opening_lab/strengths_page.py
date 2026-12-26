"""The Strengths page: what to play because it works, and what to practise because it doesn't,
on two tabs that can't be mistaken for each other, with the Rules below them."""

from __future__ import annotations

import hashlib
import html
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from chess_opening_lab.boards import SMALL, board_svg
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.exit_choice import SAME_CENTIPAWNS
from chess_opening_lab.frequent_openings import FrequentOpening
from chess_opening_lab.games import Game
from chess_opening_lab.named_lines import deepest_name
from chess_opening_lab.reasons import why
from chess_opening_lab.solution import instead_of
from chess_opening_lab.strengths import (
    Comparison,
    Fix,
    Opening,
    OpeningChoice,
    Rule,
    Style,
    best_move,
    common_replies,
    cost_of,
    find_choices,
    find_fixes,
    find_rules,
    find_style,
    read_openings,
    strengths,
    weaknesses,
)
from chess_opening_lab.study import add_link, best_sans, board_after, marked_moves, numbered

MAX_PRACTICE_LINES = 6
# What Practice asks for after the move itself, ending with a move by the Player.
AFTER_REPLY_PLIES = 5
AFTER_FIX_PLIES = 4
AFTER_RULE_PLIES = 2
REPLIES = 3
# A smaller difference in used time says nothing.
CLOCK_DIFFERENCE = 0.05


@dataclass
class StrengthsPage:
    """The page's HTML, its boards, and the lines behind its Practise buttons."""

    body: str = ""
    boards: dict[str, str] = field(default_factory=dict)
    practice: list[dict[str, Any]] = field(default_factory=list)


def build_strengths(
    player: str,
    games: Sequence[Game],
    frequent: Sequence[FrequentOpening],
    evaluator: Evaluator | None,
    now: datetime,
) -> StrengthsPage:
    openings = read_openings(games)
    choices = find_choices(openings, now)
    fixes = find_fixes(openings, evaluator, now) if evaluator else []
    page = StrengthsPage()
    strong, weak = strengths(choices), weaknesses(choices)
    learn = _fixes_inside([*strong, *weak], fixes)
    good = [
        _strength(choice, learn.get(choice), player, fixes, frequent, evaluator, page)
        for choice in strong
    ]
    bad = [
        _weakness(choice, learn.get(choice), player, openings, evaluator, page) for choice in weak
    ]
    page.body = "\n".join(
        [
            '<link rel="stylesheet" href="strengths.css">',
            _style(find_style(games, evaluator, now)),
            _tabs(good, bad),
            _rules(find_rules(fixes), player, evaluator, page),
        ]
    )
    return page


# ---------------------------------------------------------------------------------------
# The style


def _style(style: Style | None) -> str:
    if style is None:
        return ""
    bars = [
        _comparison("Clear mistakes, moves 1 to 10", style.mistakes_early),
        _comparison("Clear mistakes, moves 11 to 20", style.mistakes_late),
    ]
    if style.clock_used is not None:
        bars.append(_comparison("Time used after 20 moves", style.clock_used))
    return (
        f"<h2>{style_title(style)}</h2>\n"
        f"<p>You and your opponents in the same {style.games:,} Games, over the last year. "
        "Lower is better.</p>\n"
        f'<div class="style">{"".join(bars)}</div>'
    )


def style_title(style: Style) -> str:
    """The style in a few words, such as "Accurate, but slow"."""
    halves = (style.mistakes_early, style.mistakes_late)
    if all(half.player < half.opponents for half in halves):
        accuracy, good = "Accurate", True
    elif all(half.player > half.opponents for half in halves):
        accuracy, good = "Less accurate than your opponents", False
    else:
        accuracy, good = "As accurate as your opponents", True
    clock = style.clock_used
    if clock is None or abs(clock.player - clock.opponents) < CLOCK_DIFFERENCE:
        return accuracy
    slow = clock.player > clock.opponents
    return f"{accuracy}{' and' if good != slow else ', but'} {'slow' if slow else 'quick'}"


def _comparison(title: str, values: Comparison) -> str:
    # Both bars share a scale. Used time can be below zero, because of the increment.
    longest = max(values.player, values.opponents, 0.01)
    better = "good" if values.player <= values.opponents else "work"
    rows = "".join(
        f"<span>{name}</span>"
        f'<span class="bar {kind}"><i style="width:{max(value, 0) / longest:.0%}"></i></span>'
        f"<span>{value:.0%}</span>"
        for name, value, kind in (
            ("You", values.player, better),
            ("They", values.opponents, "other"),
        )
    )
    return f'<div class="pair"><b>{title}</b>{rows}</div>'


# ---------------------------------------------------------------------------------------
# The two tabs

_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
_AIM = (
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/>'
    '<circle cx="12" cy="12" r="4"/></svg>'
)


def _tabs(good: Sequence[str], bad: Sequence[str]) -> str:
    """Both lists are in the page, and the choice above them hides one (see strengths.css)."""
    none_good = "<p>No opening scores clearly above what the ratings promise yet.</p>"
    none_bad = "<p>No opening scores clearly below what the ratings promise.</p>"
    return f"""<h2 id="openings">Your openings</h2>
<p>Your results in the positions you reach often, compared with what the two ratings promise
against the same opponents. <a href="map.html">See all of them on a map</a>.</p>
<fieldset class="choose"><legend>What to show</legend>
<label class="good"><input type="radio" name="kind" value="good" checked>
<b>Strengths</b><small>Play these</small></label>
<label class="work"><input type="radio" name="kind" value="work">
<b>Weaknesses</b><small>Practise these</small></label></fieldset>
<section class="choices good" aria-label="Strengths">{"".join(good) or none_good}</section>
<section class="choices work" aria-label="Weaknesses">{"".join(bad) or none_bad}</section>"""


def _strength(
    choice: OpeningChoice,
    learn: Fix | None,
    player: str,
    fixes: Sequence[Fix],
    frequent: Sequence[FrequentOpening],
    evaluator: Evaluator | None,
    page: StrengthsPage,
) -> str:
    board = board_after(choice.path[:-1])
    image = _board(choice, [choice.path[-1]], [], page)
    lines = [
        line
        for opening in frequent
        if opening.colour == choice.colour
        for line in opening.lines
        if line.moves[: len(choice.path)] == choice.path and not _uses(line.moves, fixes)
    ]
    lines.sort(key=lambda line: -line.games)
    practice = [line.moves for line in lines[:MAX_PRACTICE_LINES]]
    start = 0  # a frequent line has a Lesson, which knows where to start
    if not practice:
        start = len(choice.path)
        after = board_after(choice.path)
        practice = [(*choice.path, *best_sans(after, evaluator, AFTER_FIX_PLIES))]
    move = marked_moves(choice.path[-1:], choice.colour, choice.path[:-1])
    text = f"<p><b>Keep playing {move}.</b>{why(board, choice.path[-1])}</p>"
    buttons = _practise(choice.colour, _name(choice.path), practice, page, start=start)
    return _card(choice, "good", image, text, buttons + _learn(learn, player, evaluator, page))


def _weakness(
    choice: OpeningChoice,
    learn: Fix | None,
    player: str,
    openings: Sequence[Opening],
    evaluator: Evaluator | None,
    page: StrengthsPage,
) -> str:
    before, usual = choice.path[:-1], choice.path[-1]
    board = board_after(before)
    best = best_move(board, evaluator) if evaluator else None
    cost = cost_of(board, usual, best, evaluator) if evaluator and best else 0
    instead: list[dict[str, Any]] = []
    if best is not None and best != usual and cost >= SAME_CENTIPAWNS:
        image = _board(choice, [best], [usual], page)
        path = (*before, best)
        start = len(before)
        instead = [instead_of(before, usual, cost)]
        text = (
            f"<p><b>Practise {marked_moves([best], choice.colour, before)}.</b>{why(board, best)} "
            f"Your usual {marked_moves([usual], choice.colour, before, numbers=False)} is "
            f"{cost / 100:.1f} pawns worse.</p>"
        )
    else:
        image = _board(choice, [usual], [], page)
        path = choice.path
        start = len(path)
        text = (
            "<p><b>Practise what comes after "
            f"{marked_moves([usual], choice.colour, before)}.</b> The move itself is fine, so "
            "the points are lost later.</p>"
        )
    after = board_after(path)
    practice = []
    # Opponents answer the better move in their own ways, but the Games only show the answers
    # to the usual one, so those are used where they can be played.
    for reply in common_replies(openings, choice, REPLIES):
        try:
            answered = board_after((*path, reply))
        except ValueError:
            continue
        practice.append((*path, reply, *best_sans(answered, evaluator, AFTER_REPLY_PLIES)))
    if not practice:
        practice = [(*path, *best_sans(after, evaluator, AFTER_FIX_PLIES))]
    if evaluator:
        first = practice[0][len(path) :]
        text += (
            "<p>Against the most common answer, Stockfish goes on "
            f"{marked_moves(first, choice.colour, path)}.</p>"
        )
    name = _name(choice.path)
    buttons = _practise(
        choice.colour,
        name,
        practice,
        page,
        add_link(player, choice.colour, practice),
        start=start,
        instead=instead * len(practice),
    )
    return _card(choice, "work", image, text, buttons + _learn(learn, player, evaluator, page))


def _card(choice: OpeningChoice, kind: str, image: str, text: str, rest: str) -> str:
    tag = f"{_CHECK}Strength: play it" if kind == "good" else f"{_AIM}Weakness: practise it"
    sure = "Clear pattern." if choice.is_clear else "Early sign, could still be luck."
    return f"""<article class="choice {kind}"><p class="tag">{tag}</p>
<div class="facts"><div>{image}</div><div><h3>{html.escape(_name(choice.path))}</h3>
<p>{marked_moves(choice.path, choice.colour)}</p>
<p><span class="score">{choice.score:.0%}</span> in {choice.games:,} Games
as {choice.colour.title()}</p>
<div class="bar {kind}" aria-hidden="true"><i style="width:{choice.score:.0%}"></i>\
<b style="left:{choice.par:.0%}"></b></div>
<p class="fine">The ratings promise {choice.par:.0%} (white mark). In the last year you scored
{choice.recent_score:.0%} in {choice.recent_games} Games. {sure}</p></div></div>
{text}{rest}</article>"""


def _uses(moves: Sequence[str], fixes: Sequence[Fix]) -> bool:
    """Whether a line has a move that the page says to replace."""
    return any(moves[: len(fix.moves) + 1] == (*fix.moves, fix.usual) for fix in fixes)


def _fixes_inside(
    choices: Sequence[OpeningChoice], fixes: Sequence[Fix]
) -> dict[OpeningChoice, Fix]:
    """The costliest Fix further on in each choice's opening, if there is one. A Fix that is
    in two of them goes with the one that has the fewest Games, which is the closest to it."""
    found: dict[OpeningChoice, Fix] = {}
    for fix in fixes:
        around = [
            choice
            for choice in choices
            if choice.colour == fix.colour
            and len(fix.moves) >= len(choice.path)
            and len(fix.uuids & choice.uuids) * 2 > len(fix.uuids)
        ]
        if around:
            found.setdefault(min(around, key=lambda choice: choice.games), fix)
    return found


def _learn(fix: Fix | None, player: str, evaluator: Evaluator | None, page: StrengthsPage) -> str:
    if fix is None:
        return ""
    usual = marked_moves([fix.usual], fix.colour, fix.moves, numbers=False)
    line = _fix_line(fix, evaluator, AFTER_FIX_PLIES)
    return (
        f'<div class="learn"><p><b>Then learn {marked_moves([fix.best], fix.colour, fix.moves)}</b>'
        f" after {marked_moves(fix.moves, fix.colour)}. You played {usual} in {fix.games} Games "
        f"in the last year, and it is {fix.cost_cp / 100:.1f} pawns worse.</p>"
        + _practise(
            fix.colour,
            numbered([fix.best], len(fix.moves)),
            [line],
            page,
            add_link(player, fix.colour, [line]),
            quiet=True,
            start=len(fix.moves),
            instead=[_instead(fix)],
        )
        + "</div>"
    )


# ---------------------------------------------------------------------------------------
# The Rules


def _rules(
    rules: Sequence[Rule], player: str, evaluator: Evaluator | None, page: StrengthsPage
) -> str:
    out = ['<h2 id="rules">Rules that fix several moves at once</h2>']
    if not rules:
        return out[0] + "\n<p>No rule covers enough of your moves right now.</p>"
    out.append(
        "<p>In these positions your usual move is at least 0.3 pawns worse than Stockfish's, "
        "for the same reason each time. Learn the rule instead of every line.</p>"
    )
    for rule in rules:
        practice = [_fix_line(fix, evaluator, AFTER_RULE_PLIES) for fix in rule.fixes]
        practice = practice[:MAX_PRACTICE_LINES]
        figures = "".join(_figure(fix, page) for fix in rule.fixes[:3])
        colour = rule.fixes[0].colour
        out.append(
            f'<article class="rule"><h3>{html.escape(rule.title)}</h3><p>{html.escape(rule.why)} '
            f"<b>You missed it in {rule.games} Games in the last year, as {colour.title()}.</b></p>"
            f'<div class="positions">{figures}</div>'
            + _practise(
                colour,
                rule.title,
                practice,
                page,
                add_link(player, colour, practice),
                kind="rule",
                start=[len(fix.moves) for fix in rule.fixes],
                instead=[_instead(fix) for fix in rule.fixes],
                why=rule.why,
            )
            + "</article>"
        )
    return "\n".join(out)


def _figure(fix: Fix, page: StrengthsPage) -> str:
    board = board_after(fix.moves)
    slug = _slug(fix.colour, [(*fix.moves, fix.best)])
    page.boards[f"{slug}.svg"] = board_svg(
        board,
        flipped=fix.colour == "black",
        good=[board.parse_san(fix.best)],
        bad=[board.parse_san(fix.usual)],
        size=SMALL,
    )
    best = marked_moves([fix.best], fix.colour, fix.moves)
    usual = marked_moves([fix.usual], fix.colour, fix.moves, numbers=False)
    return (
        f'<figure><img src="boards/{slug}.svg" alt="After {html.escape(numbered(fix.moves))}">'
        f"<figcaption>{marked_moves(fix.moves, fix.colour)}<br>"
        f'<b class="ok">{best}</b> is {fix.cost_cp / 100:.1f} pawns better than {usual}'
        "</figcaption></figure>"
    )


# ---------------------------------------------------------------------------------------
# Shared parts


def _name(path: Sequence[str]) -> str:
    return deepest_name(path)[0] or numbered(path)


def _slug(colour: str, lines: Sequence[Sequence[str]]) -> str:
    text = f"{colour}:" + "|".join(" ".join(line) for line in lines)
    return "strength-" + hashlib.sha1(text.encode()).hexdigest()[:10]


def _board(
    choice: OpeningChoice, good: Sequence[str], bad: Sequence[str], page: StrengthsPage
) -> str:
    board = board_after(choice.path[:-1])
    name = f"{_slug(choice.colour, [choice.path])}.svg"
    page.boards[name] = board_svg(
        board,
        flipped=choice.colour == "black",
        good=[board.parse_san(san) for san in good],
        bad=[board.parse_san(san) for san in bad],
        size=SMALL,
    )
    moves = html.escape(numbered(choice.path[:-1])) or "Starting position"
    return f'<img src="boards/{name}" alt="{moves}">'


def _fix_line(fix: Fix, evaluator: Evaluator | None, plies: int) -> tuple[str, ...]:
    path = (*fix.moves, fix.best)
    return (*path, *best_sans(board_after(path), evaluator, plies))


def _instead(fix: Fix) -> dict[str, Any]:
    return instead_of(fix.moves, fix.usual, fix.cost_cp)


def _practise(
    colour: str,
    name: str,
    lines: Sequence[Sequence[str]],
    page: StrengthsPage,
    add: str = "",
    *,
    quiet: bool = False,
    kind: str = "opening",
    start: int | Sequence[int] = 0,
    instead: Sequence[dict[str, Any]] = (),
    why: str = "",
) -> str:
    """The buttons under a card. The Practise button opens My openings, which finds the lines
    in practice.json by the id in the address. Today takes the ones of the kind "rule".
    Practice begins at the ply `start`, one for all lines or one for each: the moves before it
    are only the way there. `instead` has the usual move that each line replaces, and `why` is
    what a Rule says, so that the Player is told what to look for."""
    starts = [start] * len(lines) if isinstance(start, int) else start
    slug = _slug(colour, lines)
    if all(known["id"] != slug for known in page.practice):
        page.practice.append(
            {
                "id": slug,
                "kind": kind,
                "name": name,
                "colour": colour,
                "why": why,
                "lines": [
                    {
                        "id": f"{slug}-{i}",
                        "name": "",
                        "moves": list(moves),
                        "start": starts[i],
                        **({"instead": instead[i]} if instead else {}),
                    }
                    for i, moves in enumerate(lines)
                ],
                "names": {},
                "notes": {},
            }
        )
    count = f" {len(lines)} lines" if len(lines) > 1 else ""
    look = "button quiet" if quiet else "button"
    return (
        f'<p class="actions"><a class="{look}" href="openings.html#try/{slug}">Practise{count}</a>'
        f"{add}</p>"
    )
