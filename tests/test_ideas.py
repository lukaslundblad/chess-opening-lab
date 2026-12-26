from __future__ import annotations

import chess

from chess_opening_lab.ideas import idea_occurrences, main_ideas, weak_pawns


def board_after(sans: str) -> chess.Board:
    board = chess.Board()
    for san in sans.split():
        board.push_san(san)
    return board


def uci_line(board: chess.Board, sans: str) -> list[str]:
    board = board.copy()
    moves = []
    for san in sans.split():
        move = board.parse_san(san)
        moves.append(move.uci())
        board.push(move)
    return moves


def test_occurrences_are_per_side_with_the_first_ply() -> None:
    start = board_after("d4 d5 c4 e6 Nc3 Nf6")
    moves = uci_line(start, "Bg5 Be7 e3 O-O Nf3 h6")
    white = idea_occurrences(start, moves, chess.WHITE)
    black = idea_occurrences(start, moves, chess.BLACK)
    assert set(white) == {"Bishop to g5", "Pawn to e3", "Knight to f3"}
    assert set(black) == {"Bishop to e7", "Castle kingside", "Pawn to h6"}
    assert white["Pawn to e3"].ply == 2
    assert white["Pawn to e3"].board.fen() == board_after("d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7").fen()


def test_captures_are_their_own_ideas() -> None:
    start = board_after("d4 Nf6 c4 e5")
    moves = uci_line(start, "dxe5 Ng4 Nf3")
    assert set(idea_occurrences(start, moves, chess.WHITE)) == {"Pawn takes on e5", "Knight to f3"}


def test_weak_pawns() -> None:
    # Black has an isolated d-pawn; White has doubled c-pawns.
    board = chess.Board("4k3/pp3ppp/8/3p4/8/2P5/PPP2PPP/4K3 w - - 0 1")
    assert weak_pawns(board, chess.BLACK) == {chess.D5: "isolated"}
    assert weak_pawns(board, chess.WHITE) == {chess.C3: "doubled", chess.C2: "doubled"}


def test_backward_pawn() -> None:
    # Black's d6 pawn cannot advance to d5 safely (White pawn on e4 covers it)
    # and has no neighbour behind or level to support it.
    board = chess.Board("4k3/pp3ppp/3p4/4p3/4P3/8/PPP2PPP/4K3 w - - 0 1")
    assert weak_pawns(board, chess.BLACK).get(chess.D6) == "backward"


def test_targeting_a_weak_pawn() -> None:
    board = chess.Board("3rk3/pp3ppp/8/3p4/8/8/PP3PPP/3RK1NR w K - 0 1")
    moves = uci_line(board, "Ne2 Rd7 Nf4")
    found = idea_occurrences(board, moves, chess.WHITE)
    assert found["Target the isolated pawn on d5"].move == chess.Move.from_uci("e2f4")


def test_main_ideas_have_share_timing_reasons_and_come_in_order() -> None:
    start = board_after("d4 d5 c4 dxc4")
    masters = [
        uci_line(start, "e3 Nf6 Bxc4"),
        uci_line(start, "e3 e5 Bxc4"),
        uci_line(start, "Nf3 Nf6 e3"),
        uci_line(start, "e4 e5 Nf3"),
    ]

    games, ideas = main_ideas(start, chess.WHITE, masters)

    assert games == 4
    by_name = {i.idea: i for i in ideas}
    assert by_name["Pawn to e3"].share == 0.75
    assert by_name["Bishop takes on c4"].share == 0.5
    assert by_name["Bishop takes on c4"].move_number == 4
    assert "wins the pawn on c4" in by_name["Bishop takes on c4"].reasons
    # Ideas are shown in the order they usually happen: e3 (move 3) before Bxc4 (move 4).
    names = [i.idea for i in ideas]
    assert names.index("Pawn to e3") < names.index("Bishop takes on c4")


def test_no_master_games_means_no_main_ideas() -> None:
    assert main_ideas(chess.Board(), chess.WHITE, []) == (0, [])


def test_a_weak_pawn_that_moves_away_is_not_a_target() -> None:
    # Black's isolated d-pawn advances to d4; White never pressured it.
    board = chess.Board("4k3/pp3ppp/8/3p4/8/8/PP3PPP/4K1NR w K - 0 1")
    moves = uci_line(board, "Nf3 d4 h3")
    assert "Target the isolated pawn on d5" not in idea_occurrences(board, moves, chess.WHITE)


def test_winning_a_weak_pawn_is_a_target() -> None:
    board = chess.Board("4k3/pp3ppp/8/3p4/8/5N2/PP3PPP/3RK3 w - - 0 1")
    moves = uci_line(board, "Rxd5")
    assert "Target the isolated pawn on d5" in idea_occurrences(board, moves, chess.WHITE)
