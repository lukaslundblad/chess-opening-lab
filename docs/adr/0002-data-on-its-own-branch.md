# Downloaded Games and reports live on a separate `data` branch

The nightly job must keep the Player's Games between runs, and it must be free, so it commits them back to this repository. They go to an orphan `data` branch instead of `main` so that `main` holds only code and docs and its history is not buried under a commit every night. We considered GitHub Actions caches (rejected: evicted after a week of no use, so history could be lost) and committing to `main` (rejected: noisy history on a portfolio repo).
