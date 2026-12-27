# The Worker tells the browser to run only the website's own files

The pages show text that others have written, such as opponents' usernames and what the Player pastes from chess.com. All of it is escaped, and [tests with hostile text](../security-review.md) found no gap. But there are many places to escape in, and one that is forgotten in a later change would let that text run as code on the Player's website, logged in as the Player.

So the Worker sends a Content-Security-Policy with every answer. The browser then runs scripts only from the website's own files, never from the page itself, and doesn't let other websites show these pages inside theirs. The Worker also refuses changes that a browser says come from another website, although the cookie's `SameSite=Lax` already stops those.

This has a price for whoever changes the website: scripts written into a page, event handlers such as `onclick="…"`, and files from another host don't work on the real website. They would work in the Demo, because GitHub Pages can't send such headers, so the mistake would only show up later. The tests in `tests/test_site.py` look for inline scripts and handlers to catch it earlier.

Styles inside the pages stay allowed, because every page has its own and the boards and charts set sizes that way.

## Considered options

- The policy in a `<meta>` tag: it would cover the Demo too. Rejected, because it can't forbid other websites from framing a page, and the login page and the answers of the API would need headers anyway.
- A `_headers` file for Cloudflare: rejected, because it only covers files, and the Worker makes the login page itself.
