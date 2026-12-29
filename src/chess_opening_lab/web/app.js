// The overview page: filters the Games by Period and Opening and recomputes its tables.
// The page has no server, so the grouping happens here (see docs/adr/0005). The rules match
// the Python report: Problem Lines in problem_lines.py, Endgames in endgame_report.py.
"use strict";

const DAY = 86400;
const PERIODS = [
  ["all", "All time"],
  ["1d", "Last day"],
  ["3d", "Last 3 days"],
  ["5d", "Last 5 days"],
  ["7d", "Last 7 days"],
  ["1m", "Last month"],
  ["3m", "Last 3 months"],
  ["6m", "Last 6 months"],
  ["1y", "Last year"],
  ["date", "Other: pick a date"],
];
const TOP_LINES = 15;
const TOP_GIFTS = 10;
const TOP_STRONG_LINES = 10;
const TOP_STRONG_GIFTS = 5;
// What counts as a Strength (see CONTEXT.md): the expected score rises by at least this much
// on average, or at least this share of the times a Gift came up it was Punished. Both sit
// above the Player's usual level, about 3% and 74% over all Games in December 2026.
const STRONG_GAIN = 0.05;
const STRONG_PUNISHED = 0.8;
const MAX_GAMES_LISTED = 50;
// A fetch is offered once the newest stored Games are more than an hour old.
const FETCH_AFTER_SECONDS = 3600;
const POINTS = { win: 1, draw: 0.5, loss: 0 };

// [from, to) in Unix seconds for a Period. `day` is "YYYY-MM-DD" for a picked date,
// read as a calendar day in the viewer's own time zone.
function periodRange(period, nowSeconds, day) {
  const match = /^(\d+)([dmy])$/.exec(period);
  if (match) {
    const n = Number(match[1]);
    if (match[2] === "d") return [nowSeconds - n * DAY, Infinity];
    const start = new Date(nowSeconds * 1000);
    if (match[2] === "m") start.setMonth(start.getMonth() - n);
    else start.setFullYear(start.getFullYear() - n);
    return [start.getTime() / 1000, Infinity];
  }
  if (period === "date" && /^\d{4}-\d{2}-\d{2}$/.test(day || "")) {
    const [y, m, d] = day.split("-").map(Number);
    return [new Date(y, m - 1, d).getTime() / 1000, new Date(y, m - 1, d + 1).getTime() / 1000];
  }
  return [-Infinity, Infinity];
}

// Moves with move numbers, as in study.py: numbered(["c5"], 1) is "1...c5".
function numbered(sans, startPly = 0) {
  return sans
    .map((san, i) => {
      const ply = startPly + i;
      if (ply % 2 === 0) return `${ply / 2 + 1}.${san}`;
      return i === 0 ? `${(ply - 1) / 2 + 1}...${san}` : san;
    })
    .join(" ");
}

// Moves marked so that preview.mjs shows their positions; `before` leads up to them.
function markedMoves(sans, colour, before = [], text = numbered(sans, before.length)) {
  const start = escapeHtml(before.join(" "));
  return `<span data-before="${start}" data-colour="${colour}">${escapeHtml(text)}</span>`;
}

// A Game's Opening, marked as a whole so that preview.mjs shows its position.
function markedOpening(game) {
  const name = escapeHtml(game.o || "?");
  if (!game.n) return name;
  return `<span class="move" data-before="${escapeHtml(game.n)}" data-colour="${game.c}">${name}</span>`;
}

function matchesOpening(game, query) {
  const words = (query || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const moves = game.x ? numbered([...game.x.l, game.x.m]) : "";
  const text = `${game.o} ${moves}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

function filterGames(games, { period = "all", day = "", opening = "", now }) {
  const [from, to] = periodRange(period, now, day);
  return games.filter((g) => g.t >= from && g.t < to && matchesOpening(g, opening));
}

function lineKey(colour, theoryMoves) {
  return `${colour}:${theoryMoves.join(" ")}`;
}

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

const average = (items, valueOf) => items.reduce((sum, i) => sum + valueOf(i), 0) / items.length;

// The Player's Own Exits, grouped by colour and Theory moves.
function ownExitGroups(games) {
  const own = games.filter((g) => g.x && g.x.b === "player" && g.x.d !== null);
  return groupBy(own, (g) => lineKey(g.c, g.x.l));
}

// The Opening of each Line, by line key: the most common one among its Games, as in the title
// of its study page. Given all the Games, a Line keeps its name whatever the filters are.
function lineOpenings(games) {
  const openings = new Map();
  for (const [key, members] of ownExitGroups(games)) {
    const [name] = openingNames(members);
    if (name) openings.set(key, name);
  }
  return openings;
}

// Problem Lines: groups of Own Exits, ranked by Games x average drop.
function problemLines(games, minGames = 3) {
  const lines = [];
  for (const [key, members] of ownExitGroups(games)) {
    if (members.length < minGames) continue;
    const exits = [...groupBy(members, (g) => g.x.m)]
      .map(([move, ms]) => [move, ms.length])
      .sort((a, b) => b[1] - a[1]);
    const averageDrop = average(members, (g) => g.x.d);
    lines.push({
      key,
      colour: members[0].c,
      theoryMoves: members[0].x.l,
      games: members.length,
      averageDrop,
      slips: members.reduce((sum, g) => sum + g.x.s, 0),
      score: average(members, (g) => POINTS[g.r]),
      exitMoves: exits,
      priority: members.length * averageDrop,
    });
  }
  return lines.sort((a, b) => b.priority - a.priority);
}

function compareMoves(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

// Gifts grouped by Line, the most often un-Punished first.
function giftLines(games, minGames = 2) {
  const gifts = games.filter((g) => g.x && g.x.g);
  const lines = [];
  for (const members of groupBy(gifts, (g) => lineKey(g.c, [...g.x.l, g.x.m])).values()) {
    if (members.length < minGames) continue;
    const punished = members.filter((g) => g.x.p).length;
    lines.push({
      colour: members[0].c,
      line: [...members[0].x.l, members[0].x.m],
      games: members.length,
      punished,
      missed: members.length - punished,
    });
  }
  return lines.sort(
    (a, b) => b.missed - a.missed || b.games - a.games || compareMoves(a.line, b.line),
  );
}

// Strengths. Strong Lines and strong Endgame Types come from the same groups as the Problem
// Lines and Endgame Types, ranked by Games x average gain (a gain is a negative drop).
function strongest(groups) {
  return groups
    .filter((group) => -group.averageDrop >= STRONG_GAIN)
    .sort((a, b) => a.priority - b.priority);
}

const isStrongGift = (gift) => gift.punished / gift.games >= STRONG_PUNISHED;

// The Gifts the Player nearly always Punishes, the most often Punished first.
function strongGifts(gifts) {
  return gifts.filter(isStrongGift).sort((a, b) => b.punished - a.punished || a.games - b.games);
}

function endgameRecord(games, bullet) {
  const endgames = games.filter((g) => g.e && (g.k === "bullet") === bullet);
  const winning = endgames.filter((g) => g.e.w);
  const holdable = endgames.filter((g) => g.e.h);
  return {
    endgames: endgames.length,
    winning: winning.length,
    converted: winning.filter((g) => g.r === "win").length,
    holdable: holdable.length,
    held: holdable.filter((g) => g.r !== "loss").length,
  };
}

// Endgame Types in blitz, rapid and daily, ranked by Games x average drop.
function endgameKinds(games, minGames = 3) {
  const endgames = games.filter((g) => g.e && g.k !== "bullet");
  const kinds = [];
  for (const [kind, members] of groupBy(endgames, (g) => g.e.k)) {
    if (members.length < minGames) continue;
    const averageDrop = average(members, (g) => g.e.d);
    kinds.push({
      kind,
      games: members.length,
      averageDrop,
      slips: members.reduce((sum, g) => sum + g.e.s, 0),
      score: average(members, (g) => POINTS[g.r]),
      priority: members.length * averageDrop,
    });
  }
  return kinds.sort((a, b) => b.priority - a.priority);
}

function summary(games) {
  const withResult = (r) => games.filter((g) => g.r === r).length;
  return {
    games: games.length,
    analysed: games.filter((g) => g.a).length,
    wins: withResult("win"),
    draws: withResult("draw"),
    losses: withResult("loss"),
    score: games.length ? average(games, (g) => POINTS[g.r]) : null,
  };
}

// Whether the Period reaches past the last fetch, so newer Games may be missing.
function needsFetch(range, syncedAt, nowSeconds) {
  if (syncedAt === null || syncedAt === undefined) return false;
  return nowSeconds - syncedAt > FETCH_AFTER_SECONDS && range[1] > syncedAt;
}

// The steps of a fetch run, with how long each usually takes (seconds), measured on GitHub's
// runners: about 2.6 seconds of Stockfish per Game, at most 8 minutes in a quick run.
const SECONDS_PER_GAME = 2.6;
const MAX_ANALYSIS_SECONDS = 480;
// Judging every move of a Game for the Walkthrough, for at most 3 minutes in a quick run.
const SECONDS_PER_WALKTHROUGH = 15;
const MAX_WALKTHROUGH_SECONDS = 180;

function fetchPlan(newGames, unanalysed) {
  return [
    { key: "start", label: "Starting", seconds: 25 },
    { key: "sync", label: `Fetching ${newGames} new game${newGames === 1 ? "" : "s"}`, seconds: 5 },
    {
      key: "analyse",
      label: "Analysing with Stockfish",
      seconds: Math.max(10, Math.min(MAX_ANALYSIS_SECONDS, (newGames + unanalysed) * SECONDS_PER_GAME)),
    },
    {
      key: "walkthroughs",
      label: "Judging every move of your newest games",
      seconds: Math.max(5, Math.min(MAX_WALKTHROUGH_SECONDS, newGames * SECONDS_PER_WALKTHROUGH)),
    },
    { key: "report", label: "Building the website", seconds: 130 },
    { key: "commit", label: "Saving", seconds: 5 },
    { key: "publish", label: "Publishing", seconds: 75 },
  ];
}

// Which plan step a workflow step belongs to, by its name.
function stepKey(name) {
  const lower = name.toLowerCase();
  if (lower.includes(" sync")) return "sync";
  if (lower.includes(" analyse")) return "analyse";
  if (lower.includes(" walkthroughs")) return "walkthroughs";
  if (lower.includes(" report")) return "report";
  if (lower.includes("commit")) return "commit";
  return null;
}

// How far a run has come: { fraction, secondsLeft, label }. `status` is what the Worker's
// /api/fetch-status answers; a step's estimate is never counted as more than 95% done until
// the step has finished, so the bar doesn't stall at 100% while work goes on.
function fetchProgress(plan, status, nowSeconds) {
  const total = plan.reduce((sum, step) => sum + step.seconds, 0);
  const at = (key) => plan.findIndex((step) => step.key === key);
  let current = 0;
  let startedAt = status.started ? Date.parse(status.started) / 1000 : nowSeconds;
  for (const step of status.steps || []) {
    const key = stepKey(step.name);
    if (key === null || step.status === "queued" || step.status === "pending") continue;
    if (!step.started_at) continue;
    const index = step.status === "completed" ? at(key) + 1 : at(key);
    if (index >= current) {
      current = index;
      startedAt = Date.parse(step.status === "completed" ? step.completed_at : step.started_at) / 1000;
    }
  }
  if (status.status === "completed") {
    current = at("publish");
    startedAt = status.finished ? Date.parse(status.finished) / 1000 : nowSeconds;
  }
  const done = plan.slice(0, current).reduce((sum, step) => sum + step.seconds, 0);
  const step = plan[Math.min(current, plan.length - 1)];
  const inStep = Math.min(Math.max(0, nowSeconds - startedAt), step.seconds * 0.95);
  const elapsed = done + inStep;
  return {
    fraction: elapsed / total,
    secondsLeft: Math.max(0, Math.round(total - elapsed)),
    label: step.label,
    step: Math.min(current, plan.length - 1) + 1,
    steps: plan.length,
  };
}

function formatLeft(seconds) {
  if (seconds < 60) return "less than a minute left";
  const minutes = Math.round(seconds / 60);
  return `about ${minutes} minute${minutes === 1 ? "" : "s"} left`;
}

// ---------------------------------------------------------------------------------------
// Rendering

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (x) => `${Math.round(x * 100)}%`;
const count = (n) => n.toLocaleString("en-US");
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function table(headings, rows) {
  if (!rows.length) return "";
  const head = headings.map((h) => `<th>${h}</th>`).join("");
  const body = rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function formatTime(seconds) {
  return new Date(seconds * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Lines that reach the usual minimum, or every Line when a small selection has none.
function withFallback(rank, games, minGames) {
  const usual = rank(games, minGames);
  if (usual.length || minGames <= 1) return { items: usual, fallback: false };
  const all = rank(games, 1);
  return { items: all, fallback: all.length > 0 };
}

// A Line that is new since the last night, or rare and older than a year, has no page, but its
// position can be explored.
function studyLink(line, studies) {
  const slug = studies[line.key];
  if (slug) return `<a href="line-${slug}.html">Study this line</a>`;
  if (!line.theoryMoves.length) return "";
  const moves = line.theoryMoves.map(encodeURIComponent).join("_");
  return `<a href="https://lichess.org/analysis/pgn/${moves}">Explore on Lichess</a>`;
}

// The most important move of the Line's Solution (see solution.py).
function whatToPlay(line, solutions = {}) {
  const solution = solutions[line.key];
  if (!solution) return "<em>Not worked out yet</em>";
  const before = solution.b ? solution.b.split(" ") : [];
  const move = markedMoves([solution.m], line.colour, before);
  if (!solution.i) return `Go on with <b class="ok">${move}</b>`;
  const instead = markedMoves([solution.i], line.colour, before, solution.i);
  return `Play <b class="ok">${move}</b> instead of ${instead}`;
}

function exitMovesCell(line) {
  return line.exitMoves
    .slice(0, 3)
    .map(([m, n]) => `${markedMoves([m], line.colour, line.theoryMoves, m)} (${n})`)
    .join(", ");
}

// A Line's Opening, if it has a name, above its Theory moves, and below them `rest`: what the
// Player can do about it. It is all in one cell, so that a phone shows it without scrolling
// sideways.
function lineCell(line, openings, rest) {
  const name = line.theoryMoves.length && openings.get(line.key);
  const moves = line.theoryMoves.length ? markedMoves(line.theoryMoves, line.colour) : "(start)";
  const title = name ? `<span class="opening">${escapeHtml(name)}</span>` : "";
  return `<div class="line">${title}${moves}${rest.map((part) => `<div>${part}</div>`).join("")}</div>`;
}

function renderLines(games, studies, openings = lineOpenings(games), solutions = {}) {
  const { items: all, fallback } = withFallback(problemLines, games, 3);
  if (!all.length) return "<p><em>No analysed Own Exits in this selection.</em></p>";
  // A Line where the expected score doesn't fall isn't a problem, however short the list.
  const items = all.filter((line) => line.averageDrop > 0);
  if (!items.length) {
    return "<p><em>No Problem Lines here: your expected score didn't fall in any Line.</em></p>";
  }
  const rows = items.slice(0, TOP_LINES).map((line, i) => {
    return [
      i + 1,
      line.colour,
      lineCell(line, openings, [whatToPlay(line, solutions), studyLink(line, studies)]),
      line.games,
      pct(line.averageDrop),
      line.slips,
      pct(line.score),
      exitMovesCell(line),
    ];
  });
  const note = fallback
    ? "<p><em>No Line came up 3 times here, so Lines from single Games count too.</em></p>"
    : "";
  return (
    note +
    table(
      ["#", "Colour", "Line and what to play", "Games", "Avg. drop", "Slips", "Your score",
        "Your exit moves"],
      rows,
    )
  );
}

// What goes well: Strong Lines, Gifts the Player nearly always Punishes and strong Endgame
// Types. Each part is left out when the selection has none.
function renderStrengths(games, studies, openings = lineOpenings(games)) {
  const lines = withFallback(problemLines, games, 3);
  const strongLines = strongest(lines.items).slice(0, TOP_STRONG_LINES);
  const gifts = strongGifts(withFallback(giftLines, games, 2).items).slice(0, TOP_STRONG_GIFTS);
  const kinds = strongest(withFallback(endgameKinds, games, 3).items);
  let out = "";
  if (strongLines.length) {
    out += "<h3>Lines you handle well</h3>";
    if (lines.fallback) {
      out += "<p><em>No Line came up 3 times here, so Lines from single Games count too.</em></p>";
    }
    out += table(
      ["#", "Colour", "Line (Theory moves)", "Games", "Avg. gain", "Your score",
        "Your exit moves"],
      strongLines.map((line, i) => [
        i + 1,
        line.colour,
        lineCell(line, openings, [studyLink(line, studies)]),
        line.games,
        `<span class="ok">+${pct(-line.averageDrop)}</span>`,
        pct(line.score),
        exitMovesCell(line),
      ]),
    );
  }
  if (gifts.length) {
    out += "<h3>Gifts you Punish</h3>";
    out += table(
      ["Colour", "Line (ending with the Gift)", "Games", "Punished"],
      gifts.map((g) => [
        g.colour,
        markedMoves(g.line, g.colour),
        g.games,
        `<span class="ok">${g.punished} (${pct(g.punished / g.games)})</span>`,
      ]),
    );
  }
  if (kinds.length) {
    out += "<h3>Endgames you play well</h3>";
    out += table(
      ["Type", "Games", "Avg. gain", "Your score"],
      kinds.map((k) => [
        escapeHtml(k.kind),
        k.games,
        `<span class="ok">+${pct(-k.averageDrop)}</span>`,
        pct(k.score),
      ]),
    );
  }
  return out || "<p><em>No clear Strengths in this selection.</em></p>";
}

// Where walkthrough-page.mjs goes through a Game. It finds it by its number and end time.
const walkAddress = (game) => `walkthrough.html#${game.u.replace(/\/+$/, "").split("/").at(-1)}/${game.t}`;

// The place for a Game's star button, which favourites.mjs puts there.
function favouritePlace(game) {
  const [number, time] = walkAddress(game).split("#")[1].split("/");
  const saved = {
    number, time: Number(time), colour: game.c, opponent: game.v, outcome: game.r, opening: game.o ?? "", kind: game.k,
  };
  return `<span data-favourite="${escapeHtml(JSON.stringify(saved))}"></span>`;
}

// What is offered once a fetch is done, or "" when it brought no Games.
function fetchedNote(games, since) {
  const fresh = games.filter((g) => g.t > since).sort((a, b) => b.t - a.t);
  if (!fresh.length) return "";
  const [newest] = fresh;
  const link = `<a href="${escapeHtml(walkAddress(newest))}">Walk through the newest, against ${escapeHtml(newest.v)}</a>`;
  const rest = fresh.length > 1 ? ', or <a href="walkthrough.html">choose another one</a>' : "";
  return `<span>${fresh.length} new game${fresh.length === 1 ? "" : "s"} fetched. ${link}${rest}.</span>${favouritePlace(newest)}`;
}

// The most recent Games of the selection, newest first, at most MAX_GAMES_LISTED.
function renderGames(games) {
  if (!games.length) return "<p><em>No Games in this selection.</em></p>";
  const newest = [...games].sort((a, b) => b.t - a.t).slice(0, MAX_GAMES_LISTED);
  const note =
    games.length > newest.length
      ? `<p><em>Your ${newest.length} most recent of ${count(games.length)} fetched Games.</em></p>`
      : "";
  const rows = newest
    .map((g) => {
      let left = "<em>not analysed yet</em>";
      let drop = "";
      if (g.a && !g.x) left = "<em>stayed in Theory</em>";
      if (g.x) {
        const who = g.x.b === "player" ? "you" : g.x.g ? "opponent (Gift)" : "opponent";
        left = `${markedMoves([g.x.m], g.c, g.x.l)} by ${who}`;
        const last = g.x.l.at(-1);
        if (last) left += `<br>after ${markedMoves([last], g.c, g.x.l.slice(0, -1))}`;
        drop = g.x.d === null ? "" : pct(g.x.d);
      }
      return [
        `${escapeHtml(formatTime(g.t))}<br><a href="${escapeHtml(walkAddress(g))}">Walk through</a><br>${favouritePlace(g)}`,
        g.c,
        escapeHtml(g.v),
        markedOpening(g),
        `<span class="${g.r === "loss" ? "bad" : g.r === "win" ? "ok" : ""}">${g.r}</span>`,
        left,
        drop,
        // The Demo's made-up Games have no page on chess.com.
        g.u.startsWith("https://") ? `<a href="${escapeHtml(g.u)}">chess.com</a>` : "",
      ];
    });
  return note + table(
    ["Played", "Colour", "Opponent", "Opening", "Result", "Left Theory", "Drop", "Game"],
    rows,
  );
}

function renderGifts(games) {
  const gifts = games.filter((g) => g.x && g.x.g);
  const punished = gifts.filter((g) => g.x.p).length;
  let out =
    `<p>Opponents left Theory with a move that handed you half a pawn or more in ` +
    `${gifts.length} Games. You Punished ${punished} of them` +
    (gifts.length ? ` (${pct(punished / gifts.length)}).` : ".") +
    "</p>";
  const { items: all, fallback } = withFallback(giftLines, games, 2);
  // The Gifts the Player nearly always Punishes are listed under Strengths instead.
  const items = all.filter((gift) => !isStrongGift(gift));
  if (items.length) {
    out += fallback
      ? "<p><em>No Gift came up twice here, so Gifts met once count too.</em></p>"
      : "<p>The Gifts you meet most often and fail to Punish:</p>";
    out += table(
      ["Colour", "Line (ending with the Gift)", "Games", "Punished"],
      items.slice(0, TOP_GIFTS).map((g) => [
        g.colour,
        markedMoves(g.line, g.colour),
        g.games,
        g.punished,
      ]),
    );
  }
  return out;
}

function renderEndgames(games) {
  const rate = (part, whole) => (whole ? `${part}/${whole} (${pct(part / whole)})` : "none yet");
  const row = (label, r) => [label, r.endgames, rate(r.converted, r.winning), rate(r.held, r.holdable)];
  let out = table(
    ["Games", "Endgames", "Conversion (won from +2)", "Holds (drawn or won from -1.5 to +0.5)"],
    [row("Blitz, rapid, daily", endgameRecord(games, false)), row("Bullet", endgameRecord(games, true))],
  );
  const { items } = withFallback(endgameKinds, games, 3);
  if (items.length) {
    out += "<p>Endgame Types ranked by how often you reach them times how much your expected score falls in them (blitz, rapid and daily):</p>";
    out += table(
      ["#", "Type", "Games", "Avg. drop", "Slips", "Your score"],
      items.map((k, i) => [i + 1, escapeHtml(k.kind), k.games, pct(k.averageDrop), k.slips, pct(k.score)]),
    );
  }
  return out;
}

function renderSummary(games, state, total) {
  const s = summary(games);
  const what = [];
  if (state.opening) what.push(`matching “${escapeHtml(state.opening)}”`);
  const label = PERIODS.find(([v]) => v === state.period)?.[1] || "All time";
  const when = state.period === "date" ? (state.day || "pick a date") : label.toLowerCase();
  if (!s.games) return `<p><b>No Games</b> ${what.join(" ")} (${escapeHtml(when)}).</p>`;
  // The totals only cover fetched Games: newer ones may be waiting on chess.com.
  const analysed =
    s.analysed === s.games
      ? "All of them are analysed"
      : `${count(s.analysed)} of them ${s.analysed === 1 ? "is" : "are"} analysed`;
  return (
    `<p><b>${count(s.games)} of ${count(total)} fetched Games</b> ${what.join(" ")} ` +
    `(${escapeHtml(when)}): ${count(s.wins)} won, ${count(s.draws)} drawn, ` +
    `${count(s.losses)} lost, your score ${pct(s.score)}. ${analysed}.</p>`
  );
}

// ---------------------------------------------------------------------------------------
// The page

function readState() {
  const params = new URLSearchParams(location.search);
  return {
    period: params.get("period") || "all",
    day: params.get("day") || "",
    opening: params.get("opening") || "",
  };
}

function writeState(state) {
  const params = new URLSearchParams();
  if (state.period !== "all") params.set("period", state.period);
  if (state.period === "date" && state.day) params.set("day", state.day);
  if (state.opening) params.set("opening", state.opening);
  const query = params.toString();
  history.replaceState(null, "", query ? `?${query}` : location.pathname);
}

function openingNames(games) {
  const counts = new Map();
  for (const g of games) if (g.o) counts.set(g.o, (counts.get(g.o) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

function renderPage(data, state) {
  const now = Date.now() / 1000;
  const selected = filterGames(data.games, { ...state, now });
  const set = (id, content) => {
    document.getElementById(id).innerHTML = content;
  };
  set("summary", renderSummary(selected, state, data.games.length));
  const openings = lineOpenings(data.games);
  set("lines-out", renderLines(selected, data.studies, openings, data.solutions));
  set("strengths-out", renderStrengths(selected, data.studies, openings));
  set("games-out", renderGames(selected));
  set("gifts-out", renderGifts(selected));
  set("endgames-out", renderEndgames(selected));
  showReport();
  const fetchBox = document.getElementById("fetch");
  const range = periodRange(state.period, now, state.day);
  if (fetchBox.dataset.busy !== "yes") {
    fetchBox.hidden = !needsFetch(range, data.synced_at, now);
    if (!fetchBox.hidden) showWaiting(data, fetchBox);
  }
}

// The sections stay hidden until they have something in them, so that nothing the Player has
// started to read is pushed away. An address such as "#games" can only be gone to after that.
function showReport() {
  const report = document.getElementById("report");
  if (!report.hidden) return;
  report.hidden = false;
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  window.dispatchEvent(new Event("resize")); // nav.js marks the section being read
}

async function loadData() {
  const response = await fetch("games.json", { cache: "no-cache" });
  return response.json();
}

// How many Games chess.com has that the site doesn't yet, asked once per page load.
let waiting = null;

async function showWaiting(data, box) {
  const text = box.querySelector(".fetch-text");
  const button = box.querySelector("button");
  const since = formatTime(data.synced_at);
  if (waiting === null) {
    text.textContent = `Games played after ${since} aren't fetched yet. Fetch them now?`;
    waiting = fetch(`api/new-games?since=${data.synced_at}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
  }
  const answer = await waiting;
  if (box.dataset.busy === "yes" || !answer || typeof answer.count !== "number") return;
  data.waiting = answer.count;
  if (answer.count === 0) {
    text.textContent = `No new games on chess.com since ${since}.`;
    button.hidden = true;
  } else {
    const s = answer.count === 1 ? "" : "s";
    text.innerHTML =
      `${answer.count} new game${s} on chess.com since ${escapeHtml(since)}. Fetch them now, ` +
      'or <a href="walkthrough.html">walk through them</a> without waiting?';
    button.hidden = false;
  }
}

async function fetchNewGames(data, state, box) {
  const button = box.querySelector("button");
  const text = box.querySelector(".fetch-text");
  const bar = box.querySelector("progress");
  box.dataset.busy = "yes";
  button.disabled = true;
  text.textContent = "Starting…";
  let answer;
  try {
    const response = await fetch("api/fetch-games", { method: "POST" });
    answer = await response.json();
  } catch {
    answer = { state: "error" };
  }
  if (answer.state === "not-set-up") {
    text.textContent = "The fetch button isn't set up yet. Tonight's update will fetch them.";
    return;
  }
  if (answer.state !== "started" && answer.state !== "running") {
    text.textContent = "Couldn't start the fetch. Tonight's update will fetch them.";
    box.dataset.busy = "";
    button.disabled = false;
    return;
  }
  button.hidden = true;
  bar.hidden = false;
  bar.value = 0;
  const unanalysed = data.games.filter((g) => !g.a).length;
  const plan = fetchPlan(data.waiting || 0, unanalysed);
  const before = data.updated;
  const lastGame = Math.max(0, ...data.games.map((g) => g.t));
  let status = { steps: [] };
  const show = () => {
    const p = fetchProgress(plan, status, Date.now() / 1000);
    bar.value = p.fraction;
    text.textContent = `Step ${p.step} of ${p.steps}: ${p.label} · ${formatLeft(p.secondsLeft)}`;
  };
  const ticker = setInterval(show, 1000);
  const poll = async () => {
    try {
      status = await (await fetch("api/fetch-status", { cache: "no-store" })).json();
      if (status.status === "completed" && status.conclusion !== "success") {
        clearInterval(ticker);
        bar.hidden = true;
        text.textContent = "The fetch failed. Tonight's update will try again.";
        return;
      }
      if (status.status === "completed") {
        const fresh = await loadData();
        if (fresh.updated > before) {
          clearInterval(ticker);
          Object.assign(data, fresh);
          box.dataset.busy = "";
          box.hidden = true;
          bar.hidden = true;
          waiting = null;
          renderPage(data, state);
          const fetched = document.getElementById("fetched");
          fetched.innerHTML = fetchedNote(data.games, lastGame);
          fetched.hidden = !fetched.innerHTML;
          document.getElementById("updated").textContent = formatTime(data.updated);
          return;
        }
      }
    } catch {
      // Try again on the next round.
    }
    setTimeout(poll, 10000);
  };
  show();
  setTimeout(poll, 3000);
}

async function start() {
  const data = await loadData();
  const state = readState();
  const period = document.getElementById("period");
  const day = document.getElementById("day");
  const opening = document.getElementById("opening");
  period.innerHTML = PERIODS.map(
    ([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`,
  ).join("");
  document.getElementById("openings").innerHTML = openingNames(data.games)
    .map((name) => `<option value="${escapeHtml(name)}">`)
    .join("");
  period.value = state.period;
  day.value = state.day;
  day.parentElement.hidden = state.period !== "date";
  opening.value = state.opening;
  document.getElementById("updated").textContent = formatTime(data.updated);
  const update = () => {
    state.period = period.value;
    state.day = day.value;
    state.opening = opening.value.trim();
    day.parentElement.hidden = state.period !== "date";
    writeState(state);
    renderPage(data, state);
  };
  period.addEventListener("change", update);
  day.addEventListener("change", update);
  opening.addEventListener("input", update);
  // The list already follows what is typed, so Enter has nothing to send.
  opening.form.addEventListener("submit", (event) => event.preventDefault());
  const box = document.getElementById("fetch");
  box.querySelector("button").addEventListener("click", () => fetchNewGames(data, state, box));
  renderPage(data, state);
}

if (typeof module === "object" && module.exports) {
  module.exports = {
    renderSummary,
    PERIODS,
    periodRange,
    numbered,
    matchesOpening,
    filterGames,
    lineOpenings,
    problemLines,
    giftLines,
    strongest,
    strongGifts,
    endgameRecord,
    endgameKinds,
    summary,
    needsFetch,
    fetchPlan,
    fetchProgress,
    stepKey,
    renderLines,
    renderStrengths,
    renderGames,
    fetchedNote,
    renderGifts,
  };
} else {
  start();
}
