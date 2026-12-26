from __future__ import annotations

from datetime import UTC, datetime, timedelta

from chess_opening_lab.frequent_openings import FrequentOpening, find_frequent_openings
from chess_opening_lab.games import Game
from chess_opening_lab.theory import BookExit
from chess_opening_lab.transition import GameAnalysis
from tests.conftest import FakeEvaluator, make_game

# make_game's Games ended at 1,700,000,000.
NOW = datetime.fromtimestamp(1_700_000_000, UTC) + timedelta(days=30)


def played(moves: str, count: int, colour: str = "black") -> list[Game]:
    return [
        make_game(moves, colour=colour, uuid=f"{colour} {moves} {i}", outcome="loss")
        for i in range(count)
    ]


def analysed(games: list[Game], theory_plies: int) -> list[GameAnalysis]:
    """Analyses of Games that left Theory after `theory_plies` moves."""
    return [
        GameAnalysis(g.uuid, BookExit(theory_plies, "player", (), 0, ""), 0.5, 0.5, 0.5)
        for g in games
    ]


def lines(openings: list[FrequentOpening]) -> dict[str, int]:
    return {" ".join(line.moves): line.games for o in openings for line in o.lines}


def test_a_line_goes_on_while_enough_games_share_it() -> None:
    games = (
        played("e4 e6 d4 d5 e5 c5 c3 Nc6", 5)
        + played("e4 e6 d4 d5 exd5 exd5 Nf3 Nf6", 6)
        + played("e4 e6 d4 d5 exd5 exd5 Bd3 Bd6", 4)
        + played("e4 c5 Nf3 d6", 4)
    )
    found = find_frequent_openings(games, analysed(games, 8), None, NOW)
    assert [(o.name, o.colour, o.games) for o in found] == [("French Defense", "black", 11)]
    assert lines(found) == {
        "e4 e6 d4 d5 exd5 exd5 Nf3 Nf6": 6,
        "e4 e6 d4 d5 e5 c5 c3 Nc6": 5,
    }


def test_a_line_stops_before_a_move_that_does_not_hold_up() -> None:
    games = played("e4 e5 Nf3 Nc6 Bc4 h6 d4 d6", 6)
    analyses = analysed(games, 4)  # 3...h6 isn't Theory
    before = "e4 e5 Nf3 Nc6 Bc4"
    bad = FakeEvaluator({f"{before} h6": 40, f"{before} Bc5": 10, f"{before} h6 d4 d6": -900})
    assert lines(find_frequent_openings(games, analyses, bad, NOW)) == {"e4 e5 Nf3 Nc6": 6}
    # Nearly as good as Stockfish's move, with every other move at 0.
    fine = FakeEvaluator({f"{before} h6": 29, f"{before} h6 d4 d6": -900})
    assert lines(find_frequent_openings(games, analyses, fine, NOW)) == {f"{before} h6 d4 d6": 6}
    # Without Stockfish only Theory holds up.
    assert lines(find_frequent_openings(games, analyses, None, NOW)) == {"e4 e5 Nf3 Nc6": 6}


def test_moves_are_judged_from_the_players_side() -> None:
    games = played("d4 d5 Bg5 h6 Bh4 c6", 5, "white")
    analyses = analysed(games, 0)
    after = "d4 d5 Bg5 h6 Bh4"
    good = {"d4": 900, "d4 d5 Bg5": 900}
    openings = find_frequent_openings(
        games, analyses, FakeEvaluator({**good, after: 900, "d4 d5 Bg5 h6 Bxh6": -900}), NOW
    )
    assert lines(openings) == {after: 5}
    openings = find_frequent_openings(games, analyses, FakeEvaluator({**good, after: -900}), NOW)
    assert lines(openings) == {"d4 d5 Bg5": 5}


def test_a_line_ends_with_the_player_and_is_listed_once() -> None:
    # Both of White's third moves are frequent, but only one has a frequent answer.
    games = (
        played("e4 e6 d4 d5 Nc3 Nf6", 5)
        + played("e4 e6 d4 d5 e5 c5", 3)
        + played("e4 e6 d4 d5 e5 Ne7", 3)
        + played("e4 e6 d4 d5", 1)
    )
    found = find_frequent_openings(games, analysed(games, 9), None, NOW)
    assert lines(found) == {"e4 e6 d4 d5 Nc3 Nf6": 5}
    # A single move of the Player's own is no opening yet.
    short = played("c4 e6", 9)
    assert find_frequent_openings(short, analysed(short, 9), None, NOW) == []


def test_only_games_from_the_last_year_count() -> None:
    games = played("e4 e6 d4 d5", 5)
    analyses = analysed(games, 9)
    assert find_frequent_openings(games, analyses, None, NOW)
    assert not find_frequent_openings(games, analyses, None, NOW + timedelta(days=400))


def test_an_opening_is_written_like_a_saved_one_with_stable_ids() -> None:
    games = (
        played("e4 e6 d4 d5 exd5 exd5 Nf3 Nf6", 6)
        + played("e4 e6 d4 d5 exd5 exd5 Nc3 Nf6", 5)
        + played("e4 e6 d3 d5", 5)
    )
    (opening,) = find_frequent_openings(games, analysed(games, 9), None, NOW)
    data = opening.to_dict()
    assert data["name"] == "French Defense" and data["games"] == 16
    # The name of a Variation that two lines share is given once.
    assert data["names"] == {"e4 e6 d4 d5 exd5": "Exchange Variation"}
    assert [line["name"] for line in data["lines"]] == ["", "", "King's Indian Attack"]
    ids = [data["id"], *(line["id"] for line in data["lines"])]
    assert len(set(ids)) == 4 and all(i.startswith("games-") for i in ids)
    assert opening.to_dict() == data


def test_the_same_name_by_another_move_order_says_which_one() -> None:
    games = (
        played("e4 e6 d4 d5 exd5 exd5 Nf3 Nf6", 6)
        + played("e4 e6 d4 d5 exd5 exd5 Nc3 Nf6", 5)
        + played("e4 e6 Nf3 d5 exd5 exd5 d4 Nf6", 5)
    )
    (opening,) = find_frequent_openings(games, analysed(games, 9), None, NOW)
    data = opening.to_dict()
    assert data["names"] == {"e4 e6 d4 d5 exd5": "Exchange Variation"}
    assert [line["name"] for line in data["lines"]] == ["", "", "Exchange Variation (2.Nf3)"]
