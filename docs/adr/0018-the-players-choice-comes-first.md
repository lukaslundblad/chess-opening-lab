# The Player's own choice comes before the best move

A Lesson taught 4...Nfd7 in the French, and the Player prefers 4...Ng8. Stockfish calls it about half a pawn worse, but it is a sound move that they know and like. Accepting it as another good move ([ADR 0015](0015-no-move-is-wrong-before-it-is-compared.md)) isn't enough, because Practice would still ask for the other one every time.

So the Player can keep the move they tried. It becomes the Main Move of that position, the choice that already existed for lines with two answers. The page says how much worse the move is, and then the choice is the Player's. Lessons follow Main Moves before Saved Lines, the usual move, the masters and Stockfish. Moves that lose more than 1.5 pawns can't be kept, because that is a slip more often than a preference.

A Main Move can now be one that no line has. The Saved Lines stay as they were written: a line that ends with the chosen move is worked out beside them, by the page and by the nightly report with the same rule, and the report's Lesson goes on after it. Until the next report nothing comes after such a move.

The Player then asked for a general rule, so that they don't have to choose every time. A Habit is a sound move that they play in at least 3 Games and half of the time. It is the Main Move where their lines have more than one answer, until they choose another. A bad habit is still what Lessons and Rules are for, so soundness is required. Saved Lines that all have the same other move come before a Habit: the Player's Dutch lines answer 1.d4 e6 2.c4 with 2...f5, although they have always played 2...d5, and a habit would have taken the whole opening out of Today.

## Considered options

- Taking the most played move whatever it is worth: rejected, because a bad habit is exactly what a Lesson should change.
- Adding a Saved Line for the choice: rejected, because it would turn Frequent Openings into Saved Openings, and undoing the choice would leave the line behind.
- Working out the moves after it in the browser: rejected for the same reasons as in [ADR 0011](0011-practice-starts-where-the-players-moves-end.md).
