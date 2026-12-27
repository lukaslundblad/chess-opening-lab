# Third-party software and data

Chess Opening Lab is under the [GNU GPL, version 3 or later](LICENSE). It includes or uses the work below.

## Included in this repository

| What | Where | Licence |
|---|---|---|
| [Stockfish.js 19](https://github.com/nmrugg/stockfish.js), built from [Stockfish](https://github.com/official-stockfish/Stockfish), unchanged | `src/chess_opening_lab/web/stockfish/` | GPL-3.0, in `Copying.txt` next to it. The source is in the linked repositories. |
| [chess.js 1.4.0](https://github.com/jhlywa/chess.js), by Jeff Hlywa | `src/chess_opening_lab/web/chess.mjs` | BSD-2-Clause, at the top of the file |
| [Lichess's list of openings](https://github.com/lichess-org/chess-openings) | `src/chess_opening_lab/web/known-lines.tsv` | CC0 1.0 (public domain) |
| [Figtree](https://github.com/erikdkennedy/figtree), as split by Google Fonts | `src/chess_opening_lab/web/fonts/` | SIL Open Font License 1.1, in `OFL.txt` next to it |
| Tournament games from [Lichess's broadcasts](https://database.lichess.org/#broadcasts), shortened to the moves, clocks, names and ratings | `demo/top-games/` | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

## Installed or run beside it

| What | Used for | Licence |
|---|---|---|
| [python-chess](https://github.com/niklasf/python-chess) | The rules of chess, and the boards and pieces on the website | GPL-3.0-or-later |
| [Stockfish](https://stockfishchess.org/) | The nightly analysis | GPL-3.0 |
| [HTTPX](https://github.com/encode/httpx) | Downloads | BSD-3-Clause |
| [Python-Markdown](https://github.com/Python-Markdown/markdown) | The website's pages | BSD-3-Clause |

## Data

- Games come from chess.com's [public API](https://www.chess.com/news/view/published-data-api). They are not part of this licence, and [chess.com's User Agreement](https://www.chess.com/legal/user-agreement) says how they may be used.
- Theory comes from the [Lichess](https://lichess.org) masters database, under [Lichess's terms](https://lichess.org/terms-of-service).
- Model Games come from [Lichess's broadcasts](https://lichess.org/broadcast), under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each one links to its page there. The comments on them are this project's own.
- The Demo's Games in `demo/` are made up. The answers from the masters database that go with them, and moves from tournament games that Lichess broadcast, are in `demo/cache/`, without the players' names.

This is a personal project. It is not made, approved or supported by chess.com or Lichess, and their names are only used to say where the data comes from.
