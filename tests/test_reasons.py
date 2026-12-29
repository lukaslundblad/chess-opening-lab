from __future__ import annotations

import json
from pathlib import Path

import chess

from chess_opening_lab.reasons import reasons_for


def reasons(sans: str, move: str, following: str = "") -> list[str]:
    board = chess.Board()
    for san in sans.split():
        board.push_san(san)
    parsed = board.parse_san(move)
    probe = board.copy()
    probe.push(parsed)
    later = []
    for san in following.split():
        m = probe.parse_san(san)
        later.append(m)
        probe.push(m)
    return reasons_for(board, parsed, later)


def test_pawn_to_d5_gains_space_and_stops_moves() -> None:
    assert reasons("d4 c5", "d5") == ["gains space", "stops ...Nc6 and ...e6"]


def test_development_centre_and_preparing_a_move() -> None:
    found = reasons("d4 c5 d5 d6", "Nc3", "Nf6 e4")
    assert found == ["develops the knight", "controls d5 and e4", "prepares e4"]


def test_making_room_to_castle() -> None:
    found = reasons("e4 e5 Nf3 Nc6", "Bc4", "Bc5 O-O")
    assert "makes room to castle" in found


def test_castling_and_connected_rooks() -> None:
    assert reasons("e4 e5 Nf3 Nc6 Bc4 Bc5", "O-O") == ["brings the king to safety"]
    developed = "e4 e5 Nf3 Nc6 Bc4 Bc5 d3 d6 Qe2 Nf6 Bd2 a6 Nc3 h6"
    assert reasons(developed, "O-O-O") == ["brings the king to safety", "connects the rooks"]


def test_captures() -> None:
    assert reasons("d4 d5 c4 dxc4 e3 Nf6", "Bxc4")[0] == "wins the pawn on c4"
    assert reasons("e4 d5", "exd5")[0] == "trades pawns on d5"
    assert reasons("e4 d5 exd5", "Qxd5")[0] == "takes back on d5"
    assert reasons("e4 e5 Nf3 Nc6 Bb5 a6", "Bxc6")[0] == "trades the bishop for the knight on c6"


def test_pawn_challenge_and_opened_bishop() -> None:
    assert reasons("d4 d5 Nf3 Nf6", "c4")[0] == "challenges the pawn on d5"
    assert "opens the bishop on f1" in reasons("d4 d5 c4 c6", "e3")


def test_attacks_and_pins() -> None:
    assert "pins the knight on f6" in reasons("d4 d5 c4 e6 Nc3 Nf6", "Bg5")
    assert "attacks the pawn on b7" in reasons("d4 d5 c4 c6 Nc3 Nf6 Nf3 Bf5", "Qb3")


def test_rook_on_an_open_file() -> None:
    board = chess.Board("4k3/pp3ppp/8/8/8/8/PP3PPP/R3K3 w - - 0 1")
    assert reasons_for(board, chess.Move.from_uci("a1d1"))[0] == "takes the open d-file"


def test_a_move_always_gets_a_reason() -> None:
    board = chess.Board("4k3/8/8/8/8/8/8/R3K3 w - - 0 1")
    assert reasons_for(board, chess.Move.from_uci("a1a2")) == ["improves the rook"]


def test_making_room_for_a_later_move() -> None:
    assert "makes room for Bg7" in reasons("d4", "g6", "c4 Bg7")


def test_a_pawn_attacks_a_piece() -> None:
    assert reasons("e4 e6 d4 d5 Nc3 Nf6", "e5")[0] == "attacks the knight on f6"


def test_the_browser_is_held_to_the_same_reasons() -> None:
    """tests/js/reasons.test.mjs checks reasons.mjs against the same list."""
    cases = json.loads((Path(__file__).parent / "reasons.json").read_text())
    for case in cases:
        assert reasons(case["moves"], case["san"], case["following"]) == case["reasons"], case
