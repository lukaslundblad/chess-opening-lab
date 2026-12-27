"""How the Player's own Games compare with a Model Game: where they have been in it before, what
they usually play there, and which of its Ideas they use themselves."""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime

import chess

from chess_opening_lab.games import Colour, Game
from chess_opening_lab.ideas import move_ideas
from chess_opening_lab.model_games import KNOWN_PLIES, YEAR
from chess_opening_lab.positions import position_key
from chess_opening_lab.theory import game_moves
from chess_opening_lab.watches import Watch

# What the Player did fewer times than this says nothing.
MIN_TIMES = 3
# How far into a Game its Ideas are looked for: the opening and the plans right after it.
IDEA_PLIES = 60
POINTS = {"win": 1.0, "draw": 0.5, "loss": 0.0}


@dataclass(frozen=True)
class Habit:
    """What the Player did in a position: how often they had it, and their usual move with how
    often it was played and what it scored."""

    games: int
    usual: str
    times: int
    score: float
    played: dict[str, int]


@dataclass(frozen=True)
class Family:
    """The Player's Games in a Watch, and how many of them had each Idea of the Player's."""

    games: int
    ideas: Counter[str]
    castled: float | None  # the usual move number, or None when they seldom castle


class OwnGames:
    """The Player's Games of the last year, by position and by Watch."""

    def __init__(self, games: Iterable[Game], now: datetime) -> None:
        since = (now - YEAR).timestamp()
        self._moves: dict[tuple[Colour, str], Counter[str]] = defaultdict(Counter)
        self._points: dict[tuple[Colour, str, str], float] = defaultdict(float)
        self._games: list[tuple[Colour, list[str], set[str], int | None]] = []
        self.count = 0
        for game in games:
            if game.end_time < since:
                continue
            self.count += 1
            self._add(game)
        self._families: dict[str, Family] = {}

    def _add(self, game: Game) -> None:
        board = chess.Board()
        own = game.colour == "white"
        keys: list[str] = []
        ideas: set[str] = set()
        castled = None
        for ply, move in enumerate(game_moves(game)[:IDEA_PLIES]):
            if ply < KNOWN_PLIES:
                key, san = position_key(board), board.san(move)
                self._moves[game.colour, key][san] += 1
                self._points[game.colour, key, san] += POINTS[game.outcome]
            if board.turn == own:
                ideas |= move_ideas(board, move)
                if board.is_castling(move):
                    castled = board.fullmove_number
            board.push(move)
            if ply < KNOWN_PLIES:
                keys.append(position_key(board))
        self._games.append((game.colour, keys, ideas, castled))

    def habit(self, board: chess.Board, colour: Colour) -> Habit | None:
        """What the Player did in this position, if they had it often enough."""
        key = position_key(board)
        played = self._moves.get((colour, key))
        if not played or played.total() < MIN_TIMES:
            return None
        usual, times = played.most_common(1)[0]
        score = self._points[colour, key, usual] / times
        return Habit(played.total(), usual, times, score, dict(played))

    def played(self, key: str, colour: Colour) -> dict[str, tuple[int, float]]:
        """Every move that was played in the position in these Games, by either side: how often,
        and what the Player scored with it."""
        moves = self._moves.get((colour, key), Counter[str]())
        return {san: (n, self._points[colour, key, san] / n) for san, n in moves.most_common()}

    def been(self, keys: Sequence[str], colour: Colour) -> tuple[int, int]:
        """How many moves (plies) into a game the Player has been, and how often they were
        there. `keys` are the positions after each move."""
        for ply in range(min(len(keys), KNOWN_PLIES - 1), 0, -1):
            played = self._moves.get((colour, keys[ply - 1]))
            if played and played.total() >= 2:
                return ply, played.total()
        return 0, 0

    def family(self, watch: Watch) -> Family:
        if watch.id not in self._families:
            found = [
                (ideas, castled)
                for colour, keys, ideas, castled in self._games
                if colour == watch.colour and watch.follows(keys)
            ]
            ideas: Counter[str] = Counter()
            for own, _ in found:
                ideas.update(own)
            castled = sorted(move for _, move in found if move is not None)
            usual = castled[len(castled) // 2] if 2 * len(castled) > len(found) else None
            self._families[watch.id] = Family(len(found), ideas, usual)
        return self._families[watch.id]
