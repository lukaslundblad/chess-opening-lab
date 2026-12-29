# Chess Opening Lab

A personal tool that collects a player's chess.com games, old and new, and finds where their play goes wrong: above all the openings they struggle with, and whether they followed the right plans when the opening ended. It points them to what to study next.

## Language

### Players and games

**Player**:
The chess.com account whose games are analysed. By default this is `laselu`.
_Avoid_: User, account

**Game**:
One finished standard-chess game played by the Player on chess.com. Chess960 and other variants are never Games.
_Avoid_: Match

**Period**:
The span of time whose Games the website shows: the last day, 3, 5 or 7 days, the last 1, 3 or 6 months, the last year, one chosen calendar day, or all time.
_Avoid_: Date range, timeframe

**Time Class**:
chess.com's speed category of a Game: bullet, blitz, rapid or daily.
_Avoid_: Time control (that means the exact clock, such as 3+2), format

**Demo**:
The website for a player who doesn't exist, with made-up Games, for anyone to try. What a visitor saves in it stays in their own browser.
_Avoid_: Guest view, sample data

**Public Copy**:
The public repository with this project's code. It gets one commit for every merge here, without the README's private block, and never the Player's data or the history of the private repository.
_Avoid_: Mirror, fork

### Openings

**Line**:
The exact move order played from the starting position up to the Book Exit. Different Lines can reach the same Opening Position.
_Avoid_: Variation, move order

**Theory**:
What top players have played: a position is in Theory while enough Master Games have reached it. Games from players near the Player's own rating never count as Theory.
_Avoid_: Book, opening database

**Master Game**:
A game between top-level players, such as titled players in over-the-board events. Master Games are the source of Theory.

**Opening**:
chess.com's name for the opening family of a Game, such as "Old Benoni Defense". A Line is shown with the most common Opening among its Games. The website's search matches it, together with the Line's moves.
_Avoid_: Opening Position (that is a position in Theory)

**Opening Position**:
A position that is in Theory, whatever Line reached it.
_Avoid_: Opening (when the position is meant)

**Book Exit**:
The first move in a Game after which the position is no longer in Theory. The opening ends at that move.
_Avoid_: Out of book, end of opening, deviation

**Own Exit**:
A Book Exit caused by the Player's move. The fix is to learn more Theory.

**Opponent Exit**:
A Book Exit caused by the opponent's move. The question is whether the Player Punished it.

**Gift**:
An Opponent Exit move that hands the Player an advantage of about half a pawn or more. Smaller deviations are just unusual moves, not Gifts.
_Avoid_: Mistake, inaccuracy

**Punish**:
To keep, during the Transition, most of the advantage that a Gift handed over.
_Avoid_: Refute, exploit

**Repertoire**:
The Lines the Player actually chooses most often, worked out from their Games rather than declared by them.
_Avoid_: Prep, preparation

**Alternative**:
A move the masters often play in a position inside Theory that the Player reaches often, which Stockfish rates clearly better than the Player's usual move there.
_Avoid_: Improvement, better move

**New Opening**:
One of the masters' main choices where the Player's openings start (White's first move, or Black's reply to a first move the Player often meets) that the Player doesn't usually play.
_Avoid_: Suggestion

**Opening Choice**:
A move of the Player's in a position they often reach early in a Game (at least 50 Games, 10 of them in the last year), judged by their results against Par in every Game where they played it.
_Avoid_: Line (that ends at a Book Exit), variation

**Fix**:
A position the Player met in the last year where their usual move is at least 0.3 pawns worse than Stockfish's best move in that same position. Unlike an Alternative, the best move doesn't have to be one the masters play.
_Avoid_: Improvement, correction

**Rule**:
One move that is the best one in several Fixes for the same visible cause, put in words the Player can remember, such as "Can't a pawn take back? Then capture on d5."
_Avoid_: Principle, tip

**Saved Opening**:
An opening the Player has put together on the My openings page to remember: a name, the colour they play, Saved Lines, names of Variations and Notes. It is written by the Player, not worked out from their Games. A Frequent Opening becomes one when the Player changes it.
_Avoid_: Repertoire (that is worked out from Games), custom opening

**Frequent Opening**:
An opening that My openings adds by itself, because the Player keeps playing it: lines that at least five of their Games in the last year share, where every move of the Player's holds up. A move holds up when it is Theory, or less than 0.3 pawns worse than Stockfish's best move in the same position. A line stops before the first move that doesn't.
_Avoid_: Automatic opening, suggested opening, Strong Line (that is judged by the Transition)

**Favourite Opening**:
A Saved or Frequent Opening that the Player starred, so that My openings lists it at the top. It changes nothing else, such as what Practice asks for.
_Avoid_: Favourite (that is a Game), Watch, pinned opening

**Saved Line**:
One move order in a Saved Opening, from the starting position to wherever the Player ends it.
_Avoid_: Line (that ends at a Book Exit), Variation (that is what several of them share)

**Variation**:
The moves that several Saved Lines in a Saved Opening start with, shown once with those lines inside it. The Player can name it, and a named one can also hold a single Saved Line. Variations can be inside each other.
_Avoid_: Group, branch, folder

**Named Line**:
A move order that Lichess's public list of openings has a name for, such as "Catalan Opening: Open Defense". The search on My openings offers them as Saved Lines.
_Avoid_: Theory (that is decided by Master Games), book line

**Line Finder**:
What My openings shows under the board of a Saved or Frequent Opening while the Player plays moves on it: the name of the Saved Line or Variation that has the moves, how many Saved Lines fit, and the moves they go on with. A Saved Line that reaches the same position by another move order fits too.
_Avoid_: Find lines (that is the search for lines to save), line detector

**Note**:
The Player's own words about a position in a Saved Opening. Saved Lines that share the moves up to it share the Note.
_Avoid_: Comment, annotation

**Preview**:
The position after a move, or the one behind an Opening's name, shown on a board only while the Player points at it or goes to it with the keyboard.
_Avoid_: Popup, hover board

**Practice**:
Going through a line from memory: the page plays the opponent's moves, and the Player has to find their own. When the line has a Lesson, only the Lesson is asked for. Another move that is about as good as the line's is never a mistake.
_Avoid_: Quiz, drill (that is a PGN file)

**Trial**:
A move of the Player's own choice in a position of Practice, to see what happens: the page plays Stockfish's best answer on the board and says why the move is good or worse. The Player can go on from there, for both sides. A Trial is never a mistake and isn't in the Practice Log.
_Avoid_: Analysis, sandbox, Sparring (that is against the moves top players met)

**Exit Position**:
The position on the board right at the Book Exit.

**Idea**:
One concrete thing a side does in the moves after a position: puts a piece on a square, pushes a pawn, captures on a square, castles, or Targets a weak enemy pawn.
_Avoid_: Theme, concept, Plan (that is several Ideas together)

**Main Ideas**:
The Ideas that many Master Games share after the last Opening Position before a Book Exit, each shown with when it usually happens, an example position and its Reasons. They are never compared with the Player's moves from other positions.
_Avoid_: Plans, themes

**Reason**:
Why a move is played, read from the board by fixed rules: it develops a piece, gains space, prepares another move, stops an enemy move, pins a piece, and so on.
_Avoid_: Explanation, purpose

**Position Point**:
One thing that a side has and the other doesn't in a position, read from the board by fixed rules: extra material, pawns in the centre, more pieces out, a castled king, both bishops, or a weak pawn to aim at. When a line of Practice is over, the page lists those of both sides.
_Avoid_: Advantage (that is an Evaluation), Reason (that is about a move), Strength

**Target**:
To put pressure on a weak (isolated, doubled or backward) enemy pawn, by attacking it with two or more pieces or winning it.

**Recurring Position**:
A position after an Own Exit that several of the Player's Games in the same Line reach, whatever move order led there.

**Habit**:
The move the Player usually makes in a Recurring Position. A Habit is judged only against Stockfish's best move in that same position, never against Master Games from another position. Where the Player's lines have more than one answer, only a sound Habit counts, and it is the Main Move until they choose another: a sound move the Player played in at least 3 Games of the last year, and in at least half of those with that position. Sound means that at least 10% of Master Games play it, or that it is less than 0.3 pawns worse than Stockfish's best. Saved Lines that all have the same other move are not overruled by it: they are what the Player wants to learn.
_Avoid_: Tendency

### Judging play

**Par**:
The score that the two players' ratings promise the Player in a Game, by the usual Elo formula: 50% against an equal, less against someone stronger.
_Avoid_: Expected score (that comes from an Evaluation)

**Transition**:
The stretch of moves right after the Book Exit, where the Player must play on Main Ideas instead of memorised theory.
_Avoid_: Early middlegame

**Evaluation**:
Stockfish's judgement of a position, from the Player's side.
_Avoid_: Eval, score, engine line

**Best Line**:
Stockfish's best moves in a row from a position, searched deeper than the Evaluations of every Game move.
_Avoid_: Engine line, PV

**Slip**:
A move in the Transition that makes the Evaluation clearly worse for the Player.
_Avoid_: Mistake (that is any such move in a Game), blunder

**Problem Line**:
A Line the Player reaches often and then handles badly in the Transition. Problem Lines are ranked by how often they occur together with how much the Evaluation falls during the Transition; the Game result is shown but never decides the rank.
_Avoid_: Weak opening, bad variation

**Solution**:
What to play instead in a Problem Line: up to three moves to change, the one that costs the Player most first. They come from the exit move, the Habits and the Slips in the Line's Games, each against a better move in that same position. If no single move is to blame, it is how Stockfish goes on from the Line's most common position.
_Avoid_: Fix (that is a position from any opening, met in the last year), advice, tip

**Strength**:
Something the Player already does well: an Opening Choice that scores above Par, a Strong Line, a Gift they Punish at least 80% of the times it comes up, or an Endgame Type where their expected score rises by at least 5% on average. The Strengths page shows the Opening Choices, and the report shows the rest.
_Avoid_: Strong point, best opening

**Weakness**:
An Opening Choice that scores below Par. Like a Strength, it is only shown if the last year doesn't contradict it, and it is called an early sign while luck could still explain it.
_Avoid_: Problem Line (that is judged by the Transition, not by results), bad opening

**Style**:
How the Player's first 20 moves compare with their opponents' in the same Games: the share of moves that lower the expected score by at least 10%, and the time used.
_Avoid_: Profile, character

**Strong Line**:
A Line the Player leaves by an Own Exit and then handles well in the Transition: their expected score rises by at least 5% on average. The counterpart of a Problem Line, ranked by how often it occurs together with how much the expected score rises; here too the Game result is shown but never decides the rank.
_Avoid_: Good opening, best line (a Best Line is Stockfish's)

### Walking through a Game

**Walkthrough**:
One whole Game played through on a board, with every move of both sides judged by Stockfish and the reason in words. The newest fetched Games are judged beforehand, and any other in the browser.
_Avoid_: Game review, analysis (that is what the report is made from)

**Mistake**:
A move, anywhere in a Game and by either side, that lowers the expected score of the side playing it by at least 10%. A Slip is one of the Player's in the Transition.
_Avoid_: Blunder

**Inaccuracy**:
A move that lowers the expected score by at least 5%, but less than a Mistake.
_Avoid_: Small mistake

**Strong Move**:
A move of the Player's that was the only good one: every other move would have been a Mistake. Taking back a piece doesn't count, nor does a position with fewer than four moves.
_Avoid_: Brilliant Move (that needs a sacrifice), Strong Line, Strength

**Brilliant Move**:
A sound sacrifice of the Player's: they offer a piece for at least two pawns less than it is worth, give away less than 2% of expected score, and stand no worse than even. It counts also when another move wins too, but not for a piece that was already lost.
_Avoid_: Strong Move (that is the only good one)

**Suggestion**:
One of Stockfish's up to three best moves in the position on the Walkthrough's board, also when the Player got there with moves of their own.
_Avoid_: Hint (that is in Practice), recommendation (that is a New Opening or an Alternative)

**Key Moment**:
A Mistake by either side, a Strong Move or a Brilliant Move. The Walkthrough jumps between the Player's own, and to the opponent's only when asked to.
_Avoid_: Turning point, highlight

**Favourite**:
A Game the Player saved because they like it, with the star button in the report or the Walkthrough. The Favourites page lists them. It says nothing about how well the Game was played.
_Avoid_: Best game, bookmark, Model Game (that is a top players' game), Favourite Opening (that is on My openings)

### Practising

**Lesson**:
What Practice asks for in a line of a Saved or Frequent Opening: it starts where the moves the Player already knows end, and goes on through the opponents' usual replies until there are at least three moves to learn. Each has its Reasons and what the Player usually played there instead. A move is known when the Player plays it in a Frequent Opening, or in at least 80% of their Games with that position (and at least 5) in the last year.
_Avoid_: Exercise, task, Line (that ends at a Book Exit)

**Main Move**:
The answer the Player chose for a position where their Saved Lines and Frequent Openings have more than one. Practice asks for lines with Main Moves by itself.
_Avoid_: Best move (that is Stockfish's), Main Line

**Opening Map**:
The Player's Games of the last year as blocks, one column for each move: as high as the number of Games, and coloured by their score against Par.
_Avoid_: Opening tree

**Answer Sheet**:
The positions the Player met most in the first moves of their Games, each with the answer in their lines, to look at before playing.
_Avoid_: Cheat sheet

**Surprise**:
A line with an answer that isn't the Main Move in its position. The Player practises it by picking it.
_Avoid_: Side line, backup

**Puzzle**:
A position from one of the Player's newest Games where they made a Slip and a deeper look still finds a clearly better move. Every move that is about as good as the best counts as right.
_Avoid_: Tactic, mistake

**Missed Chance**:
A Puzzle that starts right after a bad move by the opponent, which the Player's Slip let them get away with.
_Avoid_: Gift (that is an Opponent Exit)

**Opponent Lookup**:
The Answer Sheet made from another player's newest chess.com games instead of the Player's own, to prepare for them.
_Avoid_: Scouting report

**Speed Round**:
Practice of one line against the clock, which shows the line first, and then how long each of the Player's moves took.

**Week in Short**:
The Player's last seven days in the time class they played most, compared with the year before them, with what to practise next.
_Avoid_: Weekly report (the report is updated every night)

**Missing Answer**:
A reply the Player met at least twice in the last year that came right after a move of one of their Saved Lines or Frequent Openings, and that none of those lines answers.
_Avoid_: Gap, hole

**Plan**:
Up to four Ideas for the Player to aim for when the line of a Frequent Opening is over, in the order they usually happen: the ones that come back most in Stockfish's Best Lines against the opponents' usual replies, one for each piece.
_Avoid_: Main Ideas (those come from Master Games), strategy

**Clock Use**:
How the Player spends their time in the time control they play most, over the last year: the time left after each move next to their opponents', the moves that take most of it, what long thinks give, and the positions they know but still think about.
_Avoid_: Time management, time trouble (that is only the end of a Game)

**Quick Decision**:
A position from the last 90 days, after the opening, where the Player thought for at least 8 seconds in a Game of one minute, or as large a share of a longer one, although at least three moves were about equally good. In the exercise Quick moves they have five seconds to play a good one.
_Avoid_: Speed Round (that is a line from memory), blitz puzzle

**Lost Win**:
A Game the Player lost on time after reaching, with at most 30 seconds left, a position where they were at least three pawns ahead by Evaluation. In the exercise Beat the clock they win it again against Stockfish, with the time they had.
_Avoid_: Blunder, thrown game, failed Conversion (that is about Endgames, however they were lost)

**Practice Log**:
What the page remembers of Practice: for each line or exercise, how often the Player got it right and wrong, how well they know it (new, learning or known), and with that the day it is due again.
_Avoid_: History, statistics, score

**Today**:
The few minutes of Practice that the page puts together from what is due in the Practice Log, new Lessons where the Player's usual moves cost them most, a Rule, Puzzles, a few Quick Decisions, a Lost Win, up to two Recalls and, once a day, a Model Game.
_Avoid_: Session, daily challenge

### Following top players

**Watch**:
An opening in which the Player follows what top players do, with the colour they play: one of their Saved Openings, or one with a name in Lichess's list, such as "Catalan Opening". A Master Game is in the Watch of a Saved Opening when it has at least three of the Player's own moves in it, whatever the move order, and in the other kind when it reaches one of that opening's Named Lines. Until the Player chooses, every Saved Opening is one.
_Avoid_: Subscription, alert, favourite

**Model Game**:
A Master Game from one of the Watches, picked for the Player to go through: with comments on its moves, up to a few moves to guess, and what the Player usually does in the same positions. Only a few wait at a time, and a new one comes when the Player has been through one.
_Avoid_: Example game, Game (that is the Player's own), Walkthrough (that judges the Player's Games in the browser)

**Showing**:
A Model Game that plays by itself, with time to read each comment, or with the comments on the key moments read aloud. It waits at each move to guess, and ends when the Player goes somewhere else in the game.
_Avoid_: Watching (a Watch is an opening), Listen to a line (one of the Player's own), autoplay

**Recall**:
A move that the Player had to guess in a Model Game, asked again on a later day. It comes back like a Lesson does: sooner when they missed it, later when they found it.
_Avoid_: Puzzle (that is from the Player's own Games), Guess (the first time), repetition

**Role Model**:
A strong player who was in one of the Watches at least twice in the last year, with the Player's colour. Moves that few others play, and a second opening they share with the Player, put them higher.
_Avoid_: Favourite player, idol

**Followed Player**:
A Role Model whose games the Player wants to see. One of their Model Games always waits for the Player, when there is a good one.
_Avoid_: Favourite player, Watch (that is an opening)

**Wish**:
A game of top players that the Player asked comments for. It becomes a Model Game with the next nightly update, even when enough others wait. There is room for ten.
_Avoid_: Request, order

**Move Tree**:
Every move that top players tried in a Watch in the last year, by position, next to what the Player did there. A Difference is a position in it where the Player usually plays a move that at most a tenth of the top players chose.
_Avoid_: Opening explorer (that is Lichess's), Opening Map (that shows the Player's own Games)

**Plan Difference**:
A position in a Watch that the Player and top players both came to at least 15 times in the last year, with the Ideas that one side often has after it and the other clearly less. It only counts when the opponents mostly had the same centre afterwards. It isn't a mistake, only another way to play.
_Avoid_: Habit, wrong plan

**Sparring**:
An exercise in which the Player plays the opening of a Watch, and the opponent answers with the moves in its Move Tree, each as often as top players met it. After every move, the page says how many top players chose the same.
_Avoid_: Speed Round (one of the Player's own lines), Play along (one game)

### The website

**Site Password**:
The one password that opens the Player's website. Nobody else can read or change anything there. It is always made by the `password` command, and only its hash is stored.
_Avoid_: Login, account, token (that is what reaches GitHub or Lichess)

**Load Test**:
Many simulated visitors using a copy of the website at once, on one computer, to see whether anything fails or gets lost. The live website only gets a small check of 100 requests.
_Avoid_: Stress test, benchmark

**Known Problem**:
A security problem in a library the project uses that is listed in OSV, a public database. A check looks for them every week.
_Avoid_: Vulnerability, Weakness (that is an Opening Choice), alert

**Browser Test**:
An automatic visit to the Demo in a real browser, at computer or phone size, that clicks through a page and checks what it shows. They run before every merge.
_Avoid_: End-to-end test, robot

### Endgames

**Endgame**:
The part of a Game from the first position where the queens are off and each side has at most two other pieces (rooks, bishops, knights).
_Avoid_: Ending, late game

**Endgame Type**:
The kind of Endgame, named from the pieces left when it starts: pawn, rook, bishop, knight, bishop vs knight, minor piece, or rook and minor piece.

**Conversion**:
Winning an Endgame that started with the Player at least two pawns ahead by Evaluation.
_Avoid_: Technique, closing out

**Hold**:
Not losing an Endgame that started between one and a half pawns down and half a pawn up by Evaluation.
_Avoid_: Save, defence
