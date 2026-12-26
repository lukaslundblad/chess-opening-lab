# A Site Password in the Worker locks the website

The website had no login, so anyone who knew its address could read the Player's Games and opponents, and change what is stored. The code is about to become public, with a Demo beside it, so the real website has to be for the Player alone.

The Worker now answers nothing but a login page until the Site Password is typed. That covers every file, because hiding things on the page would leave `games.json` open to download. A login gives a signed cookie for 180 days.

Only the password's hash is kept, in `login.json` on the private `data` branch, and the report writes it into the Worker's config. So nothing has to be set up in Cloudflare or GitHub, and a new password is one commit. That has two consequences:

- The hash opens the site as well: the cookies are signed with it, and the nightly job sends it to read the Saved Openings and the Main Moves. That gives nothing away, because the same branch holds the Games. But the `data` branch, and so the repository it is in, can never become public.
- The hash is a fast one, because the free plan allows 10 ms of computing per request, and guesses aren't counted. So the password is always made by the `password` command, with 100 random bits, and never chosen.

Without `login.json` the site is open, as before, so a copy of the project works before it is set up. A `login.json` that can't be read stops the report instead of opening the site.

The price is that every file counts against the free plan's 100,000 Worker requests a day, where files alone are unlimited. One Player stays far below that.

## Considered options

- Cloudflare Access: rejected, because it first asks for a Zero Trust subscription with payment details, even on its free plan.
- The password as a secret in Cloudflare and in GitHub: rejected, because the Player would have to set the same one in two places.
