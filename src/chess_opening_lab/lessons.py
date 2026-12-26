"""Lessons: what Practice asks for in a line, so that every practice teaches something.

A Frequent Opening ends where the Player's Games stop agreeing, so all of its moves are ones
they already play. A Lesson begins there: the opponents' usual replies, and a good answer to
each (see docs/adr/0011).
"""

from __future__ import annotations

import sys
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Any

import chess
import httpx

from chess_opening_lab.engine import Evaluator
from chess_opening_lab.exit_choice import SAME_CENTIPAWNS
from chess_opening_lab.frequent_openings import MIN_GAMES, RECENT
from chess_opening_lab.games import Colour, Game
from chess_opening_lab.positions import position_key
from chess_opening_lab.reasons import reasons_for
from chess_opening_lab.theory import MIN_MASTER_GAMES, TheorySource, game_moves

# A Lesson goes on past the line until it has this many moves that are not the Player's usual
# ones, or MAX_STEPS moves in all. A Saved Line that already has them stays as it was written.
NEW_STEPS = 3
MAX_STEPS = 6
# A move of a Saved Line is known when the Player nearly always plays it.
KNOWN_SHARE = 0.8
# A habit: the move the Player plays in at least this share of their Games with the position.
HABIT_SHARE = 0.5
# What the Player or their opponents did fewer times than this says nothing.
MIN_TIMES = 3
COMPARED_MOVES = 4
# The Player's usual move is fine when this share of the masters play it, whatever Stockfish
# says: 3...c5 4.Nf3 Nc6 in the French is no mistake to unlearn.
MASTER_SHARE = 0.1
SHOWN_REASONS = 2
# Reasons that would only repeat the move in other words.
EMPTY_REASONS = ("improves the ", "advances the pawn")
# How far into a Game its positions are counted, and how long a Lesson can get by itself.
MAX_PLIES = 40


@dataclass(frozen=True)
class Step:
    """One move the Lesson asks for, at `ply`. `source` says who chose it: "line" (a Saved
    Line), "you" (the Player's usual move, which holds up), "masters" or "stockfish"."""

    ply: int
    why: str
    source: str
    also: tuple[str, ...] = ()  # other moves that are about as good
    usual: str = ""  # what the Player mostly played instead, in `times` of `games` Games
    times: int = 0
    games: int = 0
    cost: int = 0  # how much worse that is, in centipawns


@dataclass(frozen=True)
class Reply:
    """An opponent's move at `ply`, played in `times` of the `games` Games that got there."""

    ply: int
    times: int
    games: int


@dataclass(frozen=True)
class Next:
    """A move of the Player's in Stockfish's Best Line after the Lesson."""

    san: str
    why: str


@dataclass(frozen=True)
class Lesson:
    colour: Colour
    line: str  # the moves of the Saved Line or frequent line it belongs to
    key: str  # its name in the Practice Log
    moves: tuple[str, ...]
    start: int  # the ply where Practice begins: every move of the Player's before it is known
    met: int  # how many Games of the last year got there
    steps: tuple[Step, ...]
    replies: tuple[Reply, ...]
    next: tuple[Next, ...]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def find_lessons(
    saved: Iterable[Mapping[str, Any]],
    frequent: Iterable[Mapping[str, Any]],
    games: Sequence[Game],
    evaluator: Evaluator,
    masters: TheorySource | None,
    now: datetime,
    *,
    mains: Mapping[str, str] | None = None,
) -> list[Lesson]:
    """A Lesson for every line in the Saved and the Frequent Openings that has one. `mains` are
    the Player's Main Moves by position, which come before any other answer."""
    mains = mains or {}
    saved = list(saved)
    since = (now - RECENT).timestamp()
    recent = [game for game in games if game.end_time >= since]
    colours: tuple[Colour, ...] = ("white", "black")
    teachers = {
        colour: _Teacher(colour, recent, _saved_moves(saved, colour), mains, evaluator, masters)
        for colour in colours
    }
    frequent = list(frequent)
    lessons: dict[tuple[str, str], Lesson] = {}
    own = with_own_moves([*saved, *frequent], mains)
    for openings, is_saved in ((saved, True), (own, True), (frequent, False)):
        for opening in openings:
            for line in opening["lines"]:
                moves = tuple(line["moves"])
                try:
                    lesson = teachers[opening["colour"]].lesson(moves, is_saved=is_saved)
                except ValueError:
                    continue  # the page checks saved moves, but the report must not stop on one
                if lesson:
                    lessons.setdefault((lesson.colour, lesson.line), lesson)
    return list(lessons.values())


def usual_moves(
    saved: Iterable[Mapping[str, Any]],
    frequent: Iterable[Mapping[str, Any]],
    games: Sequence[Game],
    evaluator: Evaluator,
    masters: TheorySource | None,
    now: datetime,
) -> dict[str, str]:
    """The Player's habits that a line contradicts, by position (see main-moves.mjs): the move
    they played in at least MIN_TIMES Games of the last year and half of the time, if it is a
    sound one. Practice takes them as Main Moves until the Player chooses. Saved Lines that all
    have the same answer are a choice already: the Player wrote them to learn that move."""
    saved = list(saved)
    answers: dict[tuple[str, str], set[str]] = defaultdict(set)
    for opening in saved:
        for line in opening["lines"]:
            for place, san in _steps_of(line["moves"]):
                answers[opening["colour"], place].add(san)
    since = (now - RECENT).timestamp()
    recent = [game for game in games if game.end_time >= since]
    colours: tuple[Colour, ...] = ("white", "black")
    teachers = {colour: _Teacher(colour, recent, {}, {}, evaluator, masters) for colour in colours}
    found: dict[str, str] = {}
    for opening in (*saved, *frequent):
        teacher = teachers[opening["colour"]]
        for line in opening["lines"]:
            board = chess.Board()
            for san in line["moves"]:
                place = _place(board)
                if board.turn == teacher.side and place not in found:
                    habit = teacher.habit(board)
                    written = answers.get((opening["colour"], place), set())
                    decided = written and (len(written) == 1 or habit not in written)
                    if habit and habit != san and not decided:
                        found[place] = habit
                try:
                    board.push_san(san)
                except ValueError:
                    break
    return found


def with_own_moves(
    openings: Iterable[Mapping[str, Any]], mains: Mapping[str, str]
) -> list[dict[str, Any]]:
    """The lines that the Main Moves ask for: where a line has another move and no line of that
    colour goes on with the Player's own, one that ends with it (see withOwnMoves in
    main-moves.mjs, which must find the same ones)."""
    openings = list(openings)
    answered: set[tuple[str, str, str]] = set()
    for opening in openings:
        for line in opening["lines"]:
            answered.update((opening["colour"], *step) for step in _steps_of(line["moves"]))
    found = []
    for opening in openings:
        added = []
        for line in opening["lines"]:
            for ply, (place, san) in enumerate(_steps_of(line["moves"])):
                main = mains.get(place)
                if ply % 2 != (opening["colour"] == "black") or not main or main == san:
                    continue
                if (answer := (opening["colour"], place, main)) not in answered:
                    answered.add(answer)
                    added.append({"moves": [*line["moves"][:ply], main]})
                break
        if added:
            found.append({"colour": opening["colour"], "lines": added})
    return found


def _steps_of(moves: Sequence[str]) -> list[tuple[str, str]]:
    """Each position of a line with the move played there, up to one that can't be."""
    board = chess.Board()
    steps = []
    for san in moves:
        place = _place(board)
        try:
            board.push_san(san)
        except ValueError:
            break
        steps.append((place, san))
    return steps


def _place(board: chess.Board) -> str:
    """A position as the website names it: the pieces, the side to move and castling."""
    return " ".join(board.fen().split(" ")[:3])


def _saved_moves(saved: Iterable[Mapping[str, Any]], colour: Colour) -> dict[str, str]:
    """The Player's move in every position of their Saved Lines, so that a Lesson never
    teaches another one."""
    found: dict[str, str] = {}
    for opening in saved:
        if opening["colour"] != colour:
            continue
        for line in opening["lines"]:
            board = chess.Board()
            for san in line["moves"]:
                key = position_key(board)
                try:
                    board.push_san(san)
                except ValueError:
                    break
                if board.turn != (colour == "white"):
                    found.setdefault(key, san)
    return found


class _Teacher:
    """Makes the Lessons of one colour."""

    def __init__(
        self,
        colour: Colour,
        games: Iterable[Game],
        saved: Mapping[str, str],
        mains: Mapping[str, str],
        evaluator: Evaluator,
        masters: TheorySource | None,
    ) -> None:
        self.colour = colour
        self.side = colour == "white"
        self.saved = saved
        self.mains = mains
        self.evaluator = evaluator
        self.masters = masters
        # What was played in each position, by whatever moves it was reached.
        self.played: dict[str, Counter[str]] = defaultdict(Counter)
        for game in games:
            if game.colour != colour:
                continue
            board = chess.Board()
            for move in game_moves(game)[:MAX_PLIES]:
                self.played[position_key(board)][board.san(move)] += 1
                board.push(move)

    def lesson(self, line: tuple[str, ...], *, is_saved: bool) -> Lesson | None:
        board = chess.Board()
        moves: list[str] = []
        steps: list[Step] = []
        replies: list[Reply] = []
        start = 0
        start_board = board.copy(stack=False)
        seen: set[str] = set()
        while not board.is_game_over():
            ply = len(moves)
            inside = ply < len(line)
            new = sum(step.source != "you" for step in steps)
            if not inside and (new >= NEW_STEPS or len(steps) >= MAX_STEPS or ply >= MAX_PLIES):
                break
            seen.add(position_key(board))
            if board.turn != self.side:
                san = line[ply] if inside else self._reply(board, seen, first=not steps)
                counts = self._counts(board)
                if counts[san] >= MIN_TIMES:
                    replies.append(Reply(ply, counts[san], counts.total()))
                board.push_san(san)
                moves.append(san)
                continue
            if inside:
                san, source = line[ply], "line"
                also: tuple[str, ...] = ()
                known = not is_saved or self._always_plays(board, san)
            else:
                san, source, also = self._answer(board, seen)
                known = self._is_known(board, san, source)
            before = board.copy(stack=1)
            move = board.push_san(san)
            moves.append(san)
            if known and not steps:
                start = len(moves)
                start_board = board.copy(stack=False)
            else:
                steps.append(self._step(before, move, san, ply, source, also))
        if not steps:
            return None
        first = chess.Board()
        for san in moves[: steps[0].ply]:
            first.push_san(san)
        # A line that ends with the opponent's move has nothing to ask for after it.
        moves = moves[: steps[-1].ply + 1]
        end = chess.Board()
        for san in moves:
            end.push_san(san)
        return Lesson(
            colour=self.colour,
            line=" ".join(line),
            key=self._key(line, first, is_saved),
            moves=tuple(moves),
            start=start,
            met=self._counts(start_board).total(),
            steps=tuple(steps),
            replies=tuple(r for r in replies if start <= r.ply < len(moves)),
            next=self._next(end),
        )

    def _key(self, line: tuple[str, ...], first: chess.Board, is_saved: bool) -> str:
        """A frequent line's Lesson is known by the first position it asks about: the same for
        every move order, and it stays when next month's Games change what comes later."""
        if is_saved:
            return f"line:{self.colour}:{' '.join(line)}"
        return f"lesson:{self.colour}:{' '.join(position_key(first).split(' ')[:3])}"

    def habit(self, board: chess.Board) -> str | None:
        """The move the Player usually plays here, if it is a sound one."""
        counts = self._counts(board)
        san, times = next(iter(counts.most_common(1)), ("", 0))
        if times < MIN_TIMES or times < HABIT_SHARE * counts.total():
            return None
        best = self._best(board, set())
        return san if self._holds_up(board, san, best[0][1]) else None

    def _counts(self, board: chess.Board) -> Counter[str]:
        return self.played.get(position_key(board), Counter())

    def _always_plays(self, board: chess.Board, san: str) -> bool:
        counts = self._counts(board)
        return counts[san] >= MIN_GAMES and counts[san] >= KNOWN_SHARE * counts.total()

    def _is_known(self, board: chess.Board, san: str, source: str) -> bool:
        return source == "you" and self._counts(board)[san] >= MIN_GAMES

    def _reply(self, board: chess.Board, seen: set[str], *, first: bool) -> str:
        """What the Player's opponents play most here, or else the masters, or Stockfish. The
        `first` reply of a Lesson is the most common one that the Player has no known answer to."""
        usual = [san for san, n in self._counts(board).most_common() if n >= MIN_TIMES]
        for san in usual if first else ():
            after = board.copy(stack=1)
            after.push_san(san)
            if after.is_game_over():
                continue
            answer, source, _ = self._answer(after, seen)
            if not self._is_known(after, answer, source):
                return san
        if usual:
            return usual[0]
        top = max(self._master_counts(board).items(), key=lambda kv: kv[1], default=None)
        if top and top[1] >= MIN_MASTER_GAMES:
            return board.san(chess.Move.from_uci(top[0]))
        return board.san(chess.Move.from_uci(self._best(board, seen)[0][1]))

    def _answer(self, board: chess.Board, seen: set[str]) -> tuple[str, str, tuple[str, ...]]:
        """The Player's best answer, who chose it, and the ones that are about as good. Among
        good moves the Player's own comes first, because then there is less to learn."""
        best = self._best(board, seen)
        good = [uci for value, uci in best if best[0][0] - value < SAME_CENTIPAWNS]
        also = [board.san(chess.Move.from_uci(uci)) for uci in good]

        def answer(san: str, source: str) -> tuple[str, str, tuple[str, ...]]:
            return san, source, tuple(other for other in also if other != san)

        if chosen := self.mains.get(_place(board)) or self.saved.get(position_key(board)):
            return answer(chosen, "line")
        for usual, times in self._counts(board).most_common(1):
            if times >= MIN_TIMES and self._holds_up(board, usual, good[0]):
                return answer(usual, "you")
        counts = self._master_counts(board)
        known = [uci for uci in good if counts.get(uci, 0) >= MIN_MASTER_GAMES]
        if known:
            top = max(known, key=lambda uci: counts[uci])
            return answer(board.san(chess.Move.from_uci(top)), "masters")
        return answer(also[0], "stockfish")

    def _holds_up(self, board: chess.Board, san: str, best: str) -> bool:
        counts = self._master_counts(board)
        games = counts.get(board.parse_san(san).uci(), 0)
        if games >= MIN_MASTER_GAMES and games >= MASTER_SHARE * sum(counts.values()):
            return True
        return self._cost(board, best, san) < SAME_CENTIPAWNS

    def _step(
        self,
        board: chess.Board,
        move: chess.Move,
        san: str,
        ply: int,
        source: str,
        also: tuple[str, ...],
    ) -> Step:
        why = _why(board, move)
        counts = self._counts(board)
        usual, times = next(iter(counts.most_common(1)), ("", 0))
        if usual == san or times < MIN_TIMES:
            return Step(ply, why, source, also)
        cost = max(0, self._cost(board, move.uci(), usual))
        return Step(ply, why, source, also, usual, times, counts.total(), cost)

    def _cost(self, board: chess.Board, better: str, san: str) -> int:
        """How much worse `san` is than the move `better` (UCI), in centipawns."""
        played = board.parse_san(san).uci()
        if played == better:
            return 0
        sign = 1 if board.turn == chess.WHITE else -1
        value = self.evaluator.move_value
        return sign * (value(board, better) - value(board, played))

    def _best(self, board: chess.Board, seen: set[str]) -> list[tuple[int, str]]:
        """Stockfish's best moves with their Evaluations from the mover's side. Moves that
        repeat a position of the Lesson are left out, unless there is nothing else."""
        sign = 1 if board.turn == chess.WHITE else -1
        lines = self.evaluator.best_lines(board, COMPARED_MOVES)
        moves = [(sign * value, line[0]) for value, line in lines]
        return [move for move in moves if _after(board, move[1]) not in seen] or moves

    def _master_counts(self, board: chess.Board) -> Mapping[str, int]:
        if self.masters is None:
            return {}
        try:
            return self.masters.master_move_counts(board)
        except httpx.HTTPError as error:
            print(f"Lessons go on without the masters: {error}", file=sys.stderr)
            self.masters = None
            return {}

    def _next(self, board: chess.Board) -> tuple[Next, ...]:
        """How Stockfish goes on: the Player's moves in its Best Line."""
        lines = self.evaluator.best_lines(board, 1)
        found = []
        for uci in lines[0][1] if lines else ():
            move = chess.Move.from_uci(uci)
            if board.turn == self.side:
                found.append(Next(board.san(move), _why(board, move)))
            board.push(move)
        return tuple(found)


def _after(board: chess.Board, uci: str) -> str:
    after = board.copy(stack=False)
    after.push_uci(uci)
    return position_key(after)


def _why(board: chess.Board, move: chess.Move) -> str:
    reasons = [r for r in reasons_for(board, move) if not r.startswith(EMPTY_REASONS)]
    return " and ".join(reasons[:SHOWN_REASONS])
