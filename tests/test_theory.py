from __future__ import annotations

import chess

from chess_opening_lab.positions import position_key
from chess_opening_lab.theory import find_book_exit
from tests.conftest import FakeTheory, make_game

CATALAN = "d4 Nf6 c4 e6 g3 d5 Bg2 dxc4"


def test_player_leaves_theory() -> None:
    game = make_game(f"{CATALAN} e3", colour="white")

    book_exit = find_book_exit(game, FakeTheory(CATALAN))

    assert book_exit is not None
    assert book_exit.by == "player"
    assert book_exit.ply == 8
    assert book_exit.line == (*CATALAN.split(), "e3")
    assert book_exit.exit_move_masters == 0


def test_opponent_leaves_theory() -> None:
    game = make_game("d4 e6 Bg5 Be7", colour="white")
    book_exit = find_book_exit(game, FakeTheory("d4 e6 c4"))

    assert book_exit is not None
    assert book_exit.by == "player"  # Bg5 is White's, and the Player is White

    game = make_game("d4 e6 c4 Qh4", colour="white")
    book_exit = find_book_exit(game, FakeTheory("d4 e6 c4 Nf6"))
    assert book_exit is not None
    assert book_exit.by == "opponent"
    assert book_exit.line[-1] == "Qh4"


def test_rarely_played_move_is_not_theory() -> None:
    theory = FakeTheory("e4 c6", games=100)
    theory.counts[position_key(chess.Board())]["g2g4"] = 5
    book_exit = find_book_exit(make_game("g4 c6"), theory)
    assert book_exit is not None
    assert book_exit.ply == 0


def test_game_that_never_leaves_theory() -> None:
    assert find_book_exit(make_game("e4 c6 d4"), FakeTheory("e4 c6 d4 d5")) is None


def test_transpositions_share_theory() -> None:
    # The masters only played 1.Nf3 d5 2.d4, but 1.d4 d5 2.Nf3 reaches the same position.
    theory = FakeTheory("Nf3 d5 d4 Nf6", "d4 d5 Nf3")
    assert find_book_exit(make_game("d4 d5 Nf3 Nf6"), theory) is None
