# Judge openings by results, against what the ratings promise

The Player wants to know which openings suit them and which to work on. Everything else in the report is judged by Stockfish's Evaluations, and the Game result never decides a rank, because one Game is won or lost for many reasons after the opening (see Problem Line and Strong Line in [CONTEXT.md](../../CONTEXT.md)).

Strengths and Weaknesses among the openings are the exception: an Opening Choice is ranked by its results. A sound move can still lead to positions the Player handles badly, and a slightly worse one to positions they win. Only results over many Games show that. To keep them honest:

- The score is compared with Par, the score the two ratings promise in the same Games, and not with 50%. Otherwise an opening met mostly against stronger opponents looks bad.
- Choices are ranked by how many standard deviations they are from Par, so a few lucky Games don't beat a small lead over many.
- All Games count, because one year has too few of most openings, but a choice is hidden when the last year says the opposite.
- With 50 to 150 Games, most results could still be luck. They are shown from 1.2 standard deviations, marked as an early sign, and called a clear pattern only from 1.96.

What to play instead is still decided by Stockfish in the same position ([ADR 0004](0004-judge-moves-in-the-same-position.md)). When the usual move is sound, the card says so and practises what comes after it.

The price is that many choices are compared, so now and then luck will still produce a "clear" one, and the lists can change as Games are added.

## Considered options

- Ranking by the change in Evaluation, as for Problem Lines: rejected here, because the report already has that list, and it can't see an opening that is sound but doesn't suit the Player.
- Showing only clear patterns: rejected, because it would leave the Player with one Weakness to practise. The label tells the two apart.
