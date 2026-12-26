# The Evaluation bar runs Stockfish in the browser

The Player wants an Evaluation next to the board on the My openings page. The positions there are made up while the page is open, by playing or picking lines, so the nightly job can't work them out beforehand like everything else on the site.

The page therefore runs Stockfish itself, in a Web Worker, with the small single-threaded build of [stockfish.js](https://github.com/nmrugg/stockfish.js) 19 (under 2 MB). It needs no special headers and works on phones. A search stops after 8 seconds or at depth 20, to spare the battery, and only the newest position is searched. Its results are never stored, so the nightly analysis stays the only source of Slips, Problem Lines and everything else in the report. [ADR 0005](0005-filter-games-in-the-browser.md) rejected Stockfish in the browser for that analysis, and that still holds.

The engine's files are kept unchanged in `web/stockfish/` and copied to the site. They are under GPLv3, with the licence next to them. The page only talks to the engine by messages, as a separate program.

## Considered options

- Lichess's cloud evaluations: rejected, because they only cover positions someone has analysed there, so the bar would often be empty off the main lines.
- Evaluating Saved Lines in the nightly job: rejected, because a new line would have no Evaluation until the next night.
- The full Stockfish build: rejected, because it is close to 100 MB to download, and Cloudflare's limit is 25 MB per file.
- The multi-threaded build: rejected, because it needs cross-origin isolation headers on the whole site, for speed the bar doesn't need.
