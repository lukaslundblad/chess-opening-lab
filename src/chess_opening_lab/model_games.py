"""Model Games: Master Games in the Player's Watches, picked a few at a time to go through.

Everything is kept in `top-games/` in the data folder: `pool.jsonl` has every Master Game found
in a Watch, `state.json` what has been looked through and which ones were picked, and `games/`
Stockfish's look at each picked one (see docs/adr/0021).
"""

from __future__ import annotations

import json
import math
import time
from collections import Counter
from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from importlib import resources
from pathlib import Path
from typing import Any

import chess
import httpx

from chess_opening_lab.broadcasts import Broadcasts, MasterGame, months_before, played_at
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.offline import NotCached
from chess_opening_lab.positions import position_key
from chess_opening_lab.theory import MIN_MASTER_GAMES, TheorySource, game_moves
from chess_opening_lab.watches import Watch, keys_of

# Weaker players than this aren't read at all.
MIN_RATING = 2300
# The player with the Player's colour in a Model Game, and their opponent, are at least this
# strong.
MODEL_RATING = 2500
OPPONENT_RATING = 2400
# With fewer games than this between such strong players, every game that was found in the Watch
# can become a Model Game, so that a rare opening doesn't run out of them.
FEW_MODELS = 30
# How many finished months are looked through for a new Watch.
MONTHS = 12
# A game shorter than this many moves (plies) was agreed drawn or lost by accident.
MIN_PLIES = 50
# After this many days in the queue, a game gives way to a better one that has just been played.
NEW_DAYS = 14
# How far into the Player's Games their positions are counted.
KNOWN_PLIES = 30
KNOWN_TIMES = 2
# A move that hardly any master plays counts as this many bits.
MAX_BITS = 4.0
# What a game is worth more when the Player follows the one who played it (see value).
FOLLOWED = 4.0
YEAR = timedelta(days=365)


@dataclass(frozen=True)
class Found:
    """A Master Game in a Watch. `follows` is how many moves (plies) they share."""

    game: MasterGame
    watch: str
    colour: Colour
    follows: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "watch": self.watch,
            "colour": self.colour,
            "follows": self.follows,
            **self.game.to_dict(),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Found:
        rest = {k: v for k, v in data.items() if k not in ("watch", "colour", "follows")}
        return cls(MasterGame.from_dict(rest), data["watch"], data["colour"], data["follows"])

    @property
    def model(self) -> str:
        """The player with the Player's colour."""
        return self.game.white if self.colour == "white" else self.game.black

    @property
    def rating(self) -> int:
        return self.game.white_rating if self.colour == "white" else self.game.black_rating

    @property
    def opponent_rating(self) -> int:
        return self.game.black_rating if self.colour == "white" else self.game.white_rating

    @property
    def score(self) -> float:
        """What the player with the Player's colour got: 1, 0.5 or 0."""
        if self.game.result == "1/2-1/2":
            return 0.5
        return float((self.game.result == "1-0") == (self.colour == "white"))


class TopGameStore:
    def __init__(self, data: Path) -> None:
        self._dir = data / "top-games"
        self._state = self._dir / "state.json"
        state = _read(self._state) or {}
        # Which Watches (by signature) every month and round has been looked through for.
        self.months: dict[str, list[str]] = state.get("months", {})
        self.rounds: dict[str, dict[str, Any]] = state.get("rounds", {})
        # The picked games: when, by id.
        self.picked: dict[str, int] = state.get("picked", {})
        # What the website said the last time it could be reached: the Watches that the Player
        # chose, their Saved Openings, and the Model Games they have been through.
        self.choice: dict[str, Any] = state.get("choice", {})
        self.pool: dict[tuple[str, str], Found] = {}
        pool = self._dir / "pool.jsonl"
        if pool.exists():
            for line in pool.read_text(encoding="utf-8").splitlines():
                self.add(Found.from_dict(json.loads(line)))

    def add(self, found: Found) -> None:
        self.pool[found.watch, found.game.id] = found

    def picks(self) -> dict[str, Found]:
        """The picked games by id, for the first Watch each is in."""
        found: dict[str, Found] = {}
        for entry in self.pool.values():
            if entry.game.id in self.picked:
                found.setdefault(entry.game.id, entry)
        return found

    def look(self, game_id: str) -> dict[str, Any] | None:
        """What Stockfish said about a picked game (see model_look.py)."""
        return _read(self._dir / "games" / f"{game_id}.json")

    def save_look(self, game_id: str, look: Mapping[str, Any]) -> None:
        _write(self._dir / "games" / f"{game_id}.json", json.dumps(look, separators=(",", ":")))

    def save(self) -> None:
        lines = [
            json.dumps(found.to_dict(), ensure_ascii=False, separators=(",", ":"))
            for _, found in sorted(self.pool.items())
        ]
        _write(self._dir / "pool.jsonl", "".join(line + "\n" for line in lines))
        state = {
            "months": self.months,
            "rounds": self.rounds,
            "picked": self.picked,
            "choice": self.choice,
        }
        _write(self._state, json.dumps(state, sort_keys=True, indent=1))


def _read(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return data


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


# ---------------------------------------------------------------------------------------
# Finding them


def refresh(
    store: TopGameStore,
    watches: Sequence[Watch],
    source: Broadcasts,
    now: datetime,
    *,
    max_seconds: float | None = None,
    clock: Callable[[], float] = time.monotonic,
    log: Callable[[str], None] = print,
) -> None:
    """Look through what Lichess has published since the last time: the newest rounds, and the
    months that a Watch hasn't been compared with yet. A month that is left when the time is up
    comes the next night."""
    start = clock()
    signatures = {watch.signature: watch for watch in watches}
    _drop_old(store, watches, now)

    def missing(done: Iterable[str]) -> list[Watch]:
        return [watch for signature, watch in signatures.items() if signature not in set(done)]

    def out_of_time() -> bool:
        return max_seconds is not None and clock() - start >= max_seconds

    def take(games: Iterable[MasterGame], among: Sequence[Watch]) -> int:
        count = 0
        for game in games:
            for found in find(game, among):
                store.add(found)
                count += 1
        return count

    try:
        for entry in source.finished_rounds():
            todo = missing(store.rounds.get(entry.id, {}).get("watches", []))
            if not todo or out_of_time():
                continue
            day = f"{datetime.fromtimestamp(entry.finished_at, UTC):%Y-%m-%d}"
            # A round's own date is sometimes the day its page was made.
            take((replace(g, date=day) for g in source.round(entry.id, MIN_RATING)), todo)
            store.rounds[entry.id] = {"at": entry.finished_at, "watches": list(signatures)}
        for month in months_before(now, MONTHS):
            todo = missing(store.months.get(month, []))
            if not todo or out_of_time():
                continue
            games = source.month(month, MIN_RATING)
            if games is None:
                continue
            log(f"{month}: {take(games, todo)} top games in the Watches.")
            store.months[month] = list(signatures)
    except httpx.HTTPError as error:
        log(f"Lichess's broadcasts stopped answering: {error}")


def _drop_old(store: TopGameStore, watches: Sequence[Watch], now: datetime) -> None:
    """Forget games of Watches that are gone, and ones from more than a year ago, except for
    the picked ones."""
    ids = {watch.id for watch in watches}
    since = now - YEAR - timedelta(days=31)
    store.pool = {
        key: found
        for key, found in store.pool.items()
        if found.game.id in store.picked or (found.watch in ids and played_at(found.game) >= since)
    }
    oldest = f"{since:%Y-%m}"
    store.months = {month: seen for month, seen in store.months.items() if month >= oldest}
    store.rounds = {
        key: entry for key, entry in store.rounds.items() if entry["at"] >= since.timestamp()
    }


def find(game: MasterGame, watches: Iterable[Watch]) -> list[Found]:
    """The Watches a game is in."""
    keys = keys_of(game.moves[:40])
    if len(keys) < min(len(game.moves), 40):
        return []  # a move that can't be played
    found = []
    for watch in watches:
        follows = watch.follows(keys)
        if follows:
            found.append(Found(game, watch.id, watch.colour, follows))
    return found


# ---------------------------------------------------------------------------------------
# Picking them


class Known:
    """The positions the Player has had in their Games of the last year, by colour."""

    def __init__(self, games: Iterable[Game], now: datetime) -> None:
        since = (now - YEAR).timestamp()
        self.positions: dict[Colour, Counter[str]] = {"white": Counter(), "black": Counter()}
        for game in games:
            if game.end_time < since:
                continue
            board_keys = _keys(game)
            self.positions[game.colour].update(set(board_keys))

    def depth(self, keys: Sequence[str], colour: Colour) -> int:
        """How many moves (plies) into a game the Player has been, at least KNOWN_TIMES times."""
        seen = self.positions[colour]
        return max((i for i, key in enumerate(keys, 1) if seen[key] >= KNOWN_TIMES), default=0)


def _keys(game: Game) -> list[str]:
    board = chess.Board()
    keys = []
    for move in game_moves(game)[:KNOWN_PLIES]:
        board.push(move)
        keys.append(position_key(board))
    return keys


class Rarity:
    """How special the moves are that a game shares with a Watch. Everyone takes back on d5 in
    the Exchange French, but few answer 3.Nd2 with 3...Nc6, so that says much more about whether
    a game is in the Player's line."""

    def __init__(self, masters: TheorySource | None) -> None:
        self._masters = masters
        self._bits: dict[tuple[str, str], float] = {}

    def of(self, found: Found) -> float:
        """The sum over the moves with the Player's colour, in bits: 1 for a move that half of
        the masters play, 2 for a quarter, and so on."""
        board = chess.Board()
        total = 0.0
        for ply, san in enumerate(found.game.moves[: found.follows]):
            if ply and board.turn == (found.colour == "white"):
                total += self._move(board, san)
            board.push_san(san)
        return total

    def _move(self, board: chess.Board, san: str) -> float:
        key = (position_key(board), san)
        if key not in self._bits:
            self._bits[key] = self._ask(board, board.parse_san(san).uci())
        return self._bits[key]

    def _ask(self, board: chess.Board, uci: str) -> float:
        if self._masters is None:
            return 0.5
        try:
            counts = self._masters.master_move_counts(board)
        except (httpx.HTTPError, NotCached, RuntimeError):
            self._masters = None
            return 0.5
        total = sum(counts.values())
        if total < MIN_MASTER_GAMES:
            return 0.5
        return min(MAX_BITS, -math.log2(max(counts.get(uci, 0), 1) / total))


def note_of(game_id: str) -> dict[str, Any] | None:
    """The comments someone wrote about a game by hand, if there are any."""
    path = resources.files("chess_opening_lab") / "model-notes" / f"{game_id}.json"
    if not path.is_file():
        return None
    note: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return note


def models(pool: Iterable[Found]) -> list[Found]:
    """The games that can become a Model Game. One with written comments always can."""
    pool = list(pool)
    strong = Counter(found.watch for found in pool if is_model(found))
    return [
        found
        for found in pool
        if is_model(found)
        or (strong[found.watch] < FEW_MODELS and len(found.game.moves) >= MIN_PLIES)
        or note_of(found.game.id)
    ]


def is_model(found: Found) -> bool:
    return (
        found.rating >= MODEL_RATING
        and found.opponent_rating >= OPPONENT_RATING
        and len(found.game.moves) >= MIN_PLIES
    )


def value(
    found: Found, known: Known, rarity: Rarity, now: datetime, followed: Collection[str] = ()
) -> float:
    """How much there is to learn from a game. Most of it is how special the moves are that it
    shares with the Player's lines. The rest is worth about a point each: how far the Player's
    Games go along with it, strong players, a good result, time to think, and a new game.
    A Followed Player is worth more than each of them, and written comments more than all."""
    keys = keys_of(found.game.moves[:KNOWN_PLIES])
    age = max(0, (now - played_at(found.game)).days)
    return (
        min(rarity.of(found), 10) / 2
        + found.follows / 10
        + min(known.depth(keys, found.colour), 16) / 6
        + min(found.rating - MODEL_RATING, 250) / 125
        + min(found.opponent_rating - OPPONENT_RATING, 300) / 200
        + {1.0: 1.5, 0.5: 0.3, 0.0: -1.0}[found.score]
        + thinking(found.game)
        + max(0.0, 1 - age / 365)
        + (1.0 if age <= NEW_DAYS else 0.0)
        + (FOLLOWED if found.model in followed else 0.0)
        + (10.0 if note_of(found.game.id) else 0.0)
    )


def thinking(game: MasterGame) -> float:
    """1 for a game with hours to think, 0.5 for rapid and 0 for blitz. Without clocks it is
    most often a long one."""
    minutes = game.clocks[0] / 60 if game.clocks else 90
    return 1.0 if minutes >= 45 else 0.5 if minutes >= 10 else 0.0


def pick(
    store: TopGameStore,
    watches: Sequence[Watch],
    waiting: int,
    seen: Collection[str],
    known: Known,
    rarity: Rarity,
    now: datetime,
    wishes: Collection[str] = (),
    followed: Collection[str] = (),
) -> list[Found]:
    """Pick the Player's `wishes`, and then games until `waiting` of them are waiting for the
    Player. The Watches take turns. When nothing is missing, at most one game that has waited
    long gives way to a new one, but never a wish. Of each player in
    `followed`, one game waits as long as there is one."""
    queue = [found for key, found in store.picks().items() if key not in seen]
    ids = [watch.id for watch in watches]
    # A Watch that was removed takes its games along.
    for found in queue:
        if found.watch not in ids:
            del store.picked[found.game.id]
    queue = [found for found in queue if found.watch in ids]

    def worth(found: Found) -> float:
        return value(found, known, rarity, now, followed)

    values = {
        found.game.id: worth(found)
        for found in models(store.pool.values())
        if found.game.id not in store.picked
    }
    stamp = int(now.timestamp())
    added: list[Found] = []

    def best(watch: str, since: datetime | None = None) -> Found | None:
        candidates = [
            found
            for found in store.pool.values()
            if found.watch == watch
            and found.game.id in values
            and found.game.id not in store.picked
            and (since is None or played_at(found.game) >= since)
        ]
        return max(
            candidates,
            key=lambda f: (values[f.game.id] - _sameness(f, [*queue]), f.game.id),
            default=None,
        )

    def add(found: Found) -> None:
        store.picked[found.game.id] = stamp
        queue.append(found)
        added.append(found)

    for wish in wishes:
        asked = next((f for (w, key), f in store.pool.items() if key == wish and w in ids), None)
        if asked is not None and wish not in store.picked and wish not in seen:
            add(asked)
    _make_room(store, queue, ids, waiting, wishes, best, worth)
    for name in followed:
        if not any(found.model == name for found in queue):
            theirs = [
                found
                for found in store.pool.values()
                if found.model == name
                and found.watch in ids
                and found.game.id in values
                and found.game.id not in store.picked
            ]
            chosen = max(theirs, key=lambda f: (values[f.game.id], f.game.id), default=None)
            kept = [f for f in queue if f.game.id in wishes or f.model in followed]
            if chosen and (len(queue) < waiting or _give_way(store, queue, kept, chosen, worth)):
                add(chosen)
    open_watches = list(ids)
    while len(queue) < waiting and open_watches:
        counts = Counter(found.watch for found in queue)
        watch = min(open_watches, key=lambda w: (counts[w], ids.index(w)))
        candidate = best(watch)
        if candidate is None:
            open_watches.remove(watch)
        else:
            add(candidate)
    if not added:
        _refresh_oldest(
            store, [found for found in queue if found.game.id not in wishes], best, add, now
        )
    return added


def _make_room(
    store: TopGameStore,
    queue: list[Found],
    ids: Sequence[str],
    waiting: int,
    wishes: Collection[str],
    best: Callable[[str], Found | None],
    worth: Callable[[Found], float],
) -> None:
    """A Watch that is new doesn't have to wait until the Player has been through the games of
    the others: the ones with the most of them give their least good ones back."""
    counts = Counter({watch: 0 for watch in ids})
    counts.update(found.watch for found in queue)
    hungry = [watch for watch in ids if best(watch) is not None]
    kept_free = 0
    while hungry and len(queue) + kept_free >= waiting:
        least = min(hungry, key=lambda watch: counts[watch])
        most = max(ids, key=lambda watch: counts[watch])
        spare = [f for f in queue if f.watch == most and f.game.id not in wishes]
        if counts[most] - counts[least] < 2 or not spare:
            return
        gone = min(spare, key=worth)
        queue.remove(gone)
        del store.picked[gone.game.id]
        counts[most] -= 1
        counts[least] += 1
        kept_free += 1


def _give_way(
    store: TopGameStore,
    queue: list[Found],
    kept: Sequence[Found],
    chosen: Found,
    worth: Callable[[Found], float],
) -> bool:
    """Take the least good game out of the queue for `chosen`, one of the same Watch if there is
    one. False when all of them are `kept`."""
    others = [found for found in queue if found not in kept]
    spare = [found for found in others if found.watch == chosen.watch] or others
    if not spare:
        return False
    gone = min(spare, key=worth)
    queue.remove(gone)
    del store.picked[gone.game.id]
    return True


def _refresh_oldest(
    store: TopGameStore,
    queue: list[Found],
    best: Callable[[str, datetime | None], Found | None],
    add: Callable[[Found], None],
    now: datetime,
) -> None:
    limit = now - timedelta(days=NEW_DAYS)
    old = [f for f in queue if store.picked[f.game.id] < limit.timestamp()]
    for found in sorted(old, key=lambda f: store.picked[f.game.id]):
        newer = best(found.watch, limit)
        if newer is not None:
            del store.picked[found.game.id]
            queue.remove(found)
            add(newer)
            return


def _sameness(found: Found, queue: Iterable[Found]) -> float:
    """How much a game repeats what is waiting already: the same line, or the same player."""
    out = 0.0
    for other in queue:
        if other.watch != found.watch:
            continue
        shared = 0
        for a, b in zip(other.game.moves, found.game.moves, strict=False):
            if a != b:
                break
            shared += 1
        out += min(shared, 16) / 5 + (1.0 if other.model == found.model else 0.0)
    return out
