# The code is copied to a public repository, and developed in the private one

The project is a portfolio piece, so its code should be public. But GitHub makes a whole repository public or none of it, and the `data` branch here holds the Player's Games, their opponents' usernames and what the website is deployed from. The old history also has some of it.

So this repository stays private and is the only one anybody works in. After every merge, a workflow adds the files on `main` as one commit to the Public Copy. The commit has the same author, date and subject, but none of the history here, so nothing that was removed long ago can be found there.

The copy runs without anyone looking, so it stops when it isn't sure. Only listed files and folders at the top level may be published, and it never forces or overwrites a commit that it didn't make. A change that someone suggests in the public repository has to be brought over here first.

## Considered options

- Making this repository public: rejected, because it would show the `data` branch and the old history.
- Moving the data to a private repository and making this one public: rejected, because the nightly job, the Fetch button and Cloudflare's deploys would all have to be moved, and the history would have to be rewritten.
- Copying the history too: rejected, because the old commits hold a real opponent's name.
