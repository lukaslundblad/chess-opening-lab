# The Demo is a static site with made-up Games, and keeps its data in the visitor's browser

The project is a portfolio piece, but the Player's own website holds their Games, their opponents' usernames and their Saved Openings, so it is locked. Visitors get a Demo instead: the same website for a player who doesn't exist. It must never show anything of the Player's, and visitors must not be able to change anything outside their own browser.

- **The Games are made up.** `demo_games.py` draws the opening moves from the masters database and lets a weakened Stockfish play the rest, with fixed habits, so that there are Problem Lines, Strengths and Puzzles to find. It never reads anyone's Games. All names contain a space, which a chess.com username can't.
- **There is no server.** The demo is a folder of files on GitHub Pages, on another address than the Player's website, without a Worker, storage or token. `demo.js` answers the page's requests to the Worker in the browser. It runs the Worker's own `OpeningsStore` on top of the browser's storage, so the pages and the rules for what can be saved are the same code as on the real site.
- **Building it needs nobody else.** The Games, their analysis and the answers from Stockfish and the masters database are stored in `demo/`, so the public repository builds the Demo on every push without secrets.
- **Its clock stands at the day of the newest Game.** `demo.js` sets the page's date. Otherwise "the last 7 days" would soon be empty.

The masters' answers in `demo/` are the ones the Player's nightly runs had already looked up, cut down to the positions the Demo uses. Where they had no Master Games to take Main Ideas from, there are games between players rated 2200 or more from Lichess's broadcasts of tournaments. Where an answer is missing, the Demo treats the position as not in Theory.

## Considered options

- The Player's own website, read only: rejected, because it shows thousands of real people's usernames, and hiding them everywhere is easy to get wrong.
- A second Cloudflare Worker: rejected, because all visitors would share one storage that anyone can write to.
- Moving all the dates forward on every build: rejected, because the Demo would go stale whenever nothing is pushed.
