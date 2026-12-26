"""Bring the GameStore up to date with chess.com."""

from __future__ import annotations

import time
from dataclasses import dataclass

from chess_opening_lab.chesscom import ChessComClient
from chess_opening_lab.games import game_from_chesscom
from chess_opening_lab.store import GameStore


@dataclass(frozen=True)
class SyncResult:
    months_fetched: list[str]
    new_games: int


def sync_games(
    player: str, client: ChessComClient, store: GameStore, now: int | None = None
) -> SyncResult:
    """Fetch every month not yet stored, plus the latest stored month again.

    A finished month never changes on chess.com, so only months missing from the store
    and the most recent stored month (which may still have been in progress) are fetched.
    """
    stored = store.months()
    to_fetch = [m for m in client.archive_months(player) if m not in stored]
    if stored:
        to_fetch.append(stored[-1])

    new_games = 0
    for month in sorted(set(to_fetch)):
        known = {g.uuid for g in store.load_month(month)}
        games = [
            g
            for raw in client.games_in_month(player, month)
            if (g := game_from_chesscom(raw, player)) is not None
        ]
        new_games += sum(1 for g in games if g.uuid not in known)
        store.save_month(month, games)
    store.mark_synced(int(time.time()) if now is None else now)
    return SyncResult(months_fetched=sorted(set(to_fetch)), new_games=new_games)
