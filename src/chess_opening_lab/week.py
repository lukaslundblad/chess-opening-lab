"""The Week in Short: the last seven days against the year before them, and what to practise."""

from __future__ import annotations

import html
from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

from chess_opening_lab.clocks import lost_on_time
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Game
from chess_opening_lab.strengths import Style, par, style_of
from chess_opening_lab.study import opening_name

WEEK = timedelta(days=7)
BEFORE = timedelta(days=365)
MIN_GAMES = 5
MIN_LOSSES = 5
MIN_OPENING_GAMES = 4
# What counts as a change: in the share of losses on time, in clear mistakes compared with how
# many there were before, and in the time used after 20 moves.
TIME_CHANGE = 0.10
MISTAKES_CHANGE = 0.20
CLOCK_CHANGE = 0.05
_POINTS = {"win": 1.0, "draw": 0.5, "loss": 0.0}


@dataclass(frozen=True)
class Change:
    """One thing about the Player's play, this week and before. Less is better for all."""

    title: str
    now: float
    before: float
    text: str
    practise: tuple[str, str]  # what to practise when it is the weakest: address and name
    better: bool = False
    worse: bool = False


@dataclass(frozen=True)
class OpeningWeek:
    name: str
    colour: str
    games: int
    score: float
    par: float


@dataclass(frozen=True)
class Week:
    """The last seven days in the time class the Player played most."""

    time_class: str
    start_rating: int
    ratings: tuple[int, ...]  # after each Game
    results: dict[str, int]
    changes: tuple[Change, ...]
    best: OpeningWeek | None
    worst: OpeningWeek | None

    @property
    def practise_next(self) -> tuple[str, str]:
        worse = [change for change in self.changes if change.worse]
        if worse:
            return worse[0].practise
        return ("practise.html#today", "Today's few minutes")


def find_week(games: Sequence[Game], evaluator: Evaluator | None, now: datetime) -> Week | None:
    """The week up to `now`, or None when there were too few Games to say anything."""
    start = (now - WEEK).timestamp()
    recent = [game for game in games if game.end_time >= start]
    if not recent:
        return None
    [(time_class, played)] = Counter(game.time_class for game in recent).most_common(1)
    if played < MIN_GAMES:
        return None
    same = sorted((g for g in games if g.time_class == time_class), key=lambda g: g.end_time)
    week = [game for game in same if game.end_time >= start]
    earliest = (now - WEEK - BEFORE).timestamp()
    before = [game for game in same if earliest <= game.end_time < start]
    openings = _openings(week)
    results = Counter(game.outcome for game in week)
    return Week(
        time_class=time_class,
        start_rating=(before or week)[-1 if before else 0].player_rating,
        ratings=tuple(game.player_rating for game in week),
        results={outcome: results[outcome] for outcome in ("win", "loss", "draw")},
        changes=tuple(
            [
                *_on_time(week, before),
                *_style_changes(style_of(week, evaluator), style_of(before, evaluator)),
            ]
        ),
        best=next((o for o in openings if o.score > o.par), None),
        worst=next((o for o in reversed(openings) if o.score < o.par), None),
    )


def _on_time(week: Sequence[Game], before: Sequence[Game]) -> list[Change]:
    now_lost, before_lost = (
        [game for game in games if game.outcome == "loss"] for games in (week, before)
    )
    if min(len(now_lost), len(before_lost)) < MIN_LOSSES:
        return []
    count = sum(map(lost_on_time, now_lost))
    now_share = count / len(now_lost)
    before_share = sum(map(lost_on_time, before_lost)) / len(before_lost)
    return [
        Change(
            title="losing on time",
            now=now_share,
            before=before_share,
            text=f"{count} of your {len(now_lost)} losses were on time, {now_share:.0%}. "
            f"In the year before it was {before_share:.0%}.",
            practise=("practise.html#clock", "Beat the clock"),
            better=before_share - now_share >= TIME_CHANGE,
            worse=now_share - before_share >= TIME_CHANGE,
        )
    ]


def _style_changes(now: Style | None, before: Style | None) -> list[Change]:
    if now is None or before is None:
        return []
    mistakes, usual = (
        (style.mistakes_early.player + style.mistakes_late.player) / 2 for style in (now, before)
    )
    found = [
        Change(
            title="clear mistakes",
            now=mistakes,
            before=usual,
            text=f"{mistakes:.1%} of your first 20 moves were clear mistakes. "
            f"In the year before it was {usual:.1%}.",
            practise=("practise.html#puzzles", "Your own mistakes"),
            better=mistakes <= usual * (1 - MISTAKES_CHANGE),
            worse=mistakes > usual * (1 + MISTAKES_CHANGE),
        )
    ]
    if now.clock_used and before.clock_used:
        used, usual = now.clock_used.player, before.clock_used.player
        found.append(
            Change(
                title="time used",
                now=used,
                before=usual,
                text=f"After 20 moves you had used {used:.0%} of your time, and your opponents "
                f"{now.clock_used.opponents:.0%}. In the year before you used {usual:.0%}.",
                practise=("practise.html#speed", "Speed round"),
                better=usual - used >= CLOCK_CHANGE,
                worse=used - usual >= CLOCK_CHANGE,
            )
        )
    return found


def _openings(week: Sequence[Game]) -> list[OpeningWeek]:
    """The openings of the week, the one furthest above Par first."""
    groups: dict[tuple[str, str], list[Game]] = defaultdict(list)
    for game in week:
        name = opening_name([game])
        if name:
            groups[(name, game.colour)].append(game)
    found = [
        OpeningWeek(
            name=name,
            colour=colour,
            games=len(games),
            score=sum(_POINTS[game.outcome] for game in games) / len(games),
            par=sum(map(par, games)) / len(games),
        )
        for (name, colour), games in groups.items()
        if len(games) >= MIN_OPENING_GAMES
    ]
    return sorted(found, key=lambda o: (o.par - o.score, o.name))


# ---------------------------------------------------------------------------------------
# The page


def render_week(week: Week | None) -> str:
    """The page's HTML. Green is always better and orange worse, and the words say so too."""
    if week is None:
        return (
            f"<p>There were fewer than {MIN_GAMES} Games in the last seven days, so there is "
            'nothing to compare. <a href="practise.html#today">Practise for a few minutes</a>.</p>'
        )
    gained = week.ratings[-1] - week.start_rating
    if gained:
        title = f"{'Up' if gained > 0 else 'Down'} {_points(abs(gained))} this week"
    else:
        title = "The same rating as a week ago"
    won, lost, drawn = (week.results[outcome] for outcome in ("win", "loss", "draw"))
    cards = [_card(change) for change in week.changes]
    cards += [
        f'<div class="week-card {look}"><h3>{label}: {html.escape(o.name)}</h3><p>You scored '
        f"{o.score:.0%} in {o.games} Games as {o.colour.title()}, and the ratings promised "
        f"{o.par:.0%}.</p></div>"
        for o, label, look in (
            (week.best, "Best opening", "better"),
            (week.worst, "Hardest opening", "worse"),
        )
        if o
    ]
    address, name = week.practise_next
    return f"""<link rel="stylesheet" href="week.css">
<h2>{title}</h2>
<p>{len(week.ratings)} {week.time_class} Games in the last seven days: {won} won, {lost} lost
and {drawn} drawn.</p>
{_chart(week)}
<p><a class="next" href="{address}">Practise next: {html.escape(name)}</a></p>
<div class="week-cards">{"".join(cards)}</div>"""


def _points(count: int) -> str:
    return f"{count} point{'' if count == 1 else 's'}"


def _card(change: Change) -> str:
    look = "better" if change.better else "worse" if change.worse else "same"
    label = {"better": "Better", "worse": "Worse", "same": "About the same"}[look]
    return (
        f'<div class="week-card {look}"><h3>{label}: {change.title}</h3><p>{change.text}</p></div>'
    )


def _chart(week: Week) -> str:
    """The rating after each Game, as a line with its first and last value next to it."""
    ratings = (week.start_rating, *week.ratings)
    low, high = min(ratings), max(ratings)
    span = max(high - low, 1)
    points = [
        (50 + 230 * i / (len(ratings) - 1), 15 + 110 * (high - rating) / span)
        for i, rating in enumerate(ratings)
    ]
    line = " ".join(f"{x:.1f},{y:.1f}" for x, y in points)
    (_, first), (x, last) = points[0], points[-1]
    label = f"Rating after each Game, from {ratings[0]} to {ratings[-1]}. Highest {high}."
    return f"""<figure class="ratings"><svg viewBox="0 0 335 140" role="img" aria-label="{label}">
<polyline points="{line}"/><circle cx="{x}" cy="{last:.1f}" r="4"/>
<text x="42" y="{first + 5:.1f}" text-anchor="end">{ratings[0]}</text>
<text x="292" y="{last + 5:.1f}">{ratings[-1]}</text></svg>
<figcaption>Your {week.time_class} rating after each Game. The highest was {high}.</figcaption>
</figure>"""
