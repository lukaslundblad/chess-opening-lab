"""Client for chess.com's public data API (https://www.chess.com/news/view/published-data-api)."""

from __future__ import annotations

from typing import Any

import httpx

BASE_URL = "https://api.chess.com/pub"
# chess.com rejects requests without a User-Agent.
USER_AGENT = "chess-opening-lab/0.1 (chess game analysis)"


class ChessComClient:
    def __init__(self, http: httpx.Client | None = None) -> None:
        self._http = http or httpx.Client(
            headers={"User-Agent": USER_AGENT}, timeout=30.0, follow_redirects=True
        )

    def archive_months(self, player: str) -> list[str]:
        """The months the Player has games in, oldest first, as 'YYYY-MM'."""
        data = self._get(f"{BASE_URL}/player/{player.lower()}/games/archives")
        months = []
        for url in data["archives"]:
            year, month = url.rstrip("/").split("/")[-2:]
            months.append(f"{year}-{month}")
        return sorted(months)

    def games_in_month(self, player: str, month: str) -> list[dict[str, Any]]:
        """Raw chess.com records of every game the Player finished in a 'YYYY-MM' month."""
        year, mon = month.split("-")
        data = self._get(f"{BASE_URL}/player/{player.lower()}/games/{year}/{mon}")
        games: list[dict[str, Any]] = data["games"]
        return games

    def _get(self, url: str) -> dict[str, Any]:
        response = self._http.get(url)
        response.raise_for_status()
        data: dict[str, Any] = response.json()
        return data
