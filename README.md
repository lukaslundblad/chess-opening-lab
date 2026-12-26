# Chess Opening Lab

Chess Opening Lab analyses a chess.com player's games and shows which openings to work on. It builds a website with a report, study pages and practice.

**[Try the demo](https://lukaslundblad.github.io/chess-opening-lab/)**, with made-up games.

- **Report**: the opening lines that cost the most, the ones that go well, and results by opening and time period.
- **Study pages**: for each problem line, what to play instead and why, with boards and the masters' usual plans.
- **Walkthrough**: any game, move by move, with the good and bad moves explained.
- **Practice**: opening lines to play from memory, and puzzles and endings from the player's own games.
- **My openings**: a place to save lines, look through them with Stockfish and practise them.

## How it works

1. Python downloads the games from chess.com's public API.
2. It finds the move where each game leaves known theory, using the Lichess masters database, and Stockfish judges the moves after it.
3. It writes a static website in plain JavaScript, which a Cloudflare Worker serves.

A GitHub Actions job repeats this every night. Everything runs on free plans.

## Quick start

You need [uv](https://docs.astral.sh/uv/getting-started/installation/), [Stockfish](https://stockfishchess.org/download/) (found automatically) and a free [Lichess API token](https://lichess.org/account/oauth/token/create) in `LICHESS_TOKEN`.

```sh
uv sync
uv run chess-opening-lab sync       # download the games
uv run chess-opening-lab analyse    # find Book Exits and judge the moves
uv run chess-opening-lab report     # write the report and the website
```

Checks: `uv run pytest`, `uv run ruff check .`, `uv run ruff format .`, `uv run mypy` and `node --test "tests/js/*.test.*"`. CI runs them on every pull request.

## More

- [How it works](docs/how-it-works.md): every feature, the nightly job, the website setup and all the commands.
- [CONTEXT.md](CONTEXT.md): the project's vocabulary.
- [docs/adr](docs/adr): the decisions behind the design.

## Licence

[GPL-3.0-or-later](LICENSE), because it builds on python-chess and Stockfish, which are under the GPL. [THIRD_PARTY.md](THIRD_PARTY.md) lists everything it includes. This is a personal project, not connected to chess.com or Lichess.
