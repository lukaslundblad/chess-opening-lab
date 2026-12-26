from __future__ import annotations

from chess_opening_lab.problem_lines import rank_problem_lines
from chess_opening_lab.theory import BookExit
from chess_opening_lab.transition import GameAnalysis
from tests.conftest import make_game


def analysis(uuid: str, line: str, drop: float, by: str = "player") -> GameAnalysis:
    return GameAnalysis(
        uuid=uuid,
        exit=BookExit(
            ply=len(line.split()) - 1,
            by=by,  # type: ignore[arg-type]
            line=tuple(line.split()),
            exit_move_masters=0,
            last_theory_key="",
        ),
        score_before_exit=0.5,
        score_after_exit=0.5,
        score_after_transition=0.5 - drop,
    )


def test_frequent_and_badly_handled_lines_rank_first() -> None:
    games = [make_game("", uuid=f"g{i}", outcome="loss" if i < 4 else "win") for i in range(10)]
    analyses = [
        # Often reached, handled badly, with two different exit moves.
        analysis("g0", "d4 d5 c4 dxc4 e3", 0.2),
        analysis("g1", "d4 d5 c4 dxc4 e3", 0.2),
        analysis("g2", "d4 d5 c4 dxc4 a3", 0.2),
        analysis("g3", "d4 d5 c4 dxc4 e3", 0.2),
        # Worse per game, but rarer.
        analysis("g4", "d4 f5 g3 g6 h4", 0.25),
        analysis("g5", "d4 f5 g3 g6 h4", 0.25),
        analysis("g6", "d4 f5 g3 g6 h4", 0.25),
        # Opponent Exits are never Problem Lines.
        analysis("g7", "d4 d5 c4 dxc4 e3", 0.9, by="opponent"),
        # Too few games.
        analysis("g8", "e4 e5 Ke2", 0.9),
    ]

    lines = rank_problem_lines(games, analyses)

    assert [line.theory_moves for line in lines] == [
        ("d4", "d5", "c4", "dxc4"),
        ("d4", "f5", "g3", "g6"),
    ]
    top = lines[0]
    assert top.games == 4
    assert top.exit_moves == {"e3": 3, "a3": 1}
    assert top.score == 0.0
    assert round(top.priority, 3) == 0.8


def test_gift_lines_rank_most_missed_first() -> None:
    from chess_opening_lab.problem_lines import rank_gift_lines

    def gift(uuid: str, line: str, punished: bool) -> GameAnalysis:
        base = analysis(uuid, line, 0.0, by="opponent")
        end = 0.7 if punished else 0.4
        return GameAnalysis(
            **{
                **base.__dict__,
                "gift_centipawns": 200,
                "score_after_exit": 0.8,
                "score_after_transition": end,
            }
        )

    games = [make_game("", uuid=f"g{i}") for i in range(6)]
    analyses = [
        gift("g0", "e4 e5 Nf3 Qf6", True),
        gift("g1", "e4 e5 Nf3 Qf6", True),
        gift("g2", "d4 e5", False),
        gift("g3", "d4 e5", False),
        gift("g4", "d4 e5", True),
        gift("g5", "c4 g5", False),  # only once
    ]
    lines = rank_gift_lines(games, analyses)
    assert [(line.line, line.games, line.missed) for line in lines] == [
        (("d4", "e5"), 3, 2),
        (("e4", "e5", "Nf3", "Qf6"), 2, 0),
    ]
