# How Chess Opening Lab works

The full description behind the short [README](../README.md). Terms are defined in [CONTEXT.md](../CONTEXT.md), and the decisions behind them are in [docs/adr](./adr).

## Ground rules

- **Built properly from the start.** Automated tests, automatic checks on every change, and documentation that is updated in the same change as the code, so nothing needs cleaning up later.
- **Public code, private data.** Anyone can read the code and try the [Demo](https://lukaslundblad.github.io/chess-opening-lab/). The Player's Games, their opponents' names and the website made from them stay private.
- **Free to run.** The project must not cost anything: no paid APIs, no paid hosting. Every service it uses must have a free tier that covers it.

## What it does

- **Game sync.** Downloads every standard chess Game (bullet, blitz, rapid and daily) from chess.com's public API. Chess960 and other variants are skipped.
- **Book Exits.** Finds the move where each Game leaves Theory, using the [Lichess masters database](https://lichess.org/api#tag/Opening-Explorer): a move is Theory while at least 20 Master Games have played it. It records whether the Player or the opponent left.
- **Transitions.** Stockfish judges every move of the 15 full moves after the Book Exit. It flags Slips and checks whether opponents' Gifts were Punished.
- **Problem Lines.** Lines the Player often leaves Theory in and then handles badly, ranked by how often they come up times how much the expected score falls. Each is shown with its Opening, if chess.com has a name for it; Strong Lines are too. Below it stands what to play, the most important move of its Solution, and a link to its study page.
- **Strengths.** The website's overview also shows what goes well, right after the Problem Lines: the Strong Lines (at least 5% average gain in expected score, ranked by how often they come up times that gain), the Gifts the Player Punishes at least 80% of the time, and the Endgame Types where the expected score rises by at least 5%. A Line or Gift listed there is never also listed as a problem. They are worked out only in the browser, so `REPORT.md` doesn't have them.
- **Strengths and weaknesses.** The **Strengths** tab says which openings to play because they work, and which to practise because they don't, in two lists that never show at the same time: green for Strengths and orange for Weaknesses, each card also saying so in words.
  - *Your openings*: up to three Opening Choices furthest above Par and three furthest below (at least 50 Games and 10 in the last year, and not the same opening twice). A result that luck alone gives less than about one time in twenty is a "clear pattern", and others are marked as an early sign (see [ADR 0009](adr/0009-judge-openings-by-results-against-par.md)). A Strength is practised with the Player's Frequent Openings, and a Weakness with Stockfish's Best Line against each of the opponents' three most common answers. If a Fix comes later in the opening, the card also shows it.
  - *Rules that fix several moves at once*: up to three Rules. The report looks for Fixes in positions the Player met at least three times in the last year (it asks Stockfish for a deep search in the 40 that look costliest), and groups the ones with the same best move for the same cause: no pawn can take back, a pawn is unprotected against the queen, a second pawn can join the centre, or a pawn can push past the one attacking it.
  - *Style*: the title at the top, such as "Accurate, but slow", compares the clear mistakes and the used time of both sides over the first 20 moves of the last year's Games.
  - *Practise* starts Practice straight away with lines from `practice.json`, without saving them and from the move that matters, and *Add to My openings* offers to save them.
- **Studying a Problem Line.** Every Line the Player left by an Own Exit in at least three Games gets a study page, and so does every other one from the last year, even if only one Game had it, because a short Period on the website lists those too (the top five Problem Lines are also in `REPORT.md`). It starts with the Solution, *How to solve it*: up to three moves to change, each on a board with the better move, why it is better, what goes wrong after the Player's own move, and a button to practise them: from the first move where the Opening itself changes, and otherwise from the position. Below it are the four parts it builds on, and every move is only ever compared with moves from the same position (see [ADR 0004](adr/0004-judge-moves-in-the-same-position.md)):
  1. *Your choice where Theory ends*: the Player's exit moves against the masters' most played moves, with how many Master Games played each and a deep Stockfish Evaluation from the Player's side. It also splits the Line's drop into what the exit move costs and what the 15 moves after it cost.
  2. *What the masters do here*: the Main Ideas of the top Master Games (piece squares, pawn pushes, captures, castling, Targets on weak pawns) in the order they usually happen, each with its usual move number, a board of the moment just before it, and its Reasons, such as "develops the knight, controls d5 and e4, prepares e4". The Reasons come from fixed rules about the board, not AI (see [ADR 0001](adr/0001-main-ideas-from-master-games.md)). The opponent's Main Ideas are listed too.
  3. *Your moves after leaving Theory*: the Player's Habits in Recurring Positions, each against Stockfish's best move in that same position, with the costliest one on a board.
  4. *If you keep your move*: Stockfish's Best Line from the Player's most common position after the exit, with the Reasons for each of the Player's moves.
- **Study material.** On every study page: a Lichess analysis board link, a YouTube search link, and a PGN drill file with the Line, Master continuations and the Player's own exit followed by Stockfish's Best Line, ready to import into a chess.com or Lichess study.
- **Gifts.** Lists the opponents' Gift moves the Player meets most and fails to Punish.
- **Endgames.** Finds where each Game's Endgame starts, names its Endgame Type, and judges up to 30 moves of it with Stockfish: Conversion of winning Endgames, Holds of holdable ones, and Endgame Types ranked by how often they come up times how much the expected score falls. Bullet is shown separately. Drill files hold the Player's own costliest Endgame positions with Stockfish's better move.
- **Report and website.** `REPORT.md`, board diagrams in `boards/` and drill files in `drills/` on the `data` branch, plus a website in `site/`, rebuilt every night. Cloudflare publishes `site/` (see [ADR 0003](adr/0003-website-on-cloudflare.md)).
- **Today.** The **Practise** tab opens with a few minutes of Practice that the page has picked, so the Player only has to press Start: up to four Lessons that are due, the least known first, two new ones, a Rule, two Puzzles, three Quick Decisions, a Lost Win, up to two Recalls (moves they had to guess in a Model Game on an earlier day) and, once a day, a Model Game. New Lessons come in the order of how much the Player's usual moves in them cost in the last year, and then of how many Games got there. Everything practised anywhere on the site goes into the Practice Log: a line played without a mistake or a hint comes back after 1, 3, 7, 16, 35 and then 80 days, and a missed one the next day. A line only moves up when it was due. Below that, the page shows how many lines of each opening are known, being learned and new. The Worker stores the log (see [ADR 0010](adr/0010-practice-log-beside-the-saved-openings.md)).
- **Lessons.** A Frequent Opening ends where the Player's Games stop agreeing, so every move in it is one they already play. Practising it would teach nothing. So the nightly report makes a Lesson for each line (see [ADR 0011](adr/0011-practice-starts-where-the-players-moves-end.md)): it begins after the moves the Player knows, takes the opponents' most common reply that the Player has no steady answer to, and goes on until there are three moves to learn. The answer is the Player's own Saved Line if it has one there, or else their usual move if it holds up (at least 10% of Master Games play it, or it is less than 0.3 pawns worse than Stockfish's best), the masters' most played move among the good ones, or Stockfish's best. A new Lesson is shown first, with an arrow and the Reasons for each move and what the Player usually played instead, and is then asked from memory. It ends with what to remember and how Stockfish goes on. A Saved Line keeps its own moves, and only goes on past its end when there are fewer than three to learn.
- **Main Moves.** Under *One main move*, the Practise tab lists the positions where the Player's lines have more than one answer, the ones met most first, with how often each was played in the last year and how it scored. The Player taps their Main Move. Lines with another answer are Surprises: Today and *Practise* on an opening leave them out, and they can still be practised by picking the line. The choices belong to the position, whatever moves led there, and the Worker stores them.
- **Keeping your own move.** Practice offers *Always play … here* when the Player tries another move than the one asked for, unless it loses more than 1.5 pawns, and while they learn a move when their usual one is as good (see [ADR 0018](adr/0018-the-players-choice-comes-first.md)). The move becomes the Main Move of that position. Practice goes straight on with a line that has it, and lines, Lessons and Rules with another move there leave Today. If no line has it yet, the next nightly report makes a Lesson that goes on after it. The choice can be undone under *One main move*.
- **Habits.** Where the Player's lines have more than one answer and they haven't chosen a Main Move, a sound move that they usually play is the main one: at least 3 Games in the last year, at least half of the Games with the position, and either played in 10% of Master Games or less than 0.3 pawns worse than Stockfish's best. Saved Lines that all have the same other move stay in Practice, because the Player wrote them to learn it, and a Lesson of one offers the usual move when it is as good. The nightly report writes the Habits to `usual-moves.json`, and the page treats them as Main Moves. The lines with the other move are Surprises. Today says how many positions this is about and links to *One main move*, where each can be changed.
- **Puzzles.** The nightly report looks for Slips in the Player's blitz, rapid and daily Games of the last 90 days, and lets Stockfish compare the best moves there. A Slip that is still clearly worse becomes a Puzzle, up to 40, the newest first. The Practise tab asks for a better move, and Today adds two of them. Missed Chances can be practised on their own.
- **Did you follow your lines?** The Practise tab compares the Player's 30 newest Games with their Saved Lines and Frequent Openings, in the browser. Each Game says who left the lines first and on which move, or that it went to the end of a line. When the Player left it, the board shows both moves and the line can be practised from there.
- **Missing Answers.** The Practise tab lists the replies the Player met in the last year that no line answers, the ones met most first. Stockfish suggests an answer in the browser. The Player's usual move is kept when it is less than 0.3 pawns worse. *Add* opens the line on My openings to be saved.
- **Plans.** Under *Plans after the opening* on the Practise tab, each of the ten most played Frequent Openings has a Plan: up to four numbered arrows on the board where its most played line ends, with the Reasons for each. They are the Ideas that come back most when Stockfish plays on against the opponents' three most common replies. The board can be played on against Lichess's computer, and My openings links to the Plan.
- **Beat the clock.** On the **Practise** tab, the Player plays their 20 newest Lost Wins on against Stockfish in the browser, starting with the time they really had and their Game's increment. Stockfish thinks for 0.3 seconds a move, and gives up when it is ten pawns behind or about to be mated twice in a row. The page counts the ones they have won.
- **Walkthrough.** *Walk through* next to a Game in the report opens it on a board, from the first move to the last, with every move of both sides judged: brilliant, strong, best, good, an Inaccuracy or a Mistake. Each has a reason in words, such as what it loses, what it missed or the mate it allows, whether the other side found the answer, and how long the Player took. In a Game that got into one of the Watches (see below), it also says how many top players had the same move in that position and which move most of them chose, with a link to their games. For a bad move, the board can show the better move and the best answer, and how play would go on. *Next key moment* jumps between the Player's own Mistakes, Strong Moves and Brilliant Moves, and with *Stop at my opponent's mistakes too* turned on also to the opponent's Mistakes, and a chart shows the Player's expected score through the Game. Every position has its Evaluation, a bar next to the board and up to three Suggestions. Pressing one plays it, and its line can be stepped through. The Player can also play their own moves on the board from any position, which have their Suggestions too, and *Back to the game* returns. The 30 newest Games are judged by the nightly job and by the Fetch button's run, so they are ready when they are opened (see [ADR 0023](adr/0023-judge-the-newest-games-beforehand.md)). For any other Game, Stockfish does it in the browser when it is opened, in about half a minute, and the moves can be stepped through meanwhile (see [ADR 0017](adr/0017-walk-through-games-in-the-browser.md)). The browser keeps the last 50 that it has done. The page lists the 30 newest Games straight from chess.com, so a new one doesn't have to be fetched first. The Fetch button's box links to it before a fetch and, with the newest Game, after one. The verdicts can differ a little from the nightly report's.
- **Favourites.** *☆ Favourite* saves a Game that the Player likes: next to it in the report's list of Games, in the box that says a fetch is done (for the newest Game), and in the Walkthrough and its list of newest Games. The **Favourites** tab lists them, the newest first, each with the way to its Walkthrough. Pressing the star again takes the Game away, and it stays in the list until the page is left, so that it can be put back. The Worker stores who played, when and how it ended, up to 500 Games, and the moves are read from chess.com when a Game is opened.
- **Top players' games.** Every night the `top-games` command looks through the tournament games that Lichess has broadcast since the night before, for the ones in the Player's Watches (see [ADR 0021](adr/0021-model-games-from-lichess-broadcasts.md)). A new Watch is compared with the last twelve months first. Five Model Games wait at a time, or as many as the Player chooses, and the Watches take turns. A new Watch gets its share at once, and takes the place of games from the Watch with the most. The ones that share the most special moves with the Player's lines come first, before strong players, long time controls, good results and new games. Both players have a high rating (2500 for the one with the Player's colour), but a rare opening also gets games of weaker masters. When the Player has been through one, the next update picks another, and a game that has waited for two weeks can give way to a new one. The page, under the **Practise** tab, has these parts:
  - *The games*: each move has a comment from fixed rules and Stockfish's three best lines, such as what it is for, what it gives away, or that a player thought about it for long. It also says when few other top players chose the move in that position, and which one is usual. *Next key moment* goes from one important move to the next. In up to a few places the Player guesses the move first, and Stockfish in the browser compares another one. With *Play along*, the Player guesses up to 15 good moves in a row of the one with their colour, and the end says how many they found. The list of games says how many they have found in all of them. *Let it play* is a Showing: the moves come by themselves, with time to read each comment and ten seconds for each guess, and *Read it aloud* does it with the device's own voice. *Save with comments* gives a PGN file for a study on Lichess, without what the page says about the Player's own Games. At the end, the first ten moves can be saved in My openings, in the Saved Opening the game belongs to. *And you?* says what the Player usually plays in the same position and how it scored, and the end sums up which Ideas they seldom use. For some games, the comments on the key moments were written by Claude and checked with Stockfish. Those are in `model-notes/`, and the page says so.
  - *Your moves and theirs*: the Differences in each Watch, and its Move Tree on a board: what top players and their opponents chose in a position, how it scored, what the Player did there, and the strongest games that went through it. The Player's ten newest Games in the Watch say how long they went along with top players and who left first. A Walkthrough of one of them links there too. Games with another move order count too, also when no top player used that order. Positions before a game is in the Watch miss the games that left it there, and the page says so.
  - *Other plans than theirs*: the Plan Differences in each Watch, and what top players usually do in the opening, by move number (see [ADR 0022](adr/0022-compare-plans-only-with-the-same-centre.md)).
  - *Play against their moves*: Sparring in a Watch, up to ten moves a round, from its start or from a Difference or a Plan Difference. A move that no top player chose is compared by Stockfish in the browser, and the game goes on with the one most of them chose. The end lists what the Player did and links to the games from there.
  - *Who plays your lines*: the Role Models in each Watch, with their score, and links to the games that come closest to the Player's lines. With *Ask for comments*, here and in a Move Tree, a game becomes a Wish: the next update makes it a Model Game. *Follow* makes someone a Followed Player: one of their good games then always waits among the Model Games, and their games come first in Today.
  - *Played in the last 2 weeks*: the strongest new games in each Watch, each with *Ask for comments*.
  - *What you follow*: the Watches, which the Player can stop or add, by the name of any opening. The Worker stores them.
- **Opening Map.** From the Strengths page, a map shows the last year's Games as White or Black, four moves at a time. A block is as high as the number of Games that went there, and its colour and arrow say whether the score is 6 points or more above or below Par. Blocks with fewer than 10 Games stay dark, because they say too little. Tapping a block starts the map there. The browser draws it from `game-moves.json`.
- **Week in Short.** A page opened from the report compares the last seven days with the year before them, in the time class the Player played most: the rating after each Game, the share of losses on time, clear mistakes and time used in the first 20 moves, and the openings furthest above and below Par (from 4 Games). What got clearly worse decides what to practise next.
- **Your clock.** A page opened from the report shows the Player's Clock Use, in the time control they played most in the last year (from 30 Games): how many losses were on time, the average time left after each move for both sides, a goal for move 20 when the Player is behind, with how often they reached it in their ten newest Games and how they scored with and without it, which moves take most of the time, how often moves were Slips after a short and a long think, and up to five positions met at least five times that still take long.
- **Quick moves.** On the Practise tab, the Player gets their Quick Decisions in rounds of eight, with five seconds for each. The board is covered until they press Start. A move that Stockfish finds good is right, whichever it is, and the end compares the time taken with the time in the Games. The nightly report looks at up to 70 long thinks for them. They go into the Practice Log, so that what was missed comes back first.
- **Other good moves.** In every exercise that asks for a move, Stockfish compares an unexpected one with the one asked for, in the browser (see [ADR 0015](adr/0015-no-move-is-wrong-before-it-is-compared.md)). A move that gives up less than about 0.3 pawns is good too and never a mistake, and Practice then names the move that the line goes on with. For a worse one it says how much worse it is, and a second worse one is answered with the right move. When it is a close call, Stockfish looks again for longer before it decides. A Rule shows its reason, and a line from the Strengths or a study page shows the usual move it replaces, before the Player moves.
- **Why a move is good or bad.** Practice explains the moves of a line, and lets the Player try others (see [ADR 0024](adr/0024-explain-moves-from-both-lines.md)). All of it is worked out in the browser.
  - *Your position*: when a line is over, the page says who stands better, lists the Position Points of both sides after the best answer, and shows Stockfish's next three moves for the Player with their Reasons.
  - *See why … is worse*: after a worse move, the page plays the best answer to it on the board. It says what the move's idea was, what the answer does, what goes wrong in the line that follows, and how the right move meets the same answer. While the Player still has to find the right move, it isn't named.
  - *Try other moves*: a Trial in any of the positions the Player has been asked about. They can play any move, go on from there, step through the line, or play another answer for the opponent. A few moves that look good are listed with Stockfish's verdict. Nothing in a Trial counts as a mistake.
- **Speed Round and listening.** The Speed Round on the Practise tab shows one line and its Lesson, times each of the Player's moves in it, and shows the slowest. *Listen to a line* reads the moves aloud with the device's own voice, with three seconds to answer before each of the Player's moves. Both start with what the Player has practised, and then the opening they meet most.
- **Navigation.** The website's pages (the report, Strengths, My openings, Practise, Explore and Favourites) are tabs: along the top on a computer, and in a bar at the bottom of the screen on a phone. Pages with several sections also have a bar that stays at the top while scrolling and marks the section being read. A study page belongs to the report and links back to it, and so do the Endgame drills to Practise. The report's filters are kept when moving between the tabs.
- **Keyboard.** Everything can be done without a mouse. A board is one stop for Tab: the arrow keys move between its squares, and Enter picks up a piece and puts it down. Tab also stops at the first move of a table, list or paragraph, where the left and right arrow keys go through the moves and show their Previews.
- **Filters.** The website's overview has a Period menu (the last day, 3, 5 or 7 days, 1, 3 or 6 months, a year, or "Other" to pick a date) and a search box for any Opening or moves. They work together, and the Problem Lines, Strengths, Games, Gifts and Endgames tables are worked out again in the browser for the Games that match (see [ADR 0005](adr/0005-filter-games-in-the-browser.md)). The 50 most recent matching Games are also listed one by one, with the move that left Theory, the last Theory move before it and a link to it on chess.com. The filters are kept in the address, so a filtered view can be bookmarked.
- **Recommendations.** A page under the **Explore** tab, with two parts. *New lines in your openings* lists Alternatives: positions inside Theory the Player has reached at least 15 times, where a move at least 10% of Master Games play is rated by Stockfish at least 0.3 pawns better than the Player's usual move. *New openings to explore* shows, for White's first move and Black's reply to each first move met in at least 10% of Black Games, the masters' choices played in at least 3% of Master Games, with the Player's own record in the ones they have tried. Each New Opening gets a page with the masters' main line (their most played move ten times over, with Reasons), its Main Ideas, and study links and a drill file.
- **My openings.** A page where the Player writes down their own Saved Openings and looks through them again. Saved Lines are added by playing the moves on a board, or by pasting a line (see below). Every position can have a Note. Practice goes through the Lessons of the Saved Lines in a shuffled order, asks for the Player's own moves, and ends with the lines worth another look. A Saved Opening can be downloaded as a PGN for a Lichess or chess.com study, which is also the way to keep a backup. The star next to an opening makes it a Favourite Opening, which moves it to the top of the list, and pressing it again moves it back. They are stored in Cloudflare, so they are the same on every device (see [ADR 0006](adr/0006-saved-openings-in-a-durable-object.md)).
- **Variations.** Saved Lines that start with the same moves are shown as a tree: the shared moves appear once, and the lines that go on from there are inside. Named Variations are listed first, each with all its moves, and "Other lines" holds the rest. The Player opens a Variation and then picks a line in it, and can name it or practise only its lines. When a named line gets a longer one that continues it, its name stays with its moves as a Variation. Deleting the last line in a named Variation leaves the Variation's own moves as a line. Only the names are stored, in the Saved Opening's `names`; the tree is worked out from the Saved Lines.
- **Line Finder.** The Player can play moves for both sides on the board of an opening, to find out which of its lines they are. The page goes to the Saved Line that has the moves, opens it in the tree, and shows its name under the board, with Lichess's name for the position. While several lines fit, it says how many, and has a button for each move they go on with and the lines behind it. A line that gets to the same position by another move order is found too, and the board then goes on in that line's order. A move that no line has stays on the board, with a way back and a way to add it as a line. Playing moves saves nothing.
- **Lines from chess.com.** *Paste line*, on the list and in every Saved Opening, reads what was copied in chess.com: a PGN, moves, or the link to one of the Player's Games. If there are side variations, the Player chooses which line to save. A line pasted in a Saved Opening stays there, and otherwise the page suggests the Saved Opening it continues. Comments become Notes, and the moves played in a Game are offered up to move 15, but side variations whole. A link is looked up among the site's Games, and then in the Player's two newest months on chess.com, which has no public way to ask for anyone else's game. On an iPhone, a shortcut made once in Apple's Shortcuts app adds the page to chess.com's share menu, by opening `openings.html#add=` followed by the shared text; the steps are at the bottom of My openings. The text after `#` is never sent to a server, and nothing is saved until the Player presses Save.
- **The list and the Answer Sheet.** My openings lists the openings by what the Player faces: as White, and as Black against 1.e4, 1.d4 and the rest. Their own come first, and then the most played. *Answer sheet* shows the positions they met most in the first moves in the last year, with what their lines answer, and marks the ones where their lines still have two answers.
- **Opponent Lookup.** On the Answer Sheet, the Player can type a chess.com name. The page reads that player's newest games (up to four months, until there are 200) from chess.com's free public list, through the Worker, and makes the same sheet from them: which positions of the Player's lines they reach most, and what to answer. It also says how the two have scored against each other. Nothing about it is stored.
- **Reasons in Practice.** After a right move, Practice says why it is played, such as "develops the knight and controls d4". The nightly report works this out with the same rules as the study pages, for the Frequent Openings and for the Saved Openings, which it reads from the site (`report --site-url`). For a line saved today, the browser works them out with the same rules, which `tests/reasons.json` keeps equal.
- **Did it help?** Under *How well you know your lines*, an opening shows the Player's score in its practised lines before and after the first time they were practised, once there are 5 Games on both sides of it.
- **Frequent Openings.** My openings also shows, with their number of Games, the openings the Player keeps playing: every line that at least 5 Games from the last year share, up to the first of the Player's moves that doesn't hold up (not Theory, and at least 0.3 pawns worse than Stockfish's best move at depth 24). They are worked out again on every run, so they follow what the Player plays. Lines that a Saved Opening already has are left out. They can be practised straight away. Adding a Note, a name or a line stores the opening like a Saved Opening, and new frequent lines are still added to it. Deleted ones stay away until the Player brings them back with the button below the list (see [ADR 0008](adr/0008-frequent-openings-are-added-by-the-page.md)).
- **Finding lines to save.** A search on My openings covers three things: the lines the Player plays most, 3,865 Named Lines from [Lichess's list](https://github.com/lichess-org/chess-openings), and the first 15 moves of every Game. It takes words (an opening, an opponent) or moves such as `1.e4 c6`, shows the line on the board, and saves it in a new or existing Saved Opening, up to the move the board shows.
- **Previews.** On every page, resting the mouse on a move shows the position after it, and moving the mouse away brings back what was there. If a board belongs to the text and is in view, that board shows it; otherwise a small board appears next to the move. On a touch screen, tapping a move does it until the next tap. In the list of Games, an Opening's name shows the last position of the Game that a Named Line ends in. On My openings the Evaluation bar fades meanwhile, because it still judges the position on the board.
- **Evaluation bar.** Next to the board on My openings, a bar shows the Evaluation of the position, with the number and Stockfish's best moves below it. Stockfish runs in the browser, for at most 8 seconds or to depth 20 per position (see [ADR 0007](adr/0007-stockfish-in-the-browser.md)). It is a smaller build than the nightly analysis uses, so the two can differ a little. Practice hides the bar, so it can't give the move away.
- **Fetch button.** When the chosen Period reaches past the last fetch, the overview asks chess.com how many new Games are waiting and offers to fetch them. After the press, a progress bar follows the run's steps (fetching, Stockfish analysis, judging the newest Games, building, publishing) with an estimate of the time left. That starts a quick run of the nightly job, which fetches them, analyses the newest Games for up to 8 minutes, judges every move of them for the Walkthrough for up to 3 minutes and rebuilds the site; the page updates by itself when it is done. Until then, the overview's totals say they cover the fetched Games only. A new fetch can't start while one is running or within ten minutes of the last one, because the free Actions minutes are limited.

In the Player's own repository, a nightly GitHub Actions job runs all of this and commits the results to the `data` branch, so nothing needs to be run by hand. It is scheduled for 20:17 UTC, because GitHub often starts scheduled runs six hours or more late, which lands it in the Swedish night. Each night it analyses up to 1,000 new Games within four hours, judges the newest ones for the Walkthrough for up to 20 minutes, and adds study pages for up to 45 minutes, so new Lines get theirs within a night or two: first the Problem Lines with at least three Games, and then the rest, the newest first. Until then, and for rare Lines older than a year, the overview links the position on Lichess instead. Once that time is up, pages whose Stockfish and masters answers are already cached are still rebuilt, so a short run never loses pages. After a change to the report's design, run **Nightly update** by hand from the Actions tab with **Only rebuild the report and website** ticked: it skips fetching and analysing Games and republishes the site in a few minutes.

## Publishing the website

The Player's own website runs on Cloudflare, behind a Site Password. The [Demo](#the-demo) shows what it looks like. This part is about setting up such a website, in a private repository with this code (see [Your own copy](#your-own-copy)).

One-time setup in Cloudflare (free plan):

1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Import a repository**, and pick your repository. Name the Worker `chess-analysis` (`WORKER_NAME` in `site.py`), keep the deploy command `npx wrangler deploy`, and leave the root directory as `/`.
2. In the Worker's **Settings → Build → Branch control**, set the **production branch** to `data`.

The `report` command writes a `wrangler.jsonc` and a small Worker (`worker.mjs`) to the root of the `data` branch. The Worker serves `site/`, so every nightly push publishes the new report, answers the Fetch button and stores the Saved Openings. Their storage needs no setup: Cloudflare creates it on the first deploy.

Cloudflare builds every branch, but only `data` has anything to publish. On the others, `package.json` makes Cloudflare's `npx wrangler` run `cloudflare/wrangler.mjs`, which says so and publishes nothing. A green *Workers Builds* check on `main` or a pull request therefore means only that there was nothing to publish. On `data` the check is real.

To try the whole site locally, with its own empty storage, run `npx wrangler@latest dev` in the data folder after `report`.

To turn on the Fetch button (also free):

1. On GitHub, create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for your repository only, with **Actions: Read and write** and nothing else.
2. In the Cloudflare dashboard, open the `chess-analysis` Worker, go to **Settings → Variables and Secrets → Add**, choose type **Secret**, name it `GITHUB_TOKEN` and paste the token.

Until then the button says it isn't set up, and the nightly job fetches the Games as usual. The Worker config keeps dashboard variables on every deploy (`keep_vars`), so the token stays even if it was saved as a plain variable, but a Secret keeps it hidden in the dashboard too.

To lock the website, so that only the Player can read or change anything on it:

1. Check out the `data` branch and run `uv run chess-opening-lab --data <that folder> password`. It prints a new Site Password once and keeps only its hash, in `login.json`.
2. Commit and push `login.json` to the `data` branch.
3. Run **Nightly update** from the Actions tab, with **Only rebuild the report and website** ticked. When it has published the site, log in on each device.

A device stays logged in for 180 days. A new password, made in the same way, logs every device out. There is nothing to set in Cloudflare or GitHub: the nightly job gives the Worker the hash, and shows it to the Worker when it reads the Saved Openings and the Main Moves. The hash therefore opens the site too, so it belongs only on the private `data` branch, which holds everything the site does anyway. Without `login.json` the site is open to anyone who knows its address (see [ADR 0016](adr/0016-site-password-in-the-worker.md)).

### Your own copy

To try it on your own computer, only the commands under [Running it](#running-it) are needed. To have the nightly job and the website for another player:

1. Put the code in a new repository. Make it private, because the job commits the Games to its `data` branch.
2. Change `REPOSITORY`, `SITE_URL`, `WORKER_NAME` and `DEFAULT_PLAYER` in `site.py`, `DEFAULT_PLAYER` in `cli.py`, and the repository name in `nightly.yml`, which keeps the job from running in copies.
3. Add your Lichess token as the Actions secret `LICHESS_TOKEN`.
4. Run **Nightly update** from the Actions tab, and then follow the steps above.

## The Demo

The Demo is the same website for a made-up player, so that people can try it without seeing the Player's Games (see [ADR 0014](adr/0014-demo-without-a-server.md)). It is only files: what the Worker does on the real site happens in the visitor's browser, and what they save stays there. The Fetch button is left out, and Opponent Lookup only knows the made-up opponents. The Walkthrough reads the made-up Games from `demo-games-<month>.json`.

```sh
uv run chess-opening-lab demo          # build it from demo/ into demo-site/ (needs Stockfish, but no token)
python3 -m http.server -d demo-site    # and open http://localhost:8000
```

The `Demo` workflow builds it on every push to `main` and publishes it on GitHub Pages. It only runs in a public repository, and needs one setting there: **Settings → Pages → Source: GitHub Actions**. If that was off during a run, start a new one from the Actions tab, because re-running the old one fails.

`uv run chess-opening-lab demo --make-games 900` replaces the made-up Games and analyses them, which takes about an hour and needs a Lichess token. It also finds new Model Games for them. This is needed when `ANALYSIS_VERSION` is raised.

## The Public Copy

The project has two repositories. All work happens in the private one, `lukaslundblad/chess-analysis`, because its `data` branch holds the Player's Games. After every merge, the `Publish code` workflow adds the new state of `main` as one commit to the public repository, `lukaslundblad/chess-opening-lab` (see [ADR 0019](adr/0019-copy-the-code-to-a-public-repository.md)). It stops without publishing anything if there is a file or folder at the top level that isn't on the list in `.github/scripts/publish-code.sh`, or if someone else has added a commit to the public `main`. A test checks the list on every pull request.

The README may have one block that only the private repository shows, such as the link to the Player's own website. It is between the lines `<!-- private -->` and `<!-- /private -->`, and the workflow leaves it out of the copy. If one of those lines is missing or mistyped, nothing is published. It works in no other file.

A suggestion made in the public repository is therefore brought over to the private one, and comes back with the next copy.

The workflow needs a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for the public repository only, with **Contents: Read and write** and **Workflows: Read and write**, saved in the private repository as the Actions secret `PUBLIC_REPO_TOKEN`. Until then the workflow only says that it isn't set up. The public repository has to start out empty.

## Running it

You need:

1. [uv](https://docs.astral.sh/uv/getting-started/installation/).
2. [Stockfish](https://stockfishchess.org/download/). `analyse` finds it by itself if it is on your `PATH`, in a usual install folder, or unzipped anywhere up to four folders below your Desktop, Downloads or Documents, and remembers where it found it. Otherwise set `STOCKFISH_PATH` or pass `--stockfish <path>`.
3. A free [Lichess API token](https://lichess.org/account/oauth/token/create) (tick no permissions). It is only used to read the Lichess masters database; the Player's own Games come from chess.com. Set it for the terminal you run the commands in:

   ```powershell
   $env:LICHESS_TOKEN = "lip_..."   # PowerShell
   ```

   ```sh
   export LICHESS_TOKEN=lip_...      # bash / zsh
   ```

The nightly job reads the token from the `LICHESS_TOKEN` repository secret instead.

```sh
uv sync
uv run chess-opening-lab sync                     # download the default Player's Games into ./data
uv run chess-opening-lab analyse --limit 100      # analyse up to 100 new Games (add --max-minutes N for a time budget)
uv run chess-opening-lab top-games --max-minutes 20   # top players' games in your openings
uv run chess-opening-lab report                   # write data/REPORT.md, drills/, boards/ and site/
                                                   # (uses Stockfish too when it finds it;
                                                   # --study-minutes N limits the study pages)
uv run chess-opening-lab --player someone sync    # any other chess.com username; also for analyse and report
```

The default Player is `DEFAULT_PLAYER` in `cli.py`.

Games are stored as one JSON Lines file per month in `data/games/<player>/`, analyses in `data/analysis/<player>.jsonl`, and the masters database and Stockfish answers are cached in `data/cache/`. The top players' games are in `data/top-games/`.

## How the code fits together

The four commands in `cli.py` run one after the other, and each one picks up the files the one before it left in the data folder:

```mermaid
flowchart TD
    chesscom([chess.com]) --> sync["<b>sync</b><br>sync.py"]
    sync --> games[("games/")]
    games --> analyse["<b>analyse</b><br>runner.py, transition.py"]
    masters([Lichess masters database]) --> analyse
    stockfish([Stockfish]) --> analyse
    analyse --> analysis[("analysis/")]
    broadcasts([Lichess broadcasts]) --> top["<b>top-games</b><br>top_games.py"]
    stockfish --> top
    top --> pool[("top-games/")]
    pool --> report
    games --> report["<b>report</b><br>report.py, site.py"]
    analysis --> report
    masters --> report
    stockfish --> report
    report --> files[("REPORT.md, drills/, boards/")]
    report --> site[("site/")]
    site --> worker["worker.mjs<br>on Cloudflare"]
    worker --> browser([Browser])
```

The Python modules in `src/chess_opening_lab/`:

| Job | Modules |
|---|---|
| Start a command | `cli.py`; `locate.py` finds Stockfish |
| Lock the website | `site_password.py` makes the Site Password; `worker.mjs` asks for it |
| Fetch and store Games | `sync.py`, `chesscom.py`, `games.py` (what a Game is), `clocks.py` (the times in its PGN), `store.py` |
| Judge each Game | `runner.py` (which Games, for how long), `transition.py` (one Game), `theory.py` (the Book Exit), `endgames.py`, `analysis_store.py` |
| Judge the newest Games for the Walkthrough | `walkthroughs.py` (which Games, and storing them), which starts `judge-games.mjs` (runs the rules of the website's `walkthrough.mjs` with Node) |
| Ask Stockfish and the masters | `engine.py`, `explorer.py`; `offline.py` limits both to their cached answers |
| Work out what to study | `problem_lines.py` (the ranking), `solution.py` (the Solutions), `exit_choice.py`, `ideas.py`, `reasons.py`, `habits.py`, `endgame_report.py`, `recommendations.py`, `strengths.py` (Strengths, Weaknesses, Rules and Style), `frequent_openings.py` (for My openings), `plans.py` (Plans), `lessons.py` (the Lessons), `lost_wins.py` (for Beat the clock), `puzzles.py` (Puzzles), `quick_decisions.py` (Quick Decisions), `week.py` (the Week in Short), `clock_use.py` and `clock_page.py` (Clock Use), `line_reasons.py` (the Reasons in Practice) |
| Find top players' games | `top_games.py` (the nightly step, and the files for the website), `watches.py` (the Watches), `broadcasts.py` (Lichess's broadcasts), `model_games.py` (storing and picking the Model Games), `model_look.py` (Stockfish's look at one), `model_compare.py` (the Player's own Games against it), `model_comments.py` (the comments), `role_models.py` (the Role Models), `top_moves.py` (the Move Trees), `plan_differences.py` (the Plan Differences) |
| Read what the Player stored on the website | `site_storage.py` |
| Write the report and website | `report.py`, `recommendations_page.py` (the Explore tab), `strengths_page.py` (the Strengths tab), `solution_part.py` (*How to solve it* on a study page), `ideas_part.py` (the Main Ideas block both use), `study.py` (links, drill files and the marked moves the Previews read), `boards.py`, `site_data.py` (the records the website filters), `named_lines.py` (the positions behind the names of openings), `site.py` |
| Make the Demo | `demo.py` (its website, from the files in `demo/`), `demo_games.py` (the made-up Games) |
| Shared by most of them | `positions.py`: when two positions are the same, and the expected score of an Evaluation |

The website's own files in `src/chess_opening_lab/web/`:

| Page | Files |
|---|---|
| Every page | `nav.js`, `preview.mjs` (the Previews), which loads `board.mjs` (draws a board) and `chess.mjs` (the chess.js library) at the first one. The pages that draw themselves again after a change use `focus.mjs`, which keeps the keyboard's place and speaks to screen readers |
| The report's overview | `app.js`, which filters and ranks the Games in `games.json` |
| My openings | `openings.mjs` (the page), `openings-model.mjs` (its rules), `openings-list.mjs` (the list and the Answer Sheet), `opponent.mjs` (Opponent Lookup, and reading games from chess.com), `line-reasons.mjs` (the Reasons in Practice), `line-finder.mjs` (the Line Finder), `openings-search.mjs`, `openings-paste.mjs` (reading what was copied from chess.com), `openings-frequent.mjs` (adding the Frequent Openings), `engine.mjs` (the Evaluation bar), `board-input.mjs` (moving the pieces), `line-practice.mjs` (Practice), `trial.mjs` (Trials), `explain.mjs` (why a move is good or bad, and the Position Points), `reasons.mjs` (the Reasons of `reasons.py`, for the browser), `lessons.mjs` (the Lessons), `practice-log.mjs` (the Practice Log), `main-moves.mjs` (Main Moves and Surprises), and the shared `board.mjs` and `chess.mjs` |
| Strengths | `strengths.css` (the page itself is written by `strengths_page.py`); its Practise buttons open `openings.mjs`; `opening-map.mjs` (the Opening Map) |
| Walk through a game | `walkthrough-page.mjs` (the page), `walkthrough.mjs` (its rules, and the questions to Stockfish), `walkthrough-view.mjs` (its HTML), `walkthrough-store.mjs` (the ones that are judged already); it reads the Games with `opponent.mjs` and asks Stockfish with `lost-win.mjs` |
| Favourites | `favourites-page.mjs` (the page), `favourites.mjs` (the star button, which the overview and the Walkthrough load too); the rows of the list come from `walkthrough-view.mjs` |
| Top players' games | `top-games.mjs` (the page), `model-game.mjs` (going through one, also in Today), `showing.mjs` (letting one play by itself), `model-pgn.mjs` (saving one as a file), `top-moves.mjs` (exploring a Move Tree), `sparring.mjs` (Sparring), `watches.mjs` (the rules of the Watches, and the game for Today); the chart and the list of moves come from `walkthrough-view.mjs` |
| Practise | `practise.mjs` (the page), `today.mjs` (what Today picks), `clock-exercise.mjs` (Beat the clock) with `lost-win.mjs` (its rules, and Stockfish as the opponent), `puzzle-exercise.mjs` (Puzzles), `quick-round.mjs` (Quick moves), `speed-round.mjs` (the Speed Round), `listening.mjs` (Listen to a line), `line-check.mjs` (comparing Games with the lines) and `line-pages.mjs` (its two lists), `html.mjs` (small pieces of HTML), and the files it shares with My openings: `line-practice.mjs`, `trial.mjs`, `explain.mjs`, `reasons.mjs`, `move-judge.mjs` (whether another move is good too), `lessons.mjs`, `practice-log.mjs`, `main-moves.mjs`, `board-input.mjs`, `openings-frequent.mjs`, `openings-model.mjs`, `engine.mjs`, `board.mjs` and `chess.mjs` |
| The Demo | `demo.js` (first on every page: sets the date and catches the requests to the Worker), `demo-api.mjs` (answers them in the browser, with the storage from `worker.mjs`) |
| Behind the pages | `worker.mjs`: asks for the Site Password, serves the site, tells the browser what may run on it, runs the Fetch button and stores the Saved Openings, the Practice Log, the Main Moves, the Favourites and the Watches |

Before changing something, know what else it reaches:

- **What the Worker answers** (`worker.mjs`): the Demo runs its `OpeningsStore` in the browser, and `demo-api.mjs` has its own answers for the rest.
- **How a Game is judged** (`GameAnalysis` in `transition.py`): the stored analyses, the Problem Line ranking, the Endgames, the report and the website's records all read it. Raise `ANALYSIS_VERSION` when the judgement changes, and `analyse` works through every Game again.
- **How Problem Lines, Gifts or Endgames are ranked** (`problem_lines.py`, `endgame_report.py`): `app.js` has the same rules for filtered Games, so change both. `tests/test_web.py` fails if they differ.
- **What a page draws again**: draw it with `redraw` from `focus.mjs`, or the keyboard loses its place.
- **What a Game is** (`games.py`): most of the other modules use it, and the Games already stored have its shape.
- **How Practice reads its lines** (`openings.mjs`): the Strengths page writes `practice.json` in the shape of Saved Openings, and each study page a `line-<id>.json`, so change them together. `lessons.json` is read by `lessons.mjs`, which finds a line's Lesson by its colour and moves.
- **What a Watch is** (`watches.py`): the page has the same rules for which ones there are and what they are called in `watches.mjs`, so change both.
- **How Games are fetched** (`sync_games` in `sync.py`): only `cli.py` calls it, so a change stays between chess.com and `games/`.
- **What a page may load** (`CONTENT_POLICY` in `worker.mjs`): the browser refuses inline scripts, inline event handlers and files from hosts that aren't in it. The Demo doesn't have this, so try a change like that on a [local copy](load-test.md#running-it-again) too (see [ADR 0020](adr/0020-browser-runs-only-the-sites-own-files.md)).

To dig further, ask Claude with the [Graphify](https://app.graphify.com) connector turned on, for example "what would break if I change `rank_problem_lines`?". Graphify keeps a graph of which code uses which, built from `main`, and this map was drawn with it. It is optional, and its free plan is enough. The graph can be a little behind `main`, and it can't see links that aren't in the code itself, such as the ranking rules that `app.js` repeats.

## Development

```sh
uv run pytest            # tests
uv run ruff check .      # lint
uv run ruff format .     # format
uv run mypy              # type check (strict)
node --test "tests/js/*.test.*"   # the website's script and Worker
```

CI runs all five and the [Browser Tests](#browser-tests) on every pull request. The Python tests also need Node, because they check that the website's script ranks Games exactly like the report.

Every Monday, and when a library changes, the `Known problems` workflow asks [OSV](https://osv.dev/) whether a library has a Known Problem. It covers the Python libraries in `uv.lock`, what the Browser Tests install, and the copies of Stockfish.js and chess.js in `web/`, whose versions are in `.github/scripts/known_problems.py`: change them there together with the files. When it fails, GitHub emails the person who last changed its schedule. The fix is to update the library, with `uv lock --upgrade-package <name>` for a Python one. The [security review](security-review.md) says what else protects the website.

The [load test](load-test.md) in `tests/load/` is run by hand, against a copy of the website on your own computer. CI only checks that it works. After a change to the Worker or to what the pages load, it shows whether the website still holds up. If you run it again, update its results.

### Browser tests

The Browser Tests in `tests/browser/` open the [Demo](#the-demo) in Chromium with [Playwright](https://playwright.dev/), once at computer size and once as a phone, and use it like a visitor: they open every page, filter the report, write down an opening, practise it, try other moves in it, choose a Main Move and walk through a Game with Stockfish. A test also fails when a script stops with an error, a file is missing, a page is wider than the screen, or the Demo asks another website for anything. They also check that the pages work with only a keyboard, and that [axe-core](https://github.com/dequelabs/axe-core) finds nothing that shuts people out. What that check found, and how fast the pages are on a phone, is in [Accessibility and speed](accessibility-and-speed.md).

```sh
uv run chess-opening-lab demo              # build the Demo into demo-site/, about a minute
cd tests/browser
npm ci                                     # once
npx playwright install chromium            # once
npx playwright test                        # all of them, or add --project phone
```

Build the Demo again after changing anything in `src/`, because the tests use what is in `demo-site/`. When one fails in CI, the run's page on GitHub has a `browser-tests` file at the bottom, with a picture of the page at that moment. They cover the Demo, so not the Worker's own parts: the Site Password and the Fetch button. Chromium also isn't Safari, so a fault that only an iPhone has can still get through.
