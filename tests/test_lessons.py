from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import chess
import httpx

from chess_opening_lab.games import Game
from chess_opening_lab.lessons import Lesson, find_lessons, usual_moves, with_own_moves
from tests.conftest import FakeEvaluator, FakeTheory, make_game

# make_game's Games ended at 1,700,000,000.
NOW = datetime.fromtimestamp(1_700_000_000, UTC) + timedelta(days=30)
STUB = "d4 d5 c4 e6 Nc3"


def opening(*lines: str, colour: str = "white") -> dict[str, Any]:
    return {"colour": colour, "lines": [{"moves": line.split()} for line in lines]}


def played(moves: str, count: int, colour: str = "white") -> list[Game]:
    return [make_game(moves, colour=colour, uuid=f"{moves} {i}") for i in range(count)]


def lessons(
    games: list[Game],
    *,
    saved: tuple[str, ...] = (),
    frequent: tuple[str, ...] = (),
    values: dict[str, int] | None = None,
    masters: Any = None,
    now: datetime = NOW,
) -> list[Lesson]:
    return find_lessons(
        [opening(*saved)], [opening(*frequent)], games, FakeEvaluator(values), masters, now
    )


def test_a_lesson_starts_where_the_moves_the_player_knows_end() -> None:
    games = played(f"{STUB} Nf6 Nf3", 4) + played(f"{STUB} c6 e3", 3)
    # 4.Nf3 is 0.75 pawns worse than 4.cxd5, and everything else is 1 worse.
    values = {f"{STUB} Nf6 cxd5": 100, f"{STUB} Nf6 Nf3": 25}
    [lesson] = lessons(games, frequent=(STUB,), values=values)
    assert lesson.line == STUB
    assert (lesson.start, lesson.met) == (5, 7)
    assert lesson.moves[:7] == ("d4", "d5", "c4", "e6", "Nc3", "Nf6", "cxd5")
    step = lesson.steps[0]
    assert (step.ply, step.source) == (6, "stockfish")
    assert (step.usual, step.times, step.games, step.cost) == ("Nf3", 4, 4, 75)
    assert step.why.startswith("trades pawns on d5")
    assert (lesson.replies[0].times, lesson.replies[0].games) == (4, 7)
    # It goes on until there are three moves to learn, and ends with one.
    assert len(lesson.steps) == 3
    assert lesson.steps[-1].ply == len(lesson.moves) - 1


def test_a_reply_the_player_can_already_answer_is_not_the_lesson() -> None:
    known = f"{STUB} Nf6 Nf3"
    games = played(known, 8) + played(f"{STUB} c6 e3", 3)
    # Every move is worth 0, so the Player's own hold up; 4.Nf3 is known and 4.e3 isn't yet.
    [lesson] = lessons(games, frequent=(STUB,))
    assert lesson.moves[5:7] == ("c6", "e3")
    assert lesson.steps[0].source == "you"
    # When every reply has a known answer, the Lesson starts further on.
    [deeper] = lessons(played(known, 8), frequent=(STUB,))
    assert deeper.start == 7


def test_move_orders_that_meet_share_one_place_in_the_practice_log() -> None:
    other = "d4 e6 c4 d5 Nc3"
    first, second = lessons(played(f"{STUB} Nf6 Nf3", 4), frequent=(STUB, other))
    assert first.key == second.key
    board = chess.Board()
    for san in f"{STUB} Nf6".split():
        board.push_san(san)
    assert first.key == f"lesson:white:{' '.join(board.fen().split(' ')[:3])}"


def test_the_masters_choose_among_the_good_moves() -> None:
    after = f"{STUB} Nf6"
    masters = FakeTheory(f"{after} Bg5", f"{after} Bg5 Be7 e3")
    [lesson] = lessons(played(after, 3), frequent=(STUB,), masters=masters)
    assert lesson.moves[6] != "Bg5"  # it isn't among the moves Stockfish compared
    good = {f"{after} Bg5": 90, f"{after} cxd5": 100}
    [lesson] = lessons(played(after, 3), frequent=(STUB,), masters=masters, values=good)
    assert (lesson.moves[6], lesson.steps[0].source) == ("Bg5", "masters")
    assert lesson.steps[0].also == ("cxd5",)
    # Without Games there, the masters' usual reply comes next.
    assert lesson.moves[7] == "Be7"


def test_the_masters_usual_move_is_not_a_mistake_to_unlearn() -> None:
    after = f"{STUB} Nf6"
    games = played(f"{after} Bg5", 4)
    values = {f"{after} cxd5": 100, f"{after} Bg5": 40}
    [lesson] = lessons(games, frequent=(STUB,), values=values)
    assert (lesson.moves[6], lesson.steps[0].usual) == ("cxd5", "Bg5")
    often = FakeTheory(f"{after} Bg5", *[f"{after} cxd5"] * 5)
    [lesson] = lessons(games, frequent=(STUB,), values=values, masters=often)
    assert (lesson.moves[6], lesson.steps[0].source) == ("Bg5", "you")
    rarely = FakeTheory(f"{after} Bg5", *[f"{after} cxd5"] * 20)
    [lesson] = lessons(games, frequent=(STUB,), values=values, masters=rarely)
    assert (lesson.moves[6], lesson.steps[0].usual) == ("cxd5", "Bg5")


def test_an_unreachable_masters_database_does_not_stop_the_lessons() -> None:
    class Offline:
        calls = 0

        def master_move_counts(self, board: chess.Board) -> dict[str, int]:
            self.calls += 1
            raise httpx.ConnectError("no network")

    masters = Offline()
    assert lessons(played(STUB, 5), frequent=(STUB,), masters=masters)
    assert masters.calls == 1


def test_a_saved_line_is_asked_as_it_was_written() -> None:
    line = "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3"
    # The first two moves are the Player's usual ones, and 3.Nc3 is not: they mostly play 3.Nf3.
    games = played("d4 d5 c4 e6 Nf3", 9) + played("d4 d5 c4 e6 Nc3", 3)
    [lesson] = lessons(games, saved=(line,))
    assert " ".join(lesson.moves) == line
    assert lesson.key == f"line:white:{line}"
    assert lesson.start == 3
    assert [step.source for step in lesson.steps] == ["line"] * 4
    assert (lesson.steps[0].usual, lesson.steps[0].times) == ("Nf3", 9)


def test_a_short_saved_line_goes_on_with_the_players_other_lines() -> None:
    short, long = "d4 d5 c4 e6 Nf3", "d4 d5 Nf3 e6 c4 Nf6 g3 Be7 Bg2"
    games = played("d4 d5 c4 e6 Nf3 Nf6", 6)
    first, _ = lessons(games, saved=(short, long))
    # Another answer to 4...Nf6 would contradict the longer line.
    assert first.moves[5:7] == ("Nf6", "g3")
    assert first.steps[0].source == "line"


def test_a_lesson_never_repeats_a_position() -> None:
    # Moving the knight out and back is the best for both sides, so it would go on for ever.
    class Shuffler(FakeEvaluator):
        def best_lines(self, board: chess.Board, count: int) -> list[tuple[int, list[str]]]:
            back = [m.uci() for m in board.legal_moves if m.uci() in ("f3g1", "g1f3", "g8f6")]
            back += [m.uci() for m in board.legal_moves if m.uci() == "f6g8"]
            return [(0, [uci]) for uci in back[:1]] + super().best_lines(board, count)

    [lesson] = find_lessons([], [opening(STUB)], played(STUB, 5), Shuffler(), None, NOW)
    board = chess.Board()
    seen = [board.board_fen()]
    for san in lesson.moves:
        board.push_san(san)
        seen.append(board.board_fen())
    assert len(seen) == len(set(seen))


def test_only_the_last_year_counts_and_a_broken_line_is_left_out() -> None:
    games = played(f"{STUB} Nf6", 5)
    [lesson] = lessons(games, frequent=(STUB,), saved=("d4 Ke4",), now=NOW + timedelta(days=400))
    assert (lesson.met, lesson.replies) == (0, ())


def test_black_is_asked_for_blacks_moves() -> None:
    games = played("e4 e6 d4 d5 e5 c5 Nf3 Nc6", 6, "black")
    [lesson] = find_lessons(
        [], [opening("e4 e6 d4 d5", colour="black")], games, FakeEvaluator(), None, NOW
    )
    assert all(step.ply % 2 == 1 for step in lesson.steps)
    assert lesson.to_dict()["colour"] == "black"


def place(moves: str) -> str:
    board = chess.Board()
    for san in moves.split():
        board.push_san(san)
    return " ".join(board.fen().split(" ")[:3])


def test_a_main_move_comes_before_every_other_answer() -> None:
    """The Player's saved Nfd7 and Stockfish's choice both give way to the Ng8 they chose."""
    french = "e4 e6 d4 d5 Nc3 Nf6"
    saved = [opening(f"{french} e5 Nfd7", colour="black")]
    games = played(f"{french} e5 Nfd7 f4", 6, "black")
    mains = {place(f"{french} e5"): "Ng8"}
    found = find_lessons(
        saved, [opening(french, colour="black")], games, FakeEvaluator(), None, NOW, mains=mains
    )
    by_line = {lesson.line: lesson for lesson in found}
    # The Saved Line stays as it is, and a line with the Player's own move joins it.
    assert set(by_line) == {f"{french} e5 Nfd7", f"{french} e5 Ng8", french}
    assert by_line[french].moves[7] == "Ng8"
    own = by_line[f"{french} e5 Ng8"]
    assert own.moves[7] == "Ng8"
    assert own.key == f"line:black:{french} e5 Ng8"
    assert len(own.moves) > 8


def test_own_lines_are_only_added_where_no_line_has_the_move() -> None:
    mains = {place("d4 d5"): "Nf3"}
    assert with_own_moves([opening("d4 d5 c4 e6", "d4 d5 c4 c6")], mains) == [
        {"colour": "white", "lines": [{"moves": ["d4", "d5", "Nf3"]}]}
    ]
    assert with_own_moves([opening("d4 d5 c4", "d4 d5 Nf3 Nf6")], mains) == []
    assert with_own_moves([opening("d4 d5 c4", colour="black")], mains) == []
    assert with_own_moves([opening("d4 d4 c4")], mains) == []
    # A line of another opening is enough, and by another move order too.
    others = [opening("d4 d5 c4"), opening("Nf3 d5 d4 Nf6")]
    assert len(with_own_moves(others, {place("d4 d5"): "Nf3"})) == 1
    assert with_own_moves([opening("d4 d5 c4"), opening("d4 d5 Nf3 Nf6")], mains) == []


def test_a_sound_habit_decides_between_two_answers() -> None:
    french = "e4 e6 d4 d5 e5"
    games = played(f"{french} c5 c3", 3, "black") + played(f"{french} Ne7", 2, "black")

    def habits(
        *saved: str, games: list[Game] = games, values: dict[str, int] | None = None
    ) -> dict[str, str]:
        lines = [opening(*saved, colour="black")]
        return usual_moves(lines, [], games, FakeEvaluator(values), None, NOW)

    both = (f"{french} Bd7", f"{french} c5")
    assert habits(*both) == {place(french): "c5"}
    # Saved Lines that agree are the Player's choice, and so are two that both leave the habit.
    assert habits(f"{french} Bd7") == {}
    assert habits(f"{french} Bd7", f"{french} b6") == {}
    # Not when it is rare, has rivals, or is a bad move.
    assert habits(*both, games=games[1:]) == {}
    assert habits(*both, games=games + played(f"{french} b6", 2, "black")) == {}
    assert habits(*both, values={f"{french} c5": 90}) == {}


def test_a_sound_habit_comes_before_another_frequent_line() -> None:
    frequent = [opening("d4 d5 c4", "d4 d5 Nf3")]
    games = played("d4 d5 c4 e6", 5) + played("d4 d5 Nf3 Nf6", 5)[1:]
    found = usual_moves([], frequent, games, FakeEvaluator(), None, NOW)
    assert found == {place("d4 d5"): "c4"}
