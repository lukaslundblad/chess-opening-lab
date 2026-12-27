"""Role Models: the top players who most often play the lines of the Player's Watches."""

from __future__ import annotations

from collections import Counter
from collections.abc import Collection, Iterable, Sequence
from datetime import datetime
from typing import Any

from chess_opening_lab.broadcasts import played_at
from chess_opening_lab.model_games import YEAR, Found, Rarity
from chess_opening_lab.watches import Watch

STRONG = 2400
MIN_GAMES = 2
# Someone who also plays another of the Player's openings, with the same colour, counts for more.
SHARED_BONUS = 1.5
SHOWN = 6
SHOWN_GAMES = 5


def role_models(
    pool: Iterable[Found],
    watches: Sequence[Watch],
    rarity: Rarity,
    now: datetime,
    followed: Collection[str] = (),
) -> list[dict[str, Any]]:
    """For each Watch, the players with the Player's colour who were in it most in the last year.
    Every game counts for how special the moves are that it shares with the Player's lines, so
    that someone with the same rare answer comes before someone who only plays a French. So does
    someone who shares two openings with the Player. The ones in `followed` are always listed."""
    order = {watch.id: watch for watch in watches}
    groups: dict[tuple[str, str], list[Found]] = {}
    everywhere: dict[str, Counter[str]] = {}
    for found in pool:
        if found.watch not in order or played_at(found.game) < now - YEAR:
            continue
        groups.setdefault((found.watch, found.model), []).append(found)
        everywhere.setdefault(found.model, Counter())[found.watch] += 1
    out = []
    for watch in watches:
        rows = []
        for (watch_id, name), games in groups.items():
            if watch_id != watch.id or len(games) < MIN_GAMES:
                continue
            games.sort(key=lambda f: (played_at(f.game), f.game.id), reverse=True)
            if games[0].rating < STRONG:
                continue
            likeness = {f.game.id: rarity.of(f) for f in games}
            colours = [order[w].colour for w in everywhere[name] if w != watch.id]
            bonus = SHARED_BONUS if watch.colour in colours else 1.0
            rows.append((bonus * sum(likeness.values()), name, games, likeness))
        rows.sort(key=lambda row: (-row[0], row[1]))
        shown = [*rows[:SHOWN], *(row for row in rows[SHOWN:] if row[1] in followed)]
        out.append(
            {
                "watch": watch.id,
                "players": [
                    _player(name, games, likeness, everywhere[name], order)
                    for _, name, games, likeness in shown
                ],
            }
        )
    return out


def _player(
    name: str,
    games: list[Found],
    likeness: dict[str, float],
    everywhere: Counter[str],
    watches: dict[str, Watch],
) -> dict[str, Any]:
    closest = sorted(games, key=lambda f: -likeness[f.game.id])[:SHOWN_GAMES]
    return {
        "name": name,
        "rating": games[0].rating,
        "games": len(games),
        "score": round(sum(f.score for f in games) / len(games), 3),
        "also": [
            {"name": watches[w].name, "games": n}
            for w, n in everywhere.most_common()
            if w != games[0].watch
        ],
        "closest": [
            {
                "id": f.game.id,
                "url": f.game.url,
                "opponent": f.game.black if f.colour == "white" else f.game.white,
                "date": f.game.date,
                "result": {1.0: "win", 0.5: "draw", 0.0: "loss"}[f.score],
                "moves": " ".join(f.game.moves[: max(f.follows, 6)]),
            }
            for f in closest
        ],
    }
