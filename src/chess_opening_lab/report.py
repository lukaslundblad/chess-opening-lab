"""The report: a Markdown page that GitHub renders, a study page for each Problem Line,
and the data the website filters."""

from __future__ import annotations

import sys
import time
from collections import Counter
from collections.abc import Mapping, Sequence
from contextlib import suppress
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Protocol

import chess
import httpx

from chess_opening_lab.boards import board_svg, parse_moves
from chess_opening_lab.clock_page import render_clock_use
from chess_opening_lab.clock_use import find_clock_use
from chess_opening_lab.endgame_report import render_endgames
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.exit_choice import SAME_CENTIPAWNS, ExitChoice, choice_cost, exit_choices
from chess_opening_lab.frequent_openings import find_frequent_openings
from chess_opening_lab.games import Game
from chess_opening_lab.habits import Habit, find_habits
from chess_opening_lab.ideas_part import main_ideas_part
from chess_opening_lab.lessons import find_lessons, usual_moves
from chess_opening_lab.line_reasons import line_reasons
from chess_opening_lab.lost_wins import find_lost_wins, losses_on_time
from chess_opening_lab.offline import NotCached, set_offline
from chess_opening_lab.plans import find_plans
from chess_opening_lab.positions import position_key
from chess_opening_lab.problem_lines import (
    MIN_GAMES,
    ProblemLine,
    rank_gift_lines,
    rank_problem_lines,
)
from chess_opening_lab.puzzles import find_puzzles
from chess_opening_lab.quick_decisions import find_quick_decisions
from chess_opening_lab.reasons import reasons_for
from chess_opening_lab.recommendations_page import Recommendations, build_recommendations
from chess_opening_lab.site_data import line_key, opening_record, site_data, study_slug
from chess_opening_lab.solution import Solution, find_solution
from chess_opening_lab.solution_part import practice_entry, solution_part
from chess_opening_lab.strengths_page import StrengthsPage, build_strengths
from chess_opening_lab.study import (
    board_after,
    drill_pgn,
    lichess_analysis_url,
    marked_moves,
    numbered,
    opening_name,
    youtube_search_url,
)
from chess_opening_lab.theory import BookExit, game_moves
from chess_opening_lab.transition import GameAnalysis
from chess_opening_lab.week import find_week, render_week

TOP_LINES = 15
STUDIED_LINES = 5
# A Line with fewer than MIN_GAMES Games gets a study page if one of them is this new.
RARE_DAYS = 365
TOP_GIFTS = 10
BEST_LINE_PLIES = 12
# How much of it a Solution without a move to change shows: three moves by the Player.
PLAN_MOVES = 5


class MasterGames(Protocol):
    def master_move_counts(self, board: chess.Board) -> dict[str, int]: ...

    def master_continuations(self, board: chess.Board) -> list[list[str]]: ...


@dataclass(frozen=True)
class StudyPage:
    """The study parts for one Line, as a page of its own, with its Solution and the lines
    behind the page's Practise button."""

    slug: str
    title: str
    markdown: str
    solution: Solution | None = None
    practice: dict[str, Any] | None = None


@dataclass
class Report:
    """The report as Markdown, with its drill files (PGN) and board diagrams (SVG) by name.

    `studies` holds a StudyPage by line key for each Line with an Own Exit, `endgames` the
    Endgames section on its own, `data` the per-Game records the website filters, `openings` the
    Games' first moves for the search on My openings, `frequent` the Frequent Openings it adds,
    `strengths` the Strengths page, `lost_wins` the Lost Wins to play again, `plans` the Plans,
    `puzzles` the Puzzles, `quick` the Quick Decisions, `model_games` the files with the Model
    Games (see top_games.py), `lessons` the Lessons, `usual_moves` the habits that come before
    the lines, `week` the Week in Short, `clock` the page about Clock Use, `reasons` the Reasons
    in the Player's lines, `walkthroughs` the Games that are judged already, by number (see
    walkthroughs.py), and `recommendations` the Recommendations page (only with the masters
    database).
    """

    markdown: str
    drills: dict[str, str] = field(default_factory=dict)
    boards: dict[str, str] = field(default_factory=dict)
    studies: dict[str, StudyPage] = field(default_factory=dict)
    endgames: str = ""
    data: dict[str, Any] = field(default_factory=dict)
    openings: list[list[Any]] = field(default_factory=list)
    frequent: list[dict[str, Any]] = field(default_factory=list)
    strengths: StrengthsPage = field(default_factory=StrengthsPage)
    lost_wins: dict[str, Any] = field(default_factory=dict)
    plans: list[dict[str, Any]] = field(default_factory=list)
    puzzles: list[dict[str, Any]] = field(default_factory=list)
    quick: list[dict[str, Any]] = field(default_factory=list)
    lessons: list[dict[str, Any]] = field(default_factory=list)
    usual_moves: dict[str, str] = field(default_factory=dict)
    week: str = ""
    clock: str = ""
    reasons: dict[str, str] = field(default_factory=dict)
    recommendations: Recommendations | None = None
    model_games: dict[str, Any] = field(default_factory=dict)
    walkthroughs: dict[str, dict[str, Any]] = field(default_factory=dict)


def build_report(
    player: str,
    games: Sequence[Game],
    analyses: Sequence[GameAnalysis],
    masters: MasterGames | None = None,
    *,
    evaluator: Evaluator | None = None,
    now: datetime | None = None,
    synced_at: int | None = None,
    study_seconds: float | None = None,
    saved: Sequence[dict[str, Any]] = (),
    mains: Mapping[str, str] | None = None,
) -> Report:
    """Build the report. Every Line that ends in at least MIN_GAMES Own Exits gets a study page,
    the best-ranked first, and then every other one from the last year, the newest first. After
    `study_seconds`, only pages whose Stockfish and masters answers are all cached are still
    built; the first STUDIED_LINES are always built. `saved` are the Saved Openings,
    and `mains` the Main Moves by position."""
    now = now or datetime.now(UTC)
    by_uuid = {g.uuid: g for g in games}
    exits = {a.uuid: a.exit for a in analyses}
    by_analysis = {a.uuid: a for a in analyses}
    every_line = rank_problem_lines(games, analyses, min_games=1)
    lines = [line for line in every_line if line.games >= MIN_GAMES]
    # A short Period on the website lists these too, so they need a page as well.
    # Older ones are hardly ever listed, and their boards would make the site several times larger.
    since = now.timestamp() - RARE_DAYS * 86_400

    def newest(line: ProblemLine) -> int:
        return max(by_uuid[u].end_time for u in line.game_uuids)

    rare = [line for line in every_line if line.games < MIN_GAMES and newest(line) >= since]
    rare.sort(key=newest, reverse=True)
    gifts = [a for a in analyses if a.is_gift]
    punished = sum(1 for a in gifts if a.punished)
    report = Report(markdown="")

    out = [
        f"# Opening report for {player}",
        "",
        f"Updated {now:%Y-%m-%d}. {len(analyses)} of {len(games)} fetched Games analysed.",
        "",
        "## Problem Lines",
        "",
        "Lines you reach often and then handle badly once Theory ends. *Drop* is how much "
        "your expected score falls over the 15 moves after you leave Theory.",
        "",
        "| # | Colour | Line (Theory moves) | Games | Avg. drop | Slips | Your score | "
        "Your exit moves | What to play |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    studied: list[str] = []

    started = time.monotonic()
    skipped = 0
    for rank, line in enumerate([*lines, *rare], start=1):
        out_of_time = study_seconds is not None and time.monotonic() - started > study_seconds
        if rank > STUDIED_LINES and out_of_time:
            # From now on only pages whose answers are all cached are built.
            set_offline(evaluator, masters, offline=True)
        line_games = [by_uuid[u] for u in line.game_uuids]
        line_exits = {}
        for game in line_games:
            book_exit = exits[game.uuid]
            assert book_exit is not None
            line_exits[game.uuid] = book_exit
        try:
            page = _study_page(
                player, line, line_games, line_exits, by_analysis, masters, evaluator, report
            )
        except NotCached:
            skipped += 1
            continue
        except httpx.HTTPError as error:
            # The masters database is unreachable: keep the pages built so far, and let
            # the next night build the rest, rather than losing the whole report.
            print(f"Stopped building study pages: {error}", file=sys.stderr)
            break
        report.studies[line_key(line.colour, line.theory_moves)] = page
        if rank <= STUDIED_LINES:
            body = page.markdown.split("\n", 1)[1]
            studied += ["", f"## Study Problem Line {rank}: {page.title}", body.rstrip("\n")]

    for rank, line in enumerate(lines[:TOP_LINES], start=1):
        study = report.studies.get(line_key(line.colour, line.theory_moves))
        name = opening_name(by_uuid[u] for u in line.game_uuids)
        out.append(_problem_line_row(rank, line, name, study.solution if study else None))
    out += studied

    set_offline(evaluator, masters, offline=False)
    if skipped:
        print(f"Out of time: {skipped} study page(s) left for the next run.", file=sys.stderr)
    out += [
        "",
        "## Gifts from opponents",
        "",
        f"Opponents left Theory with a move that handed you half a pawn or more "
        f"in {len(gifts)} Games. You Punished {punished} of them"
        + (f" ({punished / len(gifts):.0%})." if gifts else "."),
        "",
    ]
    gift_lines = rank_gift_lines(games, analyses)[:TOP_GIFTS]
    if gift_lines:
        out += [
            "The Gifts you meet most often and fail to Punish:",
            "",
            "| Colour | Line (ending with the Gift) | Games | Punished | Explore |",
            "|---|---|---|---|---|",
        ]
        out += [
            f"| {g.colour} | {numbered(g.line)} | {g.games} | {g.punished} | "
            f"[board]({lichess_analysis_url(g.line)}) |"
            for g in gift_lines
        ]
    endgame_lines, endgame_drills, endgame_boards = render_endgames(games, analyses)
    out += endgame_lines
    report.drills.update(endgame_drills)
    report.boards.update(endgame_boards)
    report.markdown = "\n".join(out) + "\n"
    report.endgames = (
        f"# Endgames for {player}\n\nFrom all {len(analyses)} analysed Games.\n"
        + "\n".join(endgame_lines[2:])
        + "\n"
    )
    if masters is not None:
        try:
            recommendations = build_recommendations(player, games, analyses, masters, evaluator)
        except httpx.HTTPError as error:
            print(f"Left out the recommendations: {error}", file=sys.stderr)
        else:
            report.recommendations = recommendations
            report.boards.update(recommendations.boards)
            report.drills.update(recommendations.drills)
    report.data = site_data(
        player,
        games,
        analyses,
        studies={key: page.slug for key, page in report.studies.items()},
        solutions={
            key: solution
            for key, page in report.studies.items()
            if page.solution and (solution := page.solution.to_dict())
        },
        synced_at=synced_at,
        now=now,
    )
    report.openings = [opening_record(game) for game in games]
    frequent = find_frequent_openings(games, analyses, evaluator, now)
    report.frequent = [opening.to_dict() for opening in frequent]
    if evaluator:
        report.plans = [plan.to_dict() for plan in find_plans(frequent, games, evaluator, now)]
        puzzles = find_puzzles(games, analyses, evaluator, now)
        report.puzzles = [puzzle.to_dict() for puzzle in puzzles]
        report.quick = [quick.to_dict() for quick in find_quick_decisions(games, evaluator, now)]
        report.usual_moves = usual_moves(saved, report.frequent, games, evaluator, masters, now)
        # What the Player chose comes before what they usually play.
        mains = {**report.usual_moves, **(mains or {})}
        lessons = find_lessons(saved, report.frequent, games, evaluator, masters, now, mains=mains)
        report.lessons = [lesson.to_dict() for lesson in lessons]
    report.strengths = build_strengths(player, games, frequent, evaluator, now)
    report.boards.update(report.strengths.boards)
    report.reasons = line_reasons([*saved, *report.frequent, *report.strengths.practice])
    report.week = render_week(find_week(games, evaluator, now))
    report.clock = render_clock_use(find_clock_use(games, analyses, now))
    on_time, losses = losses_on_time(games, now)
    lost_wins = find_lost_wins(on_time, evaluator) if evaluator else []
    report.lost_wins = {
        "losses": losses,
        "onTime": len(on_time),
        "games": [lost_win.to_dict() for lost_win in lost_wins],
    }
    return report


def _problem_line_row(
    rank: int, line: ProblemLine, opening: str | None, solution: Solution | None
) -> str:
    moves = numbered(line.theory_moves) or "(start)"
    shown = f"{opening}: {moves}" if opening and line.theory_moves else moves
    exits = ", ".join(f"{move} ({n})" for move, n in list(line.exit_moves.items())[:3])
    return (
        f"| {rank} | {line.colour} | {shown} | "
        f"{line.games} | {line.average_drop:.0%} | {line.slips} | {line.score:.0%} | {exits} | "
        f"{_what_to_play(solution)} |"
    )


def _what_to_play(solution: Solution | None) -> str:
    if solution and solution.steps:
        step = solution.steps[0]
        return f"{numbered([step.better], len(step.before))} instead of {step.usual}"
    if solution and solution.plan:
        return f"go on with {numbered(solution.plan[:1], len(solution.plan_after))}"
    return "-"


def _study_page(
    player: str,
    line: ProblemLine,
    line_games: Sequence[Game],
    exits: dict[str, BookExit],
    analyses: dict[str, GameAnalysis],
    masters: MasterGames | None,
    evaluator: Evaluator | None,
    report: Report,
) -> StudyPage:
    """The study page: a title line, a summary line, how to solve the Line, then the
    four parts it is based on."""
    name = opening_name(line_games)
    board = board_after(line.theory_moves)
    side = chess.WHITE if line.colour == "white" else chess.BLACK
    start = len(line.theory_moves)
    flipped = side == chess.BLACK
    slug = study_slug(line.colour, line.theory_moves)
    prefix = f"line-{slug}"
    title = f"{name} ({numbered(line.theory_moves)})" if name else numbered(line.theory_moves)

    change = "gain" if line.average_drop < 0 else "drop"
    intro = [
        f"# {title}",
        "",
        f"You play {line.colour}. {line.games} Game{'' if line.games == 1 else 's'}, "
        f"average {change} {abs(line.average_drop):.0%}, your score {line.score:.0%}.",
    ]

    out: list[str] = []
    # 1. The Own Exit as a choice, judged from the Opening Position.
    counts = masters.master_move_counts(board) if masters else {}
    choices = exit_choices(board, counts, line.exit_moves, evaluator)
    usual_exit = board.parse_san(next(iter(line.exit_moves)))
    master_top = [chess.Move.from_uci(c.uci) for c in choices if c.is_theory][:1]
    report.boards[f"{prefix}.svg"] = board_svg(
        board, flipped=flipped, good=master_top, bad=[usual_exit]
    )
    out += [
        "",
        "### 1 · Your choice where Theory ends",
        "",
        '<div class="row" markdown="1">',
        '<div markdown="1">',
        "",
        f"![The position where you leave Theory](boards/{prefix}.svg)",
        "",
        "*Green arrow: the masters' most common move here. Red arrow: your most common move.*",
        "",
        "</div>",
        '<div markdown="1">',
        "",
        "| Move | Master Games | Stockfish, for you | Your Games |",
        "|---|---|---|---|",
    ]
    for c in choices:
        masters_cell = f"{c.master_games:,} ({c.master_share:.0%})" if c.is_theory else "not Theory"
        value = "-" if c.value_cp is None else f"{c.value_cp / 100:+.2f}"
        move = marked_moves([c.san], line.colour, line.theory_moves)
        shown = f'<span class="you">{move}</span>' if c.player_games else f"**{move}**"
        out.append(f"| {shown} | {masters_cell} | {value} | {c.player_games or '-'} |")
    out += ["", _choice_verdict(line, choices), "", "</div>", "</div>"]

    # 2. The masters' Main Ideas, in the order they happen.
    continuations = masters.master_continuations(board) if masters else []
    out += ["", "### 2 · What the masters do here", ""]
    out += main_ideas_part(board, side, continuations, prefix, report.boards)

    own_line: list[str] = []
    solution: Solution | None = None
    if evaluator is not None:
        # 3. Habits, each judged against Stockfish in the same position.
        habits = find_habits(line_games, exits, evaluator)
        out += ["", "### 3 · Your moves after leaving Theory", ""]
        if habits:
            out += [
                "Positions you keep reaching, with your usual move against Stockfish's best "
                "move in that same position.",
                "",
                "| Position you keep reaching | Games | Your usual move | Stockfish's move "
                "| Cost |",
                "|---|---|---|---|---|",
            ]
            for h in habits:
                path = marked_moves(h.path, line.colour, line.theory_moves)
                before = [*line.theory_moves, *h.path]
                usual = marked_moves([h.move], line.colour, before, numbers=False)
                better = marked_moves([h.best], line.colour, before, numbers=False)
                out.append(
                    f"| {path} | {h.games} | "
                    f"{usual} ({h.times} of {h.games}) | {better} | {_habit_cost(h)} |"
                )
            costly = [h for h in habits if h.costly]
            if costly:
                worst = max(costly, key=lambda h: h.drop * h.games)
                worst_board = chess.Board(worst.fen)
                before = [*line.theory_moves, *worst.path]
                usual = marked_moves([worst.move], line.colour, before, numbers=False)
                better = marked_moves([worst.best], line.colour, before, numbers=False)
                report.boards[f"{prefix}-habit.svg"] = board_svg(
                    worst_board,
                    flipped=flipped,
                    good=parse_moves(worst_board, [worst.best]),
                    bad=parse_moves(worst_board, [worst.move]),
                )
                out += [
                    "",
                    f"![Your costliest Habit](boards/{prefix}-habit.svg)",
                    "",
                    "*Your costliest Habit, after "
                    f"{marked_moves(worst.path, line.colour, line.theory_moves)}. Red arrow: "
                    f"your usual {usual}. Green arrow: Stockfish's {better}.*",
                ]
        else:
            out.append("No position after the exit comes up often enough yet.")

        # 4. Stockfish's plan if the Player keeps their exit move.
        position, reached = _usual_position_after_exit(line_games, exits, usual_exit)
        best = [chess.Move.from_uci(u) for u in evaluator.best_line(position, BEST_LINE_PLIES)]
        # Out of time, the page stays and gets its Solution on a coming night.
        with suppress(NotCached):
            solution = _solution(
                line, choices, habits, line_games, analyses, evaluator, position, reached, best
            )
        exit_san = numbered([board.san(usual_exit)], start)
        out += ["", f"### 4 · If you keep {exit_san}: Stockfish's plan", ""]
        if best:
            probe = position.copy()
            to_position = [*line.theory_moves, *reached]
            sans: list[str] = []
            items = []
            for k, step in enumerate(best):
                if probe.turn == side:
                    why = ", ".join(reasons_for(probe, step, best[k + 1 :]))
                    move = marked_moves([probe.san(step)], line.colour, [*to_position, *sans])
                    items.append(f"- **{move}** {why}")
                sans.append(probe.san(step))
                probe.push(step)
            out += [
                "From your most common position after it "
                f"({marked_moves(reached, line.colour, line.theory_moves)}), "
                f"Stockfish's Best Line is {marked_moves(sans, line.colour, to_position)}.",
                "",
                *items,
            ]
            own_line = [m.uci() for m in position.move_stack[start:]] + [m.uci() for m in best]

    practice = None
    if solution:
        intro += solution_part(
            solution,
            player,
            line.colour,
            line.games,
            prefix,
            report.boards,
            problem=line.average_drop > 0,
        )
        practice = practice_entry(
            solution, prefix, name or numbered(line.theory_moves), line.colour
        )

    drill_name = f"{prefix}.pgn"
    report.drills[drill_name] = drill_pgn(
        name or numbered(line.theory_moves),
        line.theory_moves,
        continuations,
        own_line,
    )
    out += [
        "",
        f"Study: [explore the position on Lichess]({lichess_analysis_url(line.theory_moves)}) · "
        f"[YouTube videos]({youtube_search_url(name, line.theory_moves)}) · "
        f"drill file [`drills/{drill_name}`](drills/{drill_name}) "
        "(import into a chess.com or Lichess study)",
    ]
    markdown = "\n".join([*intro, *out]) + "\n"
    return StudyPage(slug, title, markdown, solution, practice)


def _solution(
    line: ProblemLine,
    choices: Sequence[ExitChoice],
    habits: Sequence[Habit],
    games: Sequence[Game],
    analyses: dict[str, GameAnalysis],
    evaluator: Evaluator,
    position: chess.Board,
    reached: Sequence[str],
    best: Sequence[chess.Move],
) -> Solution:
    """The Line's Solution. Its plan is the start of Stockfish's Best Line `best` from the
    usual `position`, which `reached` leads to, from one move by the Player to another."""
    probe = position.copy()
    sans = [probe.san_and_push(move) for move in best]
    before = [*line.theory_moves, *reached]
    if (position.turn == chess.WHITE) != (line.colour == "white"):
        before, sans = [*before, *sans[:1]], sans[1:]
    return find_solution(
        line.theory_moves, choices, habits, games, analyses, evaluator, before, sans[:PLAN_MOVES]
    )


def _choice_verdict(line: ProblemLine, choices: list[ExitChoice]) -> str:
    usual = marked_moves([next(iter(line.exit_moves))], line.colour, line.theory_moves)
    best = next((c for c in choices if c.is_theory), None)
    cost = choice_cost(choices)
    if cost is None or best is None:
        verdict = ""
    elif cost >= SAME_CENTIPAWNS:
        verdict = (
            f"**{usual}** is not Theory and gives away about **{cost / 100:.1f} pawns** "
            f"compared with {marked_moves([best.san], line.colour, line.theory_moves)}. "
        )
    else:
        verdict = (
            f"**{usual}** is not Theory, but Stockfish rates it about as good as the "
            "masters' moves. "
        )
    exit_part, after_part = line.exit_drop, line.average_drop - line.exit_drop
    if after_part >= 0.005:
        after = f"cost another **{after_part:.0%}**."
    elif after_part <= -0.005:
        after = f"win back **{-after_part:.0%}**."
    else:
        after = "barely change it."
    return (
        verdict + f"On average the exit move costs you **{exit_part:.0%}** of your expected "
        f"score, and the 15 moves after it {after}"
    )


def _habit_cost(habit: Habit) -> str:
    if habit.move == habit.best:
        return '<span class="ok">✓ best</span>'
    if habit.costly:
        return f'<span class="bad">⚠️ {habit.cost_cp / 100:.2f} pawns</span>'
    return f'<span class="ok">✓ fine ({habit.cost_cp / 100:.2f})</span>'


def _usual_position_after_exit(
    games: Sequence[Game], exits: dict[str, BookExit], usual_exit: chess.Move
) -> tuple[chess.Board, list[str]]:
    """The most common position after the usual exit move and the opponent's reply,
    and the moves (SAN) from the Opening Position that reach it."""
    found: Counter[str] = Counter()
    boards: dict[str, chess.Board] = {}
    for game in games:
        moves = game_moves(game)
        book_exit = exits[game.uuid]
        if len(moves) <= book_exit.ply + 1 or moves[book_exit.ply] != usual_exit:
            continue
        board = chess.Board()
        for move in moves[: book_exit.ply + 2]:
            board.push(move)
        key = position_key(board)
        found[key] += 1
        boards.setdefault(key, board)
    if found:
        board = boards[found.most_common(1)[0][0]]
        played = board.move_stack[-2:]
    else:
        board = chess.Board()
        for game in games[:1]:
            for move in game_moves(game)[: exits[game.uuid].ply]:
                board.push(move)
        board.push(usual_exit)
        played = board.move_stack[-1:]
    probe = board.copy()
    for _ in played:
        probe.pop()
    sans = []
    for move in played:
        sans.append(probe.san(move))
        probe.push(move)
    return board, sans
