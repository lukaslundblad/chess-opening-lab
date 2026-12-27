# Load test

The website was load tested on 27 December 2026 (Swedish time), with up to 250 simulated visitors at once. No request failed, and nothing that was saved got lost. The heavy test ran against a copy of the website on one computer, and the live website only got a small check, for the reasons [below](#why-the-live-website-only-gets-a-small-check).

## What was found

- **No failures.** The heavy test sent 156,811 timed requests in about six and a half minutes, and every one got the answer it should.
- **Many visitors make it slower, but don't break it.** From 50 visitors on, the copy answered about as many requests a second as it could, and more visitors only waited longer. With 250 opening the report over and over without a pause, 95% of the answers came within 1.9 seconds.
- **Saving is safe under load.** When 50 devices saved the same Saved Opening at the same moment, exactly one won and the other 49 were told that it had changed, 20 times out of 20. When 1,000 exercises were saved in the Practice Log at once, all 1,000 were there afterwards.
- **The Site Password holds under load.** 7,876 requests without it, from 100 visitors at once, all got the login page or a refusal.
- **A full Practice Log is the slowest part.** With its maximum of 5,000 entries, reading it managed about 95 requests a second, and saving in it about 150, against about 400 when it is nearly empty.
- **The live website answered all 100 requests**, half of them within 42 ms and 95% within 64 ms.

## What limits the live website

The first limit it would meet is the free plan's daily quota, and not its speed. Cloudflare allows [100,000 Worker requests a day](https://developers.cloudflare.com/workers/platform/limits/), and behind the Site Password every file counts as one. Counted in a real browser, opening the report took 7 requests, My openings 35 and Practise 40. The font and the icon have since become files of the website, and My openings and Practise have one more script. Practise also got top players' games and Quick moves in Today, with about fourteen more files. So it is now 9, 38 and about 57. A second visit takes as many, because the browser asks whether each file has changed. So one day has room for opening Practise about 1,700 times or the report about 11,000 times. After that, the website [answers with an error](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) until midnight UTC.

The storage has [a quota of its own](https://developers.cloudflare.com/durable-objects/platform/pricing/): 5 million rows read a day. Every time the Practice Log is read or saved to, all of it is read. If each entry counts as one row, a full log of 5,000 entries would use that up after about 1,000 readings and saves in a day. This is worked out from Cloudflare's documentation, not measured.

Both are far more than one Player uses.

## Why the live website only gets a small check

The heavy test alone sends more requests than the free plan allows in a day. Against the live website it would have taken it offline until midnight UTC, and the nightly job couldn't have read the Saved Openings from it either. Cloudflare's documentation was checked first. It [allows simulated attacks on your own properties without asking](https://developers.cloudflare.com/ddos-protection/reference/simulate-ddos-attack/), but no page found there has rules for ordinary load tests, or for a `workers.dev` address like this one.

So the live check is fixed at 100 requests for the login page, one at a time with a pause between them, and it stops at the first answer that is anything else. That is 0.1% of a day's quota. It shows how fast the live website answers one visitor, not how many it can take. The Demo is left out, because it runs on GitHub Pages, which is GitHub's shared service.

## How it was done

| | |
|---|---|
| Heavy test | 26 December 2026, 23:22 to 23:29 UTC |
| Live check | 26 December 2026, 23:22 UTC |
| Computer | A cloud machine with 4 processor cores (Intel Xeon, 2.10 GHz), 15 GB of memory, Ubuntu 24.04 and Node 22.24.0. The website and the simulated visitors shared it. |
| Server for the copy | `wrangler dev` 4.177.0, which runs Cloudflare's own Worker runtime |
| Website in the copy | The real pages, Worker, storage and login, with the Demo's made-up Games |
| Live check sent from | The same machine, through a proxy. The Cloudflare data centre that answered was near Washington, D.C. (`IAD`). |

A simulated visitor sends its next request as soon as the last one is answered, and never stops to read. It therefore does the work of many real visitors. A page is opened like a browser does it: first the page, then its files, six at a time. Each row below ran for 10 seconds, and a request counts as failed if the answer has another status than it should, or takes longer than 30 seconds.

Keep in mind when reading the numbers:

- They belong to this one computer. Cloudflare spreads visitors over many machines, but each storage object runs in one place, so the copy says more about what breaks than about how fast the live website is.
- `wrangler dev` is made for development. It adds work of its own to every request, and doesn't enforce the free plan's limits, such as 10 ms of computing per request.
- The made-up Games are fewer than a real player's, so the files with Games are smaller than on a real website.
- Nothing that contacts chess.com or GitHub was tested: the Fetch button, the count of new Games, and Opponent Lookup.

## Results

### The live website

One visitor asking for the login page, 100 times:

| Visitors | Requests | Failed | Per second | Half within | 95% within | 99% within | Slowest |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 0 | 4 | 42 ms | 64 ms | 107 ms | 320 ms |

### The copy

"Half within" means that half of the requests were answered within that time.

#### Not logged in: the login page

| Visitors | Requests | Failed | Per second | Half within | 95% within | 99% within | Slowest |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 2060 | 0 | 206 | 4.7 ms | 6.6 ms | 8.0 ms | 11 ms |
| 10 | 6245 | 0 | 624 | 15 ms | 23 ms | 36 ms | 83 ms |
| 50 | 9757 | 0 | 970 | 47 ms | 84 ms | 111 ms | 129 ms |
| 100 | 9999 | 0 | 995 | 99 ms | 148 ms | 170 ms | 196 ms |
| 250 | 10407 | 0 | 1026 | 237 ms | 354 ms | 434 ms | 459 ms |

#### Logging in, every fourth time with a wrong password

| Visitors | Requests | Failed | Per second | Half within | 95% within | 99% within | Slowest |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1811 | 0 | 181 | 5.2 ms | 6.6 ms | 13 ms | 54 ms |
| 10 | 5568 | 0 | 556 | 16 ms | 33 ms | 55 ms | 116 ms |
| 50 | 8149 | 0 | 812 | 59 ms | 106 ms | 147 ms | 193 ms |
| 100 | 7256 | 0 | 720 | 124 ms | 300 ms | 404 ms | 559 ms |
| 250 | 9307 | 0 | 913 | 272 ms | 376 ms | 440 ms | 452 ms |

#### Opening the report (6 requests)

| Visitors | Requests | Failed | Per second | Half within | 95% within | 99% within | Slowest |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 2484 | 0 | 248 | 14 ms | 21 ms | 36 ms | 78 ms |
| 10 | 4428 | 0 | 437 | 62 ms | 122 ms | 172 ms | 250 ms |
| 50 | 6012 | 0 | 576 | 252 ms | 369 ms | 416 ms | 462 ms |
| 100 | 6108 | 0 | 578 | 512 ms | 763 ms | 854 ms | 919 ms |
| 250 | 6744 | 0 | 595 | 1292 ms | 1849 ms | 2073 ms | 2164 ms |

#### Opening Practise (39 requests)

| Visitors | Requests | Failed | Per second | Half within | 95% within | 99% within | Slowest |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 3081 | 0 | 307 | 16 ms | 31 ms | 60 ms | 91 ms |
| 10 | 5265 | 0 | 502 | 100 ms | 161 ms | 252 ms | 352 ms |
| 50 | 6942 | 0 | 573 | 451 ms | 608 ms | 693 ms | 794 ms |
| 100 | 7800 | 0 | 593 | 957 ms | 1203 ms | 1319 ms | 1351 ms |
| 250 | 9750 | 0 | 622 | 2273 ms | 3027 ms | 3219 ms | 3460 ms |

#### Saving an exercise in the Practice Log

| Visitors | Requests | Failed | Per second | Half within | 95% within | 99% within | Slowest |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1273 | 0 | 127 | 7.3 ms | 9.6 ms | 19 ms | 74 ms |
| 10 | 3005 | 0 | 300 | 31 ms | 52 ms | 84 ms | 114 ms |
| 50 | 4049 | 0 | 399 | 123 ms | 183 ms | 205 ms | 227 ms |
| 100 | 4104 | 0 | 406 | 244 ms | 334 ms | 370 ms | 386 ms |
| 250 | 4264 | 0 | 411 | 593 ms | 890 ms | 1017 ms | 1024 ms |

#### Is everything still right?

- OK: 50 devices saving the same opening at once, 20 times: one wins each time
- OK: 1,000 exercises saved at once: all are stored
- OK: The Practice Log holds its 5000 entries
- OK: 7876 requests without the password: none gets in

#### Reading the Practice Log with 5000 entries

| Visitors | Requests | Failed | Per second | Half within | 95% within | 99% within | Slowest |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 558 | 0 | 56 | 17 ms | 23 ms | 34 ms | 89 ms |
| 10 | 823 | 0 | 82 | 129 ms | 168 ms | 183 ms | 192 ms |
| 50 | 980 | 0 | 96 | 516 ms | 601 ms | 721 ms | 737 ms |
| 100 | 1028 | 0 | 95 | 1071 ms | 1273 ms | 1309 ms | 1329 ms |
| 250 | 1023 | 0 | 98 | 2555 ms | 2800 ms | 4282 ms | 4463 ms |

#### Saving an exercise with 5000 entries

| Visitors | Requests | Failed | Per second | Half within | 95% within | 99% within | Slowest |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 695 | 0 | 69 | 14 ms | 18 ms | 28 ms | 110 ms |
| 10 | 1176 | 0 | 117 | 85 ms | 116 ms | 159 ms | 225 ms |
| 50 | 1554 | 0 | 154 | 326 ms | 406 ms | 414 ms | 451 ms |
| 100 | 1578 | 0 | 152 | 661 ms | 786 ms | 808 ms | 819 ms |
| 250 | 1528 | 0 | 136 | 1801 ms | 2485 ms | 2515 ms | 2526 ms |

## Running it again

It needs what the [quick start](../README.md#quick-start) needs, except the token, and Node.js 22 or newer. In the project's folder:

```sh
uv run python tests/load/make_site.py /tmp/load-site    # build the copy (about a minute)
(cd /tmp/load-site && npx wrangler@latest dev)          # start it, and leave it running
```

Then in a second terminal, also in the project's folder:

```sh
node tests/load/load-test.mjs /tmp/load-site                # the heavy test, about seven minutes
node tests/load/load-test.mjs --live https://your.website   # the small check of a live website
```

`--seconds 1` makes the heavy test quick, with rougher numbers. The heavy test refuses every address that isn't your own computer. Before running it a second time, stop `wrangler`, delete `.wrangler` in `/tmp/load-site` and start it again, so that the storage is empty.

The number of requests that a page takes was counted separately, by opening each page twice in Chromium with Playwright and counting what reached the copy. The lists of files in `load-test.mjs` come from that, with the files that were added later. The report's leaves out the count of new Games, because that contacts chess.com, and Practise's leaves out the step from `practise.html` to `/practise` and the files of the Model Games in Today, whose names change.
