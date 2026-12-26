"""Endgame results across Games: Conversion, Holds, and which Endgame types cost the most."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from urllib.parse import quote_plus

import chess
import chess.pgn

from chess_opening_lab.boards import board_svg, parse_moves
from chess_opening_lab.endgames import EndgameAnalysis
from chess_opening_lab.games import Game
from chess_opening_lab.study import marked_moves
from chess_opening_lab.transition import GameAnalysis

LICHESS_PRACTICE_URL = "https://lichess.org/practice"
MAX_DRILL_POSITIONS = 10
_POINTS = {"win": 1.0, "draw": 0.5, "loss": 0.0}


@dataclass(frozen=True)
class EndgameRecord:
    """How the Player did in their Endgames, for one group of Games."""

    endgames: int
    winning: int
    converted: int
    holdable: int
    held: int


@dataclass(frozen=True)
class EndgameKindLine:
    """One Endgame type, ranked like a Problem Line: frequency times average drop."""

    kind: str
    games: int
    average_drop: float
    slips: int
    score: float
    worst_slips: tuple[tuple[str, str, str | None, float], ...]

    @property
    def priority(self) -> float:
        return self.games * self.average_drop


def endgame_pairs(
    games: Sequence[Game], analyses: Sequence[GameAnalysis], *, bullet: bool
) -> list[tuple[Game, EndgameAnalysis]]:
    """(Game, EndgameAnalysis) pairs, either only bullet Games or only the others."""
    by_uuid = {g.uuid: g for g in games}
    pairs = []
    for analysis in analyses:
        game = by_uuid.get(analysis.uuid)
        if game is None or analysis.endgame is None:
            continue
        if (game.time_class == "bullet") == bullet:
            pairs.append((game, analysis.endgame))
    return pairs


def endgame_record(pairs: Sequence[tuple[Game, EndgameAnalysis]]) -> EndgameRecord:
    winning = [g for g, e in pairs if e.was_winning]
    holdable = [g for g, e in pairs if e.was_holdable]
    return EndgameRecord(
        endgames=len(pairs),
        winning=len(winning),
        converted=sum(1 for g in winning if g.outcome == "win"),
        holdable=len(holdable),
        held=sum(1 for g in holdable if g.outcome != "loss"),
    )


def rank_endgame_kinds(
    pairs: Sequence[tuple[Game, EndgameAnalysis]], min_games: int = 3
) -> list[EndgameKindLine]:
    groups: dict[str, list[tuple[Game, EndgameAnalysis]]] = defaultdict(list)
    for game, endgame in pairs:
        groups[endgame.kind].append((game, endgame))
    lines = []
    for kind, members in groups.items():
        if len(members) < min_games:
            continue
        slips = sorted(
            ((s.fen, s.move, s.best, s.drop) for _, e in members for s in e.slips),
            key=lambda s: -s[3],
        )
        lines.append(
            EndgameKindLine(
                kind=kind,
                games=len(members),
                average_drop=sum(e.drop for _, e in members) / len(members),
                slips=sum(e.slip_count for _, e in members),
                score=sum(_POINTS[g.outcome] for g, _ in members) / len(members),
                worst_slips=tuple(slips[:MAX_DRILL_POSITIONS]),
            )
        )
    return sorted(lines, key=lambda line: line.priority, reverse=True)


def endgame_drill_pgn(line: EndgameKindLine) -> str:
    """One PGN game per costly Slip, starting from the position before it.

    Import into a Lichess study and play each position out against the computer.
    """
    games = []
    for number, (fen, move, best, drop) in enumerate(line.worst_slips, start=1):
        game = chess.pgn.Game()
        game.headers["Event"] = f"{line.kind} drill {number}"
        game.headers.pop("Site", None)
        game.setup(chess.Board(fen))
        comment = f"You played {move} here and lost {drop:.0%} of your expected score."
        if best:
            comment += f" Stockfish prefers {best}."
        game.comments = [comment]
        games.append(str(game))
    return "\n\n".join(games) + "\n"


def endgame_youtube_url(kind: str) -> str:
    return f"https://www.youtube.com/results?search_query={quote_plus(kind + ' technique')}"


def render_endgames(
    games: Sequence[Game], analyses: Sequence[GameAnalysis], studied: int = 3
) -> tuple[list[str], dict[str, str], dict[str, str]]:
    """The report's Endgames section, its drill files and its board diagrams by name."""
    main = endgame_pairs(games, analyses, bullet=False)
    bullet = endgame_pairs(games, analyses, bullet=True)
    record = endgame_record(main)
    out = [
        "",
        "## Endgames",
        "",
        "An Endgame starts once the queens are off and each side has at most two other "
        "pieces. Bullet Games are kept apart, because their Endgames are mostly decided by "
        "the clock.",
        "",
        "| Games | Endgames | Conversion (won from +2) | Holds (drawn or won from -1.5 to +0.5) |",
        "|---|---|---|---|",
        _record_row("Blitz, rapid, daily", record),
        _record_row("Bullet", endgame_record(bullet)),
        "",
    ]
    kinds = rank_endgame_kinds(main)
    drills: dict[str, str] = {}
    boards: dict[str, str] = {}
    if kinds:
        out += [
            "Endgame types ranked by how often you reach them times how much your expected "
            "score falls in them (blitz, rapid and daily):",
            "",
            "| # | Type | Games | Avg. drop | Slips | Your score |",
            "|---|---|---|---|---|---|",
        ]
        out += [
            f"| {rank} | {k.kind} | {k.games} | {k.average_drop:.0%} | {k.slips} | {k.score:.0%} |"
            for rank, k in enumerate(kinds, start=1)
        ]
        for rank, kind in enumerate(kinds[:studied], start=1):
            name = f"endgame-{rank}.pgn"
            if kind.worst_slips:
                drills[name] = endgame_drill_pgn(kind)
            drill = (
                f" · drill file [`drills/{name}`](drills/{name}) with your "
                f"{len(kind.worst_slips)} costliest positions"
                if kind.worst_slips
                else ""
            )
            out += [
                "",
                f"**Study {kind.kind.lower()}s:** [Lichess practice]({LICHESS_PRACTICE_URL}) · "
                f"[YouTube videos]({endgame_youtube_url(kind.kind)}){drill}",
            ]
            if kind.worst_slips:
                fen, move, best, drop = kind.worst_slips[0]
                board = chess.Board(fen)
                boards[f"endgame-{rank}.svg"] = board_svg(
                    board,
                    flipped=board.turn == chess.BLACK,
                    good=parse_moves(board, [best] if best else []),
                    bad=parse_moves(board, [move]),
                )
                side = "white" if board.turn == chess.WHITE else "black"
                played = marked_moves([move], side, fen=fen, numbers=False)
                better = marked_moves([best], side, fen=fen, numbers=False) if best else ""
                out += [
                    "",
                    f"![Your costliest {kind.kind.lower()} position](boards/endgame-{rank}.svg)",
                    "",
                    f"*Your costliest moment: you played {played} (red) and lost {drop:.0%} of "
                    "your expected score"
                    + (f"; Stockfish's {better} is green.*" if best else ".*"),
                ]
    return out, drills, boards


def _record_row(label: str, record: EndgameRecord) -> str:
    def rate(part: int, whole: int) -> str:
        return f"{part}/{whole} ({part / whole:.0%})" if whole else "none yet"

    return (
        f"| {label} | {record.endgames} | {rate(record.converted, record.winning)} | "
        f"{rate(record.held, record.holdable)} |"
    )
