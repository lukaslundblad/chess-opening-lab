# Practice starts where the Player's own moves end

Today asked the Player to practise lines such as 1.d4 d5 2.c4 e6 3.Nf3, and they asked what that was even for. The reason is how Frequent Openings are made ([ADR 0008](0008-frequent-openings-are-added-by-the-page.md)): a line goes on while at least 5 Games share it and the Player's moves hold up. Everything in it is a move the Player already plays well, and it stops exactly where the difficult part begins. Practising it could teach nothing.

So Practice now asks for a Lesson. It is worked out by the nightly report from the same line: it starts after the moves the Player knows, follows what opponents really play there, and gives the best answer with its Reasons and with what the Player usually played instead. A new Lesson is shown before it is asked for, because nobody can remember a move they were never told.

The Frequent Openings themselves stay as they are. They say what the Player does play, and the Answer Sheet, the Missing Answers and "Did you follow your lines?" all depend on that. A Saved Line is the Player's own choice, so a Lesson never contradicts one, and only adds moves after its end.

Among the good answers, the Player's own usual move comes first, then the one masters play most, then Stockfish's. That leaves less to learn, and human moves before computer moves.

A Lesson of a frequent line is stored in the Practice Log ([ADR 0010](0010-practice-log-beside-the-saved-openings.md)) under the first position it asks about, not its moves. Different move orders then share one entry, and it survives when new Games change the later replies. The price is that such a change can ask for a move the Player hasn't seen, which then simply comes back the next day. Results stored for the bare frequent lines before this are no longer used.

## Considered options

- Hiding the short lines: rejected, because long frequent lines are just as well known, and the positions after them are the ones worth learning.
- Making the Frequent Openings longer: rejected, because moves the Player has never played would then count as theirs everywhere else.
- Working the Lessons out in the browser: rejected, because comparing several moves in a few hundred positions takes minutes on a phone, and the masters database needs a token.
