"""Habits: what the Player keeps playing in the positions they keep reaching after a Book Exit.

A Habit is judged only against Stockfish's best move in that same position, never against
Master Games from another position (see docs/adr/0004).
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

import chess

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Game
from chess_opening_lab.positions import expected_score, position_key
from chess_opening_lab.theory import BookExit, game_moves
from chess_opening_lab.transition import TRANSITION_PLIES

# A position is a Recurring Position when this many of the Line's Games reach it,
# and at least this share of them.
MIN_GAMES = 3
MIN_SHARE = 0.2
# A move is only a Habit when the Player chose it at least this often there.
MIN_TIMES = 2
# A Habit costs too much when it lowers the expected score by this much against the best move.
COSTLY_DROP = 0.03
MAX_HABITS = 8


@dataclass(frozen=True)
class Habit:
    """The Player's usual move in a Recurring Position, against Stockfish's best move there."""

    path: tuple[str, ...]  # SAN moves from the Opening Position, by the most common route
    start_ply: int  # ply of the Opening Position, for move numbers
    fen: str
    games: int
    move: str
    times: int
    best: str
    cost_cp: int
    drop: float

    @property
    def costly(self) -> bool:
        return self.drop >= COSTLY_DROP


def find_habits(
    games: Sequence[Game], exits: dict[str, BookExit], evaluator: Evaluator
) -> list[Habit]:
    visits: dict[str, set[str]] = defaultdict(set)
    moves_played: dict[str, Counter[str]] = defaultdict(Counter)
    paths: dict[str, Counter[tuple[str, ...]]] = defaultdict(Counter)
    boards: dict[str, chess.Board] = {}
    start_ply = 0
    for game in games:
        book_exit = exits[game.uuid]
        start_ply = book_exit.ply
        player = chess.WHITE if game.colour == "white" else chess.BLACK
        moves = game_moves(game)
        board = chess.Board()
        for move in moves[: book_exit.ply]:
            board.push(move)
        path: list[str] = []
        # The exit move itself is the Own Exit, judged on its own; Habits start after it.
        for ply in range(book_exit.ply, min(len(moves), book_exit.ply + TRANSITION_PLIES)):
            move = moves[ply]
            if board.turn == player and ply > book_exit.ply:
                key = position_key(board)
                if game.uuid not in visits[key]:
                    visits[key].add(game.uuid)
                    moves_played[key][board.san(move)] += 1
                    paths[key][tuple(path)] += 1
                    boards.setdefault(key, board.copy())
            path.append(board.san(move))
            board.push(move)

    needed = max(MIN_GAMES, MIN_SHARE * len(games))
    habits = []
    for key, seen in visits.items():
        if len(seen) < needed:
            continue
        board = boards[key]
        usual, times = moves_played[key].most_common(1)[0]
        if times < MIN_TIMES:
            continue
        best_line = evaluator.best_line(board, 1)
        if not best_line:
            continue
        best_uci = best_line[0]
        best = board.san(chess.Move.from_uci(best_uci))
        sign = 1 if board.turn == chess.WHITE else -1
        usual_cp = sign * evaluator.move_value(board, board.parse_san(usual).uci())
        best_cp = max(sign * evaluator.move_value(board, best_uci), usual_cp)
        habits.append(
            Habit(
                path=paths[key].most_common(1)[0][0],
                start_ply=start_ply,
                fen=board.fen(),
                games=len(seen),
                move=usual,
                times=times,
                best=best,
                cost_cp=0 if usual == best else best_cp - usual_cp,
                drop=0.0
                if usual == best
                else round(expected_score(best_cp) - expected_score(usual_cp), 4),
            )
        )
    habits.sort(key=lambda h: (len(h.path), -h.games))
    return habits[:MAX_HABITS]
