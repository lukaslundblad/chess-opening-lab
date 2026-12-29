# Working on this repo

- Read `CONTEXT.md` before naming anything, and use its terms in code, docs and reports. Add or sharpen a term there in the same change that introduces the concept.
- Record decisions that are hard to reverse, surprising, and the result of a real trade-off as ADRs in `docs/adr/`.
- Every change keeps the README and other docs true. Never leave cleanup for later.
- Every change comes with tests, and the checks must pass before it is pushed.
- Nothing may cost money to run: no paid APIs or hosting.
- Everything on `main` is copied to the Public Copy, except the block between `<!-- private -->` and `<!-- /private -->` in the README, so never commit the Player's data, other people's usernames or anything secret. A new file or folder at the top level has to be listed in `.github/scripts/publish-code.sh`.
