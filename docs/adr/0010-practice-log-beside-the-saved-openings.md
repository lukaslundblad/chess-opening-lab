# The Practice Log is kept in the Durable Object, one entry per move order

Today can only bring a line back just before it is forgotten if the site remembers how Practice went. The Player practises on a phone and a computer, so the browser's own storage isn't enough.

The log goes into the Durable Object that already holds the Saved Openings ([ADR 0006](0006-saved-openings-in-a-durable-object.md)), under its own keys and its own address, `/api/practice`. It needs no new storage, and it can never overwrite an opening.

An entry belongs to a colour and a move order, and not to a Saved Line's id. The same line is then known wherever it appears: in a Saved Opening, in a Frequent Opening that the next report makes again, or as a Rule. The price is that a line made longer starts as new.

The page works out the new entry and the Worker only checks and stores it. If two devices practise the same line at the same moment, the last one wins. For one Player that is harmless.

## Considered options

- A result per attempt, with the level worked out from the whole list: rejected, because it grows without end and nothing needs the history.
- Storing the results in the Saved Opening: rejected, because Frequent Openings aren't stored, and every Practice would be a new version of the opening.
