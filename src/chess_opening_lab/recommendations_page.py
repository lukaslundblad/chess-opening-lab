"""The Recommendations page, and a page for each New Opening worth exploring."""

from __future__ import annotations

import hashlib
import html
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Protocol

import chess

from chess_opening_lab.boards import SMALL, board_svg
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Game
from chess_opening_lab.ideas_part import main_ideas_part
from chess_opening_lab.reasons import reasons_for
from chess_opening_lab.recommendations import (
    Alternative,
    Candidate,
    Situation,
    find_alternatives,
    find_situations,
)
from chess_opening_lab.study import (
    board_after,
    drill_pgn,
    lichess_analysis_url,
    marked_moves,
    numbered,
    youtube_search_url,
)
from chess_opening_lab.transition import GameAnalysis

# How far the masters' main line of a New Opening is followed.
MAIN_LINE_PLIES = 10


class MasterGames(Protocol):
    def master_move_counts(self, board: chess.Board) -> dict[str, int]: ...

    def master_continuations(self, board: chess.Board) -> list[list[str]]: ...


@dataclass
class Recommendations:
    """The Recommendations page as Markdown, its New Opening pages by slug, and their files."""

    markdown: str
    pages: dict[str, tuple[str, str]] = field(default_factory=dict)  # slug -> (title, markdown)
    boards: dict[str, str] = field(default_factory=dict)
    drills: dict[str, str] = field(default_factory=dict)


def opening_slug(path: Sequence[str]) -> str:
    return hashlib.sha1(" ".join(path).encode()).hexdigest()[:10]


def build_recommendations(
    player: str,
    games: Sequence[Game],
    analyses: Sequence[GameAnalysis],
    masters: MasterGames,
    evaluator: Evaluator | None,
) -> Recommendations:
    situations = find_situations(games, masters, evaluator)
    result = Recommendations(markdown="")
    out = [
        f"# Opening recommendations for {player}",
        "",
        "Moves to try, each judged in its own position by the masters' games and Stockfish. "
        "They use all your Games, whatever Period you picked on the overview.",
        "",
        "## New lines in your openings",
        "",
    ]
    if evaluator is None:
        out.append("*Stockfish wasn't available for this build, so there are none yet.*")
    else:
        skip = [s.moves for s in situations]
        alternatives = find_alternatives(games, analyses, masters, evaluator, skip)
        out += _alternatives_table(alternatives)

    out += [
        "",
        "## New openings to explore",
        "",
        "The masters' main choices where your openings start, with how you have done in "
        "the ones you have tried. Open one to see its main line and the masters' Main Ideas.",
    ]
    for situation in situations:
        out += _situation_section(situation, result)
        for candidate in situation.new_openings:
            slug = opening_slug(candidate.path)
            title, page = _opening_page(candidate, situation, masters, evaluator, result)
            result.pages[slug] = (title, page)
    result.markdown = "\n".join(out) + "\n"
    return result


def _value(cp: int | None) -> str:
    return "-" if cp is None else f"{cp / 100:+.2f}"


def _record(c: Candidate) -> str:
    if not c.player_games:
        return "not tried"
    assert c.player_score is not None
    return f"{c.player_games:,} ({c.player_score:.0%})"


def _alternatives_table(alternatives: Sequence[Alternative]) -> list[str]:
    if not alternatives:
        return ["In the positions you reach most often, your moves are as good as the masters'."]
    out = [
        "Positions you reach often, still inside Theory, where a move the masters often play "
        "is better by Stockfish than your usual move.",
        "",
        "| Position you reach | Games | Your move (your score) | Try instead | Masters play it "
        "| Gain | Explore |",
        "|---|---|---|---|---|---|---|",
    ]
    for a in alternatives:
        assert a.usual.player_score is not None
        out.append(
            f"| {marked_moves(a.moves, a.colour) if a.moves else '(start)'} | {a.games} | "
            f"{marked_moves([a.usual.san], a.colour, a.moves)} ({a.usual.player_score:.0%}) | "
            f"**{marked_moves([a.better.san], a.colour, a.moves)}** | "
            f"{a.better.master_share:.0%} | "
            f'<span class="ok">+{a.gain_cp / 100:.2f}</span> | '
            f"[board]({lichess_analysis_url(a.moves)}) |"
        )
    out += ["", "*Gain: how much better Stockfish rates the masters' move, in pawns.*"]
    return out


def _situation_section(situation: Situation, result: Recommendations) -> list[str]:
    out = ["", f"### {situation.title}", ""]
    usual = situation.usual
    start = len(situation.moves)
    if usual is not None:
        assert usual.player_score is not None
        played = marked_moves([usual.san], situation.colour, situation.moves)
        out.append(
            f"You play **{played}** in {usual.player_games:,} of your "
            f"{situation.games:,} Games here and score {usual.player_score:.0%}"
            + (
                f"; Stockfish rates it {_value(usual.value_cp)}."
                if usual.value_cp is not None
                else "."
            )
        )
    out += ["", '<div class="ideas">']
    flipped = situation.colour == "black"
    for c in situation.new_openings:
        slug = opening_slug(c.path)
        board_name = f"try-{slug}.svg"
        board = board_after(c.path[:-1])
        move = board.parse_san(c.san)
        board.push(move)
        result.boards[board_name] = board_svg(board, flipped=flipped, good=[move], size=SMALL)
        name = html.escape(c.name or numbered(c.path))
        out.append(
            f'<figure><a href="try-{slug}.html"><img src="boards/{board_name}" alt="{name}">'
            f"</a><figcaption><b>{html.escape(numbered([c.san], start))} {name}</b><br>"
            f"<small>Masters {c.master_share:.0%} · Stockfish {_value(c.value_cp)} · "
            f"you: {_record(c)}</small><br>"
            f'<a href="try-{slug}.html">Explore</a></figcaption></figure>'
        )
    out += ["</div>"]
    return out


def _main_line(board: chess.Board, masters: MasterGames) -> list[chess.Move]:
    """The masters' most played move, again and again."""
    probe = board.copy()
    line = []
    for _ in range(MAIN_LINE_PLIES):
        counts = masters.master_move_counts(probe)
        legal = {u: n for u, n in counts.items() if chess.Move.from_uci(u) in probe.legal_moves}
        if not legal:
            break
        move = chess.Move.from_uci(max(legal, key=lambda u: legal[u]))
        line.append(move)
        probe.push(move)
    return line


def _opening_page(
    c: Candidate,
    situation: Situation,
    masters: MasterGames,
    evaluator: Evaluator | None,
    result: Recommendations,
) -> tuple[str, str]:
    slug = opening_slug(c.path)
    side = chess.WHITE if situation.colour == "white" else chess.BLACK
    flipped = side == chess.BLACK
    title = f"{c.name} ({numbered(c.path)})" if c.name else numbered(c.path)
    tried = (
        f"You have played it {c.player_games} times and scored {c.player_score:.0%}."
        if c.player_games and c.player_score is not None
        else "You haven't played it yet."
    )
    out = [
        f"# {title}",
        "",
        f"Masters play it in {c.master_share:.0%} of their games here "
        f"({c.master_games:,} games); Stockfish rates it {_value(c.value_cp)} for you. {tried}",
        "",
        "### 1 · The masters' main line",
        "",
    ]
    board = board_after(c.path)
    line = _main_line(board, masters)
    if line:
        probe = board.copy()
        items: list[str] = []
        sans: list[str] = []
        for k, move in enumerate(line):
            if probe.turn == side:
                why = ", ".join(reasons_for(probe, move, line[k + 1 :]))
                marked = marked_moves([probe.san(move)], situation.colour, [*c.path, *sans])
                items.append(f"- **{marked}** {why}")
            sans.append(probe.san(move))
            probe.push(move)
        result.boards[f"try-{slug}-line.svg"] = board_svg(probe, flipped=flipped)
        out += [
            '<div class="row" markdown="1">',
            '<div markdown="1">',
            "",
            f"![The position after the main line](boards/try-{slug}-line.svg)",
            "",
            "</div>",
            '<div markdown="1">',
            "",
            "The moves the masters play most often: "
            f"{marked_moves(sans, situation.colour, c.path)}.",
            "",
            *items,
            "",
            "</div>",
            "</div>",
        ]
    else:
        out.append("No Master Games found after this move yet.")
    continuations = masters.master_continuations(board)
    out += ["", "### 2 · What the masters do here", ""]
    out += main_ideas_part(board, side, continuations, f"try-{slug}", result.boards)
    drill = f"try-{slug}.pgn"
    result.drills[drill] = drill_pgn(c.name or numbered(c.path), c.path, continuations)
    out += [
        "",
        f"Study: [explore the position on Lichess]({lichess_analysis_url(c.path)}) · "
        f"[YouTube videos]({youtube_search_url(c.name, c.path)}) · "
        f"drill file [`drills/{drill}`](drills/{drill}) "
        "(import into a chess.com or Lichess study)",
    ]
    return title, "\n".join(out) + "\n"
