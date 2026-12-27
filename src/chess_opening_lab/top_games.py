"""The nightly step for Model Games, and what the website gets from it."""

from __future__ import annotations

import time
from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from datetime import datetime, timedelta
from typing import Any

from chess_opening_lab.broadcasts import Broadcasts, played_at
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.model_comments import Commentator, short_name
from chess_opening_lab.model_compare import OwnGames
from chess_opening_lab.model_games import (
    NEW_DAYS,
    Found,
    Known,
    Rarity,
    TopGameStore,
    pick,
    refresh,
)
from chess_opening_lab.model_look import Look, look_at
from chess_opening_lab.plan_differences import plans
from chess_opening_lab.role_models import role_models
from chess_opening_lab.site_storage import read_site
from chess_opening_lab.theory import TheorySource
from chess_opening_lab.top_moves import file_name, move_tree, own_newest, rare_choices
from chess_opening_lab.watches import Watch, WatchList, resolve

LOG_PREFIX = "model:"
# How many Model Games stay on the website after the Player has been through them.
SEEN_KEPT = 60
SHOWN_RECENT = 5


def gone_through(log: Mapping[str, Any]) -> set[str]:
    """The ids of the Model Games in the Practice Log."""
    return {key.removeprefix(LOG_PREFIX) for key in log if key.startswith(LOG_PREFIX)}


def read_choice(site: str, password_hash: str = "") -> dict[str, Any] | None:
    """What the Player chose on the website, or None when a part of it can't be reached: with
    half of it, the games of an opening would be thrown away."""
    chosen = read_site(site, "watches", password_hash)
    openings = read_site(site, "openings", password_hash)
    log = read_site(site, "practice", password_hash)
    wishes = read_site(site, "wishes", password_hash)
    players = read_site(site, "players", password_hash)
    if chosen is None or openings is None or log is None:
        return None
    return {
        "watches": chosen.get("watches"),
        "waiting": chosen.get("waiting"),
        "openings": openings.get("openings", []),
        "seen": sorted(gone_through(log.get("log", {}))),
        "wishes": (wishes or {}).get("games", []),
        "players": (players or {}).get("names", []),
    }


def watches_of(choice: Mapping[str, Any], names: Mapping[str, Colour]) -> WatchList:
    return resolve(choice, choice.get("openings", []), names)


def update_top_games(
    store: TopGameStore,
    watch_list: WatchList,
    games: Iterable[Game],
    seen: Collection[str],
    evaluator: Evaluator,
    masters: TheorySource | None,
    now: datetime,
    *,
    wishes: Collection[str] = (),
    source: Broadcasts | None = None,
    max_seconds: float | None = None,
    checkpoint: Callable[[], None] = lambda: None,
    log: Callable[[str], None] = print,
) -> None:
    """Find new Master Games in the Watches (not without a `source`), fill up the ones that wait
    for the Player, and let Stockfish look at each."""
    start = time.monotonic()
    watches = watch_list.watches
    if source is not None:
        refresh(store, watches, source, now, max_seconds=max_seconds, log=log)
        store.save()
    rarity = Rarity(masters)
    known = Known(games, now)
    followed = store.choice.get("players", [])
    added = pick(store, watches, watch_list.waiting, seen, known, rarity, now, wishes, followed)
    store.save()
    log(f"Picked {len(added)} new Model Games.")
    # What the Player asked for is ready first.
    for game_id, found in sorted(store.picks().items(), key=lambda item: item[0] not in wishes):
        if store.look(game_id) is not None:
            continue
        if max_seconds is not None and time.monotonic() - start >= 2 * max_seconds:
            log("The other games wait for the next night.")
            break
        store.save_look(game_id, look_at(found.game.moves, evaluator).to_dict())
        checkpoint()


def _order(entry: Mapping[str, Any]) -> tuple[bool, bool, bool, int, str]:
    """What the Player asked for comes first, then the games of Followed Players, and then the
    ones with written comments."""
    asked, followed, written = entry["wished"], entry["followed"], entry["written"]
    return not asked, not followed, not written, entry["picked"], entry["id"]


def _recent(pool: Iterable[Found], watch: Watch, now: datetime) -> dict[str, Any]:
    """How many games of the last weeks are in a Watch, and the strongest of them."""
    since = now - timedelta(days=NEW_DAYS)
    games = [f for f in pool if f.watch == watch.id and played_at(f.game) >= since]
    games.sort(key=lambda f: (-f.rating - f.opponent_rating, f.game.id))
    return {
        "days": NEW_DAYS,
        "found": len(games),
        "strongest": [
            {
                "id": found.game.id,
                "white": found.game.white,
                "black": found.game.black,
                "ratings": [found.game.white_rating, found.game.black_rating],
                "score": found.score,
                "date": found.game.date,
                "url": found.game.url,
            }
            for found in games[:SHOWN_RECENT]
        ],
    }


def site_files(
    store: TopGameStore,
    watch_list: WatchList,
    games: Sequence[Game],
    masters: TheorySource | None,
    now: datetime,
    names: Mapping[str, Colour] | None = None,
) -> dict[str, Any]:
    """The files of the website, by name: `top-games.json` with the lists, one for each
    Model Game with its comments, and one for the Move Tree of each Watch. Of the games that the
    Player has been through, the last ones stay. `names` are the openings that are watched until
    the Player chooses."""
    names = names or {}
    own = OwnGames(games, now)
    watches = {watch.id: watch for watch in watch_list.watches}
    files: dict[str, Any] = {}
    trees = {}
    rare = {}
    for one in watch_list.watches:
        tree = move_tree(store.pool.values(), one, own, now)
        if tree:
            files[file_name(one)] = trees[one.id] = tree
            rare[one.id] = rare_choices(tree)
    listed = []
    picks = store.picks()
    followed = store.choice.get("players", [])
    seen = [key for key in store.choice.get("seen", []) if key in picks]
    seen.sort(key=lambda key: -store.picked[key])
    old = set(seen[SEEN_KEPT:])
    for game_id, found in picks.items():
        if game_id in old:
            continue
        look = store.look(game_id)
        watch = watches.get(found.watch)
        if look is None or watch is None:
            continue
        game = found.game
        comments = Commentator(found, Look.from_dict(game.moves, look), watch, own).comments()
        for ply, said in rare.get(found.watch, {}).get(game_id, {}).items():
            comments["notes"][str(ply)]["rare"] = said
        about = {
            "id": game_id,
            "watch": watch.id,
            "opening": watch.name,
            "colour": found.colour,
            "white": game.white,
            "black": game.black,
            "ratings": [game.white_rating, game.black_rating],
            "model": short_name(found.model),
            "names": [short_name(game.white), short_name(game.black)],
            "outcome": {1.0: "win", 0.5: "draw", 0.0: "loss"}[found.score],
            "event": game.event,
            "date": game.date,
            "url": game.url,
            "picked": store.picked[game_id],
            "length": len(game.moves),
            "known": comments["known"],
            "written": comments["written"],
            "seen": game_id in seen,
            "wished": game_id in store.choice.get("wishes", []),
            "followed": found.model in followed,
        }
        files[f"model-{game_id}.json"] = {**about, **comments}
        listed.append(about)
    listed.sort(key=_order)
    files["top-games.json"] = {
        "games": listed,
        "watches": [
            {
                "id": watch.id,
                "name": watch.name,
                "colour": watch.colour,
                "found": sum(1 for f in store.pool.values() if f.watch == watch.id),
                "tree": file_name(watch) if watch.id in trees else None,
                "start": trees.get(watch.id, {}).get("start", []),
                "differences": trees.get(watch.id, {}).get("differences", []),
                "mine": own_newest(games, store.pool.values(), watch, now)
                if watch.id in trees
                else [],
                "recent": _recent(store.pool.values(), watch, now),
                "plans": plans(store.pool.values(), games, watch, now),
            }
            for watch in watch_list.watches
        ],
        "waiting": watch_list.waiting,
        "starting": [{"name": name, "colour": colour} for name, colour in names.items()],
        "players": role_models(
            store.pool.values(), watch_list.watches, Rarity(masters), now, followed
        ),
    }
    return files
