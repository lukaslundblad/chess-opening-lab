from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx

from chess_opening_lab.chesscom import USER_AGENT, ChessComClient
from chess_opening_lab.store import GameStore
from chess_opening_lab.sync import sync_games
from tests.conftest import PLAYER, chesscom_game


class FakeChessCom:
    """Serves chess.com-shaped responses and records which URLs were requested."""

    def __init__(self, months: dict[str, list[dict[str, Any]]]) -> None:
        self.months = months
        self.requested: list[str] = []
        self.user_agents: set[str] = set()

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requested.append(request.url.path)
        self.user_agents.add(request.headers.get("user-agent", ""))
        base = f"/pub/player/{PLAYER}/games"
        if request.url.path == f"{base}/archives":
            archives = [f"https://api.chess.com{base}/{m.replace('-', '/')}" for m in self.months]
            return httpx.Response(200, json={"archives": archives})
        year, mon = request.url.path.split("/")[-2:]
        return httpx.Response(200, json={"games": self.months[f"{year}-{mon}"]})

    def client(self) -> ChessComClient:
        http = httpx.Client(
            transport=httpx.MockTransport(self.handler), headers={"User-Agent": USER_AGENT}
        )
        return ChessComClient(http)


def test_first_sync_fetches_every_month_and_skips_variants(tmp_path: Path) -> None:
    fake = FakeChessCom(
        {
            "2024-01": [chesscom_game("a"), chesscom_game("v", rules="chess960")],
            "2024-02": [chesscom_game("b"), chesscom_game("c")],
        }
    )
    store = GameStore(tmp_path, PLAYER)

    result = sync_games(PLAYER, fake.client(), store)

    assert result.new_games == 3
    assert result.months_fetched == ["2024-01", "2024-02"]
    assert [g.uuid for g in store.all_games()] == ["a", "b", "c"]
    assert fake.user_agents == {USER_AGENT}


def test_later_sync_only_refetches_latest_stored_month_and_new_ones(tmp_path: Path) -> None:
    fake = FakeChessCom({"2024-01": [chesscom_game("a")], "2024-02": [chesscom_game("b")]})
    store = GameStore(tmp_path, PLAYER)
    sync_games(PLAYER, fake.client(), store)

    fake.months["2024-02"].append(chesscom_game("c", end_time=1_800_000_000))
    fake.months["2024-03"] = [chesscom_game("d")]
    fake.requested.clear()
    result = sync_games(PLAYER, fake.client(), store)

    assert result.months_fetched == ["2024-02", "2024-03"]
    assert result.new_games == 2
    assert not any(path.endswith("2024/01") for path in fake.requested)
    assert [g.uuid for g in store.all_games()] == ["a", "b", "c", "d"]


def test_store_files_are_sorted_json_lines(tmp_path: Path) -> None:
    fake = FakeChessCom(
        {"2024-01": [chesscom_game("late", end_time=20), chesscom_game("early", end_time=10)]}
    )
    sync_games(PLAYER, fake.client(), GameStore(tmp_path, PLAYER))

    lines = (tmp_path / "games" / PLAYER / "2024-01.jsonl").read_text().splitlines()
    assert [json.loads(line)["uuid"] for line in lines] == ["early", "late"]


def test_sync_remembers_when_it_ran(tmp_path: Path) -> None:
    store = GameStore(tmp_path, PLAYER)
    assert store.synced_at() is None
    fake = FakeChessCom({"2024-01": [chesscom_game("a")]})

    sync_games(PLAYER, fake.client(), store, now=1_766_000_000)

    assert store.synced_at() == 1_766_000_000
    assert store.months() == ["2024-01"]
