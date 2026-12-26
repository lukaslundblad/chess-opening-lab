"""Games: the Player's finished standard-chess games, normalised from chess.com data."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Literal

import chess

Colour = Literal["white", "black"]
Outcome = Literal["win", "draw", "loss"]
TimeClass = Literal["bullet", "blitz", "rapid", "daily"]

TIME_CLASSES: tuple[TimeClass, ...] = ("bullet", "blitz", "rapid", "daily")

# chess.com result codes that mean the game was drawn.
_DRAW_CODES = frozenset(
    {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}
)


@dataclass(frozen=True)
class Game:
    """One finished standard-chess Game, seen from the Player's side."""

    uuid: str
    url: str
    end_time: int
    time_class: TimeClass
    time_control: str
    rated: bool
    colour: Colour
    opponent: str
    player_rating: int
    opponent_rating: int
    outcome: Outcome
    pgn: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Game:
        return cls(**data)


def game_from_chesscom(raw: dict[str, Any], player: str) -> Game | None:
    """Build a Game from one chess.com game record.

    Returns None for anything that is not a Game: variants such as Chess960, games
    from a custom start position, unknown time classes, or games the Player is not in.
    """
    if raw.get("rules") != "chess":
        return None
    setup = raw.get("initial_setup")
    if setup and setup != chess.STARTING_FEN:
        return None
    time_class = raw.get("time_class")
    if time_class not in TIME_CLASSES:
        return None
    pgn = raw.get("pgn")
    if not pgn:
        return None

    white, black = raw["white"], raw["black"]
    if white["username"].lower() == player.lower():
        colour: Colour = "white"
        me, them = white, black
    elif black["username"].lower() == player.lower():
        colour = "black"
        me, them = black, white
    else:
        return None

    return Game(
        uuid=raw["uuid"],
        url=raw["url"],
        end_time=int(raw["end_time"]),
        time_class=time_class,
        time_control=str(raw.get("time_control", "")),
        rated=bool(raw.get("rated", False)),
        colour=colour,
        opponent=them["username"],
        player_rating=int(me["rating"]),
        opponent_rating=int(them["rating"]),
        outcome=_outcome(me["result"]),
        pgn=pgn,
    )


def _outcome(result_code: str) -> Outcome:
    if result_code == "win":
        return "win"
    if result_code in _DRAW_CODES:
        return "draw"
    return "loss"
