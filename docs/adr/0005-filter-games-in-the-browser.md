# The website filters Games in the browser, and a Worker starts fetches

The Player wants to pick a Period (the last day, 3, 5 or 7 days, 1, 3 or 6 months, a year, or any single date) and type any Opening, together, and see only those Games and their statistics. They also want a button to fetch Games played since the last fetch. The site is static files on Cloudflare (see [ADR 0003](0003-website-on-cloudflare.md)) and must stay free.

So the report writes one small record per Game into `site/games.json`, and `app.js` on the overview page filters them and recomputes the Problem Lines, Games, Gifts and Endgames tables in the browser. Everything slow is built beforehand: every Line with at least three Own Exits, or one in the last year, gets its own study page, built from all of the Player's Games in that Line, the best-ranked Problem Lines first within a nightly time budget (Stockfish's answers are cached, so pages already built cost almost nothing the next night). The grouping rules now exist twice, in Python for `REPORT.md` and the study pages and in JavaScript for the overview, so a test runs the page's script with Node on random Games and checks that both give the same rankings. Strengths are shown only on the overview, so their rules exist only in JavaScript, on top of those shared groups.

The Fetch button calls `/api/fetch-games` on the same Cloudflare Worker that serves the site. The Worker starts the nightly workflow with `quick` set (fetch, analyse the newest Games for a few minutes, rebuild the site) using a fine-grained GitHub token stored as a Cloudflare secret, so the token is never in the page. Two more endpoints count the Games waiting on chess.com's public API and report the run's steps for the page's progress bar. It refuses to start a run while one is going or within ten minutes of the last one, because anyone who knows the address could press the button and the repository's free Actions minutes are limited.

## Considered options

- A static page per Period, built by Python: rejected, because "any date" and "any Opening" together would need thousands of pages.
- A server or database: rejected, because it would cost money or add a service to look after.
- Fetching from chess.com and running Stockfish (WebAssembly) in the browser: rejected, because the analysis would be lost when the tab closes and would differ from the nightly analysis.
- A GitHub token inside the page: rejected, because anyone who opens the page could read it.
