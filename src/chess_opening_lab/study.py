"""Study material for a Problem Line: its name, links to learn from, and a drill file."""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable, Sequence
from urllib.parse import quote, quote_plus

import chess
import chess.pgn

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.games import Game

_ECO_URL = re.compile(r'\[ECOUrl "https://www\.chess\.com/openings/([^"]+)"\]')


def opening_name(games: Iterable[Game]) -> str | None:
    """The most common chess.com opening name among the Games, cut to its family.

    chess.com names the opening after the whole game, often far past the Book Exit
    (for example "Catalan-Opening-Open-Defense-5.Qa4+-Bd7"), so only the words before
    the first move number are kept.
    """
    names: Counter[str] = Counter()
    for game in games:
        match = _ECO_URL.search(game.pgn)
        if match:
            # Cut at the first move number, which may follow '...' inside a word
            # (as in "Modern-Line...4.g3-Bf5").
            family = re.split(r"\.\.\.|-\d", match.group(1), maxsplit=1)[0]
            words = [w for w in family.split("-") if w]
            if words:
                names[" ".join(words)] += 1
    return names.most_common(1)[0][0] if names else None


def numbered(sans: Sequence[str], start_ply: int = 0) -> str:
    """Moves in SAN with move numbers: '1.d4 d5 2.c4', or '2...cxd4 3.Qxd4' from ply 3."""
    out = []
    for i, san in enumerate(sans):
        ply = start_ply + i
        if ply % 2 == 0:
            out.append(f"{ply // 2 + 1}.{san}")
        elif i == 0:
            out.append(f"{ply // 2 + 1}...{san}")
        else:
            out.append(san)
    return " ".join(out)


def marked_moves(
    sans: Sequence[str],
    colour: str,
    before: Sequence[str] = (),
    *,
    fen: str | None = None,
    numbers: bool = True,
) -> str:
    """Moves as HTML that preview.mjs shows the positions of. They are played after `before`,
    from the starting position or from `fen`."""
    text = numbered(sans, len(before)) if numbers else " ".join(sans)
    start = f' data-fen="{fen}"' if fen else ""
    return f'<span data-before="{" ".join(before)}"{start} data-colour="{colour}">{text}</span>'


def board_after(sans: Sequence[str]) -> chess.Board:
    board = chess.Board()
    for san in sans:
        board.push_san(san)
    return board


def lichess_analysis_url(sans: Sequence[str]) -> str:
    """A Lichess analysis board at the position, with the masters explorer one click away."""
    fen = board_after(sans).fen().replace(" ", "_")
    return f"https://lichess.org/analysis/standard/{quote(fen, safe='/_')}"


def youtube_search_url(name: str | None, sans: Sequence[str]) -> str:
    query = f"{name or ''} {numbered(sans)} plans ideas".strip()
    return f"https://www.youtube.com/results?search_query={quote_plus(query)}"


def best_sans(board: chess.Board, evaluator: Evaluator | None, plies: int) -> list[str]:
    """Stockfish's Best Line from the position in SAN, or nothing without Stockfish."""
    if evaluator is None:
        return []
    probe = board.copy(stack=False)
    best = evaluator.best_line(board, plies)
    return [probe.san_and_push(chess.Move.from_uci(uci)) for uci in best]


def add_link(player: str, colour: str, lines: Sequence[Sequence[str]]) -> str:
    """A link that offers to save the lines, the way a PGN shared from chess.com is."""
    side = "White" if colour == "white" else "Black"
    pgn = "\n\n".join(f'[{side} "{player}"]\n\n{numbered(line)} *' for line in lines)
    return f'<a class="button quiet" href="openings.html#add={quote(pgn)}">Add to My openings</a>'


def drill_pgn(
    title: str,
    sans: Sequence[str],
    continuations: Sequence[Sequence[str]],
    own_line: Sequence[str] = (),
) -> str:
    """A PGN of the Line with up to three Master continuations as variations, and the
    Player's own exit followed by Stockfish's Best Line (all moves in UCI).

    Import it into a chess.com or Lichess study to replay and drill the position.
    """
    game = chess.pgn.Game()
    game.headers["Event"] = title
    game.headers.pop("Site", None)
    node: chess.pgn.GameNode = game
    for san in sans:
        node = node.add_variation(node.board().parse_san(san))
    lines = list(_distinct_by_first_move(continuations)[:3])
    if own_line and all(not c or c[0] != own_line[0] for c in lines):
        lines.append(own_line)
    for moves in lines:
        branch = node
        for uci in moves[:16]:
            move = chess.Move.from_uci(uci)
            if move not in branch.board().legal_moves:
                break
            branch = branch.add_variation(move)
    return str(game) + "\n"


def _distinct_by_first_move(continuations: Sequence[Sequence[str]]) -> list[Sequence[str]]:
    seen: set[str] = set()
    distinct = []
    for moves in continuations:
        if moves and moves[0] not in seen:
            seen.add(moves[0])
            distinct.append(moves)
    return distinct
