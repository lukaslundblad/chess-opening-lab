"""Clock Use: where the Player's time goes in the time control they play most, next to their
opponents' in the same Games, and what they could do about it."""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

import chess

from chess_opening_lab.clocks import lost_on_time, seconds_left, time_control
from chess_opening_lab.games import Game
from chess_opening_lab.positions import position_key
from chess_opening_lab.theory import game_moves
from chess_opening_lab.transition import TRANSITION_PLIES, GameAnalysis

YEAR = timedelta(days=365)
MONTH = timedelta(days=30)
# With fewer Games in one time control, the averages say too little.
MIN_GAMES = 30
# The chart goes on while this many Games, and this share of them, are still being played.
MIN_LEFT = 20
SHARE_LEFT = 0.15
BLOCK = 5
SHOWN_BLOCKS = 8
# Where the clocks are compared in words.
CHECKPOINT = 20
# The Player is behind when they have this much less of the starting time left than the opponent.
BEHIND = 0.05
# The limits between a quick and a long think, as a share of the starting time: 1, 2, 4 and 8
# seconds in a Game of one minute.
THINKS = (1 / 60, 2 / 60, 4 / 60, 8 / 60)
MIN_THINKS = 30
# A known position that takes long: met this often, and at least this share of the starting time
# spent on it each time.
KNOWN_TIMES = 5
KNOWN_PLIES = 24
SLOW = 1.5 / 60
SHOWN_POSITIONS = 5


@dataclass(frozen=True)
class Think:
    """The moves that took between two limits, in seconds, and how many were clear mistakes."""

    low: float
    high: float | None
    moves: int
    mistakes: float


@dataclass(frozen=True)
class SlowPosition:
    """A position the Player often meets early in a Game and still thinks about."""

    line: tuple[str, ...]
    colour: str
    times: int
    seconds: float
    move: str
    chosen: int


@dataclass(frozen=True)
class ClockUse:
    base: int
    increment: int
    games: int
    losses: int
    on_time: int
    # The average time left after each move of the Player and of the opponent, from move 1.
    own: tuple[float, ...]
    theirs: tuple[float, ...]
    # The share of the Player's time that went to moves 1 to 5, 6 to 10 and so on.
    blocks: tuple[float, ...]
    thinks: tuple[Think, ...]
    slow: tuple[SlowPosition, ...]
    # The Player's time left at the checkpoint in the last 30 days and before, when both are known.
    trend: tuple[float, float] | None


@dataclass(frozen=True)
class _Clocked:
    game: Game
    moves: list[chess.Move]
    left: list[float]
    spent: list[float]
    own: int  # 0 when the Player is White


def find_clock_use(
    games: Iterable[Game], analyses: Iterable[GameAnalysis], now: datetime
) -> ClockUse | None:
    """How the Player used their time in the last year. None without enough Games."""
    since = (now - YEAR).timestamp()
    groups: dict[tuple[int, int], list[Game]] = defaultdict(list)
    for game in games:
        control = time_control(game)
        if control and game.end_time >= since:
            groups[control].append(game)
    if not groups:
        return None
    (base, increment), found = max(groups.items(), key=lambda item: len(item[1]))
    clocked = [read for game in found if (read := _read(game, base, increment))]
    if len(clocked) < MIN_GAMES:
        return None
    own, theirs = _averages(clocked)
    lost = [read.game for read in clocked if read.game.outcome == "loss"]
    return ClockUse(
        base=base,
        increment=increment,
        games=len(clocked),
        losses=len(lost),
        on_time=sum(map(lost_on_time, lost)),
        own=own,
        theirs=theirs,
        blocks=_blocks(clocked),
        thinks=_thinks(clocked, analyses, base),
        slow=_slow(clocked, base),
        trend=_trend(clocked, now),
    )


def _read(game: Game, base: int, increment: int) -> _Clocked | None:
    moves, left = game_moves(game), seconds_left(game)
    if not moves or len(left) < len(moves):
        return None
    spent = []
    for ply in range(len(moves)):
        before = left[ply - 2] if ply > 1 else base
        spent.append(max(0.0, before + increment - left[ply]))
    return _Clocked(game, moves, left[: len(moves)], spent, 0 if game.colour == "white" else 1)


def _averages(games: Sequence[_Clocked]) -> tuple[tuple[float, ...], tuple[float, ...]]:
    own, theirs = [], []
    enough = max(MIN_LEFT, SHARE_LEFT * len(games))
    for move in range(max(len(read.moves) for read in games) // 2):
        still = [read for read in games if len(read.moves) >= 2 * move + 2]
        if len(still) < enough:
            break
        own.append(sum(read.left[2 * move + read.own] for read in still) / len(still))
        theirs.append(sum(read.left[2 * move + 1 - read.own] for read in still) / len(still))
    return tuple(own), tuple(theirs)


def _blocks(games: Sequence[_Clocked]) -> tuple[float, ...]:
    spent = [0.0] * SHOWN_BLOCKS
    for read in games:
        for ply in range(read.own, len(read.moves), 2):
            spent[min(ply // 2 // BLOCK, SHOWN_BLOCKS - 1)] += read.spent[ply]
    total = sum(spent)
    return tuple(seconds / total for seconds in spent) if total else ()


def _thinks(
    games: Sequence[_Clocked], analyses: Iterable[GameAnalysis], base: int
) -> tuple[Think, ...]:
    """Only the moves after the Book Exit are judged by Stockfish, so only those count."""
    judged = {analysis.uuid: analysis for analysis in analyses if analysis.exit}
    limits = [share * base for share in THINKS]
    moves, slips = Counter[int](), Counter[int]()
    for read in games:
        analysis = judged.get(read.game.uuid)
        if analysis is None or analysis.exit is None:
            continue
        wrong = {slip.ply for slip in analysis.slips}
        first = analysis.exit.ply + 1
        for ply in range(first, min(first + TRANSITION_PLIES - 1, len(read.moves))):
            if ply % 2 != read.own:
                continue
            group = sum(read.spent[ply] >= limit for limit in limits)
            moves[group] += 1
            slips[group] += ply in wrong
    if any(moves[group] < MIN_THINKS for group in range(len(limits) + 1)):
        return ()
    return tuple(
        Think(low, high, moves[i], slips[i] / moves[i])
        for i, (low, high) in enumerate(zip([0.0, *limits], [*limits, None], strict=True))
    )


def _slow(games: Sequence[_Clocked], base: int) -> tuple[SlowPosition, ...]:
    spent: dict[tuple[str, str], list[float]] = defaultdict(list)
    chosen: dict[tuple[str, str], Counter[str]] = defaultdict(Counter)
    ways: dict[tuple[str, str], Counter[tuple[str, ...]]] = defaultdict(Counter)
    for read in games:
        board = chess.Board()
        line: list[str] = []
        for ply, move in enumerate(read.moves[:KNOWN_PLIES]):
            san = board.san(move)
            if ply % 2 == read.own and ply > 1:
                key: tuple[str, str] = (read.game.colour, position_key(board))
                spent[key].append(read.spent[ply])
                chosen[key][san] += 1
                ways[key][tuple(line)] += 1
            line.append(san)
            board.push(move)
    found = []
    for key, times in spent.items():
        average = sum(times) / len(times)
        if len(times) < KNOWN_TIMES or average < SLOW * base:
            continue
        move_san, count = chosen[key].most_common(1)[0]
        way = ways[key].most_common(1)[0][0]
        found.append(SlowPosition(way, key[0], len(times), average, move_san, count))
    found.sort(key=lambda position: (-position.seconds * position.times, position.line))
    return tuple(found[:SHOWN_POSITIONS])


def _trend(games: Sequence[_Clocked], now: datetime) -> tuple[float, float] | None:
    since = (now - MONTH).timestamp()
    recent: list[float] = []
    before: list[float] = []
    for read in games:
        ply = 2 * (CHECKPOINT - 1) + read.own
        if len(read.left) > ply:
            (recent if read.game.end_time >= since else before).append(read.left[ply])
    if min(len(recent), len(before)) < MIN_LEFT:
        return None
    return sum(recent) / len(recent), sum(before) / len(before)
