# Saved Openings are stored in a Durable Object behind the Worker

The Player wants to write down their own openings on the website and refresh their memory from any device. Everything else on the site is generated every night from Games, so this is the first data that exists only because the Player typed it, and the site had nowhere to put it.

The Worker that already serves the site (see [ADR 0003](0003-website-on-cloudflare.md)) now exports a Durable Object class, `OpeningsStore`. One instance holds every Saved Opening and answers `/api/openings`. SQLite-backed Durable Objects are on Cloudflare's free plan, with limits far above what one Player can use, and `wrangler deploy` creates the storage by itself, so there is nothing to set up. Each Saved Opening carries a version number, and a save made on top of an old version is refused, so a forgotten tab can't undo newer work.

Without a Site Password (see [ADR 0016](0016-site-password-in-the-worker.md)), anyone who knows the address can also change the Saved Openings. The Player accepts the same for the Fetch button. The Worker limits sizes and accepts only well-formed data, a PGN download works as a backup.

The board needs the rules of chess in the browser. The page ships an unchanged copy of chess.js (BSD licence) as `web/chess.mjs`, so there is no build step and no request to another host.

This is hard to reverse: a Worker deployed with this storage can't be rolled back to a version from before it, and removing the class from the config deletes the data.

## Considered options

- The browser's own storage: rejected, because it stays on one device and disappears when the browser's data is cleared.
- Files on the `data` branch, committed by the Worker: rejected, because the GitHub token would need write access to the repository, every save would redeploy the site, and it would collide with the nightly push.
- Cloudflare KV: rejected, because a change can take a minute to show on another device, and it can't refuse a save on top of an old version.
- Links to Lichess studies: rejected, because the Player wants the lines on this site.
