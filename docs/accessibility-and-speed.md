# Accessibility and speed

On 27 December 2026 the website was checked for three things: whether it works with only a keyboard, whether its text can be read by people with weak eyesight, and how fast it opens on an ordinary phone. The faults that were found are fixed, and the [Browser Tests](how-it-works.md#browser-tests) look for them before every merge. The checks used the [Demo](how-it-works.md#the-demo), which is the same website with made-up Games.

## The scores

[Lighthouse](https://developer.chrome.com/docs/lighthouse/overview), Google's tool for checking websites, gives points from 0 to 100, here as before the fixes → after them, on a phone:

| Page | Performance | Accessibility | Best practices | SEO |
|---|---:|---:|---:|---:|
| Report | 75 → 100 | 100 → 100 | 96 → 100 | 90 → 100 |
| Strengths | 99 → 100 | 100 → 100 | 96 → 100 | 91 → 100 |
| My openings | 99 → 99 | 100 → 100 | 96 → 100 | 90 → 100 |
| Practise | 99 → 99 | 100 → 100 | 96 → 100 | 90 → 100 |
| Explore | 99 → 100 | 100 → 100 | 96 → 100 | 91 → 100 |
| Walkthrough | 99 → 100 | 100 → 100 | 96 → 100 | 90 → 100 |
| Opening Map | 99 → 100 | 95 → 100 | 96 → 100 | 90 → 100 |
| Study page | 99 → 100 | 98 → 100 | 96 → 100 | 91 → 100 |

The pages *Top players' games* and *Your clock* were added after these measurements, and Practise and the Walkthrough got more to show. They were measured again after that, with only the results after the fixes. Practise got 98 for performance and 100 on the others, and the other three pages 100 on all four.

Accessibility was at 100 on most pages from the start, although the exercises were hard to use with a keyboard. An automatic check can't notice that, so the keyboard was also tried by hand-written steps, described below.

The SEO points are for the Demo, which is there to be found. The Player's own website asks search engines to stay away, so it would get fewer.

## Speed on a phone

The middle one of five visits to each page, before → after. The connection is a slow 4G (1.6 Mbit/s, 150 ms delay) and the processor four times slower than the computer's.

| Page | First text | Ready to use | Moved while loading | Downloaded |
|---|---:|---:|---:|---:|
| Report | 0.5 → 0.5 s | 1.2 → 0.9 s | 0.99 → 0.02 | 75 → 76 kB |
| Strengths | 0.5 → 0.6 s | 0.6 → 0.6 s | 0.04 → 0.00 | 84 → 84 kB |
| My openings | 0.5 → 0.5 s | 2.0 → 1.9 s | 0.03 → 0.01 | 128 → 132 kB |
| Practise | 0.5 → 0.5 s | 2.2 → 2.0 s | 0.05 → 0.02 | 183 → 186 kB |
| Explore | 0.5 → 0.6 s | 0.5 → 0.6 s | 0.04 → 0.00 | 80 → 81 kB |
| Walkthrough | 0.5 → 0.5 s | 2.4 → 2.2 s | 0.03 → 0.01 | 162 → 165 kB |
| Opening Map | 0.5 → 0.5 s | 1.5 → 1.3 s | 0.03 → 0.00 | 121 → 124 kB |
| Study page | 0.5 → 0.6 s | 0.5 → 0.6 s | 0.12 → 0.02 | 49 → 49 kB |

Measured again with what was added later:

| Page | First text | Ready to use | Moved while loading | Downloaded |
|---|---:|---:|---:|---:|
| Practise | 0.5 s | 2.4 s | 0.02 | 228 kB |
| Walkthrough | 0.5 s | 2.3 s | 0.01 | 185 kB |
| Top players' games | 0.5 s | 1.8 s | 0.01 | 147 kB |
| Your clock | 0.5 s | 0.5 s | 0.00 | 35 kB |

"Ready to use" is when the page's main content is there, such as the first table of the report. "Moved while loading" is Google's [Cumulative Layout Shift](https://web.dev/articles/cls), where less than 0.1 is good.

- **The report jumped while it loaded.** Its headings were shown first and pushed down when the Games arrived. Now the sections appear together with their content.
- **Every page waited for Google's font.** The font is now one of the website's own files, so no page asks another website for it. Until it arrives, the text has a font that takes the same room.
- **Scripts were found one after the other.** A page now names all the scripts it needs at the top, so the browser fetches them together.
- **Practise kept the phone busy** for about half a second while it chose today's lines, and couldn't react to a tap meanwhile. The longest such stop is now about 0.15 seconds.

The time to the first text didn't get better, and differences of 0.1 seconds are within what two runs can differ.

## With only a keyboard

Each fault was found by pressing keys on the page and looking at where the keyboard was afterwards.

- **The keyboard lost its place.** After nearly every button on My openings, Practise, the Walkthrough, the Opening Map and the top players' games, Tab started from the top of the page again, because the page had been drawn again. Now the place is kept. When the button is gone, it goes to what replaced it: the page's title, the first field of a form, or "Keep it" when something is about to be deleted.
- **A board took 64 presses of Tab to get past.** Now it takes one. The arrow keys move between the squares, and Enter picks up a piece and puts it down.
- **Previews needed a mouse.** Now Tab stops at the first move of each table, list or paragraph, the left and right arrow keys go through the others, and Escape takes the Preview away.
- **Wide tables couldn't be scrolled** on a narrow screen without a mouse or finger. Now they can, with the arrow keys.
- The first stop on every page skips the tabs, and what the keyboard is on has a clear white outline.

## For screen readers and weak eyesight

- **Colours.** The text on every page already had enough contrast against its background, except for the letters and numbers along the dark squares of a board: 2.3 to 1, where [WCAG](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) asks for 4.5. They are now 6.2 to 1. The frames of text fields and the mark around a hinted piece were also hard to see, and are clearer.
- **Boards say their position in words**, and a square says which piece is on it and whether the chosen piece can move there. The moves that are played and the messages under a board are read aloud.
- **Low blocks on the Opening Map** were too small for a finger. Those under 24 pixels are now only shown, and can be pressed after going to the move before them.
- The headings on study pages no longer skip a level, and the pages that hide their title on a phone still have it for screen readers.

[axe-core](https://github.com/dequelabs/axe-core), which checks a page against the rules in WCAG 2.2 at levels A and AA and its own advice, now finds nothing on the 30 pages and exercises it is run on, at computer and phone size.

## What this doesn't show

- No real screen reader was used, such as VoiceOver on an iPhone, and no person with a disability has tried the website. Automatic checks only find a part of what can be wrong.
- The phone was simulated in Chromium. Safari on an iPhone was not tested.
- The files came from the same computer, so the real distance to a server isn't in the times.
- A real player has more Games than the Demo, so the report, Practise and the Opening Map have more to download and take longer than here.
- Playing a line against the clock and Quick moves are timed by design, and *Listen to a line* needs sound.

## How it was done

| | |
|---|---|
| Date | 27 December 2026, 00:25 UTC for the results after the fixes, and 06:25 UTC for what was added later |
| Computer | A cloud machine with 4 processor cores (Intel Xeon, 2.10 GHz) |
| Tools | Lighthouse 13.9.1, axe-core 4.14.1, Playwright 1.63.0 with Chromium 159 |
| Server | On the same computer, compressed and over HTTP/2, as on GitHub Pages |

To measure the scores and the speed again, build the Demo and run the script, which takes about five minutes and prints both tables:

```sh
uv run chess-opening-lab demo
cd tests/browser
npm ci
npx playwright install chromium
node speed-test.mjs --lighthouse
```

The keyboard steps and axe-core are in `tests/browser/accessibility.spec.mjs`, and run with the other Browser Tests. The times are not part of them, because they depend on the computer. If you measure again, update the tables here.
