from __future__ import annotations

import chess

from chess_opening_lab.games import Game
from chess_opening_lab.recommendations import find_alternatives, find_situations
from chess_opening_lab.recommendations_page import build_recommendations, opening_slug
from chess_opening_lab.theory import BookExit
from chess_opening_lab.transition import GameAnalysis
from tests.conftest import (
    FakeEvaluator,
    FakeTheory,
    assert_marks_can_be_played,
    make_game,
    without_marks,
)


class Masters(FakeTheory):
    def master_continuations(self, board: chess.Board) -> list[list[str]]:
        return [["g1f3", "b8c6", "f1b5"]] * 3


def white_games(moves: str, count: int, outcome: str = "loss", start: int = 0) -> list[Game]:
    return [
        make_game(moves, uuid=f"w{start + i}", colour="white", outcome=outcome)
        for i in range(count)
    ]


def test_situations_show_the_players_usual_move_and_the_masters_other_choices() -> None:
    games = white_games("d4 d5", 8) + white_games("e4 e5", 2, outcome="win", start=8)
    for i in range(10):
        games.append(make_game("e4 e6", uuid=f"b{i}", colour="black"))
    masters = Masters(*["e4"] * 6, *["d4"] * 4, "c4", "e4 c5", "e4 c5", "e4 e6", games=100)
    evaluator = FakeEvaluator({"e4": 30, "d4": 25, "c4": 10})

    white, black = find_situations(games, masters, evaluator)

    assert white.title == "Your first move as White"
    assert white.usual is not None and white.usual.san == "d4"
    assert white.usual.player_games == 8
    assert white.usual.player_score == 0.0
    assert [c.san for c in white.new_openings] == ["e4", "c4"]
    e4 = white.new_openings[0]
    assert e4.name == "King's Pawn Opening"
    assert e4.player_games == 2 and e4.player_score == 1.0
    assert e4.value_cp == 30
    assert round(e4.master_share, 2) == 0.64  # 900 of 1,400 Master Games
    # Black's list starts from the first move the Player meets, with values from Black's side.
    assert black.title == "As Black against 1.e4"
    assert black.usual is not None and black.usual.san == "e6"
    assert [c.san for c in black.new_openings] == ["c5"]
    assert black.new_openings[0].name == "Sicilian Defense"


def test_alternatives_need_a_masters_move_that_stockfish_rates_clearly_higher() -> None:
    line = ("e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5")
    games = white_games("e4 e5 Nf3 Nc6 Bc4 Bc5 d3", 20)
    exit_ = BookExit(
        ply=6, by="player", line=(*line, "d3"), exit_move_masters=0, last_theory_key=""
    )
    analyses = [GameAnalysis(g.uuid, exit_, 0.5, 0.5, 0.5) for g in games]
    masters = Masters("e4 e5 Nf3 Nc6 Bb5", "e4 e5 Nf3 Nc6 Bc4 Bc5", games=100)
    evaluator = FakeEvaluator({"e4 e5 Nf3 Nc6 Bb5": 40, "e4 e5 Nf3 Nc6 Bc4": 0})

    (alternative,) = find_alternatives(games, analyses, masters, evaluator)

    assert alternative.moves == ("e4", "e5", "Nf3", "Nc6")
    assert alternative.usual.san == "Bc4"
    assert alternative.better.san == "Bb5"
    assert alternative.gain_cp == 40
    assert alternative.games == 20
    # A small difference is no recommendation.
    close = FakeEvaluator({"e4 e5 Nf3 Nc6 Bb5": 20, "e4 e5 Nf3 Nc6 Bc4": 0})
    assert find_alternatives(games, analyses, masters, close) == []


def test_the_page_lists_alternatives_new_openings_and_a_page_for_each() -> None:
    games = white_games("d4 d5", 8)
    masters = Masters(*["d4"] * 5, *["e4"] * 5, "e4 e5 Nf3 Nc6", games=100)
    evaluator = FakeEvaluator({"e4": 30, "d4": 25})

    result = build_recommendations("laselu", games, [], masters, evaluator)

    assert_marks_can_be_played(result.markdown)
    md = without_marks(result.markdown)
    assert md.startswith("# Opening recommendations for laselu")
    assert "## New lines in your openings" in md
    assert "## New openings to explore" in md
    assert "You play **1.d4** in 8 of your 8 Games here and score 0%" in md
    slug = opening_slug(("e4",))
    assert f'<a href="try-{slug}.html">Explore</a>' in md
    assert "you: not tried" in md
    title, page = result.pages[slug]
    assert title == "King's Pawn Opening (1.e4)"
    assert_marks_can_be_played(page)
    page = without_marks(page)
    assert "You haven't played it yet." in page
    assert "The moves the masters play most often: 1...e5 2.Nf3 Nc6." in page
    assert "### 2 · What the masters do here" in page
    assert f"try-{slug}.svg" in result.boards
    assert f"try-{slug}.pgn" in result.drills


def test_without_stockfish_there_are_no_alternatives_but_still_new_openings() -> None:
    games = white_games("d4 d5", 3)
    masters = Masters("d4", "e4", games=100)
    result = build_recommendations("laselu", games, [], masters, None)
    assert "Stockfish wasn't available" in result.markdown
    assert "Stockfish -" in result.markdown
