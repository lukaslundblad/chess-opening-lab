"""The Own Exit as a choice: the Player's exit moves against the masters' moves.

Every move is judged from the same Opening Position, by how many Master Games played it
and by a deep Stockfish Evaluation from the Player's side.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.theory import MIN_MASTER_GAMES

MASTER_MOVES = 3
PLAYER_MOVES = 3
# The Player's exit move is "about as good" as the masters' best when within this much.
SAME_CENTIPAWNS = 30


@dataclass(frozen=True)
class ExitChoice:
    san: str
    uci: str
    master_games: int
    master_share: float
    player_games: int
    value_cp: int | None  # from the Player's side; None without Stockfish

    @property
    def is_theory(self) -> bool:
        return self.master_games >= MIN_MASTER_GAMES


def exit_choices(
    board: chess.Board,
    master_counts: Mapping[str, int],
    player_exits: Mapping[str, int],
    evaluator: Evaluator | None = None,
) -> list[ExitChoice]:
    """The masters' most played moves, then the Player's exit moves (given in SAN)."""
    total = sum(master_counts.values())
    sign = 1 if board.turn == chess.WHITE else -1
    choices: list[ExitChoice] = []

    def add(move: chess.Move) -> None:
        san = board.san(move)
        if any(c.san == san for c in choices):
            return
        masters = master_counts.get(move.uci(), 0)
        value = None if evaluator is None else sign * evaluator.move_value(board, move.uci())
        choices.append(
            ExitChoice(
                san=san,
                uci=move.uci(),
                master_games=masters,
                master_share=masters / total if total else 0.0,
                player_games=player_exits.get(san, 0),
                value_cp=value,
            )
        )

    theory = sorted(
        ((uci, n) for uci, n in master_counts.items() if n >= MIN_MASTER_GAMES),
        key=lambda kv: -kv[1],
    )
    for uci, _ in theory[:MASTER_MOVES]:
        add(chess.Move.from_uci(uci))
    for san, _ in sorted(player_exits.items(), key=lambda kv: -kv[1])[:PLAYER_MOVES]:
        add(board.parse_san(san))
    return choices


def choice_cost(choices: list[ExitChoice]) -> int | None:
    """How many centipawns the Player's most played exit gives away against the best
    Theory move, or None when that cannot be told."""
    theory = [c.value_cp for c in choices if c.is_theory and c.value_cp is not None]
    played = [c for c in choices if c.player_games and not c.is_theory]
    if not theory or not played or played[0].value_cp is None:
        return None
    usual = max(played, key=lambda c: c.player_games)
    assert usual.value_cp is not None
    return max(theory) - usual.value_cp
