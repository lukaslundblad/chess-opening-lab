# Compare plans only with the same centre

[ADR 0004](0004-judge-moves-in-the-same-position.md) keeps the masters' Ideas and the Player's apart, because after an Own Exit they come from positions that never meet. The Watches changed that: the Player and top players meet in the same positions many times. The Player also asked how their play compares with that of top players in the same openings.

A comparison over the whole opening was still misleading. In a French, top players push ...c5 in about three of four games and the Player might in one of four, but only because their opponents take on d5 far more often. So a Plan Difference starts from a position both came to at least 15 times. The opponents' pawns on the d-file and e-file must also stand the same two moves later in at least 70% of the games. We tried to compare the opponents' next move instead. That didn't separate the cases: it depends on the Player's own move, and it was as different within the Exchange Variation as between the variations.

A Plan Difference never says that the Player is wrong. The page shows the score of both next to it, and Stockfish isn't asked. Openings that the Player has few Games in only show what top players usually do.
