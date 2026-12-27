# Security review

The website's login, and everything that saves something, was reviewed and attacked on 27 December 2026 (Swedish time). No way past the Site Password was found, and no way to run foreign code on the pages. The review led to extra layers of protection, listed [below](#what-was-added).

The attacks ran against a copy of the website on one computer, with the Demo's made-up Games. Cloudflare's, GitHub's and chess.com's own services were not tested.

## What was tried

| Attack | Result |
|---|---|
| Opening files, the storage and the API without logging in: odd addresses such as `//games.json` and `/%2e%2e/worker.mjs`, 7 other request methods, and changed headers | Always the login page or a refusal |
| Cookies that are made up, expired or signed with another key, and the password's hash in the wrong places | Refused |
| Using the login to send the Player on to another website | It always stays on this one |
| Names of openings, lines and Variations, Notes, opponents' and top players' names, comments, PGNs and web addresses with code in them, on more than 75 pages and views in Chromium | Shown as plain text. No code ran |
| Broken, very deep or far too large data sent to the storage | Refused |
| Saving on top of a newer version | Refused (also tested with many devices at once in the [load test](load-test.md)) |
| Looking for the password's hash and tokens in the code and its history on `main` | None there |
| Comparing the copied Stockfish.js and chess.js with the packages on npm | The same code |

## What was added

- **Only the website's own scripts run.** The browser is told to refuse any other, so a mistake in a later change can't easily become a hole. Other websites can't show these pages inside theirs either (see [ADR 0020](adr/0020-browser-runs-only-the-sites-own-files.md)).
- **Changes from other websites are refused by the Worker too.** The login cookie already kept them out, so this is a second lock.
- **The login reads at most 4 KB.** Before, it read whatever it was sent, up to Cloudflare's own limit.
- **Games from Lichess's files have to come with an address on lichess.org,** because the website links to it.
- **Every Monday, a check looks for Known Problems** in the libraries, including the two copied into the website. It asks [OSV](https://osv.dev/), a free public database, and fails when there is one, so that GitHub sends an email.

## What is accepted

- **Guesses of the password aren't counted.** It is always made by the program with 100 random bits, so guessing it isn't realistic (see [ADR 0016](adr/0016-site-password-in-the-worker.md)).
- **Anyone can use up the day's free requests,** which takes the website offline until midnight UTC. Nothing is lost or shown by that. Preventing it takes a domain of its own.
- **A device stays logged in for 180 days.** If one is lost, a [new Site Password](how-it-works.md#publishing-the-website) logs out every device.
- **The password's hash opens the website too.** It is only on the private `data` branch, together with the Games it protects.
- **The Demo doesn't have the extra protection,** because GitHub Pages can't send it. It has no login and nothing private, and what a visitor saves stays in their browser.
- **GitHub's and Astral's build steps are used by version number,** such as `actions/checkout@v6`, so they get fixes by themselves but have to be trusted.

## Limits

This review was made with Claude, an AI, as part of building the project, and not by an outside expert. Only Chromium was used, and new code needs a new look. Found something? Please [report it privately](https://github.com/lukaslundblad/chess-opening-lab/security) if that page offers it, and otherwise open an issue that only asks for contact, without the details.
