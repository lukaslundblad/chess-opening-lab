"""Recommendations: Alternatives in the Player's Repertoire, and New Openings to explore.

Every move is judged in the position where it is played (see docs/adr/0004): by how often
Master Games play it there and by a deep Stockfish Evaluation from the Player's side.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.exit_choice import SAME_CENTIPAWNS
from chess_opening_lab.games import Game
from chess_opening_lab.study import board_after, opening_name
from chess_opening_lab.theory import MIN_MASTER_GAMES, game_moves
from chess_opening_lab.transition import GameAnalysis

# A New Opening must be played in at least this share of Master Games from its position.
NEW_OPENING_SHARE = 0.03
MAX_NEW_OPENINGS = 6
# The Player meets an opponent's first move this often (as Black) before it gets its own list.
SITUATION_SHARE = 0.1
# Alternatives: positions inside Theory the Player has reached at least this often.
MIN_ALTERNATIVE_GAMES = 15
ALTERNATIVE_SHARE = 0.1
MAX_POSITIONS_CHECKED = 30
MAX_ALTERNATIVES = 8
_POINTS = {"win": 1.0, "draw": 0.5, "loss": 0.0}

# Names for the first moves. chess.com names each Game after its whole opening, which is too
# specific here, so these come first; deeper positions use chess.com's names.
OPENING_NAMES: dict[tuple[str, ...], str] = {
    ("e4",): "King's Pawn Opening",
    ("d4",): "Queen's Pawn Opening",
    ("Nf3",): "Reti Opening",
    ("c4",): "English Opening",
    ("g3",): "King's Fianchetto Opening",
    ("b3",): "Nimzo-Larsen Attack",
    ("f4",): "Bird's Opening",
    ("e4", "c5"): "Sicilian Defense",
    ("e4", "e5"): "Open Game",
    ("e4", "e6"): "French Defense",
    ("e4", "c6"): "Caro-Kann Defense",
    ("e4", "d6"): "Pirc Defense",
    ("e4", "g6"): "Modern Defense",
    ("e4", "Nf6"): "Alekhine's Defense",
    ("e4", "d5"): "Scandinavian Defense",
    ("e4", "Nc6"): "Nimzowitsch Defense",
    ("d4", "Nf6"): "Indian Defense",
    ("d4", "d5"): "Closed Game",
    ("d4", "e6"): "Horwitz Defense",
    ("d4", "f5"): "Dutch Defense",
    ("d4", "d6"): "Old Indian Defense",
    ("d4", "g6"): "Modern Defense",
    ("d4", "c5"): "Old Benoni Defense",
    ("d4", "e5"): "Englund Gambit",
    ("c4", "Nf6"): "English Opening: Anglo-Indian Defense",
    ("c4", "e5"): "English Opening: Reversed Sicilian",
    ("c4", "e6"): "English Opening: Agincourt Defense",
    ("c4", "c5"): "English Opening: Symmetrical Variation",
    ("c4", "c6"): "English Opening: Caro-Kann Defensive System",
    ("c4", "g6"): "English Opening: Great Snake Variation",
    ("Nf3", "Nf6"): "Reti Opening: Indian Variation",
    ("Nf3", "d5"): "Reti Opening",
    ("Nf3", "c5"): "Reti Opening: Sicilian Invitation",
}


class MasterMoves(Protocol):
    def master_move_counts(self, board: chess.Board) -> dict[str, int]: ...


@dataclass(frozen=True)
class Candidate:
    """A move from a position, with how the masters and the Player have fared with it."""

    path: tuple[str, ...]  # the moves from the start, ending with this move
    master_games: int
    master_share: float
    player_games: int
    player_score: float | None
    value_cp: int | None  # deep Evaluation from the Player's side; None without Stockfish
    name: str | None

    @property
    def san(self) -> str:
        return self.path[-1]


@dataclass(frozen=True)
class Situation:
    """A starting point for New Openings: White's first move, or Black's reply to one."""

    title: str
    colour: str
    moves: tuple[str, ...]
    games: int
    candidates: tuple[Candidate, ...]

    @property
    def usual(self) -> Candidate | None:
        played = [c for c in self.candidates if c.player_games]
        return max(played, key=lambda c: c.player_games) if played else None

    @property
    def new_openings(self) -> tuple[Candidate, ...]:
        usual = self.usual
        return tuple(c for c in self.candidates if c is not usual and c.master_games)


@dataclass(frozen=True)
class Alternative:
    """A position in the Player's Repertoire where a masters' move beats the Player's move."""

    colour: str
    moves: tuple[str, ...]  # the position, as the moves from the start
    games: int
    usual: Candidate
    better: Candidate

    @property
    def gain_cp(self) -> int:
        assert self.usual.value_cp is not None and self.better.value_cp is not None
        return self.better.value_cp - self.usual.value_cp


# Opening moves are read once per Game, this far.
OPENING_PLIES = 30


def _openings(games: Sequence[Game]) -> dict[str, tuple[str, ...]]:
    """The first OPENING_PLIES moves (SAN) of each Game, by uuid."""
    out = {}
    for game in games:
        board = chess.Board()
        sans = []
        for move in game_moves(game)[:OPENING_PLIES]:
            sans.append(board.san(move))
            board.push(move)
        out[game.uuid] = tuple(sans)
    return out


def _player_value(board: chess.Board, uci: str, evaluator: Evaluator | None) -> int | None:
    if evaluator is None:
        return None
    sign = 1 if board.turn == chess.WHITE else -1
    return sign * evaluator.move_value(board, uci)


def _candidates(
    moves: tuple[str, ...],
    counts: Mapping[str, int],
    played: Mapping[str, list[float]],
    names: Mapping[tuple[str, ...], str],
    evaluator: Evaluator | None,
    *,
    min_share: float,
    limit: int,
) -> list[Candidate]:
    """The masters' moves with at least `min_share` of their games, plus the Player's usual
    move, each with its numbers."""
    board = board_after(moves)
    total = sum(counts.values())
    by_san: dict[str, int] = {}
    for uci, n in counts.items():
        move = chess.Move.from_uci(uci)
        if move in board.legal_moves:
            by_san[board.san(move)] = n
    chosen = [
        san
        for san, n in sorted(by_san.items(), key=lambda kv: -kv[1])
        if total and n >= MIN_MASTER_GAMES and n / total >= min_share
    ][:limit]
    if played:
        usual = max(played, key=lambda san: len(played[san]))
        if usual not in chosen:
            chosen.append(usual)
    out = []
    for san in chosen:
        path = (*moves, san)
        scores = played.get(san, [])
        out.append(
            Candidate(
                path=path,
                master_games=by_san.get(san, 0),
                master_share=by_san.get(san, 0) / total if total else 0.0,
                player_games=len(scores),
                player_score=sum(scores) / len(scores) if scores else None,
                value_cp=_player_value(board, board.parse_san(san).uci(), evaluator),
                name=OPENING_NAMES.get(path) or names.get(path),
            )
        )
    return out


def _played(
    games: Sequence[Game],
    openings: Mapping[str, tuple[str, ...]],
    colour: str,
    moves: tuple[str, ...],
) -> tuple[dict[str, list[float]], dict[tuple[str, ...], str]]:
    """The Player's next moves after `moves` (with their results), and chess.com's opening
    name for each move they played."""
    played: dict[str, list[float]] = defaultdict(list)
    named: dict[str, list[Game]] = defaultdict(list)
    for game in games:
        if game.colour != colour:
            continue
        sans = openings[game.uuid][: len(moves) + 1]
        if len(sans) == len(moves) + 1 and sans[:-1] == moves:
            played[sans[-1]].append(_POINTS[game.outcome])
            named[sans[-1]].append(game)
    names = {}
    for san, members in named.items():
        name = opening_name(members)
        if name:
            names[(*moves, san)] = name
    return played, names


def find_situations(
    games: Sequence[Game], masters: MasterMoves, evaluator: Evaluator | None
) -> list[Situation]:
    """White's first move, then Black's reply to each first move the Player often meets."""
    openings = _openings(games)
    starts: list[tuple[str, str, tuple[str, ...], int]] = []
    white = [g for g in games if g.colour == "white"]
    if white:
        starts.append(("Your first move as White", "white", (), len(white)))
    black = [g for g in games if g.colour == "black"]
    firsts = Counter(openings[g.uuid][:1] for g in black)
    for first, n in firsts.most_common():
        if len(first) == 1 and n / len(black) >= SITUATION_SHARE:
            starts.append((f"As Black against 1.{first[0]}", "black", first, n))
    situations = []
    for title, colour, moves, count in starts:
        played, names = _played(games, openings, colour, moves)
        counts = masters.master_move_counts(board_after(moves))
        candidates = _candidates(
            moves,
            counts,
            played,
            names,
            evaluator,
            min_share=NEW_OPENING_SHARE,
            limit=MAX_NEW_OPENINGS,
        )
        situations.append(Situation(title, colour, moves, count, tuple(candidates)))
    return situations


def find_alternatives(
    games: Sequence[Game],
    analyses: Sequence[GameAnalysis],
    masters: MasterMoves,
    evaluator: Evaluator,
    skip: Sequence[tuple[str, ...]] = (),
) -> list[Alternative]:
    """Positions inside Theory that the Player reaches often, where a move the masters often
    play is better by Stockfish than the Player's usual move. `skip` holds positions already
    covered elsewhere, such as the Situations."""
    openings = _openings(games)
    exits = {a.uuid: a.exit for a in analyses if a.exit is not None}
    reached: Counter[tuple[str, tuple[str, ...]]] = Counter()
    for game in games:
        book_exit = exits.get(game.uuid)
        if book_exit is None:
            continue
        sans = openings[game.uuid][: book_exit.ply]
        first = 0 if game.colour == "white" else 1
        for ply in range(first, len(sans), 2):
            reached[(game.colour, sans[:ply])] += 1
    alternatives = []
    checked = 0
    for (colour, moves), count in reached.most_common():
        if count < MIN_ALTERNATIVE_GAMES or checked >= MAX_POSITIONS_CHECKED:
            break
        if moves in skip:
            continue
        checked += 1
        played, names = _played(games, openings, colour, moves)
        if not played:
            continue
        candidates = _candidates(
            moves,
            masters.master_move_counts(board_after(moves)),
            played,
            names,
            evaluator,
            min_share=ALTERNATIVE_SHARE,
            limit=3,
        )
        usual = max(candidates, key=lambda c: c.player_games)
        others = [c for c in candidates if c is not usual and c.master_games]
        if not others or usual.value_cp is None:
            continue
        better = max(others, key=lambda c: c.value_cp or 0)
        if better.value_cp is not None and better.value_cp - usual.value_cp >= SAME_CENTIPAWNS:
            alternatives.append(Alternative(colour, moves, count, usual, better))
    alternatives.sort(key=lambda a: a.games * a.gain_cp, reverse=True)
    return alternatives[:MAX_ALTERNATIVES]
