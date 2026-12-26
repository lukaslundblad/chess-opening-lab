from __future__ import annotations

from pathlib import Path

import chess
import httpx

from chess_opening_lab.explorer import LichessMasters


def test_counts_moves_retries_after_rate_limit_and_caches(tmp_path: Path) -> None:
    calls: list[httpx.Request] = []
    sleeps: list[float] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if len(calls) == 1:
            return httpx.Response(429)
        moves = [
            {"uci": "d2d4", "white": 10, "draws": 5, "black": 3},
            {"uci": "e2e4", "white": 1, "draws": 0, "black": 0},
        ]
        return httpx.Response(200, json={"moves": moves})

    cache = tmp_path
    http = httpx.Client(transport=httpx.MockTransport(handler))
    masters = LichessMasters("secret", cache, http=http, sleep=sleeps.append)

    assert masters.master_move_counts(chess.Board()) == {"d2d4": 18, "e2e4": 1}
    assert masters.master_move_counts(chess.Board()) == {"d2d4": 18, "e2e4": 1}
    assert len(calls) == 2
    assert sleeps == [60]
    assert calls[-1].headers["authorization"] == "Bearer secret"

    masters.save()
    assert (tmp_path / "masters.json").exists()
    reloaded = LichessMasters("secret", cache, http=http, sleep=sleeps.append)
    assert reloaded.master_move_counts(chess.Board()) == {"d2d4": 18, "e2e4": 1}
    assert len(calls) == 2


def test_master_continuations_start_where_the_game_reached_the_position(
    tmp_path: Path,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/masters":
            return httpx.Response(200, json={"moves": [], "topGames": [{"id": "abc"}]})
        assert request.url.path == "/masters/pgn/abc"
        return httpx.Response(200, text="1. d4 d5 2. c4 e6 3. Nc3 *")

    http = httpx.Client(transport=httpx.MockTransport(handler))
    masters = LichessMasters("secret", tmp_path, http=http, sleep=lambda _: None)
    board = chess.Board()
    for san in ["d4", "d5", "c4"]:
        board.push_san(san)

    assert masters.master_continuations(board) == [["e7e6", "b1c3"]]


def test_castling_is_converted_from_lichess_notation(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        moves = [{"uci": "e1h1", "white": 5, "draws": 5, "black": 5}]
        return httpx.Response(200, json={"moves": moves})

    http = httpx.Client(transport=httpx.MockTransport(handler))
    masters = LichessMasters("secret", tmp_path, http=http, sleep=lambda _: None)
    board = chess.Board("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1")
    assert masters.master_move_counts(board) == {"e1g1": 15}


def test_offline_masters_answer_only_from_the_cache(tmp_path: Path) -> None:
    import pytest

    from chess_opening_lab.offline import NotCached

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"moves": [], "topGames": []})

    http = httpx.Client(transport=httpx.MockTransport(handler))
    masters = LichessMasters("secret", tmp_path, http=http, sleep=lambda _: None)
    assert masters.master_move_counts(chess.Board()) == {}
    masters.offline = True
    assert masters.master_move_counts(chess.Board()) == {}
    with pytest.raises(NotCached):
        masters.master_continuations(chess.Board())
