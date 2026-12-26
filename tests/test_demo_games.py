from __future__ import annotations

import io
from collections.abc import Sequence
from itertools import pairwise

import chess
import chess.pgn

from chess_opening_lab.clocks import seconds_left, time_control
from chess_opening_lab.demo_games import DEMO_NOW, DEMO_PLAYER, OPPONENTS, RIVALS, make_games
from chess_opening_lab.games import Game
from chess_opening_lab.offline import NotCached
from chess_opening_lab.theory import find_book_exit, game_moves
from tests.conftest import FakeTheory

THEORY = ("d4 d5 c4 e6 Nc3 Nf6", "d4 Nf6 c4 e6 Nc3 Bb4", "e4 c6 d4 d5 e5 Bf5", "e4 c6 Nc3 d5")


class FirstMoves:
    """Likes the first few legal moves, each a little less than the one before."""

    def ranked(
        self, board: chess.Board, among: Sequence[chess.Move] | None = None
    ) -> list[tuple[int, chess.Move]]:
        moves = sorted(among or board.legal_moves, key=chess.Move.uci)
        return [(-20 * i, move) for i, move in enumerate(moves[:4])]


def make(count: int = 24, seed: int = 1) -> list[Game]:
    return make_games(count, FakeTheory(*THEORY), FirstMoves(), seed=seed, log=lambda _: None)


def test_the_same_seed_makes_the_same_games() -> None:
    assert make() == make()
    assert make(seed=2) != make()


def test_the_games_are_legal_and_look_like_chess_com_s() -> None:
    for game in make():
        parsed = chess.pgn.read_game(io.StringIO(game.pgn))
        assert parsed is not None
        assert not parsed.errors
        assert parsed.headers["White" if game.colour == "white" else "Black"] == DEMO_PLAYER
        assert "??" not in parsed.headers["Date"]
        assert time_control(game) is not None
        assert len(seconds_left(game)) == len(game_moves(game))


def test_nobody_in_them_can_be_real() -> None:
    # chess.com usernames have no spaces, and the Games link to nothing.
    assert all(" " in name for name in (DEMO_PLAYER, *OPPONENTS))
    assert set(RIVALS) <= set(OPPONENTS)
    for game in make():
        assert game.opponent in OPPONENTS
        assert not game.url.startswith("http")


def test_they_end_before_the_demo_s_day_with_some_in_the_last_week() -> None:
    now = DEMO_NOW.timestamp()
    times = [game.end_time for game in make()]
    assert times == sorted(set(times))
    assert times[-1] <= now
    assert sum(time >= now - 7 * 86_400 for time in times) >= 6


def test_ratings_follow_the_results() -> None:
    by_class: dict[str, list[Game]] = {}
    for game in make(60):
        by_class.setdefault(game.time_class, []).append(game)
    for games in by_class.values():
        for before, after in pairwise(games):
            change = after.player_rating - before.player_rating
            assert change >= 0 if before.outcome == "win" else True
            assert change <= 0 if before.outcome == "loss" else True


def test_a_game_never_stays_in_theory_that_cannot_be_checked() -> None:
    """With stored answers only, a Game leaves Theory before the first position without one, so
    that its Book Exit is a real one."""

    class Stored(FakeTheory):
        def master_move_counts(self, board: chess.Board) -> dict[str, int]:
            counts = super().master_move_counts(board)
            if not counts:
                raise NotCached(board.fen())
            return counts

    theory = Stored(*THEORY)
    for game in make_games(20, theory, FirstMoves(), log=lambda _: None):
        assert find_book_exit(game, theory) is not None
