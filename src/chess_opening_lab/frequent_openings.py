"""Frequent Openings: what the Player keeps playing and plays soundly, for My openings.

They are worked out again for every report and never stored. The page adds them to the Saved
Openings (see docs/adr/0008).
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.exit_choice import SAME_CENTIPAWNS
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.named_lines import deepest_name
from chess_opening_lab.study import numbered
from chess_opening_lab.theory import game_moves
from chess_opening_lab.transition import GameAnalysis

# Only recent Games count, so an opening the Player has given up goes away by itself.
RECENT = timedelta(days=365)
# A move belongs to a Frequent Opening when this many of those Games play it.
MIN_GAMES = 5
# A shorter line, such as 1.c4 e6, says nothing about how the Player goes on.
MIN_OWN_MOVES = 2
# As far as the search on My openings goes: 15 moves by each side.
MAX_PLIES = 30


@dataclass(frozen=True)
class FrequentLine:
    moves: tuple[str, ...]  # SAN, ending with a move by the Player
    games: int


@dataclass
class FrequentOpening:
    """The frequent lines of one colour whose Named Lines share an opening's name."""

    name: str
    colour: Colour
    lines: list[FrequentLine] = field(default_factory=list)

    @property
    def games(self) -> int:
        """How many Games followed one of the lines to its end."""
        return sum(line.games for line in self.lines)

    def to_dict(self) -> dict[str, Any]:
        """The opening in the shape of a Saved Opening, with its number of Games.

        A Named Line's variation becomes the name of the one line in it, or of the Variation
        when several lines go through it. When different move orders lead to the same name, all
        but the most played one also name the move that sets them apart. The ids are the same
        every night.
        """
        variations: dict[tuple[str, tuple[str, ...]], list[FrequentLine]] = defaultdict(list)
        for line in self.lines:
            name, ply = deepest_name(line.moves)
            variations[(name.partition(": ")[2], line.moves[:ply])].append(line)
        line_names: dict[tuple[str, ...], str] = {}
        names: dict[str, str] = {}
        first_with: dict[str, tuple[str, ...]] = {}
        ranked = sorted(variations.items(), key=lambda kv: -sum(line.games for line in kv[1]))
        for (variation, moves), members in ranked:
            if not variation:
                continue
            usual = first_with.setdefault(variation, moves)
            label = variation if usual == moves else f"{variation} ({_parting(moves, usual)})"
            if len(members) == 1:
                line_names[members[0].moves] = label
            else:
                names[" ".join(moves)] = label
        return {
            "id": _stable_id(f"{self.colour}:{self.name}"),
            "name": self.name,
            "colour": self.colour,
            "games": self.games,
            "lines": [
                {
                    "id": _stable_id(f"{self.colour}:{' '.join(line.moves)}"),
                    "name": line_names.get(line.moves, ""),
                    "moves": list(line.moves),
                }
                for line in self.lines
            ],
            "names": names,
            "notes": {},
        }


def find_frequent_openings(
    games: Sequence[Game],
    analyses: Sequence[GameAnalysis],
    evaluator: Evaluator | None,
    now: datetime,
) -> list[FrequentOpening]:
    """The openings the Player played often in the last year, the most played first.

    A line follows the moves that at least MIN_GAMES Games share, and stops before a move of
    the Player's that doesn't hold up. A move holds up when it is Theory, or when a deep
    Evaluation puts it less than SAME_CENTIPAWNS behind Stockfish's best move in the same
    position. Without Stockfish only Theory holds up.
    """
    since = (now - RECENT).timestamp()
    by_uuid = {a.uuid: a for a in analyses}
    found: dict[tuple[Colour, str], FrequentOpening] = {}
    colours: tuple[Colour, ...] = ("white", "black")
    for colour in colours:
        recent = [
            _Opening(_first_moves(game), _theory_plies(by_uuid.get(game.uuid)))
            for game in games
            if game.colour == colour and game.end_time >= since
        ]
        lines: list[FrequentLine] = []
        _follow(chess.Board(), (), recent, None, colour, evaluator, lines)
        for line in _longest(lines):
            name = deepest_name(line.moves)[0].partition(": ")[0] or "Other openings"
            opening = found.setdefault((colour, name), FrequentOpening(name, colour))
            opening.lines.append(line)
    for opening in found.values():
        opening.lines.sort(key=lambda line: -line.games)
    return sorted(found.values(), key=lambda o: (-o.games, o.colour, o.name))


@dataclass(frozen=True)
class _Opening:
    """The first moves of a Game, and how many of its moves are Theory."""

    moves: tuple[str, ...]
    theory_plies: int


def _first_moves(game: Game) -> tuple[str, ...]:
    board = chess.Board()
    return tuple(board.san_and_push(move) for move in game_moves(game)[:MAX_PLIES])


def _theory_plies(analysis: GameAnalysis | None) -> int:
    if analysis is None:
        return 0
    return MAX_PLIES if analysis.exit is None else analysis.exit.ply


def _follow(
    board: chess.Board,
    moves: tuple[str, ...],
    games: Sequence[_Opening],
    end: FrequentLine | None,
    colour: Colour,
    evaluator: Evaluator | None,
    lines: list[FrequentLine],
) -> None:
    """Add every frequent line from this position to `lines`. `end` is the line up to the
    Player's last move, where it stops if no frequent move follows."""
    ply = len(moves)
    players_turn = (board.turn == chess.WHITE) == (colour == "white")
    replies: Mapping[str, list[_Opening]] = defaultdict(list)
    for game in games:
        if len(game.moves) > ply:
            replies[game.moves[ply]].append(game)
    before = len(lines)
    for san, members in sorted(replies.items(), key=lambda kv: -len(kv[1])):
        if len(members) < MIN_GAMES:
            continue
        if players_turn:
            is_theory = any(game.theory_plies > ply for game in members)
            if not is_theory and not _holds_up(board, san, evaluator):
                continue
        after = board.copy(stack=False)
        after.push_san(san)
        path = (*moves, san)
        reached = FrequentLine(path, len(members)) if players_turn else end
        _follow(after, path, members, reached, colour, evaluator, lines)
    if len(lines) == before and end is not None and _own_moves(end, colour) >= MIN_OWN_MOVES:
        lines.append(end)


def _longest(lines: Sequence[FrequentLine]) -> list[FrequentLine]:
    """The lines without those that another one repeats or continues, which come from frequent
    replies that no frequent move of the Player's follows."""
    covered = {line.moves[:n] for line in lines for n in range(len(line.moves))}
    return [line for line in dict.fromkeys(lines) if line.moves not in covered]


def _own_moves(line: FrequentLine, colour: Colour) -> int:
    return (len(line.moves) + (colour == "white")) // 2


def _holds_up(board: chess.Board, san: str, evaluator: Evaluator | None) -> bool:
    if evaluator is None:
        return False
    best = evaluator.best_line(board, 1)
    played = board.parse_san(san).uci()
    if not best or best[0] == played:
        return True
    sign = 1 if board.turn == chess.WHITE else -1
    cost = sign * (evaluator.move_value(board, best[0]) - evaluator.move_value(board, played))
    return cost < SAME_CENTIPAWNS


def _parting(moves: Sequence[str], usual: Sequence[str]) -> str:
    """The first move that isn't in `usual`, such as "2.Nf3"."""
    ply = next((i for i, (a, b) in enumerate(zip(moves, usual, strict=False)) if a != b), 0)
    return numbered(moves[ply : ply + 1], ply)


def _stable_id(text: str) -> str:
    return "games-" + hashlib.sha1(text.encode()).hexdigest()[:12]
