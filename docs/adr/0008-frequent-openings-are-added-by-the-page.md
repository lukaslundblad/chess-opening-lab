# Frequent Openings are added by the page, and stored only once the Player changes them

The Player wants the openings they play often, and play soundly, to be in My openings without saving them by hand. Until now everything there was typed by the Player (see [ADR 0006](0006-saved-openings-in-a-durable-object.md)), and that data must never be overwritten by something worked out from Games.

So the report writes the Frequent Openings to `frequent-openings.json`, and the page puts them next to the Saved Openings when it loads. Lines a Saved Opening already covers are left out. Nothing is stored until the Player changes one: then the whole opening is saved under its fixed id (`games-…`), and later frequent lines are still added to it on the page. What the Player deletes is remembered in the same Durable Object, as ids and lines, because the next report would otherwise bring it back.

The price is that a Frequent Opening the Player never touched changes, or disappears, when their Games do. That is wanted: it shows what they play now.

"Soundly" is judged move by move, in the same position (see [ADR 0004](0004-judge-moves-in-the-same-position.md)), and not by results or by how the Transition went. A Line can be sound and still a Problem Line, and those are the ones most worth practising.

## Considered options

- The nightly job saves them through `/api/openings`: rejected, because it would write into the Player's own data, race with an open page, and need every old automatic line cleaned up when the Games change.
- A button that saves the Player's frequent lines: rejected, because the Player asked for it to happen by itself, and the search already offers this.
- Adding the lines to the Player's own openings: rejected, because an opening such as "French Attack" is one chosen system, and the Player decides what is in it.
