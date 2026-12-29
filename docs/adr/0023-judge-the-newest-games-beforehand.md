# Judge the newest Games before they are opened

[ADR 0017](0017-walk-through-games-in-the-browser.md) judges a Game in the browser when it is opened. The Player opens mostly the Game they have just played, right after fetching it, and expected Stockfish to be done by then. They also wanted the Evaluation and the best moves in every position, which needs a longer search of each one than the browser has time for.

So the nightly job and the Fetch button's run now judge every move of the 30 newest Games, as many as the Walkthrough page lists, and the website gets them as files. The rules stay in one place: `judge-games.mjs` runs the website's own `walkthrough.mjs` with Node, next to the ordinary Stockfish program. Each position gets 0.15 seconds, and 0.5 where it matters, which goes deeper than the browser's longer looks and takes about half a minute for a Game of 28 moves. A quick run stops starting new Games after 3 minutes and a nightly one after 20, so that the free Actions minutes last. The stored Games are dropped once 200 newer ones have been played.

Any other Game is still judged in the browser, so nothing depends on a fetch. The browser keeps the last 50 it has done. Positions outside the stored ones, such as after a move of the Player's own, are searched in the browser while they are on the board.

What is stored carries a version, and is judged again when the rules change. The report and the rankings still use none of it.

## Considered options

- Judging every Game in the nightly job: rejected, for the same reason as in ADR 0017. Thousands of Games would take days of Actions minutes.
- Writing the rules again in Python: rejected, because the same move could then get two verdicts.
- Judging the newest Game in the browser while the report is open: rejected, because it only helps when the page stays open, and a phone would do it again and again.
