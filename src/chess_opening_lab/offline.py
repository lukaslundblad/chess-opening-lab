"""Offline mode for Stockfish and the masters database: answer from the cache, or refuse.

Once the report's time for study pages is up, it keeps building every page whose answers
are already cached, and skips only those that would need new work.
"""

from __future__ import annotations

from typing import Any


class NotCached(Exception):
    """An answer would need Stockfish or the network, but offline mode is on."""


def set_offline(*sources: Any, offline: bool) -> None:
    """Turn offline mode on or off for each source that has one (fakes in tests may not)."""
    for source in sources:
        if hasattr(source, "offline"):
            source.offline = offline
