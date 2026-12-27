# Model Games come from Lichess's broadcasts, and their comments from rules

The Player wants to see how top players handle the openings that they play themselves, with new games as they are played. The masters database that Theory comes from has the moves of such games, but it is updated seldom, and it only shows the top few games of a position.

Lichess also broadcasts most big tournaments. Every game has both ratings, a FIDE id for each player and most often the clock, and Lichess gives them away for free under CC BY-SA 4.0: finished months as one file each, and newer rounds one by one. So every night the job reads the rounds that ended since the last time, and for a new Watch the files of the last twelve months. Everything that is in a Watch is kept in `top-games/` on the `data` branch, because the Role Models are counted from it. A round or month is marked with the Watches that it was compared with, so only a new or changed one makes it be read again.

A game is found by its positions and not by the name of its opening, because the Player's lines are often reached in another move order, and names split them differently. How deep a game follows a line says little: everybody plays the first eight moves of the Exchange French. So each shared move counts for how few masters choose it, and the games with the most special moves in common come first.

The comments come from the same fixed rules as the Reasons ([ADR 0001](0001-main-ideas-from-master-games.md)) and from Stockfish, so new games have them the same night and at no cost. Rules can say what a move does, but not what a game is about. So a game can also have a file in `model-notes/` with comments that were written for it, and those take the place of the rules' words. The page says which kind it shows. The comparison with the Player is always worked out from their Games, and never written in those files, because the code is public.

Only a few Model Games wait at a time. A list of hundreds would never be gone through, and a new one takes about a minute and a half of Stockfish.

## Considered options

- The masters database for the games as well: rejected, because new games come late, and it has no clocks.
- The Week in Chess: rejected, because it comes once a week, and Lichess's licence is a clear one, which matters for the few games in the Demo.
- An AI model that writes every comment at night: rejected, because it costs money or needs somebody's account, and nobody would check it.
- Storing every Model Game's comments: rejected, because they compare with the Player's newest Games, so the report writes them again each night. Only Stockfish's look is stored.
