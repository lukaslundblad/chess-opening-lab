"""Watches: the openings in which the Player follows what top players do.

A Watch is either one of the Player's Saved Openings, or a named opening such as "Catalan
Opening". A Master Game is in a Watch when it goes along with it for long enough, whatever
move order it took.
"""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from functools import cache
from importlib import resources
from typing import Any

import chess

from chess_opening_lab.games import Colour
from chess_opening_lab.positions import position_key

# A game is in a Saved Opening's Watch when its side made this many of the Player's moves.
# After 1.e4 e6 2.d4 d5 everyone still plays the same French.
MIN_OWN_MOVES = 3
# How far into a game its opening is compared.
MAX_PLIES = 40
# How many Model Games wait for the Player at a time, until they choose another number.
WAITING = 5
MAX_WAITING = 20


@dataclass(frozen=True)
class Watch:
    """`positions` holds the positions of its lines, each with the number of moves (plies)
    that lead to it. `start` is how many a game must share to be in it."""

    id: str
    name: str
    colour: Colour
    positions: Mapping[str, int] = field(repr=False)
    start: int = 0
    # How many lines of a Saved Opening go through each position.
    after: Mapping[str, int] = field(default_factory=dict, repr=False)

    @property
    def signature(self) -> str:
        """Changes when the lines do, because older games then have to be looked at again."""
        text = "\n".join(sorted(self.positions)) + f"\n{self.colour} {self.start}"
        return hashlib.sha256(text.encode()).hexdigest()[:12]

    def follows(self, keys: Sequence[str]) -> int:
        """How many moves (plies) a game goes along with the Watch, from the positions after
        each of its moves. 0 when it isn't in it."""
        deepest = 0
        for ply, key in enumerate(keys[:MAX_PLIES], start=1):
            if key in self.positions:
                deepest = ply
        return deepest if deepest >= self.start else 0


@dataclass(frozen=True)
class WatchList:
    watches: list[Watch]
    waiting: int = WAITING


def keys_of(moves: Iterable[str]) -> list[str]:
    """The position after each move (SAN), up to one that can't be played."""
    board = chess.Board()
    keys = []
    for san in moves:
        try:
            board.push_san(san)
        except ValueError:
            break
        keys.append(position_key(board))
    return keys


def saved_watch(opening: Mapping[str, Any]) -> Watch:
    """The Watch on a Saved Opening."""
    colour: Colour = opening["colour"]
    positions: dict[str, int] = {}
    after: Counter[str] = Counter()
    for line in opening["lines"]:
        keys = keys_of(line["moves"])
        after.update(keys)
        for ply, key in enumerate(keys, start=1):
            positions.setdefault(key, ply)
    # The ply of the Player's own third move.
    start = 2 * MIN_OWN_MOVES - (colour == "white")
    return Watch(opening["id"], opening["name"], colour, positions, start, after)


@cache
def _named_lines() -> tuple[tuple[str, tuple[str, ...]], ...]:
    text = (resources.files("chess_opening_lab") / "web" / "known-lines.tsv").read_text("utf-8")
    rows = (row.split("\t") for row in text.splitlines()[1:])
    return tuple(
        (name, tuple(word for word in pgn.split() if not word.endswith(".")))
        for _, name, pgn in rows
    )


def named_watch(name: str, colour: Colour) -> Watch | None:
    """The Watch on an opening from the list of Named Lines, with all its variations."""
    positions: dict[str, int] = {}
    for full, moves in _named_lines():
        if full == name or full.startswith((f"{name}: ", f"{name}, ")):
            positions.setdefault(keys_of(moves)[-1], len(moves))
    if not positions:
        return None
    return Watch(named_id(name, colour), name, colour, positions)


def named_id(name: str, colour: Colour) -> str:
    return f"{colour}:{name}"


def starting_watches(saved: Iterable[Mapping[str, Any]], names: Mapping[str, Colour]) -> list[Any]:
    """What is followed until the Player chooses: their Saved Openings, and `names`."""
    return [
        *({"opening": opening["id"]} for opening in saved),
        *({"name": name, "colour": colour} for name, colour in names.items()),
    ]


def resolve(
    chosen: Mapping[str, Any], saved: Iterable[Mapping[str, Any]], names: Mapping[str, Colour]
) -> WatchList:
    """The Watches from what the website stores: { watches, waiting }, both null until the
    Player has changed them. A Watch on an opening that is gone is left out."""
    by_id = {opening["id"]: opening for opening in saved}
    entries = chosen.get("watches")
    if entries is None:
        entries = starting_watches(by_id.values(), names)
    found = []
    for entry in entries:
        if "opening" in entry:
            opening = by_id.get(entry["opening"])
            watch = saved_watch(opening) if opening else None
        else:
            watch = named_watch(entry["name"], entry["colour"])
        if watch and watch.positions:
            found.append(watch)
    return WatchList(without_overlap(found), min(chosen.get("waiting") or WAITING, MAX_WAITING))


def without_overlap(watches: Sequence[Watch]) -> list[Watch]:
    """Two openings of the same colour can share positions, because 1.d4 e6 2.e4 is a French. A
    position then belongs to the opening that has more after it."""
    owners: dict[tuple[Colour, str], tuple[int, str]] = {}
    for watch in watches:
        for key, after in watch.after.items():
            place = (watch.colour, key)
            owners[place] = max(owners.get(place, (0, "")), (after, watch.id))
    return [
        replace(
            watch,
            positions={
                key: ply
                for key, ply in watch.positions.items()
                if (watch.colour, key) not in owners or owners[watch.colour, key][1] == watch.id
            },
        )
        for watch in watches
    ]
