from __future__ import annotations

import io

import chess.pgn

from chess_opening_lab.study import (
    drill_pgn,
    lichess_analysis_url,
    numbered,
    opening_name,
    youtube_search_url,
)
from tests.conftest import make_game


def with_eco(uuid: str, slug: str) -> object:
    game = make_game("", uuid=uuid)
    pgn = f'[ECOUrl "https://www.chess.com/openings/{slug}"]\n\n1. d4 *'
    return type(game)(**{**game.__dict__, "pgn": pgn})


def test_opening_name_is_most_common_family() -> None:
    games = [
        with_eco("a", "Catalan-Opening-Open-Defense-5.Qa4"),
        with_eco("b", "Catalan-Opening-Open-Defense-5.Nf3-Be7"),
        with_eco("c", "Queens-Gambit-Declined-3.Nc3"),
    ]
    slav = [with_eco("d", "Slav-Defense-Modern-Line...4.g3-Bf5")]
    assert opening_name(slav) == "Slav Defense Modern Line"  # type: ignore[arg-type]
    assert opening_name(games) == "Catalan Opening Open Defense"  # type: ignore[arg-type]
    assert opening_name([make_game("")]) is None


def test_numbered_and_links() -> None:
    sans = ["d4", "d5", "c4"]
    assert numbered(sans) == "1.d4 d5 2.c4"
    assert lichess_analysis_url(sans) == (
        "https://lichess.org/analysis/standard/"
        "rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR_b_KQkq_-_0_2"
    )
    assert youtube_search_url("Queens Gambit", sans) == (
        "https://www.youtube.com/results?search_query=Queens+Gambit+1.d4+d5+2.c4+plans+ideas"
    )


def test_drill_pgn_has_line_and_distinct_master_continuations() -> None:
    pgn = drill_pgn(
        "Problem Line 1",
        ["d4", "d5", "c4", "dxc4"],
        [["e2e3", "g8f6"], ["e2e3", "e7e5"], ["g1f3", "g8f6"], ["e2e4"]],
    )
    game = chess.pgn.read_game(io.StringIO(pgn))
    assert game is not None
    assert game.headers["Event"] == "Problem Line 1"
    node: chess.pgn.GameNode = game
    for _ in range(4):
        node = node.variations[0]
    assert [v.san() for v in node.variations] == ["e3", "Nf3", "e4"]


def test_numbered_from_a_later_ply() -> None:
    assert numbered(["cxd4", "Qxd4", "Nc6"], start_ply=3) == "2...cxd4 3.Qxd4 Nc6"
    assert numbered(["c4", "cxd4"], start_ply=2) == "2.c4 cxd4"


def test_drill_pgn_adds_the_players_own_exit_and_best_line() -> None:
    pgn = drill_pgn(
        "Problem Line 1",
        ["d4", "c5"],
        [["d4d5", "e7e5"]],
        own_line=["c2c4", "c5d4", "d1d4"],
    )
    game = chess.pgn.read_game(io.StringIO(pgn))
    assert game is not None
    node: chess.pgn.GameNode = game.variations[0].variations[0]
    assert [v.san() for v in node.variations] == ["d5", "c4"]
    assert node.variations[1].variations[0].variations[0].san() == "Qxd4"
