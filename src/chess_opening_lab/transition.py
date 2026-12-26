"""Judging the Transition: how the Player handled the position once Theory ended."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

import chess

from chess_opening_lab.endgames import EndgameAnalysis, analyse_endgame
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Game
from chess_opening_lab.positions import SLIP_DROP, expected_score
from chess_opening_lab.theory import BookExit, TheorySource, find_book_exit, game_moves

# Bump when a change makes earlier GameAnalyses wrong, so they are analysed again.
ANALYSIS_VERSION = 3

# The Transition covers the exit move and the 15 full moves after it.
TRANSITION_PLIES = 31
# An Opponent Exit is a Gift when it hands the Player at least half a pawn.
GIFT_CENTIPAWNS = 50


@dataclass(frozen=True)
class Slip:
    ply: int
    move: str
    drop: float


@dataclass(frozen=True)
class GameAnalysis:
    """What the analysis found in one Game: its Book Exit and Transition, and its Endgame.

    Expected scores are from the Player's side: before the exit move, right after it,
    and at the end of the Transition.
    """

    uuid: str
    exit: BookExit | None
    score_before_exit: float | None = None
    score_after_exit: float | None = None
    score_after_transition: float | None = None
    gift_centipawns: int | None = None
    slips: tuple[Slip, ...] = ()
    endgame: EndgameAnalysis | None = None
    version: int = ANALYSIS_VERSION

    @property
    def transition_drop(self) -> float | None:
        """How much the Player's expected score fell from the last Theory position."""
        if self.score_before_exit is None or self.score_after_transition is None:
            return None
        return self.score_before_exit - self.score_after_transition

    @property
    def is_gift(self) -> bool:
        return self.gift_centipawns is not None and self.gift_centipawns >= GIFT_CENTIPAWNS

    @property
    def punished(self) -> bool | None:
        """Whether the Player kept at least half of a Gift's advantage. None if no Gift."""
        if not self.is_gift:
            return None
        assert self.score_before_exit is not None
        assert self.score_after_exit is not None
        assert self.score_after_transition is not None
        gained = self.score_after_exit - self.score_before_exit
        kept = self.score_after_transition - self.score_before_exit
        return kept >= gained / 2

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> GameAnalysis:
        exit_data = data["exit"]
        return cls(
            uuid=data["uuid"],
            exit=None
            if exit_data is None
            else BookExit(**{**exit_data, "line": tuple(exit_data["line"])}),
            score_before_exit=data["score_before_exit"],
            score_after_exit=data["score_after_exit"],
            score_after_transition=data["score_after_transition"],
            gift_centipawns=data["gift_centipawns"],
            slips=tuple(Slip(**s) for s in data["slips"]),
            endgame=(EndgameAnalysis.from_dict(data["endgame"]) if data.get("endgame") else None),
            version=data.get("version", 1),
        )


def analyse_game(game: Game, theory: TheorySource, evaluator: Evaluator) -> GameAnalysis:
    endgame = analyse_endgame(game, evaluator)
    book_exit = find_book_exit(game, theory)
    if book_exit is None:
        return GameAnalysis(uuid=game.uuid, exit=None, endgame=endgame)

    sign = 1 if game.colour == "white" else -1
    moves = game_moves(game)
    board = chess.Board()
    for move in moves[: book_exit.ply]:
        board.push(move)

    def player_cp() -> int:
        return sign * evaluator.evaluate(board)

    before_cp = player_cp()
    scores = [expected_score(before_cp)]
    slips: list[Slip] = []
    after_exit_cp = before_cp
    window = moves[book_exit.ply : book_exit.ply + TRANSITION_PLIES]
    for offset, move in enumerate(window):
        players_move = (board.turn == chess.WHITE) == (game.colour == "white")
        san = board.san(move)
        board.push(move)
        cp = player_cp()
        if offset == 0:
            after_exit_cp = cp
        drop = scores[-1] - expected_score(cp)
        if players_move and drop >= SLIP_DROP:
            slips.append(Slip(ply=book_exit.ply + offset, move=san, drop=round(drop, 3)))
        scores.append(expected_score(cp))

    return GameAnalysis(
        uuid=game.uuid,
        exit=book_exit,
        score_before_exit=round(scores[0], 4),
        score_after_exit=round(scores[1], 4),
        score_after_transition=round(scores[-1], 4),
        gift_centipawns=after_exit_cp - before_cp if book_exit.by == "opponent" else None,
        slips=tuple(slips),
        endgame=endgame,
    )
