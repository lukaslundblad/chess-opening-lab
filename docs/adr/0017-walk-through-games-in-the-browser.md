# Games are walked through in the browser, when they are opened

*[ADR 0023](0023-judge-the-newest-games-beforehand.md) changed this for the newest Games, which are judged beforehand, and lets the browser keep what it has done. The rest still holds.*

The Player wants to go through a whole Game, move by move, and see which of the moves were good, which were bad and why, above all for the Games they have just played. The nightly analysis only covers the 15 moves after the Book Exit and the Endgame, and stores the Slips but not what should have been played.

So the Walkthrough page asks Stockfish in the browser when a Game is opened. It gives every position 0.12 seconds first. Where a move may be more than fine, or may have been the only good one, it compares the positions again with 0.7 seconds each, and no move is called good or bad before that is done. That takes about half a minute for a Game of 30 moves, and the Game can be read from the start meanwhile. The Game itself comes from chess.com through the Worker, so one that the site hasn't fetched yet works too, and so does one from years ago.

[ADR 0005](0005-filter-games-in-the-browser.md) rejected Stockfish in the browser for the report, because its verdicts would be lost with the tab and differ from the nightly ones. That still holds: the Walkthrough stores nothing, and no list or ranking uses it. The price is that its numbers can differ a little from the report's and from one time to the next, and that a phone has to do the work.

The reasons in words come from fixed rules about Stockfish's lines, such as the material they win or the mate they end in. When no rule fits, only the better move is shown.

## Considered options

- Judging whole Games in the nightly job: rejected, because thousands of Games would need many more hours, and a new Game would have to wait for the fetch. Doing it for only the newest ones would leave out the rest.
- Lichess's or chess.com's own game review: rejected, because the Player would leave the site, and chess.com's costs money beyond one a day.
- Explaining the moves with an AI model: rejected, because it costs money and makes mistakes about positions.
