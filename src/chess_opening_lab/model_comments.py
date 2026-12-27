"""The comments on a Model Game: what each move is for, where the game turned, and how it
compares with the Player's own Games.

The words come from fixed rules about the board and Stockfish's lines, not from an AI model (see
docs/adr/0001). For some games someone has also written comments by hand, in `model-notes/`.
They take the place of the rules' words where there are any, and are marked as written.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from typing import Any

import chess

from chess_opening_lab.endgames import endgame_type, is_endgame
from chess_opening_lab.games import Colour
from chess_opening_lab.ideas import move_ideas
from chess_opening_lab.model_compare import Family, OwnGames
from chess_opening_lab.model_games import Found, note_of
from chess_opening_lab.model_look import Look
from chess_opening_lab.positions import SLIP_DROP
from chess_opening_lab.reasons import PIECE_NAMES, VALUES, reasons_for
from chess_opening_lab.watches import Watch, keys_of

INACCURATE = 0.05
# With fewer moves to choose from than this, finding the only good one says little.
LEAST_CHOICE = 4
# A game stops at this many key moments at most.
MAX_KEYS = 12
# A quiet game is filled up to this many, with its breaks and smaller slips.
MIN_KEYS = 7
# How many moves the Player is asked to find, and how far apart they are (in plies).
MAX_GUESSES = 3
GUESS_APART = 6
# An answer that gives away less than this is right too.
AS_GOOD = 0.02
# A think is long when it takes this share of the time a player started with.
LONG_THINK = 0.1
SHOWN_LINE = 7
# An Idea is new to the Player when they had it in less than this share of their Games.
SELDOM = 0.25
MIN_FAMILY = 5
# A move is only stopped when it isn't played within this many plies.
STOPPED_PLIES = 8
_SQUARE = re.compile(r"[a-h][1-8]")
NUMBERS = ("no", "a", "two", "three", "four", "five", "six", "seven", "eight")


def short_name(name: str) -> str:
    """The last name, or the given name of players who are listed with an initial."""
    words = name.split()
    return next((w for w in reversed(words) if len(w.rstrip(".")) > 2), name)


def percent(share: float) -> str:
    return f"{round(100 * share)}%"


def label(ply: int, san: str) -> str:
    return f"{ply // 2 + 1}{'...' if ply % 2 else '.'}{san}"


def standing(score: float, name: str, other: str) -> str:
    """An expected score in words, from the side of `name`."""
    if score < 0.5:
        return standing(1 - score, other, name)
    if score < 0.55:
        return "the position is about equal"
    if score < 0.65:
        return f"{name} is a little better"
    if score < 0.82:
        return f"{name} is clearly better"
    return f"{name} is winning"


def material(board: chess.Board, line: Sequence[str]) -> tuple[int, str]:
    """What a line (UCI) wins for the side to move, in pawns and in words, up to its last quiet
    move, because the one after a capture may take back (like winnings in walkthrough.mjs)."""
    side = board.turn
    board = board.copy(stack=False)

    def count() -> dict[tuple[chess.Color, int], int]:
        return {
            (colour, piece): len(board.pieces(piece, colour))
            for colour in chess.COLORS
            for piece in VALUES
            if piece != chess.KING
        }

    start = end = count()
    for uci in line:
        move = chess.Move.from_uci(uci)
        if move not in board.legal_moves:
            break
        quiet = not board.is_capture(move)
        board.push(move)
        if quiet or board.is_checkmate():
            end = count()
    lost = {key: start[key] - end[key] for key in start}
    net = 0
    won: dict[int, int] = {}
    paid: dict[int, int] = {}
    for piece in sorted((p for p in VALUES if p != chess.KING), key=lambda p: -VALUES[p]):
        difference = lost[not side, piece] - lost[side, piece]
        net += difference * VALUES[piece]
        if difference:
            (won if difference > 0 else paid)[piece] = abs(difference)
    if net < 0:
        won, paid = paid, won
    if not net or any(n < 0 for n in lost.values()):
        return net, "material" if net else ""
    return net, _pieces(won) + (f" for {_pieces(paid)}" if paid else "")


def _pieces(counts: Mapping[int, int]) -> str:
    parts = [f"{NUMBERS[n]} {PIECE_NAMES[p]}{'s' if n > 1 else ''}" for p, n in counts.items()]
    return " and ".join(filter(None, [", ".join(parts[:-1]), parts[-1]])) if parts else ""


def _hangs(board: chess.Board, square: chess.Square, side: chess.Color) -> bool:
    """Whether a piece can be taken by something smaller, or without anything taking back."""
    piece = board.piece_type_at(square)
    attackers = board.attackers(not side, square)
    if piece is None or not attackers:
        return False
    smallest = min(VALUES.get(board.piece_type_at(s) or 0, 100) for s in attackers)
    return smallest < VALUES[piece] or not board.attackers(side, square)


def joined(parts: Sequence[str]) -> str:
    return " and ".join(filter(None, [", ".join(parts[:-1]), parts[-1]])) if parts else ""


class Commentator:
    """Writes the comments on one game."""

    def __init__(self, found: Found, look: Look, watch: Watch, own: OwnGames) -> None:
        self.found = found
        self.look = look
        self.watch = watch
        self.own = own
        self.colour: Colour = found.colour
        self.moves = found.game.moves
        self.names = {
            "white": short_name(found.game.white),
            "black": short_name(found.game.black),
        }
        self.keys = keys_of(self.moves)
        self.been, self.times = own.been(self.keys, self.colour)
        self.family: Family = own.family(watch)
        self.boards = [chess.Board()]
        for san in self.moves:
            board = self.boards[-1].copy()
            board.push_san(san)
            self.boards.append(board)
        self.played = [self.boards[i + 1].peek() for i in range(len(self.moves))]
        self.note = note_of(found.game.id) or {}

    def mover(self, ply: int) -> Colour:
        return "black" if ply % 2 else "white"

    def is_own(self, ply: int) -> bool:
        return self.mover(ply) == self.colour

    # -----------------------------------------------------------------------------------
    # One move

    def kind(self, ply: int) -> str:
        """ "strong", "best", "good", "inaccuracy" or "mistake", as in the Walkthrough."""
        cost = self.look.cost(ply)
        if cost >= SLIP_DROP:
            return "mistake"
        if cost >= INACCURATE:
            return "inaccuracy"
        if self.look.is_best(ply):
            board = self.boards[ply]
            free = board.legal_moves.count() >= LEAST_CHOICE and not self._is_obvious(ply)
            return "strong" if free and self.look.lead(ply) >= SLIP_DROP else "best"
        return "good"

    def _takes_back(self, ply: int) -> bool:
        if not ply:
            return False
        before, move = self.boards[ply - 1], self.played[ply]
        return (
            before.is_capture(self.played[ply - 1])
            and self.boards[ply].is_capture(move)
            and move.to_square == self.played[ply - 1].to_square
        )

    def _is_obvious(self, ply: int) -> bool:
        """Taking back, or taking something worth more than the piece that takes it."""
        board, move = self.boards[ply], self.played[ply]
        taken = board.piece_type_at(move.to_square)
        mover = board.piece_type_at(move.from_square)
        if self._takes_back(ply):
            return True
        if not taken or not mover:
            return False
        answers = ply > 0 and self.boards[ply - 1].is_capture(self.played[ply - 1])
        return VALUES[taken] > VALUES[mover] or (answers and VALUES[taken] >= VALUES[mover])

    def _is_first(self, ply: int) -> bool:
        """Whether the piece hasn't moved before, so that the move can develop it."""
        square = self.played[ply].from_square
        return all(move.to_square != square for move in self.played[:ply])

    def why(self, ply: int) -> str:
        """What the move does, by the rules of reasons.py."""
        reasons = [
            reason
            for reason in reasons_for(self.boards[ply], self.played[ply], self.played[ply + 1 :])
            if not reason.startswith(("improves the ", "advances the pawn", "moves the king"))
            and (self._is_first(ply) or not reason.startswith("develops the "))
            and not self._happens_anyway(ply, reason)
        ]
        safety = self._safety(ply)
        if safety:
            supports = safety.replace("guards ", "supports ")
            reasons = [safety, *(reason for reason in reasons if reason != supports)]
        # Every move controls something, so that is only said when there is little else, and not
        # about a square that is named already.
        reasons.sort(key=lambda reason: reason.startswith("controls "))
        if len(reasons) > 1 and reasons[-1].startswith("controls "):
            others = " ".join(reasons[:-1])
            if all(square in others for square in _SQUARE.findall(reasons[-1])):
                reasons.pop()
        return f"It {joined(reasons[:3])}." if reasons else ""

    def _safety(self, ply: int) -> str:
        """That the move saves its piece from being taken, or guards another one."""
        before, after, move = self.boards[ply], self.boards[ply + 1], self.played[ply]
        side = before.turn
        piece = before.piece_type_at(move.from_square)
        if before.is_capture(move) or before.is_castling(move) or piece in (None, chess.KING):
            return ""
        if piece != chess.PAWN and _hangs(before, move.from_square, side):
            return (
                ""
                if _hangs(after, move.to_square, side)
                else f"takes the {PIECE_NAMES[piece]} out of danger"
            )
        for square in after.attacks(move.to_square):
            other = after.piece_at(square)
            if (
                other is not None
                and other.color == side
                and other.piece_type != chess.KING
                and _hangs(before, square, side)
                and not _hangs(after, square, side)
            ):
                name = PIECE_NAMES[other.piece_type]
                return f"guards the {name} on {chess.square_name(square)}"
        return ""

    def _happens_anyway(self, ply: int, reason: str) -> bool:
        """Whether a move that this one "stops" is played soon after it."""
        if not reason.startswith("stops "):
            return False
        soon = {san.rstrip("+#") for san in self.moves[ply + 1 : ply + 1 + STOPPED_PLIES : 2]}
        return not soon.isdisjoint(re.findall(r"[\w=-]+", reason))

    def _line(self, ply: int, uci: Sequence[str]) -> list[str]:
        board = self.boards[ply].copy(stack=False)
        return [board.san_and_push(chess.Move.from_uci(move)) for move in uci[:SHOWN_LINE]]

    def bad(self, ply: int) -> tuple[list[str], dict[str, Any] | None]:
        """What is wrong with a move, and the line that was better."""
        name = self.names[self.mover(ply)]
        board = self.boards[ply]
        best = self.look.lines[ply][0][1]
        answer = self.look.lines[ply + 1][0][1] if self.look.lines[ply + 1] else ()
        better = self._line(ply, best)
        reply = self._line(ply + 1, answer)
        before, after = (self.look.score(ply + i, self.mover(ply)) for i in (0, 1))
        texts = [f"{name}'s expected score falls from {percent(before)} to {percent(after)}."]
        now, now_words = material(board, [self.played[ply].uci(), *answer])
        then, then_words = material(board, best)
        if now < then and now < 0 and reply:
            texts.append(f"After {label(ply + 1, reply[0])} it loses {now_words}.")
        elif now < then and then > 0:
            texts.append(f"{label(ply, better[0])} would have won {then_words}.")
        elif reply:
            texts.append(f"The strongest answer is {label(ply + 1, reply[0])}.")
        reasons = reasons_for(board, chess.Move.from_uci(best[0]))
        said = joined(
            [r for r in reasons if not r.startswith(("improves the ", "advances the "))][:2]
        )
        texts.append(f"Better was {label(ply, better[0])}{f', which {said}' if said else ''}.")
        if ply + 1 < len(self.moves):
            other = self.names[self.mover(ply + 1)]
            if self.look.cost(ply + 1) >= INACCURATE:
                texts.append(f"{other} doesn't take the chance.")
            elif reply and self.moves[ply + 1] == reply[0]:
                texts.append(f"{other} finds it.")
        return texts, {"title": "What was better", "from": ply, "moves": better}

    def think(self, ply: int) -> str:
        """That a player used a lot of time on the move, which says that it was hard."""
        clocks = self.found.game.clocks
        if ply < 2 or not clocks or clocks[0] < 600:
            return ""
        used = clocks[ply - 2] - clocks[ply]
        if used < LONG_THINK * clocks[0]:
            return ""
        return f"{self.names[self.mover(ply)]} thought for {round(used / 60)} minutes here."

    def offer(self, ply: int) -> str:
        """The material that a good move gives up on purpose."""
        if self.look.cost(ply) >= INACCURATE or not self.look.lines[ply + 1]:
            return ""
        line = [self.played[ply].uci(), *self.look.lines[ply + 1][0][1]]
        net, words = material(self.boards[ply], line)
        now = self._balance(ply)
        if net > -2 or now + net >= 0 or self.look.score(ply + 1, self.mover(ply)) < 0.4:
            return ""
        return (
            f"It gives up {words} on purpose. Stockfish agrees: {self._standing(ply + 1)} anyway."
        )

    def _balance(self, position: int) -> int:
        """The material in a position, in pawns, for the side to move."""
        board = self.boards[position]
        return sum(
            VALUES[piece.piece_type] * (1 if piece.color == board.turn else -1)
            for piece in board.piece_map().values()
            if piece.piece_type != chess.KING
        )

    def _standing(self, position: int) -> str:
        names = self.names[self.colour], self.names["black" if self.colour == "white" else "white"]
        return standing(self.look.score(position, self.colour), *names)

    # -----------------------------------------------------------------------------------
    # The Player's own Games

    def compared(self, ply: int) -> str:
        """What the Player does in the same position."""
        habit = self.own.habit(self.boards[ply], self.colour)
        san = self.moves[ply]
        name = self.names[self.mover(ply)]
        if habit is None:
            return ""
        times = habit.played.get(san, 0)
        if not self.is_own(ply):
            if times < 1:
                return f"You had this position {habit.games} times last year, and never met this."
            return f"You met this in {times} of your {habit.games} Games with this position."
        if habit.usual == san:
            return f"You play this too, in {times} of your {habit.games} Games with this position."
        out = (
            f"You usually play {label(ply, habit.usual)} here ({habit.times} of {habit.games} "
            f"Games, score {percent(habit.score)}). {name} chooses {san}"
        )
        out += f", which you have tried {times} times." if times else ", which you haven't tried."
        return out + self._versus(ply, habit.usual)

    def _versus(self, ply: int, usual: str) -> str:
        """How Stockfish compares the two moves, when it looked at both."""
        board = self.boards[ply]
        sign = 1 if board.turn == chess.WHITE else -1
        values = {line[0]: sign * value for value, line in self.look.lines[ply]}
        mine, theirs = (values.get(board.parse_san(s).uci()) for s in (usual, self.moves[ply]))
        if theirs is None or abs(theirs) > 1000:
            return ""
        if mine is None:
            worst = min(values.values())
            if theirs - worst < 30:
                return ""
            return f" Stockfish thinks yours is at least {(theirs - worst) / 100:.1f} pawns worse."
        if abs(theirs - mine) < 30:
            return " Stockfish thinks they are about as good."
        better = "yours is" if mine > theirs else f"{self.moves[ply]} is"
        return f" Stockfish thinks {better} {abs(theirs - mine) / 100:.1f} pawns better."

    def ideas(self) -> list[dict[str, Any]]:
        """The Ideas of the player with the Player's colour in the 12 moves after the Player's
        own Games leave the game: the pawn moves, captures and far pieces that make a plan, each
        with the share of the Player's Games in the opening that had it."""
        found: list[dict[str, Any]] = []
        start = max(self.been, 8)
        for ply in range(start, min(start + 24, len(self.moves))):
            if not self.is_own(ply) or self._takes_back(ply) or self.look.cost(ply) >= INACCURATE:
                continue
            board, move = self.boards[ply], self.played[ply]
            piece = board.piece_type_at(move.from_square)
            rank = chess.square_rank(move.to_square)
            far = rank >= 4 if self.colour == "white" else rank <= 3
            if piece != chess.PAWN and not (far and piece in (chess.KNIGHT, chess.BISHOP)):
                continue
            for idea in move_ideas(board, move):
                if all(entry["idea"] != idea for entry in found):
                    times = self.family.ideas[idea]
                    found.append({"ply": ply, "san": self.moves[ply], "idea": idea, "times": times})
        return found

    def leaving(self) -> list[str]:
        """What is said where the Player's own Games leave the game."""
        name = self.names[self.colour]
        out = [f"{self._capital(self._standing(self.been))}."]
        # A move to guess isn't given away.
        asked = {guess["ply"] for guess in self.guesses()}
        plan = [entry for entry in self.ideas() if entry["ply"] not in asked][:4]
        if plan:
            moves = joined([label(entry["ply"], entry["san"]) for entry in plan])
            out.append(f"Watch what {name} does next: {moves}.")
        return out

    @staticmethod
    def _capital(text: str) -> str:
        return text[:1].upper() + text[1:]

    def habits(self) -> list[str]:
        """What the player with the Player's colour does that the Player seldom does."""
        games = self.family.games
        name = self.names[self.colour]
        out = []
        if games >= MIN_FAMILY:
            ideas = self.ideas()
            seldom = [entry for entry in ideas if entry["times"] < SELDOM * games]
            for entry in seldom[:2]:
                had = f"{entry['times']} of" if entry["times"] else "none of"
                out.append(
                    f"{name} played {label(entry['ply'], entry['san'])}. You"
                    f" {_idea_words(entry['idea'])} in {had} your {games} Games with this opening."
                )
        castled = next(
            (
                ply // 2 + 1
                for ply, move in enumerate(self.played)
                if self.is_own(ply) and self.boards[ply].is_castling(move)
            ),
            None,
        )
        usual = self.family.castled
        if games >= MIN_FAMILY and castled and usual and abs(castled - usual) >= 3:
            when = "earlier" if castled < usual else "later"
            out.append(
                f"{name} castled on move {castled}, {when} than you usually do (move {usual:.0f})."
            )
        return out

    # -----------------------------------------------------------------------------------
    # The whole game

    def intro(self) -> list[str]:
        found, game = self.found, self.found.game
        name, side = self.names[self.colour], self.colour.capitalize()
        ends = {1.0: "wins", 0.5: "draws", 0.0: "loses"}[found.score]
        count = (len(self.moves) + 1) // 2
        other = self.names["black" if self.colour == "white" else "white"]
        out = [
            f"{name} ({found.rating}) has {side}, like you in this opening, and {ends} against"
            f" {other} ({found.opponent_rating}) in {count} moves."
        ]
        if game.clocks and game.clocks[0] < 600:
            out.append("It is a blitz game, so not every move is the best one.")
        return out

    def turning(self) -> int | None:
        """The move that cost its side the most."""
        costs = [(self.look.cost(ply), -ply) for ply in range(len(self.moves))]
        cost, ply = max(costs, default=(0.0, 0))
        return -ply if cost >= SLIP_DROP else None

    def lessons(self) -> list[str]:
        out = []
        ply = self.turning()
        if ply is not None:
            who = self.names[self.mover(ply)]
            better = self._line(ply, self.look.lines[ply][0][1])[0]
            out.append(
                f"The game turned on {label(ply, self.moves[ply])}. {who} should have played"
                f" {label(ply, better)}."
            )
        return out

    def guesses(self) -> list[dict[str, Any]]:
        """The moves the Player is asked to find: good ones that matter, after what they know."""
        chosen: list[int] = [
            ply for ply in self.note.get("guess", []) if ply < len(self.moves) and self.is_own(ply)
        ]
        if not chosen:
            candidates = [
                ply
                for ply in range(max(self.been, 8), len(self.moves))
                if self.is_own(ply)
                and self.look.is_best(ply)
                and self.look.lead(ply) >= AS_GOOD
                and not self._is_obvious(ply)
                and self.boards[ply].legal_moves.count() >= LEAST_CHOICE
                and self.look.score(ply, self.colour) < 0.97
            ]
            for ply in sorted(candidates, key=lambda p: (-min(self.look.lead(p), 0.25), p)):
                if len(chosen) < MAX_GUESSES and all(abs(ply - c) >= GUESS_APART for c in chosen):
                    chosen.append(ply)
        return [
            {"ply": ply, "answer": self.moves[ply], "also": self._also(ply)}
            for ply in sorted(chosen)
        ]

    def _also(self, ply: int) -> list[str]:
        """The other moves that are as good as the one that was played."""
        board, colour = self.boards[ply], self.mover(ply)
        played = self.look.score(ply + 1, colour)
        out = []
        for value, line in self.look.lines[ply]:
            share = Look.expected(value, colour)
            san = board.san(chess.Move.from_uci(line[0]))
            if san != self.moves[ply] and share >= played - AS_GOOD:
                out.append(san)
        return out

    def ending(self) -> str:
        game = self.found.game
        last = self.boards[-1]
        if last.is_checkmate():
            return "Checkmate."
        if game.result == "1/2-1/2":
            return "The players agreed to a draw."
        loser: Colour = "black" if game.result == "1-0" else "white"
        score = self.look.score(len(self.moves), loser)
        name = self.names[loser]
        if score < 0.25:
            return f"{name} gave up here, because there is nothing left to hope for."
        return f"{name} lost here, probably on time, because the position wasn't lost yet."

    def comments(self) -> dict[str, Any]:
        """Everything the page needs about the game (see model-game.mjs)."""
        written: Mapping[str, Any] = self.note.get("moves", {})
        kinds = [self.kind(ply) for ply in range(len(self.moves))]
        notes: dict[str, dict[str, Any]] = {}
        weight: dict[int, float] = {}
        guesses = self.guesses()
        asked = {guess["ply"] for guess in guesses}
        ended = False
        for ply, kind in enumerate(kinds):
            texts: list[str] = []
            line = None
            hand = written.get(str(ply))
            importance = 0.0
            if hand:
                texts = [hand] if isinstance(hand, str) else list(hand)
                importance = 3.0
            if kind in ("mistake", "inaccuracy"):
                said, line = self.bad(ply)
                if not hand:
                    texts += said
                if kind == "mistake":
                    importance += 1 + self.look.cost(ply)
            elif not hand:
                texts.append(self.why(ply))
                if kind == "strong":
                    points = round(100 * self.look.lead(ply))
                    texts.append(
                        f"It is the only good move: any other gives away {points} points or more"
                        " of expected score."
                    )
                    importance += 0.5 + self.look.lead(ply)
                given = self.offer(ply)
                if given:
                    texts.append(given)
                    importance += 1.5
            texts.append(self.think(ply))
            if not ended and is_endgame(self.boards[ply + 1]):
                ended = True
                kind_of = endgame_type(self.boards[ply + 1]).lower()
                texts.append(f"This is a {kind_of} now, and {self._standing(ply + 1)}.")
                importance += 0.5
            you = self.compared(ply) if ply <= self.been else ""
            if ply + 1 == self.been:
                texts += self.leaving()
                importance += 2
            if ply + 1 == len(self.moves):
                if not hand:
                    texts.append(self.ending())
                importance += 2
            note: dict[str, Any] = {"text": " ".join(filter(None, texts))}
            if ply + 1 == self.been:
                note["way"] = (
                    f"Up to here you know the way: you had this position {self.times} times last"
                    " year. From now on the game is new to you."
                )
            if you:
                note["you"] = you
                if "You usually play" in you:
                    importance += 1
            if line:
                note["line"] = line
            if hand:
                note["written"] = True
            notes[str(ply)] = note
            if ply in asked:
                importance += 1
            if kind == "inaccuracy" or "challenges the pawn" in note["text"]:
                importance += 0.6
            if importance:
                weight[ply] = importance
        order = sorted(weight, key=lambda p: (-weight[p], p))
        clear = sum(1 for value in weight.values() if value >= 1)
        keys = sorted(order[: min(MAX_KEYS, max(MIN_KEYS, clear))])
        return {
            "moves": list(self.moves),
            "clocks": list(self.found.game.clocks),
            "scores": [
                round(self.look.score(i, self.colour), 3) for i in range(len(self.moves) + 1)
            ],
            "kinds": kinds,
            "notes": notes,
            "keys": keys,
            "guesses": guesses,
            "intro": [*self.note.get("intro", []), *self.intro()],
            "lessons": self.note.get("lessons") or self.lessons(),
            "habits": self.habits(),
            "written": bool(self.note),
            "known": self.been,
        }


def _idea_words(idea: str) -> str:
    """ "Pawn to f5" as "pushed a pawn to f5"."""
    name, _, rest = idea.partition(" ")
    if name == "Castle":
        return f"castled {rest}"
    if rest.startswith("takes on "):
        return f"took on {rest.removeprefix('takes on ')} with a {name.lower()}"
    square = rest.removeprefix("to ")
    if name == "Pawn":
        return f"pushed a pawn to {square}"
    return f"put a {name.lower()} on {square}"
