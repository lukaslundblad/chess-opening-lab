from __future__ import annotations

from dataclasses import replace
from datetime import timedelta
from typing import Any

from chess_opening_lab.broadcasts import MasterGame
from chess_opening_lab.games import Game
from chess_opening_lab.model_games import Found
from chess_opening_lab.plan_differences import MIN_GAMES, plans
from chess_opening_lab.watches import saved_watch
from tests.test_top_games import NOW, SAVED, found, master_game, own_game

EXCHANGE = "e4 e6 d4 d5 exd5 exd5 Nf3"
THEIRS = f"{EXCHANGE} Nc6 Bb5 Bd6 O-O Nge7 c4 dxc4 d5 a6"
MINE = f"{EXCHANGE} Nf6 Bd3 Bd6 O-O O-O c3 c6 Re1 Qc7"
ADVANCE = "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6"


def top(moves: str = THEIRS, count: int = MIN_GAMES, start: int = 0) -> list[Found]:
    return [found(_game(moves, start + i)) for i in range(count)]


def _game(moves: str, number: int, **changes: Any) -> MasterGame:
    return master_game(moves, f"g{number:07}", **changes)


def mine(moves: str = MINE, count: int = MIN_GAMES) -> list[Game]:
    return [own_game(moves, f"{moves}{i}", "win" if i % 3 else "loss") for i in range(count)]


def compared(pool: list[Found], games: list[Game]) -> dict[str, Any]:
    return plans(pool, games, saved_watch(SAVED), NOW)


def test_plans_are_compared_from_the_last_position_both_had() -> None:
    [row] = compared(top(), mine())["differences"]
    assert row["moves"] == EXCHANGE.split()
    assert row["top"] == [MIN_GAMES, 1.0]
    assert row["you"] == [MIN_GAMES, 0.667]
    assert ["Knight to c6", 1.0, 0] in row["more"]
    assert ["Pawn to c6", 0, 1.0] in row["less"]
    ideas = [idea for idea, *_ in row["more"] + row["less"]]
    # Both put a bishop on d6, and what came before the position isn't a plan.
    assert not {"Bishop to d6", "Pawn to d5"} & set(ideas)
    assert len(row["more"]) == len(row["less"]) == 4


def test_a_position_that_too_few_had_says_nothing() -> None:
    assert compared(top(count=MIN_GAMES - 1), mine())["differences"] == []
    assert compared(top(), mine(count=MIN_GAMES - 1))["differences"] == []
    old = int((NOW - timedelta(days=400)).timestamp())
    assert compared(top(), [replace(g, end_time=old) for g in mine()])["differences"] == []
    white = [replace(g, colour="white") for g in mine()]
    assert compared(top(), white)["differences"] == []
    assert compared(top(), mine(THEIRS))["differences"] == []


def test_other_variations_of_the_opponents_are_no_other_plan() -> None:
    # The Player's opponents take on d5, and those of the top players push to e5.
    pool = top(ADVANCE, 40)
    assert compared(pool, mine())["differences"] == []
    # With enough games in the same variation, only those are compared.
    [row] = compared([*pool, *top(start=40)], mine())["differences"]
    assert row["moves"] == EXCHANGE.split()
    assert row["top"][0] == MIN_GAMES


def test_what_top_players_usually_do_comes_in_the_order_of_the_moves() -> None:
    usual = compared(top(), [])["usual"]
    assert [idea for idea, *_ in usual][:3] == ["Pawn to e6", "Pawn to d5", "Pawn takes on d5"]
    assert usual[0] == ["Pawn to e6", 1.0, 1]
    assert [move for *_, move in usual] == sorted(move for *_, move in usual)
    assert compared(top(count=MIN_GAMES - 1), [])["usual"] == []
