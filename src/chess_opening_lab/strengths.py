"""Strengths and Weaknesses: the Opening Choices that score above and below Par, the Rules
that put several costly moves right at once, and how the Player's style compares with their
opponents'."""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import chess

from chess_opening_lab.clocks import seconds_left, time_control
from chess_opening_lab.engine import Evaluator
from chess_opening_lab.exit_choice import SAME_CENTIPAWNS
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.offline import NotCached, set_offline
from chess_opening_lab.positions import SLIP_DROP, expected_score, position_key
from chess_opening_lab.study import board_after
from chess_opening_lab.theory import game_moves

RECENT = timedelta(days=365)
# How far into a Game an Opening Choice can be: 6 moves by each side.
CHOICE_PLIES = 12
# A score says little before this many Games, and nothing about today if none are recent.
MIN_CHOICE_GAMES = 50
MIN_RECENT_GAMES = 10
# How far from Par a score must be, in standard deviations: to be shown at all, and to be
# called clear (which luck alone would do about one time in twenty).
SHOWN_DEVIATIONS = 1.2
CLEAR_DEVIATIONS = 1.96
MAX_CHOICES = 3
# Two choices this alike, by the Games they share, are the same opening.
SAME_OPENING = 0.5
# Costly moves are looked for in positions the Player had this often in the last year.
FIX_PLIES = 20
MIN_FIX_GAMES = 3
MAX_FIXES_CHECKED = 40
# The quick Evaluations are rough, so they only decide what is worth a deep look.
QUICK_CENTIPAWNS = 15
MAX_RULES = 3
MIN_RULE_GAMES = 8
# The style compares both sides up to here: 20 moves each.
STYLE_PLIES = 40
MIN_STYLE_GAMES = 20

_POINTS = {"win": 1.0, "draw": 0.5, "loss": 0.0}


def par(game: Game) -> float:
    """The score the two ratings promise the Player in this Game (0 to 1)."""
    return float(1 / (1 + 10 ** ((game.opponent_rating - game.player_rating) / 400)))


@dataclass(frozen=True)
class OpeningChoice:
    """A move of the Player's in a position they often reach, judged by their results."""

    colour: Colour
    path: tuple[str, ...]  # the usual moves to it in SAN, ending with the move itself
    games: int
    score: float
    par: float
    deviations: float  # how far the score is from Par, in standard deviations
    recent_games: int
    recent_score: float
    uuids: frozenset[str] = field(repr=False)

    @property
    def is_clear(self) -> bool:
        return abs(self.deviations) >= CLEAR_DEVIATIONS


@dataclass(frozen=True)
class Fix:
    """A position where the Player's usual move is clearly worse than Stockfish's best."""

    colour: Colour
    moves: tuple[str, ...]
    games: int  # with the usual move, in the last year
    usual: str
    best: str
    cost_cp: int
    uuids: frozenset[str] = field(repr=False)


@dataclass(frozen=True)
class Rule:
    """One move that is best in several Fixes for the same visible cause."""

    title: str
    why: str
    fixes: tuple[Fix, ...]

    @property
    def games(self) -> int:
        return sum(fix.games for fix in self.fixes)


@dataclass(frozen=True)
class Comparison:
    """A share of something (0 to 1) for the Player and for their opponents."""

    player: float
    opponents: float


@dataclass(frozen=True)
class Style:
    games: int
    mistakes_early: Comparison  # share of moves 1 to 10 that were clear mistakes
    mistakes_late: Comparison  # the same for moves 11 to 20
    clock_used: Comparison | None  # after 20 moves; None without clock times


@dataclass(frozen=True)
class Opening:
    """The first moves of a Game: SAN, and the key of the position before each move."""

    game: Game
    sans: tuple[str, ...]
    keys: tuple[str, ...]


def read_openings(games: Iterable[Game]) -> list[Opening]:
    found = []
    for game in games:
        board = chess.Board()
        sans, keys = [], []
        for move in game_moves(game)[:FIX_PLIES]:
            keys.append(position_key(board))
            sans.append(board.san_and_push(move))
        found.append(Opening(game, tuple(sans), tuple(keys)))
    return found


def _own_plies(colour: Colour, plies: int) -> range:
    return range(0 if colour == "white" else 1, plies, 2)


def find_choices(openings: Sequence[Opening], now: datetime) -> list[OpeningChoice]:
    """Every Opening Choice with enough Games, whatever its score."""
    since = (now - RECENT).timestamp()
    reached: dict[tuple[Colour, str, str], list[tuple[Game, tuple[str, ...]]]] = defaultdict(list)
    for opening in openings:
        colour = opening.game.colour
        for ply in _own_plies(colour, min(CHOICE_PLIES, len(opening.sans))):
            choice = (colour, opening.keys[ply], opening.sans[ply])
            reached[choice].append((opening.game, opening.sans[: ply + 1]))
    choices = []
    for (colour, _, _), members in reached.items():
        recent = [_POINTS[game.outcome] for game, _ in members if game.end_time >= since]
        if len(members) < MIN_CHOICE_GAMES or len(recent) < MIN_RECENT_GAMES:
            continue
        n = len(members)
        pars = [par(game) for game, _ in members]
        points = sum(_POINTS[game.outcome] for game, _ in members)
        spread = sum(p * (1 - p) for p in pars) ** 0.5
        choices.append(
            OpeningChoice(
                colour=colour,
                path=Counter(path for _, path in members).most_common(1)[0][0],
                games=n,
                score=points / n,
                par=sum(pars) / n,
                deviations=(points - sum(pars)) / spread,
                recent_games=len(recent),
                recent_score=sum(recent) / len(recent),
                uuids=frozenset(game.uuid for game, _ in members),
            )
        )
    return choices


def strengths(choices: Sequence[OpeningChoice]) -> list[OpeningChoice]:
    """The choices furthest above Par that the last year doesn't contradict."""
    above = [
        c for c in choices if c.deviations >= SHOWN_DEVIATIONS and c.recent_score >= c.par - 0.02
    ]
    return _different(sorted(above, key=lambda c: -c.deviations))


def weaknesses(choices: Sequence[OpeningChoice]) -> list[OpeningChoice]:
    """The choices furthest below Par that the last year doesn't contradict."""
    below = [
        c for c in choices if c.deviations <= -SHOWN_DEVIATIONS and c.recent_score <= c.par + 0.02
    ]
    return _different(sorted(below, key=lambda c: c.deviations))


def _different(ranked: Sequence[OpeningChoice]) -> list[OpeningChoice]:
    """The first MAX_CHOICES that aren't the same opening as one before them."""
    kept: list[OpeningChoice] = []
    for choice in ranked:
        alike = (
            len(choice.uuids & other.uuids) / len(choice.uuids | other.uuids) for other in kept
        )
        if all(share <= SAME_OPENING for share in alike):
            kept.append(choice)
        if len(kept) == MAX_CHOICES:
            break
    return kept


def common_replies(openings: Sequence[Opening], choice: OpeningChoice, limit: int) -> list[str]:
    """The opponents' most common answers (SAN) to an Opening Choice."""
    key = position_key(board_after(choice.path))
    replies = Counter(
        opening.sans[opening.keys.index(key)]
        for opening in openings
        if opening.game.uuid in choice.uuids and key in opening.keys
    )
    return [san for san, _ in replies.most_common(limit)]


def best_move(board: chess.Board, evaluator: Evaluator) -> str | None:
    """Stockfish's best move in SAN, from a deep search."""
    line = evaluator.best_line(board, 1)
    return board.san(chess.Move.from_uci(line[0])) if line else None


def cost_of(board: chess.Board, san: str, best: str, evaluator: Evaluator) -> int:
    """How many centipawns worse `san` is than `best`, for the side to move."""
    sign = 1 if board.turn == chess.WHITE else -1
    values = [evaluator.move_value(board, board.parse_san(move).uci()) for move in (best, san)]
    return sign * (values[0] - values[1])


def find_fixes(openings: Sequence[Opening], evaluator: Evaluator, now: datetime) -> list[Fix]:
    """The positions of the last year where the Player's usual move costs at least
    SAME_CENTIPAWNS against Stockfish's best in the same position (see docs/adr/0004). The
    ones that cost the most over all the Games come first."""
    since = (now - RECENT).timestamp()
    reached: dict[tuple[Colour, str], list[tuple[str, tuple[str, ...], str]]] = defaultdict(list)
    for opening in openings:
        game = opening.game
        if game.end_time < since:
            continue
        for ply in _own_plies(game.colour, len(opening.sans)):
            position = (game.colour, opening.keys[ply])
            reached[position].append((opening.sans[ply], opening.sans[:ply], game.uuid))
    worth_a_look = []
    for (colour, _), members in reached.items():
        usual, times = Counter(san for san, _, _ in members).most_common(1)[0]
        if times < MIN_FIX_GAMES:
            continue
        moves = Counter(path for _, path, _ in members).most_common(1)[0][0]
        board = board_after(moves)
        after = board.copy()
        after.push_san(usual)
        sign = 1 if colour == "white" else -1
        rough = sign * (evaluator.evaluate(board) - evaluator.evaluate(after))
        if rough >= QUICK_CENTIPAWNS:
            uuids = frozenset(uuid for san, _, uuid in members if san == usual)
            worth_a_look.append((rough * times, colour, moves, board, usual, uuids))
    worth_a_look.sort(key=lambda found: -found[0])
    fixes = []
    for _, colour, moves, board, usual, uuids in worth_a_look[:MAX_FIXES_CHECKED]:
        best = best_move(board, evaluator)
        if best is None or best == usual:
            continue
        cost = cost_of(board, usual, best, evaluator)
        if cost >= SAME_CENTIPAWNS:
            fixes.append(Fix(colour, moves, len(uuids), usual, best, cost, uuids))
    return sorted(fixes, key=lambda fix: -fix.games * fix.cost_cp)


def _no_pawn_takes_back(board: chess.Board, move: chess.Move) -> tuple[str, str] | None:
    square = move.to_square
    if board.piece_type_at(move.from_square) != chess.PAWN or not board.is_capture(move):
        return None
    if board.attackers(not board.turn, square) & board.pieces(chess.PAWN, not board.turn):
        return None
    return (
        f"Can't a pawn take back? Then capture on {chess.square_name(square)}.",
        "Your opponent has to take back with a piece, and you can chase it while you build "
        "the centre.",
    )


def _queen_hits_loose_pawn(board: chess.Board, move: chess.Move) -> tuple[str, str] | None:
    if board.piece_type_at(move.from_square) != chess.QUEEN or board.is_capture(move):
        return None
    after = board.copy(stack=False)
    after.push(move)
    enemy = after.turn
    for square in after.attacks(move.to_square) & after.pieces(chess.PAWN, enemy):
        if not after.attackers(enemy, square):
            pawn, target = chess.square_name(square), chess.square_name(move.to_square)
            return (
                f"Is the pawn on {pawn} unprotected? Play the queen to {target}.",
                "The piece that guarded the pawn has moved away, so your queen attacks it at once.",
            )
    return None


def _joins_the_centre(board: chess.Board, move: chess.Move) -> tuple[str, str] | None:
    square = move.to_square
    if board.piece_type_at(move.from_square) != chess.PAWN or board.is_capture(move):
        return None
    if square not in (chess.D4, chess.E4, chess.D5, chess.E5):
        return None
    beside = chess.square(7 - chess.square_file(square), chess.square_rank(square))
    if board.piece_at(beside) != chess.Piece(chess.PAWN, board.turn):
        return None
    if board.attackers(not board.turn, square) & board.pieces(chess.PAWN, not board.turn):
        return None
    here, there = chess.square_name(beside), chess.square_name(square)
    return (
        f"Is no enemy pawn guarding {there}? Put your pawn there, next to {here}.",
        "Two pawns side by side in the centre take space and open lines for your pieces.",
    )


def _pushes_past_attacker(board: chess.Board, move: chess.Move) -> tuple[str, str] | None:
    if board.piece_type_at(move.from_square) != chess.PAWN or board.is_capture(move):
        return None
    pawns = board.pieces(chess.PAWN, not board.turn)
    if not board.attackers(not board.turn, move.from_square) & pawns:
        return None
    here, there = chess.square_name(move.from_square), chess.square_name(move.to_square)
    return (
        f"Does a pawn attack yours on {here}? Push it to {there}.",
        "You keep the pawn, gain space, and take squares from your opponent's pieces.",
    )


# What can be seen on the board before a Rule's move, each with the Rule's words.
_CAUSES: tuple[Callable[[chess.Board, chess.Move], tuple[str, str] | None], ...] = (
    _no_pawn_takes_back,
    _queen_hits_loose_pawn,
    _joins_the_centre,
    _pushes_past_attacker,
)


def find_rules(fixes: Sequence[Fix]) -> list[Rule]:
    """Fixes with the same best move for the same cause, in two or more positions."""
    alike: dict[tuple[Colour, str, tuple[str, str]], list[Fix]] = defaultdict(list)
    for fix in fixes:
        board = board_after(fix.moves)
        move = board.parse_san(fix.best)
        words = next((found for cause in _CAUSES if (found := cause(board, move))), None)
        if words is not None:
            alike[(fix.colour, fix.best.rstrip("+#"), words)].append(fix)
    rules = [
        Rule(title, why, tuple(sorted(members, key=lambda fix: -fix.games)))
        for (_, _, (title, why)), members in alike.items()
        if len(members) >= 2
    ]
    rules = [rule for rule in rules if rule.games >= MIN_RULE_GAMES]
    rules.sort(key=lambda rule: -sum(fix.games * fix.cost_cp for fix in rule.fixes))
    return rules[:MAX_RULES]


def find_style(games: Sequence[Game], evaluator: Evaluator | None, now: datetime) -> Style | None:
    """The Player's Style in the last year."""
    since = (now - RECENT).timestamp()
    return style_of([game for game in games if game.end_time >= since], evaluator)


def style_of(recent: Sequence[Game], evaluator: Evaluator | None) -> Style | None:
    """How the Player's first 20 moves compare with their opponents' in the same Games. It only
    uses Evaluations the analysis has already made."""
    if evaluator is None or len(recent) < MIN_STYLE_GAMES:
        return None
    # [moves, clear mistakes] by half (moves 1-10, 11-20) and side (True: the Player).
    counts = {(late, own): [0, 0] for late in (False, True) for own in (False, True)}
    used: dict[bool, list[float]] = {True: [], False: []}
    set_offline(evaluator, offline=True)
    try:
        for game in recent:
            for ply, drop in _drops(game, evaluator):
                tally = counts[(ply >= STYLE_PLIES // 2, _is_players(game, ply))]
                tally[0] += 1
                tally[1] += drop >= SLIP_DROP
            for ply in (STYLE_PLIES - 2, STYLE_PLIES - 1):
                share = _clock_used(game, ply)
                if share is not None:
                    used[_is_players(game, ply)].append(share)
    finally:
        set_offline(evaluator, offline=False)
    if not all(moves for moves, _ in counts.values()):
        return None
    early, late = (
        Comparison(*(counts[(half, own)][1] / counts[(half, own)][0] for own in (True, False)))
        for half in (False, True)
    )
    clock = None
    if min(len(used[True]), len(used[False])) >= MIN_STYLE_GAMES:
        clock = Comparison(*(sum(used[own]) / len(used[own]) for own in (True, False)))
    return Style(len(recent), early, late, clock)


def _is_players(game: Game, ply: int) -> bool:
    return (ply % 2 == 0) == (game.colour == "white")


def _drops(game: Game, evaluator: Evaluator) -> Iterable[tuple[int, float]]:
    """How much each of the first moves lowered the expected score of the side that played it,
    where the positions before and after it have been evaluated."""
    board = chess.Board()
    before = _known_score(board, evaluator)
    for ply, move in enumerate(game_moves(game)[:STYLE_PLIES]):
        board.push(move)
        after = _known_score(board, evaluator)
        if before is not None and after is not None:
            yield ply, (before - after) * (1 if ply % 2 == 0 else -1)
        before = after


def _known_score(board: chess.Board, evaluator: Evaluator) -> float | None:
    """White's expected score, when the position has been evaluated before."""
    try:
        return expected_score(evaluator.evaluate(board))
    except NotCached:
        return None


def _clock_used(game: Game, ply: int) -> float | None:
    """The share of the starting time that is gone after the move at `ply`. An increment can
    make it less than nothing."""
    control, clocks = time_control(game), seconds_left(game)
    if control is None or len(clocks) <= ply:
        return None
    return 1 - clocks[ply] / control[0]
