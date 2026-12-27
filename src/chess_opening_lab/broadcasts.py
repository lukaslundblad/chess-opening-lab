"""Games of tournaments that Lichess broadcast, with the players' ratings and clocks.

Lichess publishes them under CC BY-SA 4.0: every finished month as one file
(https://database.lichess.org/#broadcasts), and the newest rounds through its API
(https://lichess.org/api#tag/Broadcasts). Neither needs a token.
"""

from __future__ import annotations

import io
import json
import re
import tempfile
import time
import zipfile
from collections.abc import Callable, Iterable, Iterator
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from typing import Any

import httpx

from chess_opening_lab.explorer import USER_AGENT

MONTH_URL = "https://database.lichess.org/broadcast/lichess_db_broadcast_{month}.pgn.zip"
API_URL = "https://lichess.org/api/broadcast"
# Lichess rates tournaments from 3 (normal) to 5 (the best of the year).
MIN_TIER = 4
TOURNAMENTS = 100
# Seconds between two requests. Lichess answers 429 when they come faster.
PAUSE = 1.5

_TAG = re.compile(r'\[(\w+) "(.*)"\]\s*$')
_COMMENT = re.compile(r"\{[^}]*\}")
_CLOCK = re.compile(r"\[%clk (\d+):(\d+):(\d+)\]")
_RESULTS = ("1-0", "0-1", "1/2-1/2")
# The website links to the address and names a file after the id at its end, and the file comes
# from outside, so nothing else is let in.
_GAME_URL = re.compile(r"https://lichess\.org/[\w./-]*/([A-Za-z0-9]{8})/?")


@dataclass(frozen=True)
class MasterGame:
    """A Master Game with its players. `clocks` are the seconds left after each move, and
    empty when they aren't known for all of them."""

    id: str
    url: str
    event: str
    date: str  # "2026-11-30"
    white: str
    black: str
    white_rating: int
    black_rating: int
    white_title: str
    black_title: str
    result: str
    time_control: str
    moves: tuple[str, ...]
    clocks: tuple[int, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {**asdict(self), "moves": " ".join(self.moves), "clocks": list(self.clocks)}

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> MasterGame:
        return cls(
            **{**data, "moves": tuple(data["moves"].split()), "clocks": tuple(data["clocks"])}
        )


def read_games(lines: Iterable[str], min_rating: int) -> Iterator[MasterGame]:
    """The finished standard games in a PGN file, where both players have a FIDE id and at least
    `min_rating`. The id leaves out the computer tournaments that Lichess broadcasts too."""
    tags: dict[str, str] = {}
    moves: list[str] = []
    for line in _ended(lines):
        if not line.startswith("["):
            moves.append(line)
            continue
        if moves and any(part.strip() for part in moves):
            game = _game(tags, " ".join(moves), min_rating)
            if game:
                yield game
            tags = {}
        moves = []
        match = _TAG.match(line)
        if match:
            tags[match[1]] = match[2]


def _ended(lines: Iterable[str]) -> Iterator[str]:
    yield from lines
    yield "["


def _game(tags: dict[str, str], text: str, min_rating: int) -> MasterGame | None:
    ratings = [tags.get(f"{side}Elo", "") for side in ("White", "Black")]
    if not all(r.isdigit() and int(r) >= min_rating for r in ratings):
        return None
    if tags.get("Result") not in _RESULTS or tags.get("Variant", "Standard") != "Standard":
        return None
    if "FEN" in tags or not (tags.get("WhiteFideId") and tags.get("BlackFideId")):
        return None
    url = tags.get("GameURL") or tags.get("Site", "")
    address = _GAME_URL.fullmatch(url)
    if address is None:
        return None
    words = _COMMENT.sub(" ", text).split()
    moves = tuple(
        word.rstrip("?!")
        for word in words
        if not word[0].isdigit() and word[0] not in "$*(" and word.rstrip("?!")
    )
    clocks = tuple(int(h) * 3600 + int(m) * 60 + int(s) for h, m, s in _CLOCK.findall(text))
    return MasterGame(
        id=address[1],
        url=url,
        event=tags.get("BroadcastName") or tags.get("Event", ""),
        date=(tags.get("UTCDate") or tags.get("Date", "")).replace(".", "-"),
        white=full_name(tags["White"]),
        black=full_name(tags["Black"]),
        white_rating=int(ratings[0]),
        black_rating=int(ratings[1]),
        white_title=tags.get("WhiteTitle", ""),
        black_title=tags.get("BlackTitle", ""),
        result=tags["Result"],
        time_control=tags.get("TimeControl", ""),
        moves=moves,
        clocks=clocks if len(clocks) == len(moves) else (),
    )


def full_name(name: str) -> str:
    """ "Carlsen, Magnus" as "Magnus Carlsen"."""
    last, _, first = name.partition(",")
    first = first.partition(",")[0]
    return " ".join(f"{first} {last}".split())


def months_before(now: datetime, count: int) -> list[str]:
    """The last `count` finished months, the newest first, such as "2026-11"."""
    months = []
    year, month = now.year, now.month
    for _ in range(count):
        year, month = (year - 1, 12) if month == 1 else (year, month - 1)
        months.append(f"{year}-{month:02}")
    return months


@dataclass(frozen=True)
class Round:
    id: str
    finished_at: int  # seconds


class Broadcasts:
    """Lichess's broadcasts. It asks for one thing at a time, as Lichess wants it."""

    def __init__(
        self, http: httpx.Client | None = None, sleep: Callable[[float], None] = time.sleep
    ) -> None:
        self._http = http or httpx.Client(timeout=60.0, follow_redirects=True)
        self._headers = {"User-Agent": USER_AGENT}
        self._sleep = sleep

    def month(self, month: str, min_rating: int) -> Iterator[MasterGame] | None:
        """The games of a finished month, or None while Lichess hasn't published it."""
        file = tempfile.TemporaryFile()  # noqa: SIM115 (closed by the reader)
        url = MONTH_URL.format(month=month)
        with self._http.stream("GET", url, headers=self._headers) as response:
            if response.status_code == 404:
                file.close()
                return None
            response.raise_for_status()
            for chunk in response.iter_bytes():
                file.write(chunk)

        def games() -> Iterator[MasterGame]:
            with file, zipfile.ZipFile(file) as archive:
                for name in archive.namelist():
                    with archive.open(name) as raw:
                        text = io.TextIOWrapper(raw, "utf-8", errors="replace")
                        yield from read_games(text, min_rating)

        return games()

    def finished_rounds(self) -> list[Round]:
        """The finished rounds of the newest big tournaments."""
        text = self._get(API_URL, {"nb": str(TOURNAMENTS)}).text
        rounds = []
        for line in text.splitlines():
            if not line.strip():
                continue
            broadcast = json.loads(line)
            if broadcast["tour"].get("tier", 0) < MIN_TIER:
                continue
            rounds += [
                Round(entry["id"], entry["finishedAt"] // 1000)
                for entry in broadcast["rounds"]
                if entry.get("finishedAt")
            ]
        return rounds

    def round(self, round_id: str, min_rating: int) -> list[MasterGame]:
        text = self._get(f"{API_URL}/round/{round_id}.pgn", {}).text
        return list(read_games(text.splitlines(), min_rating))

    def _get(self, url: str, params: dict[str, str]) -> httpx.Response:
        for _ in range(3):
            response = self._http.get(url, params=params, headers=self._headers)
            if response.status_code != 429:
                response.raise_for_status()
                self._sleep(PAUSE)
                return response
            # Lichess asks clients to wait a full minute after a 429.
            self._sleep(60)
        raise httpx.HTTPError("Lichess kept asking to wait")


def played_at(game: MasterGame) -> datetime:
    """The day a game was played. Some tournaments don't give all of it."""
    try:
        return datetime.strptime(game.date, "%Y-%m-%d").replace(tzinfo=UTC)
    except ValueError:
        return datetime(2000, 1, 1, tzinfo=UTC)
