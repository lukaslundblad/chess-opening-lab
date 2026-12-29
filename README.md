# Chess Opening Lab

Chess Opening Lab turns a chess.com player's games into a personal opening coach. It shows which openings cost points, lets the player drill their own lines, and walks through any game move by move.

**[Try the demo](https://lukaslundblad.github.io/chess-opening-lab/)**, with made-up games. What you save in it stays in your browser.

- **Report**: the opening lines that cost the most, the ones that go well, and results by opening and time period.
- **Study pages**: for each problem line, what to play instead and why, with boards and the masters' usual plans.
- **Walkthrough**: any game, move by move, with the good and bad moves explained.
- **Favourites**: the games the player liked best, saved with a star.
- **Practice**: opening lines to play from memory, and puzzles and endings from the player's own games.
- **Top players' games**: tournament games in the player's own openings, found every night, with comments and moves to guess, and their moves next to the player's own.
- **My openings**: a place to save lines, look through them with Stockfish, find one by playing its moves and practise them, with the favourites at the top.

## How it works

1. Python downloads the games from chess.com's public API.
2. It finds the move where each game leaves known theory, using the Lichess masters database, and Stockfish judges the moves after it.
3. It writes a static website in plain JavaScript, which a Cloudflare Worker serves.

For the player it was made for, a GitHub Actions job repeats this every night and publishes the result on a private website. The demo is the same website on GitHub Pages, built from the made-up games in `demo/`. Everything runs on free plans.

## Quick start

You need [uv](https://docs.astral.sh/uv/getting-started/installation/), [Stockfish](https://stockfishchess.org/download/) (found automatically) and a free [Lichess API token](https://lichess.org/account/oauth/token/create) in `LICHESS_TOKEN`. Use your own chess.com username instead of `yourname`:

```sh
git clone https://github.com/lukaslundblad/chess-opening-lab
cd chess-opening-lab
uv sync
uv run chess-opening-lab --player yourname sync                   # download the games
uv run chess-opening-lab --player yourname analyse --limit 100    # judge the 100 newest games
uv run chess-opening-lab --player yourname report                 # write the report and the website
```

The report is then in `data/REPORT.md`. To open the website, run `npx wrangler@latest dev` in the `data` folder (needs [Node.js](https://nodejs.org/)). To see the demo on your own computer instead, run `uv run chess-opening-lab demo` and then `python3 -m http.server -d demo-site`.

Checks: `uv run pytest`, `uv run ruff check .`, `uv run ruff format .`, `uv run mypy`, `node --test "tests/js/*.test.*"` and the [browser tests](docs/how-it-works.md#browser-tests), which click through the demo at computer and phone size. CI runs them on every pull request.

## More

- [How it works](docs/how-it-works.md): every feature, the nightly job, the website setup and all the commands.
- [Load test](docs/load-test.md): how the website holds up with up to 250 simulated visitors at once, and how that was measured.
- [Accessibility and speed](docs/accessibility-and-speed.md): how the website works with only a keyboard, how readable it is and how fast it opens on a phone, with the measured scores.
- [Security review](docs/security-review.md): how the login and the saved lines were attacked, and what protects them.
- [CONTEXT.md](CONTEXT.md): the project's vocabulary.
- [docs/adr](docs/adr): the decisions behind the design.

## This repository

The code is developed in a private repository, together with the player's own games, and copied here after every change. That is why every change is one commit. Issues are welcome. A pull request can't be merged here directly, but a good change is brought over by hand.

## Licence

[GPL-3.0-or-later](LICENSE), because it builds on python-chess and Stockfish, which are under the GPL. [THIRD_PARTY.md](THIRD_PARTY.md) lists everything it includes. This is a personal project, not connected to chess.com or Lichess.
