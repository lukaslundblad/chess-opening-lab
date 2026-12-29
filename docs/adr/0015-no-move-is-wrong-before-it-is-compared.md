# No move is wrong before Stockfish has compared it

Many positions have several good moves. Practice asked for one of them, didn't say which, and called every other one wrong. Lessons already knew about other good moves, but Rules, Saved Lines, the lines from the Strengths and study pages and the Speed Round didn't, and the Player was told that a good developing move was a mistake.

So every exercise now asks the same judge in the browser. It compares the move that was played with the one the exercise asks for, with Stockfish and 0.6 seconds for each, or 1.5 seconds when it is a close call. A move that gives up less than 3 points of expected score, about 0.3 pawns in an even position, is never a mistake: Practice says that it is good too and names the move that the line goes on with. A worse move is told how much worse it is, and a second one is answered with the right move. When Stockfish can't answer, nothing counts as a mistake.

The page also says what it asks for before the Player moves, as far as that doesn't give the answer away: a Rule with its reason, the usual move that a line replaces, and the whole line before a Speed Round.

The price is a short wait after an unexpected move, and an answer that a deeper search could change when two moves are close. That is better than calling good moves wrong.

## Considered options

- Listing the good moves for every position in the nightly report: rejected, because a line saved or changed today would have none until tomorrow, and the list has to end somewhere. The ones that Lessons and Puzzles already have are still used, because they need no wait.
- Going on with the other good move instead of the line's: rejected, because the rest of the line, its Reasons and its Lesson belong to the line's own move.
