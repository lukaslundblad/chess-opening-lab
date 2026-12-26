"""The first part of a study page: how to solve the Problem Line, with boards and Practice."""

from __future__ import annotations

from typing import Any

from chess_opening_lab.boards import SMALL, board_svg
from chess_opening_lab.reasons import why
from chess_opening_lab.solution import Solution, Step
from chess_opening_lab.study import add_link, board_after, marked_moves

# From here on an Evaluation (centipawns) means a forced mate.
MATE = 9_000


def solution_part(
    solution: Solution,
    player: str,
    colour: str,
    total: int,
    prefix: str,
    boards: dict[str, str],
    *,
    problem: bool = True,
) -> list[str]:
    """The part as Markdown lines, adding its boards to `boards`. `total` is the Line's number
    of Games, and `problem` whether the expected score falls in it."""
    out = ["", f"### {'How to solve it' if problem else 'What to play even better'}", ""]
    if solution.steps:
        if len(solution.steps) > 1:
            out += ["The moves to change, the one that costs you the most first.", ""]
        out.append('<div class="solution">')
        for number, step in enumerate(solution.steps, 1):
            name = f"{prefix}-solution-{number}.svg"
            board = board_after(step.before)
            boards[name] = board_svg(
                board,
                flipped=colour == "black",
                good=[board.parse_san(step.better)],
                bad=[board.parse_san(step.usual)],
                size=SMALL,
            )
            out.append(_step_html(step, colour, total, name))
        out += ["</div>", ""]
        out += ["*Green arrow: play this. Red arrow: what you played.*", ""]
    elif solution.plan:
        moves = marked_moves(solution.plan, colour, solution.plan_after)
        reason = why(board_after(solution.plan_after), solution.plan[0])
        first = marked_moves(solution.plan[:1], colour, solution.plan_after)
        out += [
            "No single move is to blame: the score slips away a little at a time. What helps is "
            "knowing how to go on.",
            "",
            f"**After {marked_moves(solution.plan_after, colour)}, play {first}.**{reason} "
            f"Stockfish goes on {moves}.",
            "",
        ]
    lines = solution.practice()
    if lines:
        # Only what starts at the first move belongs in the Player's own openings.
        opening = [line.moves for line in lines if line.start == 0]
        count = f" {len(lines)} lines" if len(lines) > 1 else " it"
        out += [
            f'<p class="actions"><a class="button" href="openings.html#try/{prefix}">'
            f"Practise{count}</a>{add_link(player, colour, opening) if opening else ''}</p>",
            "",
        ]
    return out


def _step_html(step: Step, colour: str, total: int, board: str) -> str:
    better = marked_moves([step.better], colour, step.before)
    usual = marked_moves([step.usual], colour, step.before, numbers=False)
    reason = why(board_after(step.before), step.better)
    if step.game_url:
        where = f'in <a href="{step.game_url}">one Game</a>'
    else:
        where = f"in {step.times} of your {total} Games" if total > 1 else "in your Game"
    text = f"<p>You played {usual} {where}, and it {_cost(step)}."
    if step.answer:
        answer = marked_moves(step.answer, colour, (*step.before, step.usual))
        text += f" Your opponent can answer {answer}."
    text += "</p>"
    if step.after:
        after = marked_moves(step.after, colour, (*step.before, step.better))
        text += f"<p>After {better}, Stockfish goes on {after}.</p>"
    return (
        f'<div><img src="boards/{board}" alt="The position before the move to change">'
        f"<div><p><b>Play {better} instead of {usual}.</b>{reason}</p>"
        f"<p>It comes after {marked_moves(step.before, colour)}.</p>{text}</div></div>"
        if step.before
        else f'<div><img src="boards/{board}" alt="The starting position">'
        f"<div><p><b>Play {better} instead of {usual}.</b>{reason}</p>{text}</div></div>"
    )


def _cost(step: Step) -> str:
    if step.usual_cp <= -MATE:
        return "allows a forced mate"
    if step.better_cp >= MATE:
        return "misses a forced mate"
    return f"is {(step.better_cp - step.usual_cp) / 100:.1f} pawns worse"


def practice_entry(
    solution: Solution, entry_id: str, name: str, colour: str
) -> dict[str, Any] | None:
    """The Solution's lines in the shape of a Saved Opening, for the Practise button. `start`
    is the ply that Practice asks from (see line-practice.mjs)."""
    lines = solution.practice()
    if not lines:
        return None
    return {
        "id": entry_id,
        "name": name,
        "colour": colour,
        "lines": [
            {
                "id": f"{entry_id}-{i}",
                "name": "",
                "moves": list(line.moves),
                "start": line.start,
                **({"instead": line.instead} if line.instead else {}),
            }
            for i, line in enumerate(lines)
        ],
        "names": {},
        "notes": {},
    }
