"""The masters' Main Ideas as a block of the report: a card per Idea with its board."""

from __future__ import annotations

import html
from collections.abc import Sequence

import chess

from chess_opening_lab.boards import SMALL, board_svg
from chess_opening_lab.ideas import main_ideas

MAX_MAIN_IDEAS = 6
MAX_OPPONENT_IDEAS = 3


def main_ideas_part(
    board: chess.Board,
    side: chess.Color,
    continuations: Sequence[Sequence[str]],
    prefix: str,
    boards: dict[str, str],
) -> list[str]:
    """Markdown for the Main Ideas of `side` after `board`, with the opponent's in a line.

    Each Idea's board is added to `boards` as `<prefix>-idea-<n>.svg`.
    """
    flipped = side == chess.BLACK
    game_count, ideas = main_ideas(board, side, continuations, max_ideas=MAX_MAIN_IDEAS)
    _, opponent_ideas = main_ideas(board, not side, continuations, max_ideas=MAX_OPPONENT_IDEAS)
    if not ideas:
        return ["No Master Games found to take Main Ideas from yet."]
    out = [
        f"Main Ideas from the top {game_count} Master Games, in the order they usually "
        "happen. Each board shows the moment just before the move.",
        "",
        '<div class="ideas">',
    ]
    for k, idea in enumerate(ideas, start=1):
        board_name = f"{prefix}-idea-{k}.svg"
        boards[board_name] = board_svg(
            idea.example.board, flipped=flipped, good=[idea.example.move], size=SMALL
        )
        why = ", ".join(idea.reasons)
        out.append(
            f'<figure><img src="boards/{board_name}" alt="{html.escape(idea.idea)}">'
            f"<figcaption><b>{html.escape(idea.idea)}</b> "
            f"<small>{idea.share:.0%} of games, around move {idea.move_number}</small>"
            + (f"<br>{html.escape(why[0].upper() + why[1:])}" if why else "")
            + "</figcaption></figure>"
        )
    out += ["</div>", ""]
    if opponent_ideas:
        other = "Black" if side == chess.WHITE else "White"
        out.append(
            f"**{other} usually aims for:** "
            + "; ".join(
                f"{o.idea} ({', '.join(o.reasons) or f'around move {o.move_number}'})"
                for o in opponent_ideas
            )
            + "."
        )
    return out
