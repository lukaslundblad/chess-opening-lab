"""The page about Clock Use."""

from __future__ import annotations

import html

from chess_opening_lab.clock_use import (
    BEHIND,
    BLOCK,
    CHECKPOINT,
    MIN_GAMES,
    SHOWN_BLOCKS,
    ClockUse,
    SlowPosition,
    Think,
)
from chess_opening_lab.study import numbered

# The chart, in units of its viewBox.
WIDTH, HEIGHT = 640, 300
# The names on the right are larger on a phone (see clock.css).
LEFT, RIGHT, TOP, BOTTOM = 44, 124, 16, 36


def render_clock_use(use: ClockUse | None) -> str:
    if use is None:
        return (
            f"<p>There are fewer than {MIN_GAMES} Games with clock times in the last year, so "
            'there is nothing to say yet. <a href="practise.html#today">Practise for a few '
            "minutes</a>.</p>"
        )
    parts = [_headline(use), _comparison(use), _goal(use), _where(use), _thinking(use), _slow(use)]
    return '<link rel="stylesheet" href="clock.css">\n' + "\n".join(part for part in parts if part)


def control_name(base: int, increment: int) -> str:
    """ "1 minute + 1 second", as chess.com calls it."""
    minutes = f"{base // 60} minute{'' if base == 60 else 's'}" if base % 60 == 0 else _s(base)
    return f"{minutes} + {_s(increment)}" if increment else minutes


def _s(seconds: float) -> str:
    whole = round(seconds)
    return f"{whole} second{'' if whole == 1 else 's'}"


def _short(seconds: float) -> str:
    """Seconds with one decimal when they are few."""
    return f"{seconds:.1f}" if seconds < 10 and round(seconds, 1) % 1 else f"{seconds:.0f}"


def _headline(use: ClockUse) -> str:
    name = control_name(use.base, use.increment)
    if not use.losses:
        title = "You haven't lost a game"
        text = f"From your {use.games} Games of {name} in the last year."
    elif not use.on_time:
        title = "You don't lose on time"
        text = f"You lost {use.losses} of your {use.games} Games of {name} in the last year."
        return f"<h2>{title}</h2>\n<p>{text}</p>"
    else:
        share = use.on_time / use.losses
        title = f"{share:.0%} of your losses are on time"
        text = (
            f"You lost {use.losses} of your {use.games} Games of {name} in the last year, and "
            f"{use.on_time} of those because your clock ran out."
        )
    return f'<h2>{title}</h2>\n<p>{text} <a href="practise.html#clock">Beat the clock</a> lets you \
win some of them after all.</p>'


def _comparison(use: ClockUse) -> str:
    if len(use.own) < 2:
        return ""
    rows = "".join(
        f"<tr><td>{move}</td><td>{own:.0f}</td><td>{theirs:.0f}</td></tr>"
        for move, (own, theirs) in enumerate(zip(use.own, use.theirs, strict=True), start=1)
        if move % BLOCK == 0
    )
    return f"""<h2>Your clock next to theirs</h2>
<figure class="clocks">{_chart(use)}
<figcaption>The average time left after each move, in seconds, in the same
Games.</figcaption></figure>
<details><summary>The numbers</summary><table><thead><tr><th>After move</th><th>You</th>
<th>Opponents</th></tr></thead><tbody>{rows}</tbody></table></details>"""


def _chart(use: ClockUse) -> str:
    top = max(*use.own, *use.theirs)
    step = _step(top)
    high = step * -(-top // step)
    count = len(use.own)

    def x(move: float) -> float:
        return LEFT + (WIDTH - LEFT - RIGHT) * (move - 1) / (count - 1)

    def y(seconds: float) -> float:
        return TOP + (HEIGHT - TOP - BOTTOM) * (1 - seconds / high)

    grid = "".join(
        f'<line class="grid" x1="{LEFT}" x2="{WIDTH - RIGHT}" y1="{y(value):.1f}" '
        f'y2="{y(value):.1f}"/><text class="tick" x="{LEFT - 8}" y="{y(value) + 4:.1f}" '
        f'text-anchor="end">{value:.0f}</text>'
        for value in (step * i for i in range(int(high // step) + 1))
    )
    moves = "".join(
        f'<text class="tick" x="{x(move):.1f}" y="{HEIGHT - 12}" text-anchor="middle">{move}</text>'
        for move in (1, *range(10, count + 1, 10))
    )
    lines = ""
    ends = {"own": y(use.own[-1]), "theirs": y(use.theirs[-1])}
    # Two names that would lie on each other are moved apart.
    middle, gap = sum(ends.values()) / 2, 11
    if abs(ends["own"] - ends["theirs"]) < 2 * gap:
        above = ends["own"] <= ends["theirs"]
        ends = {
            "own": middle - gap if above else middle + gap,
            "theirs": middle + gap if above else middle - gap,
        }
    for name, label, values in (("theirs", "Opponents", use.theirs), ("own", "You", use.own)):
        points = " ".join(f"{x(i):.1f},{y(v):.1f}" for i, v in enumerate(values, start=1))
        lines += (
            f'<polyline class="{name}" points="{points}"/>'
            f'<circle class="{name}" cx="{x(count):.1f}" cy="{y(values[-1]):.1f}" r="4"/>'
            f'<text class="{name}" x="{x(count) + 10:.1f}" y="{ends[name] + 4:.1f}">{label}</text>'
        )
    # Resting the mouse anywhere above a move shows its numbers.
    width = (WIDTH - LEFT - RIGHT) / (count - 1)
    hover = "".join(
        f'<rect class="hover" x="{x(i) - width / 2:.1f}" y="{TOP}" width="{width:.1f}" '
        f'height="{HEIGHT - TOP - BOTTOM}"><title>After move {i}: you have {own:.0f} seconds left, '
        f"your opponents {theirs:.0f}</title></rect>"
        for i, (own, theirs) in enumerate(zip(use.own, use.theirs, strict=True), start=1)
    )
    label = (
        f"Average time left after each move. After move {count} you have {use.own[-1]:.0f} "
        f"seconds and your opponents {use.theirs[-1]:.0f}."
    )
    return (
        f'<svg viewBox="0 0 {WIDTH} {HEIGHT}" role="img" aria-label="{label}">'
        f"{grid}{moves}{lines}{hover}</svg>"
    )


def _step(top: float) -> int:
    """The distance between two lines of the chart, for about four of them."""
    return next(
        step for step in (5, 15, 30, 60, 120, 300, 600, 1800, 3600, 86_400) if top <= 5 * step
    )


def _goal(use: ClockUse) -> str:
    if len(use.own) < CHECKPOINT:
        return ""
    own, theirs = use.own[CHECKPOINT - 1], use.theirs[CHECKPOINT - 1]
    text = f"After move {CHECKPOINT} you have {_s(own)} left, and your opponents {_s(theirs)}."
    behind = theirs - own > BEHIND * use.base
    if behind:
        text += f" A goal for your next Games: at least {_s(theirs)} left after move {CHECKPOINT}."
        if use.scores and use.scores[0] > use.scores[1]:
            text += (
                f" In the Games where you had that much, you scored {use.scores[0]:.0%}, and "
                f"{use.scores[1]:.0%} in the others."
            )
        newest, reached = use.reached
        text += f" You reached it in {reached} of your {newest} newest Games that got so far."
    else:
        text += " You keep up with them, so there is no need to play faster in the opening."
    if use.trend:
        now, before = use.trend
        if abs(now - before) < 0.02 * use.base:
            text += f" In the last 30 days it was {_s(now)}, about the same as before."
        else:
            text += (
                f" In the last 30 days it was {_s(now)}, {'more' if now > before else 'less'} than "
                f"the {_s(before)} before that."
            )
    title = "A goal: catch up by move 20" if behind else "You keep up with your opponents"
    return f'<div class="goal"><h3>{title}</h3><p>{text}</p></div>'


def _where(use: ClockUse) -> str:
    if not use.blocks:
        return ""
    most = max(use.blocks)
    rows = ""
    for i, share in enumerate(use.blocks):
        first = i * BLOCK + 1
        last = "and later" if i == SHOWN_BLOCKS - 1 else f"to {first + BLOCK - 1}"
        rows += (
            f'<tr><th scope="row">{first} {last}</th><td><span class="bar" '
            f'style="--share:{share / most:.0%}"></span></td><td>{share:.0%}</td></tr>'
        )
    start = max(range(len(use.blocks) - 1), key=lambda i: use.blocks[i] + use.blocks[i + 1])
    both = use.blocks[start] + use.blocks[start + 1]
    first = start * BLOCK + 1
    return f"""<h2>Where your time goes</h2>
<p>Moves {first} to {first + 2 * BLOCK - 1} take {both:.0%} of all the time you use.</p>
<table class="bars"><thead><tr><th>Moves</th><th colspan="2">Of your time</th></tr></thead>
<tbody>{rows}</tbody></table>"""


def _thinking(use: ClockUse) -> str:
    if not use.thinks:
        return ""
    rows = "".join(
        f'<tr><th scope="row">{_between(think)}</th><td>{think.moves}</td>'
        f"<td>{think.mistakes:.0%}</td></tr>"
        for think in use.thinks
    )
    quick, long = use.thinks[0], use.thinks[-1]
    if long.mistakes > 1.5 * quick.mistakes:
        text = (
            f"When you think for more than {_s(long.low)}, {long.mistakes:.0%} of your moves are "
            f"still clear mistakes. Hard positions take longer, so that is partly the position. "
            "But when two moves look equally good to you, play one of them and keep the time."
        )
    else:
        text = "Your long thinks don't go wrong more often than your quick moves. They pay off."
    return f"""<h2>What long thinks give you</h2>
<p>{text}</p>
<table class="thinks"><thead><tr><th>You thought for</th><th>Moves</th><th>Clear mistakes</th></tr>
</thead><tbody>{rows}</tbody></table>
<p class="count">From the moves right after the opening, which Stockfish has judged.</p>
<p><a class="button" href="practise.html#quick">Practise quick moves</a></p>"""


def _between(think: Think) -> str:
    if think.high is None:
        return f"{_short(think.low)} seconds or more"
    if not think.low:
        return f"less than {_short(think.high)} second{'' if think.high == 1 else 's'}"
    return f"{_short(think.low)} to {_short(think.high)} seconds"


def _slow(use: ClockUse) -> str:
    if not use.slow:
        return ""
    rows = "".join(map(_slow_row, use.slow))
    return f"""<h2>Positions you know but still think about</h2>
<p>You have had these at least five times in the last year. Decide on one answer at home, and
play it at once the next time. The <a href="practise.html#speed">Speed round</a> trains that.</p>
<ul class="slow">{rows}</ul>"""


def _slow_row(position: SlowPosition) -> str:
    ply = len(position.line)
    usual = numbered([position.move], ply)
    often = "every time" if position.chosen == position.times else f"in {position.chosen} of them"
    return (
        f"<li><b>{html.escape(numbered(position.line))}</b><br>As {position.colour.title()}, "
        f"{position.times} times, {_short(position.seconds)} seconds each time. "
        f"You played {html.escape(usual)} {often}.</li>"
    )
