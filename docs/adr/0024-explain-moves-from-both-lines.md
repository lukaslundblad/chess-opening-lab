# A worse move is explained by comparing two lines

Practice said that a move was "0.9 pawns worse", and the Player asked why they couldn't play 4.Qb3, and what was good about their own position. A number teaches nothing.

So the page now explains it, from three things. The Reasons say what a move does. Stockfish's line after the worse move and its line after the right one are followed equally far, and what is worse at the end of the first is what went wrong: material, a king that can't castle, slower pieces, less of the centre, or an isolated pawn. And if the opponent's best answer can also be played after the right move, the page shows how that move meets it. For 4.Qb3 this says that 4...Qxd5 protects b7 and offers a queen trade, while after 4.Nf3 the same answer loses time to 5.Nc3.

All of this is fixed rules, as in [ADR 0001](0001-main-ideas-from-master-games.md), so it costs nothing and can't make anything up. The price is that some differences have no words. Then the page says that nothing is lost at once, and lets the Player go through the line, instead of naming a cause that it doesn't know.

The Player makes up the positions while they practise, so the browser needs the rules of `reasons.py` too. They exist twice, in Python and in `reasons.mjs`, and both are tested against the same list of moves.

## Considered options

- Texts from an AI model: rejected, because it costs money to run and can be wrong about a position while it sounds right.
- Explaining a fixed list of wrong moves in the nightly report: rejected, because the Player wants to try any move, and a line saved today would have none until tomorrow.
- Moving all Reasons to the browser: rejected for now, because the report and the study pages are written in Python.
