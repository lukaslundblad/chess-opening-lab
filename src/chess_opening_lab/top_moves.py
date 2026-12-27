"""The Move Tree of a Watch: every move that top players tried in the opening in the last year,
next to what the Player does in the same positions."""

from __future__ import annotations

import hashlib
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import chess

from chess_opening_lab.broadcasts import played_at
from chess_opening_lab.games import Game
from chess_opening_lab.model_compare import MIN_TIMES, OwnGames
from chess_opening_lab.model_games import KNOWN_PLIES, YEAR, Found
from chess_opening_lab.positions import position_key
from chess_opening_lab.theory import game_moves
from chess_opening_lab.watches import Watch

# The tree starts at the last position that this share of the games went through. When they
# only have the first position in common, half of them is enough.
COMMON = (0.8, 0.5)
# When top players and the Player differ: they had the position at least this many times, hardly
# any of them plays the Player's move, and at least this share plays the same other one.
MIN_TOP_GAMES = 10
RARE = 0.1
USUAL = 0.4
SHOWN_DIFFERENCES = 5
# A move of a Model Game is a rare one when, of at least this many other games in the position,
# at most this share had it, and at least this share had the same other move.
MIN_OTHERS = 10
RARE_CHOICE = 0.12
MAIN_CHOICE = 0.35
# How many of the Player's newest Games in a Watch are compared with the top players'.
OWN_GAMES = 10


@dataclass(frozen=True)
class _Played:
    found: Found
    moves: list[str]
    keys: list[str]  # the position before the first move, and after each one


def own_newest(
    games: Iterable[Game], pool: Iterable[Found], watch: Watch, now: datetime
) -> list[dict[str, Any]]:
    """The Player's newest Games in a Watch, and how many moves (plies) of each were played when
    a top player was in the same position for the last time. `moves` is the usual way there, and
    `next` the Game's next move."""
    ways: dict[str, Counter[tuple[str, ...]]] = defaultdict(Counter)
    for found in pool:
        if found.watch == watch.id and played_at(found.game) >= now - YEAR:
            game = _replay(found)
            for ply, key in enumerate(game.keys):
                ways[key][tuple(game.moves[:ply])] += 1
    since = (now - YEAR).timestamp()
    newest = sorted(
        (game for game in games if game.colour == watch.colour and game.end_time >= since),
        key=lambda game: -game.end_time,
    )
    out: list[dict[str, Any]] = []
    for own in newest:
        board = chess.Board()
        moves, keys = [], []
        for move in game_moves(own)[:KNOWN_PLIES]:
            moves.append(board.san(move))
            board.push(move)
            keys.append(position_key(board))
        same = max((ply for ply, key in enumerate(keys, start=1) if key in ways), default=0)
        # Before a game is in the Watch, the pool doesn't have the ones that went elsewhere.
        if not watch.follows(keys[:same]):
            continue
        way = ways[keys[same - 1]].most_common(1)[0][0]
        out.append(
            {
                "url": own.url,
                "time": own.end_time,
                "opponent": own.opponent,
                "outcome": own.outcome,
                "moves": " ".join(way),
                "next": moves[same] if same < len(moves) else None,
                "same": same,
            }
        )
        if len(out) == OWN_GAMES:
            break
    return out


def file_name(watch: Watch) -> str:
    return f"top-moves-{hashlib.sha256(watch.id.encode()).hexdigest()[:10]}.json"


def move_tree(
    pool: Iterable[Found], watch: Watch, own: OwnGames, now: datetime
) -> dict[str, Any] | None:
    """The file of one Watch. Positions have numbers, so that a game that got there with another
    move order counts as well. The number is 0 where only one game went."""
    games = [
        _replay(found)
        for found in pool
        if found.watch == watch.id and played_at(found.game) >= now - YEAR
    ]
    if not games:
        return None
    games.sort(key=lambda g: (g.found.rating + g.found.opponent_rating, g.found.game.id))
    games.reverse()
    # The first position comes first, so its number is always 1.
    visits = Counter(key for game in games for key in dict.fromkeys(game.keys))
    numbers = {key: i for i, (key, n) in enumerate(visits.items(), start=1) if n > 1 or i == 1}
    return {
        "name": watch.name,
        "colour": watch.colour,
        "start": _common_moves(games),
        "games": [_about(game, numbers) for game in games],
        "before": _before(games, numbers, watch),
        "own": _own_moves(games, numbers, own, watch),
        "differences": differences(games, watch, own),
    }


def rare_choices(tree: Mapping[str, Any]) -> dict[str, dict[int, str]]:
    """What to say about the moves in the games of a Move Tree that few other top players chose:
    by the id of the game and the ply."""
    played: dict[int, Counter[str]] = defaultdict(Counter)
    for game in tree["games"]:
        for number, san in zip(game["at"], game["moves"].split(), strict=False):
            played[number][san] += 1
    before = {0, *tree["before"]}
    said: dict[str, dict[int, str]] = defaultdict(dict)
    for game in tree["games"]:
        for ply, (number, san) in enumerate(zip(game["at"], game["moves"].split(), strict=False)):
            others = played[number].total() - 1
            if number in before or others < MIN_OTHERS:
                continue
            same = played[number][san] - 1
            usual, times = played[number].most_common(1)[0]
            if usual == san or same > RARE_CHOICE * others or times < MAIN_CHOICE * others:
                continue
            had = f"{same} of the" if same else "none of the"
            label = f"{ply // 2 + 1}{'...' if ply % 2 else '.'}{usual}"
            said[game["id"]][ply] = (
                f"A rare choice: {had} {others} other top games here had it. The usual move is"
                f" {label} ({round(100 * times / others)}%)."
            )
    return said


def _replay(found: Found) -> _Played:
    board = chess.Board()
    keys = [position_key(board)]
    moves = found.game.moves[:KNOWN_PLIES]
    for san in moves:
        board.push_san(san)
        keys.append(position_key(board))
    return _Played(found, list(moves), keys)


def _about(game: _Played, numbers: Mapping[str, int]) -> dict[str, Any]:
    about = game.found.game
    return {
        "id": about.id,
        "white": about.white,
        "black": about.black,
        "ratings": [about.white_rating, about.black_rating],
        "score": game.found.score,
        "date": about.date,
        "url": about.url,
        "moves": " ".join(game.moves),
        "at": [numbers.get(key, 0) for key in game.keys],
    }


def _common_moves(games: Sequence[_Played]) -> list[str]:
    """The usual way to the deepest position that nearly all games went through."""
    ways: dict[str, Counter[tuple[str, ...]]] = defaultdict(Counter)
    for game in games:
        for ply, key in enumerate(game.keys):
            ways[key][tuple(game.moves[:ply])] += 1
    for share in COMMON:
        common = [
            way.most_common(1)[0][0]
            for way in ways.values()
            if way.total() > 1 and way.total() >= share * len(games)
        ]
        deepest = max(common, key=lambda way: len(way), default=())
        if deepest:
            return list(deepest)
    return []


def _before(games: Sequence[_Played], numbers: Mapping[str, int], watch: Watch) -> list[int]:
    """The positions where no game is in the Watch yet. The games that left it there aren't in
    the pool, so the page says that its numbers leave them out."""
    inside = {
        key
        for game in games
        for ply, key in enumerate(game.keys)
        if key in numbers and watch.follows(game.keys[1 : ply + 1])
    }
    return [number for key, number in numbers.items() if key not in inside]


def _own_moves(
    games: Sequence[_Played], numbers: Mapping[str, int], own: OwnGames, watch: Watch
) -> dict[str, dict[str, list[float]]]:
    """By the number of the position, what was played in the Player's Games: how often, and
    what the Player scored."""
    moves = {}
    for key, number in numbers.items():
        played = own.played(key, watch.colour)
        if played:
            moves[str(number)] = {san: [n, round(s, 3)] for san, (n, s) in played.items()}
    return moves


def differences(games: Sequence[_Played], watch: Watch, own: OwnGames) -> list[dict[str, Any]]:
    """Where the Player usually plays a move that top players hardly ever do, the positions they
    meet most first. Before a game is in the Watch, its other moves aren't in the pool, so those
    positions say nothing."""
    top: dict[str, Counter[str]] = defaultdict(Counter)
    points: dict[tuple[str, str], float] = defaultdict(float)
    ways: dict[str, Counter[tuple[str, ...]]] = defaultdict(Counter)
    turn = watch.colour == "white"
    for game in games:
        for ply, san in enumerate(game.moves):
            if (ply % 2 == 0) != turn or not watch.follows(game.keys[1 : ply + 1]):
                continue
            key = game.keys[ply]
            top[key][san] += 1
            points[key, san] += game.found.score
            ways[key][tuple(game.moves[:ply])] += 1
    rows = []
    for key, played in top.items():
        mine = own.played(key, watch.colour)
        times = sum(n for n, _ in mine.values())
        if times < MIN_TIMES or played.total() < MIN_TOP_GAMES:
            continue
        usual = max(mine, key=lambda san: mine[san][0])
        theirs, most = played.most_common(1)[0]
        if (
            2 * mine[usual][0] <= times
            or played[usual] > RARE * played.total()
            or most < USUAL * played.total()
        ):
            continue
        way = list(ways[key].most_common(1)[0][0])
        row = {
            "moves": way,
            "you": [usual, mine[usual][0], times],
            "youTop": played[usual],
            "top": [theirs, most, played.total()],
            "score": round(points[key, theirs] / most, 3),
        }
        rows.append(((-times, len(way), way), row))
    rows.sort(key=lambda entry: entry[0])
    return [row for _, row in rows[:SHOWN_DIFFERENCES]]
