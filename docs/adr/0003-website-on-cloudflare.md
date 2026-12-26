# The website is published by Cloudflare from the `data` branch

The Player wants to read the analysis on a website instead of running commands. The repository with the Player's Games is private, and GitHub Pages only serves public repositories on the free plan. So the nightly job writes a static site into `site/` on the `data` branch, together with a `wrangler.jsonc`, and a Cloudflare Worker connected to the repository through Cloudflare's GitHub integration deploys that folder as static assets on every push. It is free, and needs no secrets in the repository. [ADR 0005](0005-filter-games-in-the-browser.md) adds a small Worker script in front of the files, for the Fetch button. The pages carry `noindex`; a Site Password limits access to the Player (see [ADR 0016](0016-site-password-in-the-worker.md)).

## Considered options

- GitHub Pages: rejected, because it would mean making the repository public, with the Player's Games in it. The Demo is there, because its Games are made up (see [ADR 0014](0014-demo-without-a-server.md)).
- Cloudflare Pages: works the same way; a Worker with static assets was used because that is what Cloudflare's dashboard now sets up by default.
- Only `REPORT.md` on GitHub: rejected as the main view, because it is a plain page; it stays as a fallback.
