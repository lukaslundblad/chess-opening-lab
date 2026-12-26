from __future__ import annotations

from typing import Any

import httpx
import pytest

from chess_opening_lab.line_reasons import line_reasons, main_moves, saved_openings

FRENCH = {"colour": "black", "lines": [{"moves": ["e4", "e6", "d4", "d5"]}]}


def test_each_of_the_players_moves_gets_its_reasons() -> None:
    reasons = line_reasons([FRENCH, {"colour": "white", "lines": [{"moves": ["Nf3"]}]}])
    after_e4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq"
    start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq"
    assert len(reasons) == 3
    assert reasons[f"{after_e4} e6"]
    assert "develops the knight" in reasons[f"{start} Nf3"]


def test_a_line_with_an_impossible_move_is_left_out() -> None:
    assert line_reasons([{"colour": "white", "lines": [{"moves": ["e4", "e4"]}]}]) == {}


def test_the_saved_openings_come_from_the_site(monkeypatch: pytest.MonkeyPatch) -> None:
    def answer(url: str, **_: Any) -> httpx.Response:
        assert url == "https://site.example/api/openings"
        return httpx.Response(200, json={"openings": [FRENCH]}, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", answer)
    assert saved_openings("https://site.example") == [FRENCH]


def test_the_nightly_job_shows_the_site_the_hash(monkeypatch: pytest.MonkeyPatch) -> None:
    sent = []

    def answer(url: str, headers: dict[str, str], **_: Any) -> httpx.Response:
        sent.append(headers)
        return httpx.Response(
            200, json={"openings": [], "mains": {}}, request=httpx.Request("GET", url)
        )

    monkeypatch.setattr(httpx, "get", answer)
    for read in (saved_openings, main_moves):
        read("https://site.example")
        read("https://site.example", "ab" * 32)
    assert sent == [{}, {"authorization": f"Bearer {'ab' * 32}"}] * 2


def test_the_main_moves_come_from_the_site(monkeypatch: pytest.MonkeyPatch) -> None:
    def answer(url: str, **_: Any) -> httpx.Response:
        assert url == "https://site.example/api/main-moves"
        return httpx.Response(200, json={"mains": {"x": "e4"}}, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", answer)
    assert main_moves("https://site.example") == {"x": "e4"}


@pytest.mark.parametrize("status, body", [(500, "{}"), (200, "no json"), (200, "{}")])
def test_the_report_goes_on_without_the_site(
    monkeypatch: pytest.MonkeyPatch, status: int, body: str
) -> None:
    def answer(url: str, **_: Any) -> httpx.Response:
        return httpx.Response(status, text=body, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", answer)
    assert saved_openings("https://site.example") == []
    assert main_moves("https://site.example") == {}
