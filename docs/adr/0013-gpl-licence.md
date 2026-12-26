# The project is under GPL-3.0-or-later

Without a licence nobody may use or copy the code, even when they can read it. Most small projects choose MIT, but this one imports python-chess, which is under GPL-3.0-or-later, in nearly every Python module, and ships Stockfish, which is under GPL-3.0. Sharing it as a whole is only allowed under a licence that fits theirs, so it uses the same one as python-chess.

Others may use, change and even sell it, but if they pass it on they have to share their source under the same terms. It comes without any warranty. Going back is hard, because copies already shared keep the licence.

[THIRD_PARTY.md](../../THIRD_PARTY.md) lists what is included. Games and master statistics are data from chess.com and Lichess, and the licence doesn't cover them.

## Considered options

- MIT: rejected, because the program as a whole would still be under the GPL, so the label would mislead.
- No licence: rejected, because sharing code that depends on python-chess needs one that fits the GPL.
- Replacing python-chess: rejected, because the whole analysis is built on it.
