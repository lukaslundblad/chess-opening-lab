from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import chess

from chess_opening_lab.analysis_store import AnalysisStore
from chess_opening_lab.offline import NotCached
from chess_opening_lab.report import STUDIED_LINES, build_report
from chess_opening_lab.site_data import study_slug
from chess_opening_lab.transition import Slip
from tests.conftest import FakeEvaluator, assert_marks_can_be_played, make_game, without_marks
from tests.test_problem_lines import analysis


def test_report_lists_problem_lines_and_gifts(tmp_path: Path) -> None:
    games = [make_game("", uuid=f"g{i}", outcome="loss") for i in range(4)]
    analyses = [analysis(f"g{i}", "d4 d5 c4 dxc4 e3", 0.2) for i in range(3)]
    gift = analysis("g3", "d4 e6 Bg5 Qg5", 0.0, by="opponent")
    gift = type(gift)(**{**gift.__dict__, "gift_centipawns": 300, "score_after_exit": 0.8})

    store = AnalysisStore(tmp_path, "laselu")
    store.append([*analyses, gift])
    report = build_report(
        "laselu", games, store.load(), now=datetime(2026, 12, 17, tzinfo=UTC)
    ).markdown

    assert "Updated 2026-12-17. 4 of 4 fetched Games analysed." in report
    assert "| 1 | white | 1.d4 d5 2.c4 dxc4 | 3 | 20% | 0 | 0% | e3 (3) | - |" in report
    assert "in 1 Games. You Punished 0 of them (0%)." in report


def test_a_problem_line_is_listed_with_its_opening() -> None:
    eco = '[ECOUrl "https://www.chess.com/openings/Slav-Defense-3.Nf3"]'
    games = [make_game(eco, uuid=f"g{i}") for i in range(3)]
    analyses = [analysis(f"g{i}", "d4 d5 c4 c6 e3", 0.2) for i in range(3)]
    report = build_report("laselu", games, analyses).markdown
    assert "| 1 | white | Slav Defense: 1.d4 d5 2.c4 c6 | 3 |" in report


class FakeMasters:
    def __init__(self, counts: dict[str, int], continuations: list[list[str]]) -> None:
        self.counts = counts
        self.continuations = continuations

    def master_move_counts(self, board: object) -> dict[str, int]:
        return self.counts

    def master_continuations(self, board: object) -> list[list[str]]:
        return self.continuations


def test_study_section_has_the_choice_main_ideas_habits_and_best_line() -> None:
    from chess_opening_lab.theory import BookExit
    from chess_opening_lab.transition import GameAnalysis

    games = [
        make_game("d4 d5 c4 dxc4 a3 Nf6 Nc3 e6", uuid=f"g{i}", outcome="loss") for i in range(3)
    ]
    exit_ = BookExit(
        ply=4,
        by="player",
        line=("d4", "d5", "c4", "dxc4", "a3"),
        exit_move_masters=0,
        last_theory_key="",
    )
    analyses = [
        GameAnalysis(
            uuid=g.uuid,
            exit=exit_,
            score_before_exit=0.55,
            score_after_exit=0.5,
            score_after_transition=0.3,
        )
        for g in games
    ]
    masters = FakeMasters(
        {"e2e3": 900, "g1f3": 600, "a2a3": 5},
        [["e2e3", "g8f6", "f1c4"], ["e2e4", "e7e5", "f1c4"]],
    )
    evaluator = FakeEvaluator(
        {
            "d4 d5 c4 dxc4 e3": 40,
            "d4 d5 c4 dxc4 Nf3": 30,
            "d4 d5 c4 dxc4 a3": -20,
            "d4 d5 c4 dxc4 a3 Nf6 e3": 30,
            "d4 d5 c4 dxc4 a3 Nf6 Nc3": -40,
        }
    )

    report = build_report("laselu", games, analyses, masters, evaluator=evaluator)
    md = without_marks(report.markdown)

    assert "## Study Problem Line 1: 1.d4 d5 2.c4 dxc4" in md
    # 1. The choice, judged from the Opening Position.
    assert "| **3.e3** | 900 (60%) | +0.40 | - |" in md
    assert '| <span class="you">3.a3</span> | not Theory | -0.20 | 3 |' in md
    assert "**3.a3** is not Theory and gives away about **0.6 pawns** compared with 3.e3." in md
    assert "the exit move costs you **5%**" in md
    assert "cost another **20%**." in md
    # 2. Main Ideas with timing and an example board.
    assert "<b>Bishop takes on c4</b> <small>100% of games, around move 4</small>" in md
    assert "Wins the pawn on c4" in md
    slug = study_slug("white", ("d4", "d5", "c4", "dxc4"))
    assert f"boards/line-{slug}-idea-1.svg" in md
    # 3. Habits judged in the same position.
    assert '| 3.a3 Nf6 | 3 | Nc3 (3 of 3) | e3 | <span class="bad">⚠️ 0.70 pawns</span> |' in md
    assert "<svg" in report.boards[f"line-{slug}-habit.svg"]
    # 4. Stockfish's plan from the usual position after the exit.
    assert "### 4 · If you keep 3.a3: Stockfish's plan" in md
    assert "From your most common position after it (3.a3 Nf6), Stockfish's Best Line is 4.e3" in md
    assert f"drills/line-{slug}.pgn" in md
    assert "3. e3" in report.drills[f"line-{slug}.pgn"]
    assert "<svg" in report.boards[f"line-{slug}.svg"]
    # Every move is marked with the moves before it, for its Preview.
    assert_marks_can_be_played(report.markdown)
    assert '<span data-before="d4 d5 c4 dxc4 a3 Nf6" data-colour="white">Nc3</span>' in (
        report.markdown
    )
    # The same parts make the Line's own study page, which the data links to.
    page = report.studies["white:d4 d5 c4 dxc4"]
    assert page.slug == slug
    assert page.markdown.startswith("# 1.d4 d5 2.c4 dxc4\n\nYou play white. 3 Games")
    assert "3 Games, average drop 25%, your score" in page.markdown
    assert "### 1 · Your choice where Theory ends" in page.markdown
    assert report.data["studies"] == {"white:d4 d5 c4 dxc4": slug}
    # It starts with how to solve the Line, which the table shows too.
    assert page.markdown.index("### How to solve it") < page.markdown.index("### 1 ·")
    assert "| 4.e3 instead of Nc3 |" in md
    assert report.data["solutions"] == {
        "white:d4 d5 c4 dxc4": {"b": "d4 d5 c4 dxc4 a3 Nf6", "m": "e3", "i": "Nc3"}
    }
    assert page.practice is not None
    assert page.practice["id"] == f"line-{slug}"
    assert page.practice["lines"][0]["moves"][:7] == ["d4", "d5", "c4", "dxc4", "a3", "Nf6", "e3"]
    assert page.practice["lines"][0]["start"] == 6


def test_a_line_from_a_single_game_gets_a_study_page_but_is_not_ranked() -> None:
    games = [make_game("d4 d5 c4 dxc4 e3", uuid="g0")]
    analyses = [analysis("g0", "d4 d5 c4 dxc4 e3", 0.2)]
    played = datetime.fromtimestamp(games[0].end_time, UTC)
    report = build_report("laselu", games, analyses, now=played + timedelta(days=300))
    page = report.studies["white:d4 d5 c4 dxc4"]
    assert "You play white. 1 Game, average drop 20%" in page.markdown
    assert "| 1 | white |" not in report.markdown
    # A year later it is too old for a page of its own.
    old = build_report("laselu", games, analyses, now=played + timedelta(days=400))
    assert old.studies == {}


def test_when_time_is_up_a_study_page_stays_without_its_solution() -> None:
    class CachedPages(FakeEvaluator):
        offline = False

        def best_lines(self, board: chess.Board, count: int) -> list[tuple[int, list[str]]]:
            if self.offline:
                raise NotCached(board.fen())
            return super().best_lines(board, count)

    firsts = ["e4", "d4", "c4", "Nf3", "b3", "g3", "f4"]
    games = [make_game(f"{m} a6", uuid=f"{m}{i}", colour="black") for m in firsts for i in range(3)]
    analyses = []
    for game in games:
        found = analysis(game.uuid, game.pgn, 0.2)
        slip = Slip(ply=1, move="a6", drop=0.2)
        analyses.append(type(found)(**{**found.__dict__, "slips": (slip,)}))
    report = build_report("laselu", games, analyses, evaluator=CachedPages(), study_seconds=0)
    assert len(report.studies) == 7
    assert sum(page.solution is not None for page in report.studies.values()) == STUDIED_LINES


def test_study_section_without_stockfish_or_masters_still_renders() -> None:
    from chess_opening_lab.theory import BookExit
    from chess_opening_lab.transition import GameAnalysis

    games = [make_game("e4 a6 d4 b5", uuid=f"g{i}") for i in range(3)]
    exit_ = BookExit(ply=1, by="player", line=("e4", "a6"), exit_move_masters=0, last_theory_key="")
    analyses = [GameAnalysis(g.uuid, exit_, 0.5, 0.45, 0.4) for g in games]
    for g in games:
        object.__setattr__(g, "colour", "black")
    md = without_marks(build_report("laselu", games, analyses).markdown)
    assert "No Master Games found to take Main Ideas from yet." in md
    assert '| <span class="you">1...a6</span> | not Theory | - | 3 |' in md
    assert "Stockfish's plan" not in md


def test_every_problem_line_gets_a_study_page_until_the_time_is_up() -> None:
    from chess_opening_lab.theory import BookExit
    from chess_opening_lab.transition import GameAnalysis

    games = [
        make_game(m, uuid=f"h{n}-{i}", colour="white")
        for n, m in enumerate(["e4", "d4", "c4", "Nf3", "b3", "g3", "f4"])
        for i in range(3)
    ]
    analyses = []
    for game in games:
        first = game.pgn
        exit_ = BookExit(
            ply=1, by="player", line=(first, "a6"), exit_move_masters=0, last_theory_key=""
        )
        analyses.append(GameAnalysis(game.uuid, exit_, 0.5, 0.45, 0.4))
    assert len(build_report("laselu", games, analyses).studies) == 7

    class CachedMasters(FakeMasters):
        """Has cached answers after 1.g3 only; offline, everything else raises NotCached."""

        offline = False

        def master_continuations(self, board: object) -> list[list[str]]:
            assert isinstance(board, chess.Board)
            if self.offline and board.move_stack[0].uci() != "g2g3":
                raise NotCached(board.fen())
            return []

    masters = CachedMasters({}, [])
    hurried = build_report("laselu", games, analyses, masters, study_seconds=0)
    # Out of time: the best-ranked Lines get their page, then only the cached ones.
    assert len(hurried.studies) == STUDIED_LINES + 1
    assert "white:g3" in hurried.studies
    assert masters.offline is False


def test_report_data_has_one_record_per_game_and_the_endgames_page() -> None:
    games = [make_game("", uuid=f"g{i}", outcome="loss") for i in range(4)]
    analyses = [analysis(f"g{i}", "d4 d5 c4 dxc4 e3", 0.2) for i in range(3)]
    report = build_report(
        "laselu", games, analyses, now=datetime(2026, 12, 17, tzinfo=UTC), synced_at=123
    )
    assert report.data["player"] == "laselu"
    assert report.data["synced_at"] == 123
    assert [g["a"] for g in report.data["games"]] == [True, True, True, False]
    assert report.endgames.startswith("# Endgames for laselu\n\nFrom all 3 analysed Games.")
    assert "Conversion" in report.endgames


def test_an_unreachable_masters_database_keeps_the_pages_built_so_far() -> None:
    import httpx

    from chess_opening_lab.theory import BookExit
    from chess_opening_lab.transition import GameAnalysis

    class FlakyMasters(FakeMasters):
        calls = 0

        def master_continuations(self, board: object) -> list[list[str]]:
            if self.calls == 1:
                raise httpx.ConnectError("no route")
            self.calls += 1
            return []

    games = [
        make_game(m, uuid=f"h{n}-{i}", colour="white")
        for n, m in enumerate(["e4", "d4", "c4"])
        for i in range(3)
    ]
    analyses = [
        GameAnalysis(
            g.uuid,
            BookExit(
                ply=1, by="player", line=(g.pgn, "a6"), exit_move_masters=0, last_theory_key=""
            ),
            0.5,
            0.45,
            0.4,
        )
        for g in games
    ]
    masters = FlakyMasters({}, [])
    report = build_report("laselu", games, analyses, masters)
    assert len(report.studies) == 1
    assert "## Gifts from opponents" in report.markdown


def test_a_study_page_of_a_strong_line_calls_the_change_a_gain() -> None:
    from chess_opening_lab.theory import BookExit
    from chess_opening_lab.transition import GameAnalysis

    games = [make_game("d4 d5 c4 dxc4 a3 Nf6", uuid=str(i)) for i in range(3)]
    analyses = [
        GameAnalysis(
            uuid=g.uuid,
            exit=BookExit(
                ply=4,
                by="player",
                line=("d4", "d5", "c4", "dxc4", "a3"),
                exit_move_masters=0,
                last_theory_key="",
            ),
            score_before_exit=0.5,
            score_after_exit=0.5,
            score_after_transition=0.6,
        )
        for g in games
    ]
    page = build_report("laselu", games, analyses).studies["white:d4 d5 c4 dxc4"]
    assert "3 Games, average gain 10%, your score" in page.markdown
