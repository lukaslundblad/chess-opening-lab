from __future__ import annotations

import io
import json
import zipfile
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import chess
import httpx
import pytest

from chess_opening_lab.broadcasts import (
    MONTH_URL,
    Broadcasts,
    MasterGame,
    Round,
    full_name,
    months_before,
    read_games,
)
from chess_opening_lab.games import Game
from chess_opening_lab.model_comments import Commentator, material, short_name, standing
from chess_opening_lab.model_compare import OwnGames
from chess_opening_lab.model_games import (
    FEW_MODELS,
    Found,
    Known,
    Rarity,
    TopGameStore,
    find,
    models,
    note_of,
    pick,
    refresh,
)
from chess_opening_lab.model_look import Look, look_at
from chess_opening_lab.role_models import role_models
from chess_opening_lab.site_storage import read_site
from chess_opening_lab.top_games import (
    SEEN_KEPT,
    gone_through,
    read_choice,
    site_files,
    update_top_games,
    watches_of,
)
from chess_opening_lab.top_moves import file_name, move_tree, own_newest, rare_choices
from chess_opening_lab.watches import (
    MAX_WAITING,
    WAITING,
    WatchList,
    named_watch,
    resolve,
    saved_watch,
)
from tests.conftest import FakeEvaluator, FakeTheory

NOW = datetime(2026, 12, 27, tzinfo=UTC)
FRENCH = "e4 e6 d4 d5 exd5 exd5 Nf3 Nc6"
# Long enough to be picked: a French that goes on with quiet moves.
LONG = (
    FRENCH + " Bd3 Bd6 O-O Nge7 Re1 O-O c3 Bg4 Nbd2 Qd7 h3 Bh5 Qc2 Bg6 Bxg6 hxg6 Nf1 Rae8"
    " Bg5 f6 Bd2 g5 Ng3 g6 Re2 Kg7 Rae1 Rh8 Qb3 b6 Qa4 a6 b4 b5 Qb3 Nd8 a4 c6 axb5 axb5"
    " Ra1 Nf7 Ra7 Qe6"
)
SAVED = {
    "id": "saved-french",
    "name": "My French",
    "colour": "black",
    "lines": [{"moves": FRENCH.split()}],
}


def master_game(moves: str = LONG, game_id: str = "aaaaaaaa", **changes: Any) -> MasterGame:
    data: dict[str, Any] = {
        "id": game_id,
        "url": f"https://lichess.org/broadcast/-/-/r/{game_id}",
        "event": "Some Open",
        "date": "2026-12-01",
        "white": "Ann White",
        "black": "Bo Black",
        "white_rating": 2650,
        "black_rating": 2600,
        "white_title": "GM",
        "black_title": "GM",
        "result": "0-1",
        "time_control": "",
        "moves": moves,
        "clocks": [],
    }
    return MasterGame.from_dict(data | changes)


def own_game(moves: str, uuid: str, outcome: str = "win") -> Game:
    return Game(
        uuid=uuid,
        url=f"https://www.chess.com/game/live/{uuid}",
        end_time=int(NOW.timestamp()) - 86_400,
        time_class="blitz",
        time_control="180",
        rated=True,
        colour="black",
        opponent="Opponent",
        player_rating=1300,
        opponent_rating=1300,
        outcome=outcome,  # type: ignore[arg-type]
        pgn=moves,
    )


def found(game: MasterGame, watch: str = "saved-french") -> Found:
    return Found(game, watch, "black", 8)


def store_with(tmp_path: Path, *games: MasterGame) -> TopGameStore:
    store = TopGameStore(tmp_path)
    for game in games:
        store.add(found(game))
    return store


# ---------------------------------------------------------------------------------------
# Watches


def test_a_saved_opening_is_followed_in_any_move_order() -> None:
    watch = saved_watch(SAVED)
    assert [f.follows for f in find(master_game("e4 e6 d4 d5 exd5 exd5 Nf3 Nc6"), [watch])] == [8]
    # The same position, by way of 1.d4 e6 2.Nf3 d5 3.e4 Nc6 4.exd5 exd5.
    assert find(master_game("d4 e6 Nf3 d5 e4 Nc6 exd5 exd5 a3"), [watch])[0].follows == 8
    # Two of the Player's own moves are only a French, and a Sicilian isn't one at all.
    assert find(master_game("e4 e6 d4 d5 Nc3 Bb4"), [watch]) == []
    assert find(master_game("e4 c5 Nf3 d6"), [watch]) == []


def test_a_named_opening_has_all_its_variations() -> None:
    watch = named_watch("Catalan Opening", "white")
    assert watch is not None
    assert watch.id == "white:Catalan Opening"
    assert find(master_game("d4 Nf6 c4 e6 g3 d5 Bg2 dxc4"), [watch])
    assert find(master_game("d4 d5 c4 e6 Nc3"), [watch]) == []
    assert named_watch("No Such Opening", "white") is None


def test_the_watches_start_with_the_saved_openings_until_the_player_chooses() -> None:
    names = {"Catalan Opening": "white"}
    start = resolve({}, [SAVED], names)  # type: ignore[arg-type]
    assert [w.name for w in start.watches] == ["My French", "Catalan Opening"]
    assert start.waiting == WAITING
    chosen = {
        "watches": [{"opening": "gone"}, {"name": "French Defense", "colour": "black"}],
        "waiting": 99,
    }
    after = resolve(chosen, [SAVED], names)  # type: ignore[arg-type]
    assert [w.name for w in after.watches] == ["French Defense"]
    assert after.waiting == MAX_WAITING


def test_a_position_belongs_to_the_opening_with_more_lines_through_it() -> None:
    lines = [["d4", "e6", "e4", "d5", "exd5", "exd5"], ["d4", "f5", "g3", "Nf6"]]
    dutch = SAVED | {
        "id": "dutch",
        "name": "Dutch",
        "lines": [{"moves": moves} for moves in lines],
    }
    more = SAVED | {
        "lines": [
            {"moves": FRENCH.split()},
            {"moves": ["e4", "e6", "d4", "d5", "exd5", "exd5", "Bd3"]},
        ]
    }
    watches = resolve({}, [dutch, more], {}).watches
    assert [f.watch for f in find(master_game(), watches)] == ["saved-french"]


# ---------------------------------------------------------------------------------------
# Lichess's broadcasts

PGN = """[Event "Round 1"]
[BroadcastName "Some Open 2026"]
[White "White, Ann"]
[Black "Black, Bo"]
[Result "1-0"]
[WhiteElo "2650"]
[BlackElo "2600"]
[WhiteTitle "GM"]
[WhiteFideId "1"]
[BlackFideId "2"]
[UTCDate "2026.11.30"]
[GameURL "https://lichess.org/broadcast/some-open/round-1/abcd1234/AbCd1234"]

1. e4 {{ [%clk 1:30:00] }} 1... e6?! {{ [%clk 1:29:30] }} 2. d4 $1 {{ [%clk 1:29:00] }} 1-0

[Event "Computers"]
[White "Engine A"]
[Black "Engine B"]
[Result "1-0"]
[WhiteElo "3500"]
[BlackElo "3500"]

1. e4 e5 1-0

[Event "Not finished"]
[White "A"]
[Black "B"]
[Result "*"]
[WhiteElo "{rating}"]
[BlackElo "2600"]
[WhiteFideId "1"]
[BlackFideId "2"]

1. d4 *
"""


def test_only_finished_games_of_strong_people_are_read() -> None:
    [game] = read_games(PGN.format(rating=2700).splitlines(keepends=True), 2300)
    assert game.id == "AbCd1234"
    assert (game.white, game.black, game.date) == ("Ann White", "Bo Black", "2026-11-30")
    assert game.moves == ("e4", "e6", "d4")
    assert game.clocks == (5400, 5370, 5340)
    assert MasterGame.from_dict(json.loads(json.dumps(game.to_dict()))) == game
    assert list(read_games(PGN.format(rating=2700).splitlines(keepends=True), 2620)) == []


@pytest.mark.parametrize(
    "address",
    [
        "javascript:alert(1)//lichess.org/AbCd1234",
        "https://lichess.org.example.com/AbCd1234",
        "https://lichess.org/broadcast/a/b/AbCd1234?x=<b>",
        "https://lichess.org/broadcast/a/b/..",
        "",
    ],
)
def test_a_game_with_an_address_outside_lichess_is_left_out(address: str) -> None:
    text = PGN.format(rating=2700).replace(
        "https://lichess.org/broadcast/some-open/round-1/abcd1234/AbCd1234", address
    )
    assert list(read_games(text.splitlines(keepends=True), 2300)) == []


def test_names_are_turned_around() -> None:
    assert full_name("Carlsen, Magnus") == "Magnus Carlsen"
    assert full_name("Praggnanandhaa R") == "Praggnanandhaa R"
    assert short_name("Praggnanandhaa R") == "Praggnanandhaa"
    assert short_name("Magnus Carlsen") == "Carlsen"


def test_months_go_back_over_new_year() -> None:
    assert months_before(datetime(2026, 2, 3, tzinfo=UTC), 3) == ["2026-01", "2025-12", "2025-11"]


def answering(asked: list[str]) -> Broadcasts:
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as file:
        file.writestr("games.pgn", PGN.format(rating=2700))
    tournament = {
        "tour": {"tier": 5},
        "rounds": [{"id": "round001", "finishedAt": 1_798_000_000_000}, {"id": "round002"}],
    }
    small = {"tour": {"tier": 3}, "rounds": [{"id": "round003", "finishedAt": 1}]}

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request.url.path)
        if request.url.path.endswith("2026-11.pgn.zip"):
            return httpx.Response(200, content=archive.getvalue())
        if request.url.path.endswith(".zip"):
            return httpx.Response(404)
        if request.url.path.endswith(".pgn"):
            if asked.count(request.url.path) == 1:
                return httpx.Response(429)
            return httpx.Response(200, text=PGN.format(rating=2700))
        return httpx.Response(200, text=f"{json.dumps(tournament)}\n{json.dumps(small)}\n")

    client = httpx.Client(transport=httpx.MockTransport(answer))
    return Broadcasts(client, sleep=lambda _: None)


def test_months_and_rounds_come_from_lichess() -> None:
    asked: list[str] = []
    source = answering(asked)
    games = source.month("2026-11", 2300)
    assert games is not None
    assert [game.id for game in games] == ["AbCd1234"]
    assert source.month("2026-12", 2300) is None
    assert source.finished_rounds() == [Round("round001", 1_798_000_000)]
    # The first answer was that it asks too much, so it waited and asked again.
    assert [game.id for game in source.round("round001", 2300)] == ["AbCd1234"]
    assert MONTH_URL.format(month="2026-11").endswith(asked[0])


# ---------------------------------------------------------------------------------------
# Finding and picking


class Source:
    """Broadcasts of one month and one round, which remember what was asked for."""

    def __init__(self) -> None:
        self.asked: list[str] = []

    def month(self, month: str, min_rating: int) -> Iterator[MasterGame] | None:
        self.asked.append(month)
        return iter([master_game()]) if month == "2026-11" else iter([])

    def finished_rounds(self) -> list[Round]:
        return [Round("r1", int(datetime(2026, 12, 20, tzinfo=UTC).timestamp()))]

    def round(self, round_id: str, min_rating: int) -> list[MasterGame]:
        self.asked.append(round_id)
        return [master_game(game_id="bbbbbbbb", date="2026-10-01")]


def test_only_what_is_new_is_looked_through(tmp_path: Path) -> None:
    source = Source()
    store = TopGameStore(tmp_path)
    watches = [saved_watch(SAVED)]
    refresh(store, watches, source, NOW, log=lambda _: None)  # type: ignore[arg-type]
    assert len(source.asked) == 13
    store.save()
    store = TopGameStore(tmp_path)
    # A round's games were played on the day it ended, whatever its page says.
    dates = {f.game.id: f.game.date for f in store.pool.values()}
    assert dates == {"aaaaaaaa": "2026-12-01", "bbbbbbbb": "2026-12-20"}
    source.asked.clear()
    refresh(store, watches, source, NOW, log=lambda _: None)  # type: ignore[arg-type]
    assert source.asked == []
    # A new Watch makes everything be looked through again, and one that is gone loses its games.
    catalan = named_watch("Catalan Opening", "white")
    assert catalan is not None
    refresh(store, [catalan], source, NOW, log=lambda _: None)  # type: ignore[arg-type]
    assert len(source.asked) == 13
    assert store.pool == {}


def test_what_is_left_when_the_time_is_up_comes_the_next_night(tmp_path: Path) -> None:
    source = Source()
    store = TopGameStore(tmp_path)
    ticks = iter(range(100))
    refresh(
        store,
        [saved_watch(SAVED)],
        source,  # type: ignore[arg-type]
        NOW,
        max_seconds=4,
        clock=lambda: next(ticks),
        log=lambda _: None,
    )
    assert source.asked == ["r1", "2026-11", "2026-10"]
    assert set(store.months) == {"2026-11", "2026-10"}


def picked(store: TopGameStore, waiting: int = 5, seen: tuple[str, ...] = ()) -> list[str]:
    added = pick(store, [saved_watch(SAVED)], waiting, seen, Known([], NOW), Rarity(None), NOW)
    return [f.game.id for f in added]


def test_as_many_games_wait_as_the_player_wants(tmp_path: Path) -> None:
    names = [letter * 8 for letter in "abcdefg"]
    store = store_with(tmp_path, *(master_game(game_id=name) for name in names))
    first = picked(store, 3)
    assert len(first) == 3
    assert picked(store, 3) == []
    # The next one comes when one has been gone through.
    assert len(picked(store, 3, (first[0],))) == 1
    assert len(store.picked) == 4


def test_a_new_watch_gets_its_games_at_once(tmp_path: Path) -> None:
    store = TopGameStore(tmp_path)
    for letter in "abcdef":
        store.add(found(master_game(game_id=letter * 8)))
    french = saved_watch(SAVED)
    dutch = saved_watch(SAVED | {"id": "dutch", "name": "Dutch"})

    def update(watches: list[Any], wishes: tuple[str, ...] = ()) -> dict[str, int]:
        pick(store, watches, 5, (), Known([], NOW), Rarity(None), NOW, wishes)
        waiting = [entry.watch for entry in store.picks().values()]
        return {watch: waiting.count(watch) for watch in sorted(set(waiting))}

    assert update([french]) == {"saved-french": 5}
    wish = next(iter(store.picked))
    # Without a game of its own yet, it takes nobody's place.
    assert update([french, dutch], (wish,)) == {"saved-french": 5}
    for letter in "uvwxyz":
        store.add(found(master_game(game_id=letter * 8), "dutch"))
    assert update([french, dutch], (wish,)) == {"dutch": 2, "saved-french": 3}
    assert wish in store.picked
    before = set(store.picked)
    assert update([french, dutch], (wish,)) == {"dutch": 2, "saved-french": 3}
    assert set(store.picked) == before


def test_a_wish_comes_even_when_enough_games_wait(tmp_path: Path) -> None:
    names = [letter * 8 for letter in "abcdef"]
    old = [master_game(game_id=name, date="2026-10-01") for name in names]
    weak = master_game(game_id="weakweak", black_rating=2350)
    store = store_with(tmp_path, *old, weak)
    watches = [saved_watch(SAVED)]

    def update(wishes: list[str], seen: tuple[str, ...] = (), now: datetime = NOW) -> list[str]:
        known = Known([], now)
        added = pick(store, watches, 2, seen, known, Rarity(None), now, wishes)
        return [found.game.id for found in added]

    assert len(update([])) == 2
    wishes = ["weakweak", "notthere"]
    assert update(wishes) == ["weakweak"]
    assert update(wishes) == []
    # With three waiting, one gone through leaves enough.
    assert update(wishes, ("weakweak",)) == []
    # A new game takes the place of one that has waited long, but not of the wish.
    store.add(found(master_game(game_id="newnewne", date="2027-02-01")))
    for name in store.picked:
        store.picked[name] = 0 if name == "weakweak" else 1
    assert update(wishes, now=datetime(2027, 2, 5, tzinfo=UTC)) == ["newnewne"]
    assert "weakweak" in store.picked


def test_one_game_of_a_followed_player_always_waits(tmp_path: Path) -> None:
    others = [master_game(game_id=letter * 8) for letter in "abc"]
    theirs = [
        master_game(game_id=name, black="Fay Followed", result="1-0")
        for name in ("xxxxxxxx", "yyyyyyyy")
    ]
    store = store_with(tmp_path, *others, *theirs)
    watches = [saved_watch(SAVED)]

    def update(followed: tuple[str, ...], *seen: str, wishes: tuple[str, ...] = ()) -> list[str]:
        known = Known([], NOW)
        added = pick(store, watches, 2, seen, known, Rarity(None), NOW, wishes, followed)
        return [found.game.id for found in added]

    # Losses are picked last, until the Player follows the one who lost.
    assert not {"xxxxxxxx", "yyyyyyyy"} & set(update(()))
    assert update(("Fay Followed", "Not Here")) == ["yyyyyyyy"]
    assert len(store.picked) == 2
    assert update(("Fay Followed",)) == []
    # The next one comes after the first, and then there are no more.
    assert update(("Fay Followed",), "yyyyyyyy") == ["xxxxxxxx"]
    assert "Fay Followed" not in [
        store.pool["saved-french", key].model
        for key in update(("Fay Followed",), "xxxxxxxx", "yyyyyyyy")
    ]


def test_a_wish_does_not_give_way_to_a_followed_player(tmp_path: Path) -> None:
    store = store_with(
        tmp_path,
        master_game(game_id="aaaaaaaa"),
        master_game(game_id="xxxxxxxx", black="Fay Followed"),
    )
    known, rarity = Known([], NOW), Rarity(None)
    wishes = ["aaaaaaaa"]
    pick(store, [saved_watch(SAVED)], 1, (), known, rarity, NOW, wishes, ["Fay Followed"])
    assert list(store.picked) == ["aaaaaaaa"]


def test_short_or_weak_games_are_not_picked(tmp_path: Path) -> None:
    strong = [
        master_game(game_id=f"strong{i:02}", date="2024-01-01", result="1-0")
        for i in range(FEW_MODELS)
    ]
    store = store_with(
        tmp_path,
        *strong,
        master_game(FRENCH, "shortone"),
        master_game(game_id="weakmine", black_rating=2450),
        master_game(game_id="weakfoes", white_rating=2350),
        master_game(game_id="baRcYKhe", black_rating=2450),
    )
    possible = {found.game.id for found in models(store.pool.values())}
    # Written comments are worth more than a higher rating.
    assert possible == {game.id for game in strong} | {"baRcYKhe"}


def test_a_rare_opening_also_gets_games_of_weaker_masters(tmp_path: Path) -> None:
    store = store_with(
        tmp_path,
        master_game(FRENCH, "shortone"),
        master_game(game_id="weakmine", black_rating=2450),
        master_game(game_id="strongone"),
    )
    assert picked(store, 1) == ["strongone"]
    assert picked(store, 5) == ["weakmine"]


def test_a_short_game_with_written_comments_can_be_picked(tmp_path: Path) -> None:
    store = store_with(tmp_path, master_game(FRENCH, "shortone"), master_game(FRENCH, "gDMWxQzm"))
    assert picked(store, 5) == ["gDMWxQzm"]


def test_a_win_and_a_game_with_written_comments_come_first(tmp_path: Path) -> None:
    lost = master_game(game_id="lostgame", result="1-0")
    won = master_game(game_id="wongames")
    assert picked(store_with(tmp_path, lost, won), 1) == ["wongames"]
    noted = master_game(game_id="baRcYKhe", result="1-0")
    assert picked(store_with(tmp_path, noted, won), 1) == ["baRcYKhe"]


def test_a_game_that_has_waited_long_gives_way_to_a_new_one(tmp_path: Path) -> None:
    old = master_game(game_id="oldoldol", date="2026-11-01")
    new = master_game(game_id="newnewne", date="2026-12-26")
    store = store_with(tmp_path, old)
    assert picked(store, 1) == ["oldoldol"]
    store.add(found(new))
    assert picked(store, 1) == []
    store.picked["oldoldol"] -= 20 * 86_400
    assert picked(store, 1) == ["newnewne"]
    assert list(store.picked) == ["newnewne"]


def test_special_moves_say_more_than_common_ones() -> None:
    common = found(master_game("e4 e6 d4 d5 exd5 exd5"))
    masters = FakeTheory("e4 e6 d4 d5 exd5 exd5")
    special = FakeTheory("e4 e6 d4 d5 exd5 exd5")
    for counts in special.counts.values():
        counts["a7a6"] = 900
    assert Rarity(masters).of(common) == 0
    assert Rarity(special).of(common) > 5


def test_a_followed_player_stays_among_the_role_models() -> None:
    games = [
        master_game(game_id=f"{name}{n}".ljust(8, "x"), black=f"Player {name}")
        for name in "abcdefgh"
        for n in range(2 if name == "h" else 3)
    ]
    watch, pool = saved_watch(SAVED), [found(game) for game in games]

    def names(followed: tuple[str, ...]) -> list[str]:
        [group] = role_models(pool, [watch], Rarity(None), NOW, followed)
        return [player["name"] for player in group["players"]]

    assert names(()) == [f"Player {name}" for name in "abcdef"]
    assert names(("Player h", "Player a")) == [*names(()), "Player h"]


def test_role_models_play_the_same_lines_more_than_once() -> None:
    watch = saved_watch(SAVED)
    games = [
        master_game(game_id="aaaaaaaa"),
        master_game(game_id="bbbbbbbb", result="1/2-1/2", date="2026-12-10"),
        master_game(game_id="cccccccc", black="Once Only"),
        master_game(game_id="dddddddd", black="Too Weak", black_rating=2350),
        master_game(game_id="eeeeeeee", black="Too Weak", black_rating=2350),
        master_game(game_id="ffffffff", date="2025-01-01"),
    ]
    [group] = role_models([found(game) for game in games], [watch], Rarity(None), NOW)
    [player] = group["players"]
    assert (player["name"], player["games"], player["score"]) == ("Bo Black", 2, 0.75)
    assert {game["result"] for game in player["closest"]} == {"win", "draw"}
    assert player["also"] == []


# ---------------------------------------------------------------------------------------
# The Move Tree


def test_a_move_tree_has_every_move_and_joins_other_move_orders() -> None:
    watch = saved_watch(SAVED)
    games = [
        master_game(FRENCH + " Bd3 Bd6", "aaaaaaaa"),
        master_game("d4 e6 e4 d5 exd5 exd5 Nf3 Nf6", "bbbbbbbb", white_rating=2500),
        master_game(FRENCH, "cccccccc", date="2025-01-01"),
    ]
    own = OwnGames([own_game("1. e4 e6 2. d4 c5", "x", "loss")], NOW)
    tree = move_tree([found(game) for game in games], watch, own, NOW)
    assert tree is not None
    first, second = tree["games"]  # the strongest first, and none older than a year
    assert (first["id"], second["id"]) == ("aaaaaaaa", "bbbbbbbb")
    assert first["at"][0] == second["at"][0] == 1
    assert first["at"][3] == second["at"][3] > 1  # 1.e4 e6 2.d4 and 1.d4 e6 2.e4
    assert first["at"][1] == 0  # only one of them started with 1.e4
    assert first["at"][-1] == 0
    assert tree["start"] == FRENCH.split()[:7]
    assert tree["own"][str(first["at"][3])] == {"c5": [1, 0.0]}
    # After three of the Player's own moves, every game that goes on is in the pool.
    assert first["at"][4] in tree["before"]
    assert first["at"][6] not in tree["before"]
    assert move_tree([], watch, own, NOW) is None


def test_a_usual_move_that_no_top_player_chooses_is_a_difference() -> None:
    watch = saved_watch(SAVED)
    pool = [found(master_game(FRENCH, f"{i:08d}")) for i in range(12)]
    mine = "1. e4 e6 2. d4 d5 3. exd5 exd5 4. Nf3 "
    games = [own_game(mine + ("a6" if i else "Nc6"), str(i)) for i in range(5)]
    tree = move_tree(pool, watch, OwnGames(games, NOW), NOW)
    assert tree is not None
    [difference] = tree["differences"]
    assert difference == {
        "moves": FRENCH.split()[:7],
        "you": ["a6", 4, 5],
        "youTop": 0,
        "top": ["Nc6", 12, 12],
        "score": 1.0,
    }
    # The same move as they play, or too few games of theirs, is none.
    same = OwnGames([own_game(mine + "Nc6", str(i)) for i in range(5)], NOW)
    for fewer, played in ((pool, same), (pool[:9], OwnGames(games, NOW))):
        tree = move_tree(fewer, watch, played, NOW)
        assert tree is not None
        assert tree["differences"] == []


def test_a_move_that_few_top_players_chose_is_called_rare() -> None:
    pool = [found(master_game(f"{FRENCH} Bb5 Bd6", f"common{i:02}")) for i in range(12)]
    pool.append(found(master_game(f"{FRENCH} h3 Bd6", "oddgame1")))
    tree = move_tree(pool, saved_watch(SAVED), OwnGames([], NOW), NOW)
    assert tree is not None
    said = rare_choices(tree)
    assert dict(said) == {
        "oddgame1": {
            8: "A rare choice: none of the 12 other top games here had it."
            " The usual move is 5.Bb5 (100%)."
        }
    }
    few = move_tree([*pool[:5], pool[-1]], saved_watch(SAVED), OwnGames([], NOW), NOW)
    assert few is not None
    assert rare_choices(few) == {}


def test_the_players_newest_games_say_where_they_left_the_top_players() -> None:
    watch = saved_watch(SAVED)
    pool = [found(master_game(FRENCH + " Bb5 Bd6"))]
    games = [
        own_game("1. d4 e6 2. e4 d5 3. exd5 exd5 4. Nf3 Nc6 5. Bb5 a6", "mine"),
        own_game("1. e4 e6 2. d4 d5 3. exd5 exd5 4. Nf3 Nc6 5. Bb5 Bd6", "end"),
        # It left before it was in the opening, so the pool can't say anything about it.
        own_game("1. e4 e6 2. d4 d5 3. e5 c5", "early"),
        own_game("1. d4 d5", "other"),
    ]
    mine, end = own_newest(games, pool, watch, NOW)
    assert (mine["same"], mine["next"]) == (9, "a6")
    assert mine["moves"] == FRENCH + " Bb5"  # the way that the top players took
    assert (end["same"], end["next"]) == (10, None)
    assert own_newest(games, [], watch, NOW) == []


# ---------------------------------------------------------------------------------------
# The comments


def comments(
    moves: str = LONG,
    evaluator: FakeEvaluator | None = None,
    own: list[Game] | None = None,
    **changes: Any,
) -> dict[str, Any]:
    game = master_game(moves, **changes)
    look = look_at(game.moves, evaluator or FakeEvaluator())
    look = Look.from_dict(game.moves, json.loads(json.dumps(look.to_dict())))
    return Commentator(found(game), look, saved_watch(SAVED), OwnGames(own or [], NOW)).comments()


def test_every_move_has_a_comment_or_an_empty_one() -> None:
    said = comments()
    assert set(said["notes"]) == {str(ply) for ply in range(len(LONG.split()))}
    assert "trades pawns on d5" in said["notes"]["4"]["text"]
    assert len(said["scores"]) == len(said["moves"]) + 1
    assert said["written"] is False
    assert "Black" in said["intro"][0]


def test_a_comment_leaves_out_what_the_game_contradicts_or_says_twice() -> None:
    notes = comments("e4 c6 d4 d5 e5 Bf5 Nf3 e6")["notes"]
    # 1.e4 doesn't stop ...d5, which is played two moves later.
    assert "d5" not in notes["0"]["text"].split("controls")[0]
    assert "prepares d5" in notes["1"]["text"]
    assert "controls" not in notes["1"]["text"]


def test_a_comment_says_when_a_piece_was_in_danger() -> None:
    notes = comments("e4 Nf6 e5 Nd5 c4 Nb6 d4 d6 Bf4 dxe5 Bxe5 f6 Bg3")["notes"]
    assert notes["3"]["text"].startswith("It takes the knight out of danger")
    assert notes["12"]["text"].startswith("It takes the bishop out of danger")
    # The pawn on d5 had nothing behind it, and is guarded only once in the words.
    guarded = comments("e4 d5 Nc3 Nf6 d3 e6")["notes"]["4"]["text"]
    assert guarded.count("e4") == 1


def test_a_mistake_is_explained_with_the_better_line() -> None:
    # After 5.Bd3 White's position is lost, and before it was equal.
    evaluator = FakeEvaluator({f"{FRENCH} Bd3": -600})
    said = comments(evaluator=evaluator)
    assert said["kinds"][8] == "mistake"
    note = said["notes"]["8"]
    assert "White's expected score falls from 50% to 10%" in note["text"]
    assert note["line"]["from"] == 8
    assert 8 in said["keys"]


def test_the_players_own_usual_move_is_compared() -> None:
    other = FRENCH.rsplit(" ", 1)[0] + " Bd6"
    games = [own_game(other, f"g{i}", "loss" if i else "win") for i in range(4)]
    note = comments(own=games)["notes"]["7"]
    assert "4...Bd6" in note["you"]
    assert "25%" in note["you"]
    same = [own_game(f"{FRENCH} Be2", f"g{i}") for i in range(4)]
    said = comments(own=same)
    assert said["known"] == 8
    assert "you had this position 4 times" in said["notes"]["7"]["way"]


def test_hand_written_comments_take_the_place_of_the_rules() -> None:
    folder = Path(__file__).parent.parent / "src" / "chess_opening_lab" / "model-notes"
    names = [path.stem for path in folder.glob("*.json")]
    assert names
    for name in names:
        note = note_of(name)
        assert note is not None
        assert note["intro"]
        assert note["lessons"]
        assert note["moves"]
        assert all(ply.isdigit() and text.strip() for ply, text in note["moves"].items())
        # They are in the public code, so nothing in them may be about the Player.
        assert "laselu" not in json.dumps(note).lower()
    said = comments(game_id="baRcYKhe")
    note = note_of("baRcYKhe")
    assert note is not None
    assert said["written"] is True
    assert said["notes"]["7"]["text"].startswith(note["moves"]["7"])
    assert said["lessons"][: len(note["lessons"])] == note["lessons"]
    assert note_of("not-there") is None


def test_words_for_what_a_position_and_a_line_are_worth() -> None:
    assert standing(0.5, "Ann", "Bo") == "the position is about equal"
    assert standing(0.2, "Ann", "Bo") == "Bo is clearly better"
    assert standing(0.95, "Ann", "Bo") == "Ann is winning"
    board = chess.Board("rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2")
    assert material(board, ["e4d5", "a7a6"]) == (1, "a pawn")


# ---------------------------------------------------------------------------------------
# The nightly step and the files of the website


def test_the_nightly_step_fills_the_website(tmp_path: Path) -> None:
    store = TopGameStore(tmp_path)
    watches = WatchList([saved_watch(SAVED)], 2)
    said: list[str] = []
    update_top_games(
        store,
        watches,
        [],
        [],
        FakeEvaluator(),
        None,
        NOW,
        source=Source(),  # type: ignore[arg-type]
        log=said.append,
    )
    assert "Picked 2 new Model Games." in said
    files = site_files(TopGameStore(tmp_path), watches, [], None, NOW, {"Catalan Opening": "white"})
    index = files["top-games.json"]
    assert {game["id"] for game in index["games"]} == {"aaaaaaaa", "bbbbbbbb"}
    assert index["games"][0]["outcome"] == "win"
    assert index["games"][0]["names"] == ["White", "Black"]
    assert index["watches"][0]["found"] == 2
    tree = file_name(watches.watches[0])
    assert index["watches"][0]["tree"] == tree
    assert index["watches"][0]["start"] == files[tree]["start"]
    assert len(files[tree]["games"]) == 2
    assert index["starting"] == [{"name": "Catalan Opening", "colour": "white"}]
    assert index["players"][0]["players"][0]["name"] == "Bo Black"
    assert files["model-aaaaaaaa.json"]["moves"] == LONG.split()


def test_the_strongest_games_of_the_last_weeks_are_listed(tmp_path: Path) -> None:
    days = [NOW - timedelta(days=n) for n in (1, 2, 40)]
    store = store_with(
        tmp_path,
        master_game(game_id="aaaaaaaa", date=f"{days[0]:%Y-%m-%d}"),
        master_game(game_id="bbbbbbbb", date=f"{days[1]:%Y-%m-%d}", white_rating=2700),
        master_game(game_id="cccccccc", date=f"{days[2]:%Y-%m-%d}", white_rating=2800),
    )
    files = site_files(store, WatchList([saved_watch(SAVED)]), [], None, NOW)
    recent = files["top-games.json"]["watches"][0]["recent"]
    assert recent["found"] == 2
    assert [game["id"] for game in recent["strongest"]] == ["bbbbbbbb", "aaaaaaaa"]


def test_a_look_that_takes_too_long_waits_for_the_next_night(tmp_path: Path) -> None:
    store = store_with(tmp_path, master_game())
    watches = WatchList([saved_watch(SAVED)], 1)
    update_top_games(
        store, watches, [], [], FakeEvaluator(), None, NOW, max_seconds=0, log=lambda _: None
    )
    assert store.look("aaaaaaaa") is None
    # The website only shows games that are ready.
    assert site_files(store, watches, [], None, NOW)["top-games.json"]["games"] == []


def test_only_the_last_games_gone_through_stay(tmp_path: Path) -> None:
    names = [f"{i:08d}" for i in range(SEEN_KEPT + 2)]
    store = store_with(tmp_path, *(master_game(FRENCH, name) for name in names))
    look = look_at(FRENCH.split(), FakeEvaluator()).to_dict()
    for i, name in enumerate(names):
        store.picked[name] = i
        store.save_look(name, look)
    store.choice = {"seen": names}
    files = site_files(store, WatchList([saved_watch(SAVED)]), [], None, NOW)
    kept = {game["id"] for game in files["top-games.json"]["games"]}
    assert kept == set(names[2:])
    assert all(game["seen"] for game in files["top-games.json"]["games"])


def answer_site(monkeypatch: pytest.MonkeyPatch, answers: dict[str, Any]) -> None:
    def answer(url: str, **_: Any) -> httpx.Response:
        name = url.rsplit("/", 1)[1]
        status = 200 if name in answers else 500
        body = answers.get(name, {})
        return httpx.Response(status, json=body, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", answer)


def test_the_choice_is_read_from_the_website(monkeypatch: pytest.MonkeyPatch) -> None:
    answers = {
        "watches": {"watches": None, "waiting": None},
        "openings": {"openings": [SAVED], "removed": []},
        "practice": {"log": {"model:aaaaaaaa": {}, "win:b": {}}},
    }
    answer_site(monkeypatch, answers)
    choice = read_choice("https://site.example")
    assert choice is not None
    assert choice["seen"] == ["aaaaaaaa"]
    assert [w.name for w in watches_of(choice, {}).watches] == ["My French"]
    assert choice["wishes"] == choice["players"] == []  # the website may not know them yet
    answers["wishes"] = {"games": ["bbbbbbbb"]}
    answers["players"] = {"names": ["Ann Example"]}
    choice = read_choice("https://site.example")
    assert choice is not None
    assert choice["wishes"] == ["bbbbbbbb"]
    assert choice["players"] == ["Ann Example"]
    # With a part missing, nothing is changed.
    del answers["practice"]
    assert read_choice("https://site.example") is None
    assert gone_through({"model:x": 1, "mistake:y": 1}) == {"x"}


def test_an_answer_that_is_no_object_is_left_out(monkeypatch: pytest.MonkeyPatch) -> None:
    answer_site(monkeypatch, {"watches": ["not", "one"]})
    assert read_site("https://site.example", "watches") is None
