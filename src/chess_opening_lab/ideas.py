"""Main Ideas: what Master Games do from an Opening Position, and why.

An Idea is one concrete thing a side does in the moves after a position: put a piece on a
square, push a pawn, capture on a square, castle, or Target a weak enemy pawn. Main Ideas
are the Ideas that many Master Games share, each shown with when it usually happens, an
example board and its Reasons. They are never compared with the Player's moves from other
positions (see docs/adr/0004).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

import chess

from chess_opening_lab.reasons import reasons_for

# How far into a continuation Ideas are looked for: 12 moves by each side.
IDEA_PLIES = 24
# An Idea is a Main Idea when at least this share of Master Games show it.
MAIN_IDEA_SHARE = 0.3

_PIECE_NAMES = {
    chess.KNIGHT: "Knight",
    chess.BISHOP: "Bishop",
    chess.ROOK: "Rook",
    chess.QUEEN: "Queen",
    chess.KING: "King",
}


def move_ideas(board: chess.Board, move: chess.Move) -> set[str]:
    """What a move does, as the Ideas are called, except for Targets."""
    if board.is_kingside_castling(move):
        return {"Castle kingside"}
    if board.is_queenside_castling(move):
        return {"Castle queenside"}
    piece = board.piece_at(move.from_square)
    assert piece is not None
    square = chess.square_name(move.to_square)
    name = "Pawn" if piece.piece_type == chess.PAWN else _PIECE_NAMES[piece.piece_type]
    verb = "takes on" if board.is_capture(move) else "to"
    return {f"{name} {verb} {square}"}


def weak_pawns(board: chess.Board, side: chess.Color) -> dict[chess.Square, str]:
    """`side`'s isolated, doubled and backward pawns, by square."""
    pawns = board.pieces(chess.PAWN, side)
    files = Counter(chess.square_file(sq) for sq in pawns)
    forward = 1 if side == chess.WHITE else -1
    weak: dict[chess.Square, str] = {}
    for square in pawns:
        file, rank = chess.square_file(square), chess.square_rank(square)
        neighbours = [sq for sq in pawns if abs(chess.square_file(sq) - file) == 1]
        if not neighbours:
            weak[square] = "isolated"
        elif files[file] > 1:
            weak[square] = "doubled"
        else:
            behind_or_level = [
                sq for sq in neighbours if (chess.square_rank(sq) - rank) * forward <= 0
            ]
            stop = rank + forward
            if not behind_or_level and 0 <= stop <= 7:
                stop_square = chess.square(file, stop)
                if board.attackers(not side, stop_square) & board.pieces(chess.PAWN, not side):
                    weak[square] = "backward"
    return weak


@dataclass(frozen=True)
class Occurrence:
    """Where one Idea first shows up in one continuation."""

    ply: int  # index in the continuation (0 is the first move after the position)
    board: chess.Board  # the position just before the move
    move: chess.Move
    following: tuple[chess.Move, ...]


def idea_occurrences(
    board: chess.Board, moves: Sequence[str], side: chess.Color
) -> dict[str, Occurrence]:
    """The first time `side` shows each Idea in the moves (UCI) played from `board`."""
    board = board.copy()
    targets = weak_pawns(board, not side)
    parsed = [chess.Move.from_uci(uci) for uci in moves[:IDEA_PLIES]]
    found: dict[str, Occurrence] = {}
    last_own: Occurrence | None = None
    for ply, move in enumerate(parsed):
        if move not in board.legal_moves:
            break
        if board.turn == side:
            last_own = Occurrence(ply, board.copy(), move, tuple(parsed[ply + 1 :]))
            for idea in move_ideas(board, move):
                found.setdefault(idea, last_own)
        board.push(move)
        for square, kind in targets.items():
            pawn = board.piece_at(square)
            still_there = pawn == chess.Piece(chess.PAWN, not side)
            # Won: the side's own piece now stands where the weak pawn stood.
            won = pawn is not None and pawn.color == side
            if (won or (still_there and len(board.attackers(side, square)) >= 2)) and last_own:
                found.setdefault(f"Target the {kind} pawn on {chess.square_name(square)}", last_own)
    return found


@dataclass(frozen=True)
class MainIdea:
    """A Main Idea with when it usually happens, its Reasons and one example."""

    idea: str
    share: float
    move_number: int  # the usual full-move number in the game
    reasons: tuple[str, ...]
    example: Occurrence


def main_ideas(
    board: chess.Board,
    side: chess.Color,
    continuations: Iterable[Sequence[str]],
    max_ideas: int = 6,
) -> tuple[int, list[MainIdea]]:
    """The Main Ideas `side` shows in Master Games from `board`, and how many games there were."""
    per_game = [idea_occurrences(board, c, side) for c in continuations]
    if not per_game:
        return 0, []
    counts = Counter(idea for found in per_game for idea in found)
    ideas = []
    for idea, n in counts.items():
        share = n / len(per_game)
        if share < MAIN_IDEA_SHARE:
            continue
        occurrences = sorted(
            (found[idea] for found in per_game if idea in found), key=lambda o: o.ply
        )
        typical = occurrences[len(occurrences) // 2]
        reason_counts: Counter[str] = Counter()
        for o in occurrences:
            reason_counts.update(reasons_for(o.board, o.move, o.following))
        # A Reason is kept when it explains at least a third of the occurrences.
        reasons = tuple(
            r for r, k in reason_counts.most_common(3) if k >= max(1, len(occurrences) / 3)
        )
        ideas.append(MainIdea(idea, share, typical.board.fullmove_number, reasons, typical))
    # Keep the most shared Ideas, then show them in the order they usually happen.
    ideas.sort(key=lambda i: (-i.share, i.example.ply))
    chosen = sorted(ideas[:max_ideas], key=lambda i: (i.example.ply, -i.share))
    return len(per_game), chosen
