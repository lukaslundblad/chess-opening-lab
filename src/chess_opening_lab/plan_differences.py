"""What top players do after the opening in a Watch, next to what the Player does.

Ideas can only be compared between games that came to the same position, and where the
opponents then mostly had the same centre (see docs/adr/0022).
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import chess

from chess_opening_lab.broadcasts import played_at
from chess_opening_lab.games import Game
from chess_opening_lab.ideas import move_ideas
from chess_opening_lab.model_compare import POINTS
from chess_opening_lab.model_games import YEAR, Found
from chess_opening_lab.positions import position_key
from chess_opening_lab.theory import game_moves
from chess_opening_lab.watches import Watch

# Ideas count up to move 20, from a position in the first 10 moves.
IDEA_PLIES = 40
START_PLIES = 20
# Both sides of the comparison need this many games from the position.
MIN_GAMES = 15
# Two moves by each side later, the opponents' centre pawns stand the same in at least this share
# of the games: otherwise the opponents chose different variations, and that explains the rest.
SETTLED_PLIES = 4
SAME_CENTRE = 0.7
_CENTRE = chess.BB_FILE_D | chess.BB_FILE_E
# One side does it in at least this share of the games, and this much more often than the other.
OFTEN = 0.4
GAP = 0.25
SHOWN_POSITIONS = 2
SHOWN_IDEAS = 4
SHOWN_USUAL = 8


@dataclass(frozen=True)
class _Walk:
    """One game: its moves, the position before each and the opponent's centre pawns in it, and
    the ply of each Idea's first time."""

    line: list[str]
    keys: list[str]
    centres: list[int]
    ideas: Mapping[str, int]
    score: float


def _walk(moves: Iterable[chess.Move], side: chess.Color, score: float) -> _Walk:
    board = chess.Board()
    line, keys, centres = [], [], []
    ideas: dict[str, int] = {}
    for ply, move in enumerate(moves):
        if ply == IDEA_PLIES:
            break
        keys.append(position_key(board))
        centres.append(board.pieces_mask(chess.PAWN, not side) & _CENTRE)
        if board.turn == side:
            for idea in move_ideas(board, move):
                ideas.setdefault(idea, ply)
        line.append(board.san(move))
        board.push(move)
    return _Walk(line, keys, centres, ideas, score)


def _parsed(moves: Iterable[str]) -> list[chess.Move]:
    board = chess.Board()
    return [board.push_san(san) for san in moves]


# The games that came to a position, each with the ply at which it did.
_From = list[tuple[_Walk, int]]


def plans(
    pool: Iterable[Found], games: Iterable[Game], watch: Watch, now: datetime
) -> dict[str, Any]:
    """`differences` has the positions from which the Player does something else than top
    players, the ones they meet most first. `usual` is what top players do in the whole Watch."""
    side = watch.colour == "white"
    since = now - YEAR
    top = [
        _walk(_parsed(found.game.moves[:IDEA_PLIES]), side, found.score)
        for found in pool
        if found.watch == watch.id and played_at(found.game) >= since
    ]
    own = [
        _walk(game_moves(game), side, POINTS[game.outcome])
        for game in games
        if game.colour == watch.colour and game.end_time >= since.timestamp()
    ]
    own = [walk for walk in own if watch.follows(walk.keys[1:])]
    return {"differences": _differences(top, own, side), "usual": _usual(top)}


def _usual(top: Sequence[_Walk]) -> list[list[Any]]:
    """[Idea, share of the games, usual move number], in the order they happen."""
    if len(top) < MIN_GAMES:
        return []
    shares = _shares([(walk, 0) for walk in top])
    chosen = [idea for idea in shares if shares[idea] >= OFTEN]
    chosen.sort(key=lambda idea: (-shares[idea], idea))
    rows = [[idea, round(shares[idea], 3), _when(top, idea)] for idea in chosen[:SHOWN_USUAL]]
    return sorted(rows, key=lambda row: (row[2], -row[1], row[0]))


def _when(games: Sequence[_Walk], idea: str) -> int:
    plies = sorted(walk.ideas[idea] for walk in games if idea in walk.ideas)
    return plies[len(plies) // 2] // 2 + 1


def _by_position(walks: Iterable[_Walk], side: chess.Color) -> dict[str, _From]:
    """The positions with the Player's side to move: the opponent has chosen there already."""
    found: dict[str, _From] = defaultdict(list)
    for walk in walks:
        seen = set()
        for ply, key in enumerate(walk.keys[: START_PLIES + 1]):
            if (ply % 2 == 0) == side and key not in seen:
                seen.add(key)
                found[key].append((walk, ply))
    return found


def _shares(games: _From) -> dict[str, float]:
    """How many of the games had each Idea after the position."""
    counts = Counter(
        idea for walk, start in games for idea, ply in walk.ideas.items() if ply >= start
    )
    return {idea: n / len(games) for idea, n in counts.items()}


def _same_centre(top: _From, own: _From) -> float:
    """How much the opponents' centre pawns a little later have in common, from 0 to 1."""
    shares = []
    for games in (top, own):
        centres = Counter(
            walk.centres[ply + SETTLED_PLIES]
            for walk, ply in games
            if ply + SETTLED_PLIES < len(walk.centres)
        )
        shares.append({centre: n / centres.total() for centre, n in centres.items()})
    return sum(min(share, shares[1].get(centre, 0.0)) for centre, share in shares[0].items())


def _score(games: _From) -> float:
    return round(sum(walk.score for walk, _ in games) / len(games), 3)


def _differences(
    top: Iterable[_Walk], own: Iterable[_Walk], side: chess.Color
) -> list[dict[str, Any]]:
    theirs, mine = _by_position(top, side), _by_position(own, side)
    both = [
        key
        for key, games in mine.items()
        if len(games) >= MIN_GAMES and len(theirs.get(key, ())) >= MIN_GAMES
    ]
    # Of the positions on the same way, the last one says most.
    both.sort(key=lambda key: (-len(mine[key]), -mine[key][0][1], key))
    rows: list[dict[str, Any]] = []
    shown: list[set[int]] = []
    for key in both:
        games = {id(walk) for walk, _ in mine[key]}
        # Most of these Games were in a position before.
        if any(2 * len(games & other) > len(games) for other in shown):
            continue
        if _same_centre(theirs[key], mine[key]) < SAME_CENTRE:
            continue
        they, you = _shares(theirs[key]), _shares(mine[key])
        more = _further(they, you)
        less = _further(you, they)
        if not more and not less:
            continue
        shown.append(games)
        ways = Counter(tuple(walk.line[:ply]) for walk, ply in mine[key])
        rows.append(
            {
                "moves": list(ways.most_common(1)[0][0]),
                "top": [len(theirs[key]), _score(theirs[key])],
                "you": [len(mine[key]), _score(mine[key])],
                "more": [[idea, round(they[idea], 3), round(you.get(idea, 0), 3)] for idea in more],
                "less": [[idea, round(they.get(idea, 0), 3), round(you[idea], 3)] for idea in less],
            }
        )
        if len(rows) == SHOWN_POSITIONS:
            break
    return rows


def _further(ahead: Mapping[str, float], behind: Mapping[str, float]) -> list[str]:
    """What the first does often and clearly more than the second, the biggest gap first."""
    gaps = {idea: share - behind.get(idea, 0) for idea, share in ahead.items() if share >= OFTEN}
    found = [idea for idea, gap in gaps.items() if gap >= GAP]
    return sorted(found, key=lambda idea: (-gaps[idea], idea))[:SHOWN_IDEAS]
