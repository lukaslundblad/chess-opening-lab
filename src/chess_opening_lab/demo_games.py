"""The made-up Games of the Demo: a player who doesn't exist, against opponents who don't either.

Nothing here reads anyone's Games. The opening moves are drawn from the masters database, and
the rest from Stockfish's best few moves, with a preference for good ones that is about as
weak as a club player's. The same seed gives the same player, with the same habits.
"""

from __future__ import annotations

import hashlib
import math
import random
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Protocol

import chess
import chess.engine

from chess_opening_lab.games import Colour, Game, Outcome, TimeClass
from chess_opening_lab.named_lines import deepest_name
from chess_opening_lab.offline import NotCached
from chess_opening_lab.positions import position_key
from chess_opening_lab.theory import MIN_MASTER_GAMES, TheorySource

# chess.com allows no spaces in a username, so none of these can be a real one.
DEMO_PLAYER = "Demo Player"
_FIRST = "Amber Brisk Calm Dusty Eager Fuzzy Gentle Humble Icy Jolly Keen Lucky Mellow Nimble"
_LAST = "Badger Crane Dolphin Falcon Gecko Heron Ibex Lynx Marmot Newt Otter Puffin Raven Stoat"
OPPONENTS = tuple(f"{first} {last}" for first in _FIRST.split() for last in _LAST.split())
# Met again and again, so that looking up an opponent has something to show.
RIVALS = ("Amber Badger", "Keen Raven", "Lucky Otter")
RIVAL_SHARE = 0.12

# The day the Demo takes place on: its newest Game ends right before it.
DEMO_NOW = datetime(2026, 12, 20, 21, 0, tzinfo=UTC)
DAYS = 540
WEEK_GAMES = 24

# What the player opens with. Every other move they know comes from the masters.
REPERTOIRE: dict[Colour, tuple[str, ...]] = {
    "white": (
        "d4 d5 c4 e6 Nc3",
        "d4 d5 c4 c6 Nf3",
        "d4 d5 c4 dxc4 Nc3",
        "d4 Nf6 c4 e6 Nc3",
        "d4 Nf6 c4 g6 Nf3",
        "d4 Nf6 c4 c5 d5",
        "d4 e6 c4",
        "d4 e5 dxe5 Nc6 Nf3",
        "d4 f5 c4",
        "d4 d6 c4",
        "d4 c5 d5",
        "d4 g6 c4",
    ),
    "black": (
        "e4 c6 d4 d5 e5 Bf5",
        "e4 c6 d4 d5 exd5 cxd5",
        "e4 c6 d4 d5 Nc3 dxe4",
        "e4 c6 d4 d5 Nd2 dxe4",
        "e4 c6 Nf3 d5",
        "e4 c6 Nc3 d5",
        "d4 d5 c4 c6 Nf3 Nf6",
        "d4 d5 Nf3 Nf6",
        "d4 d5 Bf4 Nf6",
        "c4 c6",
        "Nf3 d5",
    ),
}
# Where the player is stronger (below 1) or weaker (above 1) than usual, so that the Demo has
# both Strengths and Weaknesses to show.
FEELING = {
    ("white", "d4 d5"): 0.75,
    ("white", "d4 Nf6"): 1.25,
    ("black", "e4 c6"): 0.8,
    ("black", "d4 d5"): 1.25,
}

# How many centipawns worse a move may be before a player of 1400 clearly prefers the better.
CARELESSNESS = 55.0
BLUNDER = 0.035
COMPARED_MOVES = 6
MAX_PLIES = 200
RESIGNS_AT = -700
_CONTROLS: tuple[tuple[TimeClass, str, int, int, float], ...] = (
    ("blitz", "180+2", 180, 2, 0.55),
    ("rapid", "600", 600, 0, 0.35),
    ("bullet", "60", 60, 0, 0.10),
)


class Chooser(Protocol):
    def ranked(
        self, board: chess.Board, among: Sequence[chess.Move] | None = None
    ) -> list[tuple[int, chess.Move]]:
        """The best few moves, or the best few `among` these, each with its Evaluation
        (centipawns) from the mover's side."""
        ...


class QuickStockfish:
    """Stockfish at a glance: a fixed number of nodes, so that it always answers the same."""

    def __init__(self, path: str, nodes: int = 3000) -> None:
        self._engine = chess.engine.SimpleEngine.popen_uci(path)
        self._engine.configure({"Threads": 1, "Hash": 16})
        self._limit = chess.engine.Limit(nodes=nodes)

    def ranked(
        self, board: chess.Board, among: Sequence[chess.Move] | None = None
    ) -> list[tuple[int, chess.Move]]:
        # A new `game` each time clears the hash, so the answer doesn't depend on earlier ones.
        infos = self._engine.analyse(
            board, self._limit, multipv=COMPARED_MOVES, game=object(), root_moves=among
        )
        return [
            (info["score"].relative.score(mate_score=10_000) or 0, info["pv"][0])
            for info in infos
            if info.get("pv")
        ]

    def close(self) -> None:
        self._engine.quit()


def make_games(
    count: int,
    theory: TheorySource,
    chooser: Chooser,
    *,
    seed: int = 1,
    now: datetime = DEMO_NOW,
    log: Callable[[str], None] = print,
) -> list[Game]:
    """`count` Games by the Demo's player, oldest first."""
    games = []
    for number in range(count):
        games.append(play_game(number, count, theory, chooser, seed))
        if (number + 1) % 50 == 0:
            log(f"Made {number + 1}/{count} Games.")
    return finish(games, seed, now)


def play_game(number: int, count: int, theory: TheorySource, chooser: Chooser, seed: int) -> Game:
    """One Game, still without its date and ratings. It doesn't depend on the other ones, so
    several can be played at the same time."""
    # The player learns: a little less careless with every Game.
    skill = 0.95 - 0.2 * number / max(count - 1, 1)
    return _Table(theory, chooser, random.Random(f"{seed} {number}"), seed).play(number, skill)


def finish(games: Sequence[Game], seed: int = 1, now: datetime = DEMO_NOW) -> list[Game]:
    """The Games with their dates, and with ratings that follow from their results."""
    rng = random.Random(seed)
    rating = {"blitz": 1320, "rapid": 1410, "bullet": 1240, "daily": 1400}
    finished = []
    for game, ended in zip(games, _end_times(len(games), rng, now), strict=True):
        mine = rating[game.time_class]
        theirs = mine + round(rng.gauss(0, 45))
        date = f"{datetime.fromtimestamp(ended, UTC):%Y.%m.%d}"
        finished.append(
            replace(
                game,
                end_time=ended,
                player_rating=mine,
                opponent_rating=theirs,
                pgn=game.pgn.replace(_NO_DATE, date, 1),
            )
        )
        won = {"win": 1.0, "draw": 0.5, "loss": 0.0}[game.outcome]
        rating[game.time_class] += round(12 * (won - 1 / (1 + 10 ** ((theirs - mine) / 400))))
    return finished


def _end_times(count: int, rng: random.Random, now: datetime) -> list[int]:
    """When the Games ended: evenings over DAYS days, with a busy last week."""
    week = min(WEEK_GAMES, count // 4)
    days = [rng.uniform(0, 6.9) for _ in range(week)]
    # More of them lately, as for someone who has got back into chess.
    days += [7 + (DAYS - 7) * rng.random() ** 1.5 for _ in range(count - week)]
    midnight = now.replace(hour=0, minute=0, second=0)
    times = set()
    for day in days:
        ended = midnight - timedelta(days=int(day)) + timedelta(seconds=rng.randint(61200, 75000))
        times.add(int(ended.timestamp()))
    while len(times) < count:
        times.add(min(times) - rng.randint(3600, 86400))
    return sorted(times)


@dataclass
class _Clock:
    left: float
    increment: int
    start: float

    def think(self, rng: random.Random, pace: float) -> bool:
        """Use some time for a move. False when it has run out."""
        planned = max(self.left / 32, self.start / 150) * pace
        used = max(0.1, planned * rng.lognormvariate(-0.15, 0.6))
        if used >= self.left:
            self.left = 0
            return False
        self.left = round(self.left - used + self.increment, 1)
        return True


class _Table:
    """Where one Game is played."""

    def __init__(
        self, theory: TheorySource, chooser: Chooser, rng: random.Random, seed: int
    ) -> None:
        self.theory = theory
        self.chooser = chooser
        self.rng = rng
        self.seed = seed

    def play(self, number: int, skill: float) -> Game:
        rng = self.rng
        colour: Colour = "white" if number % 2 == 0 else "black"
        [control] = rng.choices(_CONTROLS, [c[4] for c in _CONTROLS])
        time_class, time_control, seconds, increment, _ = control
        opponent = rng.choice(RIVALS if rng.random() < RIVAL_SHARE else OPPONENTS)
        side = colour == "white"
        clocks = {c: _Clock(seconds, increment, seconds) for c in chess.COLORS}

        board = chess.Board()
        sans: list[str] = []
        stamps: list[float] = []
        in_theory = True
        winner: bool | None = None
        how = "game drawn by agreement"
        while True:
            if board.is_game_over(claim_draw=True):
                ending = board.outcome(claim_draw=True)
                assert ending is not None
                winner = ending.winner
                how = (
                    "won by checkmate"
                    if winner is not None
                    else f"Game drawn by {ending.termination.name.lower().replace('_', ' ')}"
                )
                break
            if len(sans) >= MAX_PLIES:
                break
            mine = board.turn == side
            clock = clocks[board.turn]
            pace = 0.4 if in_theory else 1.08 if mine else 1.0
            if not clock.think(rng, pace):
                winner, how = not board.turn, "won on time"
                break
            move = self._theory_move(board, sans, mine, colour) if in_theory else None
            if move is None:
                careless = CARELESSNESS * (skill if mine else 1.0)
                if mine:
                    careless *= _feeling(colour, sans)
                if clock.left < 20:
                    careless *= 1.6
                ranked = self.chooser.ranked(board, self._outside(board) if in_theory else None)
                if in_theory:
                    in_theory = False
                elif ranked[0][0] <= RESIGNS_AT and len(sans) > 30 and rng.random() < 0.35:
                    winner, how = not board.turn, "won by resignation"
                    break
                move = self._weak_move(board, ranked, careless, mine)
            sans.append(board.san_and_push(move))
            stamps.append(clock.left)

        outcome: Outcome = "draw" if winner is None else "win" if winner == side else "loss"
        names = (DEMO_PLAYER, opponent) if side else (opponent, DEMO_PLAYER)
        result = "1/2-1/2" if winner is None else "1-0" if winner else "0-1"
        ending_text = how if winner is None else f"{names[0 if winner else 1]} {how}"
        return Game(
            uuid=str(
                uuid.uuid5(uuid.NAMESPACE_OID, f"chess-opening-lab demo {self.seed} {number}")
            ),
            url=f"demo-{number + 1}",  # not a link: there is no such game on chess.com
            end_time=0,
            time_class=time_class,
            time_control=time_control,
            rated=True,
            colour=colour,
            opponent=opponent,
            player_rating=0,
            opponent_rating=0,
            outcome=outcome,
            pgn=_pgn(names, result, ending_text, sans, stamps),
        )

    # -- the opening ------------------------------------------------------------------------

    def _theory_move(
        self, board: chess.Board, sans: Sequence[str], mine: bool, colour: Colour
    ) -> chess.Move | None:
        """A move inside Theory, or None when this side leaves it here."""
        known = self._known_moves(board)
        if not known:
            return None
        if mine:
            planned = _planned(sans, colour)
            if planned is not None and (move := board.parse_san(planned)) in known:
                return move
        # Whether someone knows a position is decided once for the player, and by chance for
        # the opponents, because they are different people every time.
        chance = self._always(board, "knows") if mine else self.rng.random()
        if len(sans) >= 5 and chance < min(0.1 + 0.035 * (len(sans) - 5), 0.6):
            return None
        moves = list(known)
        if mine:
            favourite = max(moves, key=lambda m: known[m] * self._always(board, m.uci()))
            if self.rng.random() < 0.85:
                return favourite
        # The first moves are played as often as the masters play them, and later ones more evenly.
        power = 1.2 if len(sans) < 2 else 0.8
        return self.rng.choices(moves, [known[m] ** power for m in moves])[0]

    def _known_moves(self, board: chess.Board) -> dict[chess.Move, int]:
        """The Theory moves here whose next position the masters database can answer for."""
        counts = self.theory.master_move_counts(board)
        total = sum(counts.values())
        known = {}
        for uci, games in counts.items():
            move = chess.Move.from_uci(uci)
            if games < max(MIN_MASTER_GAMES, 0.02 * total) or move not in board.legal_moves:
                continue
            board.push(move)
            try:
                self.theory.master_move_counts(board)
                known[move] = games
            except NotCached:
                pass
            finally:
                board.pop()
        return known

    def _outside(self, board: chess.Board) -> list[chess.Move] | None:
        """The moves that leave Theory, or None if every move is in it."""
        counts = self.theory.master_move_counts(board)
        return [m for m in board.legal_moves if counts.get(m.uci(), 0) < MIN_MASTER_GAMES] or None

    # -- after it ---------------------------------------------------------------------------

    def _weak_move(
        self,
        board: chess.Board,
        ranked: list[tuple[int, chess.Move]],
        careless: float,
        mine: bool,
    ) -> chess.Move:
        rng = self.rng
        if rng.random() < BLUNDER * careless / CARELESSNESS:
            return rng.choice(ranked)[1]
        best = ranked[0][0]
        weights = [math.exp((value - best) / careless) for value, _ in ranked]
        # A habit: in the same position, mostly the same move again.
        if rng.random() < (0.8 if mine else 0.5):
            point = self._always(board, "habit") * sum(weights)
            for weight, (_, move) in zip(weights, ranked, strict=True):
                point -= weight
                if point <= 0:
                    return move
        return rng.choices([move for _, move in ranked], weights)[0]

    def _always(self, board: chess.Board, what: str) -> float:
        """A number from 0 to 1 that is the same whenever this position comes up."""
        text = f"{self.seed} {what} {position_key(board)}"
        return int.from_bytes(hashlib.sha256(text.encode()).digest()[:6], "big") / 2**48


def _planned(sans: Sequence[str], colour: Colour) -> str | None:
    """The next move of the first line of the Repertoire that goes on from these moves."""
    for line in REPERTOIRE[colour]:
        moves = line.split()
        if len(moves) > len(sans) and moves[: len(sans)] == list(sans):
            return moves[len(sans)]
    return None


def _feeling(colour: Colour, sans: Sequence[str]) -> float:
    return FEELING.get((colour, " ".join(sans[:2])), 1.0)


_NO_DATE = "????.??.??"

# -- the PGN ----------------------------------------------------------------------------------


def _pgn(
    names: tuple[str, str],
    result: str,
    ending: str,
    sans: Sequence[str],
    stamps: Sequence[float],
) -> str:
    """The Game as chess.com would write it, with clock times and the opening's name."""
    headers = {
        "Event": "Made-up game",
        "Site": "Chess Opening Lab demo",
        "Date": _NO_DATE,
        "White": names[0],
        "Black": names[1],
        "Result": result,
        "Termination": ending,
    }
    name, _ = deepest_name(sans[:30])
    if name:
        slug = name.split(",")[0].replace(":", "").replace("'", "").replace(" ", "-")
        headers["ECOUrl"] = f"https://www.chess.com/openings/{slug}"
    moves = []
    for ply, (san, left) in enumerate(zip(sans, stamps, strict=True)):
        number = f"{ply // 2 + 1}{'.' if ply % 2 == 0 else '...'}"
        minutes, seconds = divmod(left, 60)
        moves.append(f"{number} {san} {{[%clk 0:{int(minutes):02}:{seconds:04.1f}]}}")
    top = "\n".join(f'[{key} "{value}"]' for key, value in headers.items())
    return f"{top}\n\n{' '.join(moves)} {result}\n"
