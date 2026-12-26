"""The page's script must group Games exactly like the Python report. These tests run it
with Node on data written by the report and compare."""

from __future__ import annotations

import json
import random
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest

from chess_opening_lab.endgame_report import endgame_pairs, endgame_record, rank_endgame_kinds
from chess_opening_lab.endgames import EndgameAnalysis
from chess_opening_lab.games import Game
from chess_opening_lab.problem_lines import rank_gift_lines, rank_problem_lines
from chess_opening_lab.site_data import game_record, line_key, opening_record, site_data, study_slug
from chess_opening_lab.study import opening_name
from chess_opening_lab.theory import BookExit
from chess_opening_lab.transition import GameAnalysis
from tests.conftest import make_game

RANK_SCRIPT = Path(__file__).parent / "js" / "rank.cjs"
# Node is required: CI runners have it, and these tests must never be skipped quietly.
NODE = shutil.which("node")

LINES = ["d4 c5 c3", "d4 c5 d5", "e4 c6 d4 d5 Nc3", "e4 c6 d4 d5 e5", "d4 d5 Bf4 c5 e3"]
OPENINGS = ["Old-Benoni-Defense", "Caro-Kann-Defense-3.Nc3", "Slav-Defense"]
KINDS = ["Rook endgame", "Pawn endgame", "Knight endgame"]


def random_games(seed: int, count: int = 300) -> tuple[list[Game], list[GameAnalysis]]:
    rng = random.Random(seed)
    games, analyses = [], []
    for i in range(count):
        # Every fourth Game has no Opening.
        eco = f'[ECOUrl "https://www.chess.com/openings/{OPENINGS[i % 4]}"]' if i % 4 < 3 else ""
        game = make_game(
            eco,
            uuid=f"g{i}",
            colour=rng.choice(["white", "black"]),
            outcome=rng.choice(["win", "draw", "loss"]),
        )
        if rng.random() < 0.2:
            object.__setattr__(game, "time_class", "bullet")
        games.append(game)
        if rng.random() < 0.1:
            continue
        line = tuple(rng.choice(LINES).split())
        by = rng.choice(["player", "player", "opponent"])
        before = rng.uniform(0.3, 0.7)
        after_exit = before + (rng.uniform(0.05, 0.3) if by == "opponent" else -0.02)
        endgame = None
        if rng.random() < 0.4:
            start = rng.randint(-400, 400)
            endgame = EndgameAnalysis(
                ply=60,
                kind=rng.choice(KINDS),
                start_centipawns=start,
                score_at_start=0.6,
                score_at_end=rng.uniform(0, 1),
                slip_count=rng.randint(0, 3),
            )
        analyses.append(
            GameAnalysis(
                uuid=game.uuid,
                exit=BookExit(
                    ply=len(line) - 1,
                    by=by,  # type: ignore[arg-type]
                    line=line,
                    exit_move_masters=0,
                    last_theory_key="",
                ),
                score_before_exit=round(before, 4),
                score_after_exit=round(after_exit, 4),
                score_after_transition=round(rng.uniform(0.1, 0.9), 4),
                gift_centipawns=rng.choice([20, 80, 200]) if by == "opponent" else None,
                endgame=endgame,
            )
        )
    return games, analyses


def run_page_script(data: dict[str, Any]) -> dict[str, Any]:
    assert NODE is not None, "Node is needed to test the page's script"
    result = subprocess.run(
        [NODE, str(RANK_SCRIPT)], input=json.dumps(data), capture_output=True, text=True, check=True
    )
    parsed: dict[str, Any] = json.loads(result.stdout)
    return parsed


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_the_page_ranks_problem_lines_gifts_and_endgames_like_the_report(seed: int) -> None:
    from datetime import UTC, datetime

    games, analyses = random_games(seed)
    data = site_data(
        "laselu", games, analyses, studies={}, solutions={}, synced_at=None, now=datetime.now(UTC)
    )
    page = run_page_script(data)

    python_lines = rank_problem_lines(games, analyses)
    assert len(python_lines) >= 5
    assert [(p["key"], p["games"], p["slips"]) for p in page["problemLines"]] == [
        (line_key(p.colour, p.theory_moves), p.games, p.slips) for p in python_lines
    ]
    by_uuid = {g.uuid: g for g in games}
    assert (
        page["lineOpenings"].items()
        >= {
            line_key(p.colour, p.theory_moves): opening_name(by_uuid[u] for u in p.game_uuids)
            for p in python_lines
        }.items()
    )
    for js, py in zip(page["problemLines"], python_lines, strict=True):
        assert js["averageDrop"] == pytest.approx(py.average_drop, abs=1e-3)
        assert js["score"] == pytest.approx(py.score)
        assert [tuple(e) for e in js["exitMoves"]] == list(py.exit_moves.items())

    assert [
        (g["colour"], tuple(g["line"]), g["games"], g["punished"]) for g in page["giftLines"]
    ] == [(g.colour, g.line, g.games, g.punished) for g in rank_gift_lines(games, analyses)]

    for bullet, key in ((False, "endgameRecord"), (True, "bulletRecord")):
        record = endgame_record(endgame_pairs(games, analyses, bullet=bullet))
        assert page[key] == record.__dict__
    kinds = rank_endgame_kinds(endgame_pairs(games, analyses, bullet=False))
    assert kinds
    assert page["giftLines"]
    assert [(k["kind"], k["games"], k["slips"]) for k in page["endgameKinds"]] == [
        (k.kind, k.games, k.slips) for k in kinds
    ]


def test_a_game_record_holds_what_the_page_filters_and_groups_by() -> None:
    game = make_game("d4 c5 c3", uuid="g1", outcome="loss")
    exit_ = BookExit(
        ply=2, by="player", line=("d4", "c5", "c3"), exit_move_masters=0, last_theory_key=""
    )
    analysis = GameAnalysis("g1", exit_, 0.55, 0.5, 0.3)
    record = game_record(game, analysis)
    assert record["t"] == game.end_time
    assert record["c"] == "white"
    assert record["r"] == "loss"
    assert record["a"] is True
    assert record["x"] == {
        "l": ["d4", "c5"],
        "m": "c3",
        "b": "player",
        "d": 0.25,
        "s": 0,
        "g": False,
        "p": None,
    }
    assert "e" not in record
    unanalysed = game_record(game, None)
    assert unanalysed["a"] is False
    assert "x" not in unanalysed


def test_the_search_gets_the_first_fifteen_moves_of_a_game() -> None:
    shuffle = "Nf3 Nf6 Ng1 Ng8 " * 10
    game = make_game(f"e4 e6 {shuffle}", colour="black", outcome="loss")
    end, colour, outcome, opponent, name, moves, *ids = opening_record(game)
    assert (end, colour, outcome) == (game.end_time, "b", "loss")
    assert (opponent, name) == ("Opponent", "")
    assert moves.split()[:3] == ["e4", "e6", "Nf3"]
    assert len(moves.split()) == 30
    assert ids == ["g1", "g1", 50]


def test_study_slugs_are_short_and_stable() -> None:
    slug = study_slug("white", ("d4", "c5"))
    assert slug == study_slug("white", ["d4", "c5"])
    assert slug != study_slug("black", ("d4", "c5"))
    assert len(slug) == 10


def test_without_a_recorded_fetch_the_newest_game_stands_in_for_it() -> None:
    from datetime import UTC, datetime

    old = make_game("", uuid="old")
    new = make_game("", uuid="new")
    object.__setattr__(new, "end_time", old.end_time + 500)
    now = datetime.now(UTC)
    data = site_data("laselu", [old, new], [], studies={}, solutions={}, synced_at=None, now=now)
    assert data["synced_at"] == old.end_time + 500
    assert (
        site_data("laselu", [old], [], studies={}, solutions={}, synced_at=7, now=now)["synced_at"]
        == 7
    )
