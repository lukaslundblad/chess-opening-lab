from __future__ import annotations

import io

import chess.pgn

from chess_opening_lab.endgame_report import (
    endgame_drill_pgn,
    endgame_pairs,
    endgame_record,
    rank_endgame_kinds,
    render_endgames,
)
from chess_opening_lab.endgames import EndgameAnalysis, EndgameSlip
from chess_opening_lab.games import Game
from chess_opening_lab.transition import GameAnalysis
from tests.conftest import assert_marks_can_be_played, make_game

ROOK_FEN = "r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"


def game(uuid: str, outcome: str, time_class: str = "blitz") -> Game:
    g = make_game("", uuid=uuid, outcome=outcome)
    return Game(**{**g.__dict__, "time_class": time_class})


def endgame(uuid: str, kind: str, start_cp: int, drop: float, slips: int = 0) -> GameAnalysis:
    slip_list = tuple(
        EndgameSlip(fen=ROOK_FEN, move="Ra7", best="Kd2", drop=0.1 + i / 10) for i in range(slips)
    )
    return GameAnalysis(
        uuid=uuid,
        exit=None,
        endgame=EndgameAnalysis(
            ply=40,
            kind=kind,
            start_centipawns=start_cp,
            score_at_start=0.5,
            score_at_end=0.5 - drop,
            slip_count=slips,
            slips=slip_list,
        ),
    )


def test_conversion_and_holds_keep_bullet_apart() -> None:
    games = [
        game("w1", "win"),
        game("w2", "draw"),
        game("h1", "draw"),
        game("h2", "loss"),
        game("b1", "loss", time_class="bullet"),
    ]
    analyses = [
        endgame("w1", "Rook endgame", 300, 0.0),
        endgame("w2", "Rook endgame", 250, 0.3),
        endgame("h1", "Pawn endgame", -100, 0.0),
        endgame("h2", "Pawn endgame", 0, 0.4),
        endgame("b1", "Rook endgame", 400, 0.8),
    ]
    record = endgame_record(endgame_pairs(games, analyses, bullet=False))
    assert (record.endgames, record.winning, record.converted) == (4, 2, 1)
    assert (record.holdable, record.held) == (2, 1)
    bullet = endgame_record(endgame_pairs(games, analyses, bullet=True))
    assert (bullet.endgames, bullet.winning, bullet.converted) == (1, 1, 0)


def test_kinds_ranked_by_frequency_times_drop_and_drills_hold_worst_slips() -> None:
    games = [game(f"r{i}", "loss") for i in range(4)] + [game(f"p{i}", "loss") for i in range(3)]
    analyses = [endgame(f"r{i}", "Rook endgame", 0, 0.2, slips=2) for i in range(4)]
    analyses += [endgame(f"p{i}", "Pawn endgame", 0, 0.25) for i in range(3)]

    kinds = rank_endgame_kinds(endgame_pairs(games, analyses, bullet=False))

    assert [k.kind for k in kinds] == ["Rook endgame", "Pawn endgame"]
    assert kinds[0].slips == 8
    drills = endgame_drill_pgn(kinds[0])
    stream = io.StringIO(drills)
    parsed = []
    while (g := chess.pgn.read_game(stream)) is not None:
        parsed.append(g)
    assert len(parsed) == 8
    assert parsed[0].board().fen() == ROOK_FEN
    assert "Stockfish prefers Kd2" in parsed[0].comments[0]


def test_render_endgames_section() -> None:
    games = [game(f"r{i}", "loss") for i in range(3)]
    analyses = [endgame(f"r{i}", "Rook endgame", 300, 0.3, slips=1) for i in range(3)]
    lines, drills, boards = render_endgames(games, analyses)
    text = "\n".join(lines)
    assert "| Blitz, rapid, daily | 3 | 0/3 (0%) | none yet |" in text
    assert "| 1 | Rook endgame | 3 | 30% | 3 | 0% |" in text
    assert "drills/endgame-1.pgn" in text
    assert ' data-fen="' in text
    assert_marks_can_be_played(text)
    assert set(drills) == {"endgame-1.pgn"}
    assert set(boards) == {"endgame-1.svg"}
    assert "<svg" in boards["endgame-1.svg"]
    assert "boards/endgame-1.svg" in text
