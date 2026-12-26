"""The website's data: one small record per Game, which the page filters by Period and Opening.

The page has no server, so it groups these records itself (see docs/adr/0005). Everything
slow, such as Stockfish verdicts and Main Ideas, is worked out beforehand and only linked.
"""

from __future__ import annotations

import hashlib
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any

import chess

from chess_opening_lab.games import Game
from chess_opening_lab.named_lines import moves_to_named_position
from chess_opening_lab.strengths import par
from chess_opening_lab.study import opening_name
from chess_opening_lab.theory import game_moves
from chess_opening_lab.transition import GameAnalysis


def line_key(colour: str, theory_moves: Sequence[str]) -> str:
    """The key the page groups a Problem Line by: colour and Theory moves."""
    return f"{colour}:{' '.join(theory_moves)}"


def study_slug(colour: str, theory_moves: Sequence[str]) -> str:
    """A short, stable file name for a Line's study page."""
    return hashlib.sha1(line_key(colour, theory_moves).encode()).hexdigest()[:10]


def game_record(game: Game, analysis: GameAnalysis | None) -> dict[str, Any]:
    """One Game as the page sees it. Keys are short because there are thousands of Games:

    t end time (Unix), c colour, k Time Class, r outcome, o Opening, n the moves to its
    position (the last one a Named Line ends in), v opponent, u link, a analysed, x Book Exit
    (l Theory moves before the exit move, m exit move, b who left Theory, d drop, s Slips,
    g Gift, p Punished) and e Endgame (k type, w started winning, h started holdable, d drop,
    s Slips).
    """
    record: dict[str, Any] = {
        "t": game.end_time,
        "c": game.colour,
        "k": game.time_class,
        "r": game.outcome,
        "o": opening_name([game]) or "",
        "n": " ".join(moves_to_named_position(game_moves(game))),
        "v": game.opponent,
        "u": game.url,
        "a": analysis is not None,
    }
    if analysis is None:
        return record
    if analysis.exit is not None:
        drop = analysis.transition_drop
        record["x"] = {
            "l": list(analysis.exit.line[:-1]),
            "m": analysis.exit.line[-1],
            "b": analysis.exit.by,
            "d": None if drop is None else round(drop, 4),
            "s": len(analysis.slips),
            "g": analysis.is_gift,
            "p": analysis.punished,
        }
    if analysis.endgame is not None:
        endgame = analysis.endgame
        record["e"] = {
            "k": endgame.kind,
            "w": endgame.was_winning,
            "h": endgame.was_holdable,
            "d": round(endgame.drop, 4),
            "s": endgame.slip_count,
        }
    return record


# How far into a Game the search on My openings can save: 15 moves by each side.
OPENING_PLIES = 30


def opening_record(game: Game) -> list[Any]:
    """One Game for the pages that work in the browser, as a short list because there are thousands:
    end time (Unix), colour (w or b), outcome, opponent, Opening, its first moves in SAN, and
    the two ids a chess.com link to it can have: the number, and the start of the long one,
    which is enough to tell the Games apart, and last Par in percent."""
    board = chess.Board()
    sans = [board.san_and_push(move) for move in game_moves(game)[:OPENING_PLIES]]
    name = opening_name([game]) or ""
    number = game.url.rstrip("/").rsplit("/", 1)[-1]
    moves = " ".join(sans)
    return [
        game.end_time,
        game.colour[0],
        game.outcome,
        game.opponent,
        name,
        moves,
        number,
        game.uuid[:8],
        round(par(game) * 100),
    ]


def site_data(
    player: str,
    games: Sequence[Game],
    analyses: Sequence[GameAnalysis],
    *,
    studies: Mapping[str, str],
    solutions: Mapping[str, Mapping[str, Any]],
    synced_at: int | None,
    now: datetime,
) -> dict[str, Any]:
    """Everything the page needs: the Games, which Lines have a study page and what to play
    instead in them (see Solution.to_dict), and freshness.

    Without a recorded fetch time (stores fetched before it was recorded), the newest Game's
    end is used: the fetch was at least that late, so the page may offer a fetch too early,
    but never misses one.
    """
    by_uuid = {a.uuid: a for a in analyses}
    if synced_at is None and games:
        synced_at = max(g.end_time for g in games)
    return {
        "player": player,
        "updated": int(now.timestamp()),
        "synced_at": synced_at,
        "studies": dict(studies),
        "solutions": dict(solutions),
        "games": [game_record(g, by_uuid.get(g.uuid)) for g in games],
    }
