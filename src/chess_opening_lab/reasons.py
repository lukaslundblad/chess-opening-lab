"""Reasons: why a move is played, read from the board by fixed rules.

Each rule looks at the position before and after one move and, when it applies, gives a
short phrase such as "develops the knight", "gains space" or "stops ...b5". There is no
AI model here (see docs/adr/0001): the phrases are templates filled in from the board.
"""

from __future__ import annotations

from collections.abc import Sequence

import chess

PIECE_NAMES = {
    chess.PAWN: "pawn",
    chess.KNIGHT: "knight",
    chess.BISHOP: "bishop",
    chess.ROOK: "rook",
    chess.QUEEN: "queen",
    chess.KING: "king",
}
VALUES = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 100,
}
CENTRE = (chess.D4, chess.E4, chess.D5, chess.E5)
# How many of the side's next moves a move can be said to prepare.
PREPARE_LOOKAHEAD = 2
MAX_REASONS = 3


def reasons_for(
    board: chess.Board, move: chess.Move, following: Sequence[chess.Move] = ()
) -> list[str]:
    """Why `move` is played on `board`, most telling first, at most MAX_REASONS.

    `following` are the moves of both sides played after `move` in the game; they let a
    move be described as preparing one of the side's next moves.
    """
    side = board.turn
    piece = board.piece_at(move.from_square)
    if piece is None:
        return []
    after = board.copy(stack=False)
    after.push(move)

    found: list[str] = []
    if board.is_castling(move):
        found.append("brings the king to safety")
        if _rooks_connected(after, side):
            found.append("connects the rooks")
    elif board.is_capture(move):
        found.append(_capture_reason(board, move, piece))
    if piece.piece_type == chess.PAWN and not board.is_capture(move):
        found += _pawn_reasons(board, after, move, side)
    elif piece.piece_type != chess.PAWN and not board.is_castling(move):
        found += _piece_reasons(board, after, move, piece)
    found += _opened_lines(board, after, move, side)
    found += _prepared(after, move, following)
    if after.is_check() and not found:
        found.append("gives check")
    if not found:
        found.append(
            "advances the pawn"
            if piece.piece_type == chess.PAWN
            else f"improves the {PIECE_NAMES[piece.piece_type]}"
        )
    return _unique(found)[:MAX_REASONS]


def why(board: chess.Board, san: str) -> str:
    """The Reasons for a move as a sentence, or nothing when they only describe the move."""
    reasons = [
        reason
        for reason in reasons_for(board, board.parse_san(san))
        if reason != "advances the pawn" and not reason.startswith("improves the")
    ]
    if not reasons:
        return ""
    *first, last = reasons
    return f" It {', '.join(first)}{' and ' if first else ''}{last}."


def _capture_reason(board: chess.Board, move: chess.Move, piece: chess.Piece) -> str:
    if board.is_en_passant(move):
        return "takes the pawn en passant"
    captured = board.piece_at(move.to_square)
    assert captured is not None
    name = PIECE_NAMES[captured.piece_type]
    square = chess.square_name(move.to_square)
    if _recaptures(board, move):
        return f"takes back on {square}"
    defended = bool(board.attackers(not board.turn, move.to_square))
    mover, taken = VALUES[piece.piece_type], VALUES[captured.piece_type]
    if taken > mover or (taken >= 1 and not defended):
        return f"wins the {name} on {square}"
    if taken == mover:
        if captured.piece_type == piece.piece_type:
            return f"trades {PIECE_NAMES[piece.piece_type]}s on {square}"
        return f"trades the {PIECE_NAMES[piece.piece_type]} for the {name} on {square}"
    backed_up = len(board.attackers(board.turn, move.to_square)) > 1
    if backed_up:
        return f"takes the {name} on {square}"
    return f"gives the {PIECE_NAMES[piece.piece_type]} for the {name} on {square}"


def _recaptures(board: chess.Board, move: chess.Move) -> bool:
    if not board.move_stack or board.peek().to_square != move.to_square:
        return False
    before = board.copy()
    previous = before.pop()
    return before.is_capture(previous)


def _pawn_reasons(
    board: chess.Board, after: chess.Board, move: chess.Move, side: chess.Color
) -> list[str]:
    found = []
    to = move.to_square
    attacked = after.attacks(to)
    enemy_pawns = after.pieces(chess.PAWN, not side)
    challenged = [sq for sq in attacked if sq in enemy_pawns]
    if challenged:
        found.append("challenges the pawn on " + _squares(challenged))
    pieces = [
        sq
        for sq in attacked
        if (enemy := after.piece_at(sq)) is not None
        and enemy.color != side
        and enemy.piece_type not in (chess.PAWN, chess.KING)
    ]
    if pieces:
        most = max(pieces, key=lambda sq: VALUES[after.piece_type_at(sq) or chess.PAWN])
        name = PIECE_NAMES[after.piece_type_at(most) or chess.PAWN]
        found.append(f"attacks the {name} on {chess.square_name(most)}")
    relative_rank = chess.square_rank(to) if side == chess.WHITE else 7 - chess.square_rank(to)
    if relative_rank >= 4:
        found.append("gains space")
    if relative_rank >= 3 and _is_passed(after, to, side) and not _is_passed_before(board, move):
        found.append("creates a passed pawn")
    stopped = _stopped_moves(board, after, to, side)
    if stopped:
        found.append("stops " + _or_list(stopped))
    supported = [
        sq
        for sq in attacked
        if (own := after.piece_at(sq)) is not None
        and own.color == side
        and own.piece_type != chess.KING
    ]
    if supported and not challenged:
        own = after.piece_at(supported[0])
        assert own is not None
        found.append(
            f"supports the {PIECE_NAMES[own.piece_type]} on {chess.square_name(supported[0])}"
        )
    centre = [
        sq
        for sq in attacked
        if sq in CENTRE and sq not in _pawn_cover(board, side) and after.piece_at(sq) is None
    ]
    if centre and not challenged:
        found.append("controls " + _squares(centre))
    return found


def _piece_reasons(
    board: chess.Board, after: chess.Board, move: chess.Move, piece: chess.Piece
) -> list[str]:
    side = piece.color
    found = []
    name = PIECE_NAMES[piece.piece_type]
    home_rank = 0 if side == chess.WHITE else 7
    if (
        piece.piece_type in (chess.KNIGHT, chess.BISHOP)
        and chess.square_rank(move.from_square) == home_rank
    ):
        found.append(f"develops the {name}")
    before_attacks = board.attacks(move.from_square)
    new_attacks = after.attacks(move.to_square) & ~before_attacks
    for square in new_attacks:
        target = after.piece_at(square)
        if target is None or target.color == side or target.piece_type == chess.KING:
            continue
        undefended = not after.attackers(not side, square)
        if VALUES[target.piece_type] > VALUES[piece.piece_type] or undefended:
            found.append(
                f"attacks the {PIECE_NAMES[target.piece_type]} on {chess.square_name(square)}"
            )
            break
    pinned = _pinned_by(after, move.to_square, side) if piece.piece_type in _SLIDERS else None
    if pinned is not None:
        target = after.piece_at(pinned)
        assert target is not None
        found.append(f"pins the {PIECE_NAMES[target.piece_type]} on {chess.square_name(pinned)}")
    if piece.piece_type in (chess.KNIGHT, chess.BISHOP) and _is_outpost(
        after, move.to_square, side
    ):
        found.append(f"puts the {name} on an outpost")
    file = chess.square_file(move.to_square)
    if piece.piece_type == chess.ROOK and file != chess.square_file(move.from_square):
        file_kind = _file_kind(after, file, side)
        if file_kind:
            found.append(f"takes the {file_kind} {chess.FILE_NAMES[file]}-file")
    centre = [sq for sq in new_attacks if sq in CENTRE]
    if centre:
        found.append("controls " + _squares(centre))
    if piece.piece_type == chess.KING:
        found.append("moves the king")
    return found


def _opened_lines(
    board: chess.Board, after: chess.Board, move: chess.Move, side: chess.Color
) -> list[str]:
    """An own bishop that the move frees, such as a pawn opening its diagonal."""
    opened = []
    if board.is_castling(move):
        return []
    for square in after.pieces(chess.BISHOP, side):
        if square == move.to_square:
            continue
        gained = len(after.attacks(square)) - len(board.attacks(square))
        if gained >= 2:
            piece = after.piece_at(square)
            assert piece is not None
            opened.append(
                f"opens the {PIECE_NAMES[piece.piece_type]} on {chess.square_name(square)}"
            )
    return opened[:1]


def _prepared(after: chess.Board, move: chess.Move, following: Sequence[chess.Move]) -> list[str]:
    """The side's next move, if this move makes room for it or supports its square."""
    side = not after.turn
    board = after.copy(stack=False)
    own_moves = 0
    for later in following:
        if later not in board.legal_moves:
            break
        if board.turn == side:
            own_moves += 1
            if own_moves > PREPARE_LOOKAHEAD:
                break
            if board.piece_at(move.to_square) is None or later.from_square == move.to_square:
                break
            if board.is_castling(later):
                if move.from_square in _castling_path(later):
                    return ["makes room to castle"]
            elif later.to_square == move.from_square:
                return ["makes room for " + board.san(later)]
            elif later.to_square in board.attacks(move.to_square):
                return ["prepares " + board.san(later)]
        board.push(later)
    return []


def _castling_path(castle: chess.Move) -> chess.SquareSet:
    """The squares between the king and the rook that must be empty to castle."""
    rank = chess.square_rank(castle.from_square)
    files = (5, 6) if chess.square_file(castle.to_square) == 6 else (1, 2, 3)
    return chess.SquareSet(chess.square(f, rank) for f in files)


def _stopped_moves(
    board: chess.Board, after: chess.Board, to: chess.Square, side: chess.Color
) -> list[str]:
    """Enemy pawn pushes and piece jumps onto squares this pawn now covers."""
    newly = [sq for sq in after.attacks(to) if sq not in _pawn_cover(board, side)]
    stopped = []
    enemy = after.copy(stack=False)
    enemy.turn = not side
    for move in enemy.pseudo_legal_moves:
        if move.to_square not in newly or enemy.is_capture(move):
            continue
        mover = enemy.piece_at(move.from_square)
        assert mover is not None
        if mover.piece_type in (chess.PAWN, chess.KNIGHT, chess.BISHOP):
            stopped.append("..." + enemy.san(move) if side == chess.WHITE else enemy.san(move))
    return sorted(set(stopped))[:2]


def _pawn_cover(board: chess.Board, side: chess.Color) -> chess.SquareSet:
    covered = chess.SquareSet()
    for square in board.pieces(chess.PAWN, side):
        covered |= board.attacks(square)
    return covered


def _is_passed(board: chess.Board, square: chess.Square, side: chess.Color) -> bool:
    file, rank = chess.square_file(square), chess.square_rank(square)
    for enemy in board.pieces(chess.PAWN, not side):
        ahead = (
            chess.square_rank(enemy) > rank
            if side == chess.WHITE
            else chess.square_rank(enemy) < rank
        )
        if ahead and abs(chess.square_file(enemy) - file) <= 1:
            return False
    return True


def _is_passed_before(board: chess.Board, move: chess.Move) -> bool:
    return _is_passed(board, move.from_square, board.turn)


def _is_outpost(board: chess.Board, square: chess.Square, side: chess.Color) -> bool:
    """In the enemy half, guarded by an own pawn, and out of reach of every enemy pawn."""
    rank = chess.square_rank(square)
    relative = rank if side == chess.WHITE else 7 - rank
    if relative < 4 or relative > 6:
        return False
    if not board.attackers(side, square) & board.pieces(chess.PAWN, side):
        return False
    file = chess.square_file(square)
    for enemy in board.pieces(chess.PAWN, not side):
        enemy_rank = chess.square_rank(enemy)
        can_reach = enemy_rank > rank if side == chess.WHITE else enemy_rank < rank
        if can_reach and abs(chess.square_file(enemy) - file) == 1:
            return False
    return True


def _file_kind(board: chess.Board, file: int, side: chess.Color) -> str | None:
    mask = chess.BB_FILES[file]
    own = board.pieces_mask(chess.PAWN, side) & mask
    enemy = board.pieces_mask(chess.PAWN, not side) & mask
    if not own and not enemy:
        return "open"
    if not own:
        return "half-open"
    return None


def _rooks_connected(board: chess.Board, side: chess.Color) -> bool:
    rooks = list(board.pieces(chess.ROOK, side))
    if len(rooks) != 2 or chess.square_rank(rooks[0]) != chess.square_rank(rooks[1]):
        return False
    return not any(board.piece_at(sq) for sq in chess.SquareSet(chess.between(rooks[0], rooks[1])))


_SLIDERS = (chess.BISHOP, chess.ROOK, chess.QUEEN)


def _pinned_by(board: chess.Board, square: chess.Square, side: chess.Color) -> chess.Square | None:
    """An enemy piece that the slider on `square` pins to a more valuable piece behind it."""
    slider = board.piece_at(square)
    assert slider is not None
    for target in board.attacks(square):
        front = board.piece_at(target)
        if front is None or front.color == side or front.piece_type == chess.PAWN:
            continue
        behind_board = board.copy(stack=False)
        behind_board.remove_piece_at(target)
        line = chess.SquareSet(chess.ray(square, target))
        for behind in behind_board.attacks(square) & line:
            back = behind_board.piece_at(behind)
            if (
                back is not None
                and back.color != side
                and behind not in board.attacks(square)
                and VALUES[back.piece_type] > VALUES[front.piece_type]
                and VALUES[back.piece_type] > VALUES[slider.piece_type]
            ):
                return target
    return None


def _squares(squares: Sequence[chess.Square] | chess.SquareSet) -> str:
    names = sorted(chess.square_name(sq) for sq in squares)
    return " and ".join([", ".join(names[:-1]), names[-1]]) if len(names) > 1 else names[0]


def _or_list(items: Sequence[str]) -> str:
    return " and ".join(items)


def _unique(items: Sequence[str]) -> list[str]:
    seen: set[str] = set()
    out = []
    for item in items:
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out
