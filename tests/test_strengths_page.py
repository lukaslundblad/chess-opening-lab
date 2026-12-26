from __future__ import annotations

import re
from datetime import timedelta
from html import unescape
from urllib.parse import unquote

import chess
import pytest

from chess_opening_lab.frequent_openings import FrequentLine, FrequentOpening
from chess_opening_lab.strengths import Comparison, Style
from chess_opening_lab.strengths_page import StrengthsPage, build_strengths, style_title
from tests.conftest import FakeEvaluator, assert_marks_can_be_played, without_marks
from tests.test_strengths import NOW, played

# 2.Qh5 gives away a pawn, 1...g5 a bit more, and everything else is equal.
EVALUATOR = FakeEvaluator({"e4 e5": 50, "e4 e5 Nf3": 50, "e4 e5 Qh5": -50, "d4 g5": 110})
GAMES = [
    *played("e4 e5 Qh5 Nc6", 40, 15),
    *played("d4 g5 Bxg5 h6", 15, 40, "black"),
]


def text_of(page: StrengthsPage) -> str:
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", without_marks(page.body))).split())


def tab(page: StrengthsPage, kind: str) -> str:
    return page.body.split(f'<section class="choices {kind}"')[1].split("</section>")[0]


def test_strengths_and_weaknesses_are_on_their_own_tab_and_say_which_they_are() -> None:
    page = build_strengths("laselu", GAMES, [], EVALUATOR, NOW)
    good, bad = tab(page, "good"), tab(page, "work")
    assert "Strength: play it" in good
    assert "Weakness: practise it" not in good
    assert "Weakness: practise it" in bad
    assert "Strength: play it" not in bad
    text = text_of(page)
    assert "73% in 55 Games as White The ratings promise 50%" in text
    assert "27% in 55 Games as Black The ratings promise 50%" in text


def test_a_weakness_caused_by_the_move_shows_the_move_to_practise_instead() -> None:
    page = build_strengths("laselu", GAMES, [], EVALUATOR, NOW)
    assert "Your usual g5 is 1.1 pawns worse." in text_of(page)
    # Otherwise the points are lost later.
    sound = build_strengths("laselu", GAMES, [], FakeEvaluator(), NOW)
    assert "Practise what comes after 1...g5. The move itself is fine" in text_of(sound)


def test_every_button_leads_to_lines_that_can_be_played() -> None:
    page = build_strengths("laselu", GAMES, [], EVALUATOR, NOW)
    linked = re.findall(r'href="openings\.html#try/([\w-]+)"', page.body)
    assert linked
    assert set(linked) == {opening["id"] for opening in page.practice}
    for opening in page.practice:
        for line in opening["lines"]:
            board = chess.Board()
            for san in line["moves"]:
                board.push_san(san)
            # A line ends with a move by the Player.
            assert board.turn == (opening["colour"] == "black")
    assert_marks_can_be_played(page.body)


def test_the_boards_in_the_page_are_the_ones_it_brings() -> None:
    page = build_strengths("laselu", GAMES, [], EVALUATOR, NOW)
    assert set(re.findall(r'src="boards/([^"]+)"', page.body)) == set(page.boards)


def test_lines_to_add_say_which_colour_the_player_has() -> None:
    page = build_strengths("laselu", GAMES, [], EVALUATOR, NOW)
    links = re.findall(r'href="openings\.html#add=([^"]+)"', tab(page, "work"))
    assert unquote(links[0]).startswith('[Black "laselu"]\n\n1.d4 ')


def test_a_strength_is_practised_with_the_frequent_lines_that_hold_up() -> None:
    frequent = FrequentOpening(
        name="King's Pawn Game",
        colour="white",
        lines=[
            FrequentLine(("e4", "c5", "Nf3"), 9),
            FrequentLine(("e4", "e5", "Qh5"), 30),
            FrequentLine(("e4", "e6", "d4"), 12),
        ],
    )
    page = build_strengths("laselu", GAMES, [frequent], EVALUATOR, NOW)
    # The one met most often first, and not the one with a move the page says to replace.
    assert [line["moves"] for line in page.practice[0]["lines"]] == [
        ["e4", "e6", "d4"],
        ["e4", "c5", "Nf3"],
    ]


def test_a_costly_move_further_on_is_the_next_thing_to_learn() -> None:
    page = build_strengths("laselu", GAMES, [], EVALUATOR, NOW)
    text = text_of(page)
    assert text.count("Then learn 2.Nf3 after 1.e4 e5. You played Qh5 in 55 Games") == 1


def test_rules_show_their_positions() -> None:
    evaluator = FakeEvaluator({"d4 g6": 60, "d4 g6 e4": 60, "d4 b6": 60, "d4 b6 e4": 60})
    games = played("d4 g6 Nf3", 5, 5) + played("d4 b6 Nf3", 5, 5)
    page = build_strengths("laselu", games, [], evaluator, NOW)
    text = text_of(page)
    assert "Is no enemy pawn guarding e4? Put your pawn there, next to d4." in text
    assert "You missed it in 20 Games in the last year, as White." in text
    assert "1.d4 g6 2.e4 is 0.6 pawns better than Nf3" in text
    assert "Practise 2 lines" in text
    # Today only takes the Rules.
    # Only the move of the Rule and what follows is asked for, not the way there.
    for rule in (o for o in page.practice if o["kind"] == "rule"):
        assert rule["why"]
        assert [line["instead"]["usual"] for line in rule["lines"]] == ["Nf3", "Nf3"]
        assert all(line["instead"]["ply"] == line["start"] for line in rule["lines"])
        assert all(line["instead"]["cost"] == 60 for line in rule["lines"])
        assert all(0 < line["start"] < len(line["moves"]) for line in rule["lines"])
    assert {o["name"] for o in page.practice if o["kind"] == "rule"} == {
        "Is no enemy pawn guarding e4? Put your pawn there, next to d4."
    }


def test_the_page_says_so_when_there_is_nothing_to_show() -> None:
    for games in ([], played("e4 e5", 2, 2)):
        page = build_strengths("laselu", games, [], None, NOW + timedelta(days=1))
        text = text_of(page)
        assert "No opening scores clearly above what the ratings promise yet." in text
        assert "No opening scores clearly below what the ratings promise." in text
        assert "No rule covers enough of your moves right now." in text


def test_the_page_works_without_stockfish() -> None:
    page = build_strengths("laselu", GAMES, [], None, NOW)
    assert "Strength: play it" in page.body
    assert "Stockfish goes on" not in page.body


@pytest.mark.parametrize(
    ("early", "late", "clock", "title"),
    [
        ((0.04, 0.06), (0.12, 0.14), (0.58, 0.41), "Accurate, but slow"),
        ((0.04, 0.06), (0.12, 0.14), (0.30, 0.41), "Accurate and quick"),
        ((0.04, 0.06), (0.12, 0.14), (0.42, 0.41), "Accurate"),
        ((0.06, 0.04), (0.14, 0.12), (0.58, 0.41), "Less accurate than your opponents and slow"),
        ((0.06, 0.04), (0.14, 0.12), (0.3, 0.41), "Less accurate than your opponents, but quick"),
        ((0.04, 0.06), (0.14, 0.12), None, "As accurate as your opponents"),
    ],
)
def test_the_style_has_a_title(
    early: tuple[float, float],
    late: tuple[float, float],
    clock: tuple[float, float] | None,
    title: str,
) -> None:
    style = Style(20, Comparison(*early), Comparison(*late), Comparison(*clock) if clock else None)
    assert style_title(style) == title
