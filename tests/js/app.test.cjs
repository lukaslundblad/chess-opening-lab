// Tests for the overview page's filtering and grouping (run with `node --test "tests/js/*.test.*"`).
const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("../../src/chess_opening_lab/web/app.js");

const DAY = 86400;
const NOW = Date.UTC(2026, 11, 22, 20, 0) / 1000;

function game(overrides = {}) {
  return {
    t: NOW - DAY / 2,
    c: "white",
    k: "blitz",
    r: "loss",
    o: "Old Benoni Defense",
    v: "someone",
    u: "https://www.chess.com/game/live/1",
    a: true,
    x: { l: ["d4", "c5"], m: "c3", b: "player", d: 0.2, s: 1, g: false, p: null },
    ...overrides,
  };
}

test("the menu has every Period Lukas asked for, then Other", () => {
  assert.deepEqual(
    app.PERIODS.map(([value]) => value),
    ["all", "1d", "3d", "5d", "7d", "1m", "3m", "6m", "1y", "date"],
  );
});

test("a made-up Game of the Demo has no link to chess.com", () => {
  assert.match(app.renderGames([game()]), /chess\.com/);
  assert.doesNotMatch(app.renderGames([game({ u: "demo-1" })]), /chess\.com|href="demo-1"/);
});

test("day Periods count back from now", () => {
  assert.deepEqual(app.periodRange("3d", NOW), [NOW - 3 * DAY, Infinity]);
  assert.deepEqual(app.periodRange("all", NOW), [-Infinity, Infinity]);
});

test("month and year Periods go back by calendar months", () => {
  const [from] = app.periodRange("1m", NOW);
  const start = new Date(from * 1000);
  assert.equal(start.getMonth(), 10);
  assert.equal(start.getDate(), new Date(NOW * 1000).getDate());
  const [yearFrom] = app.periodRange("1y", NOW);
  assert.equal(new Date(yearFrom * 1000).getFullYear(), 2025);
});

test("a picked date covers that whole calendar day", () => {
  const [from, to] = app.periodRange("date", NOW, "2026-12-20");
  assert.equal(new Date(from * 1000).getDate(), 20);
  assert.equal(to - from, DAY);
  // Without a date yet, nothing is filtered out.
  assert.deepEqual(app.periodRange("date", NOW, ""), [-Infinity, Infinity]);
});

test("filtering combines the Period and the Opening", () => {
  const games = [
    game({ t: NOW - 2 * DAY }),
    game({ t: NOW - 10 * DAY }),
    game({ t: NOW - 2 * DAY, o: "Sicilian Defense", x: undefined }),
  ];
  assert.equal(app.filterGames(games, { period: "3d", now: NOW }).length, 2);
  assert.equal(app.filterGames(games, { period: "3d", opening: "benoni", now: NOW }).length, 1);
  assert.equal(app.filterGames(games, { opening: "BENONI", now: NOW }).length, 2);
  // Moves work too, and every word must match.
  assert.equal(app.filterGames(games, { opening: "1.d4 c5 2.c3", now: NOW }).length, 2);
  assert.equal(app.filterGames(games, { opening: "benoni sicilian", now: NOW }).length, 0);
});

test("numbered writes moves like the report", () => {
  assert.equal(app.numbered(["d4", "c5", "c3"]), "1.d4 c5 2.c3");
  assert.equal(app.numbered(["c5"], 1), "1...c5");
  assert.equal(app.numbered(["Nf3", "Nc6"], 3), "2...Nf3 3.Nc6");
});

test("Problem Lines group Own Exits by colour and Theory moves", () => {
  const games = [
    game(),
    game({ r: "win", x: { l: ["d4", "c5"], m: "d5", b: "player", d: 0.4, s: 2, g: false } }),
    game({ r: "draw" }),
    game({ c: "black" }),
    game({ x: { l: ["d4", "c5"], m: "c3", b: "opponent", d: 0.9, s: 0, g: false } }),
    game({ x: { l: ["d4", "c5"], m: "c3", b: "player", d: null, s: 0, g: false } }),
  ];
  const lines = app.problemLines(games);
  assert.equal(lines.length, 1);
  const [line] = lines;
  assert.equal(line.key, "white:d4 c5");
  assert.equal(line.games, 3);
  assert.ok(Math.abs(line.averageDrop - 0.8 / 3) < 1e-9);
  assert.equal(line.slips, 4);
  assert.equal(line.score, 0.5);
  assert.deepEqual(line.exitMoves, [["c3", 2], ["d5", 1]]);
  assert.equal(app.problemLines(games, 1).length, 2);
});

test("Gifts rank the most often un-Punished first", () => {
  const gift = (m, p) => ({ l: ["e4", "e5"], m, b: "opponent", d: 0, s: 0, g: true, p });
  const games = [
    game({ x: gift("Qh4", true) }),
    game({ x: gift("Qh4", true) }),
    game({ x: gift("f6", false) }),
    game({ x: gift("f6", false) }),
  ];
  const lines = app.giftLines(games);
  assert.deepEqual(lines.map((l) => [l.line.at(-1), l.missed]), [["f6", 2], ["Qh4", 0]]);
});

test("Endgame records keep bullet apart", () => {
  const eg = (w, h) => ({ k: "Rook endgame", w, h, d: 0.1, s: 1 });
  const games = [
    game({ r: "win", e: eg(true, false) }),
    game({ r: "loss", e: eg(true, false) }),
    game({ r: "draw", e: eg(false, true) }),
    game({ k: "bullet", r: "win", e: eg(true, false) }),
  ];
  assert.deepEqual(app.endgameRecord(games, false), {
    endgames: 3, winning: 2, converted: 1, holdable: 1, held: 1,
  });
  assert.equal(app.endgameRecord(games, true).endgames, 1);
  const [kind] = app.endgameKinds(games);
  assert.equal(kind.kind, "Rook endgame");
  assert.equal(kind.games, 3);
});

test("a fetch is offered only when the Period reaches past an old fetch", () => {
  const synced = NOW - 5 * 3600;
  assert.equal(app.needsFetch([NOW - DAY, Infinity], synced, NOW), true);
  assert.equal(app.needsFetch([NOW - DAY, Infinity], NOW - 600, NOW), false);
  assert.equal(app.needsFetch([NOW - 9 * DAY, NOW - 8 * DAY], synced, NOW), false);
  assert.equal(app.needsFetch([NOW - DAY, Infinity], null, NOW), false);
});

test("Games are listed newest first, at most 50", () => {
  const html = app.renderGames([game(), game({ x: undefined, a: false })]);
  assert.match(html, /<span data-before="d4 c5" data-colour="white">2\.c3<\/span> by you/);
  assert.match(html, /by you<br>after <span data-before="d4" data-colour="white">1\.\.\.c5<\/span>/);
  assert.match(html, /not analysed yet/);
  const named = app.renderGames([game({ n: "d4 c5 d5" })]);
  assert.match(named, /<span class="move" data-before="d4 c5 d5" data-colour="white">Old Benoni Defense<\/span>/);
  assert.match(html, /chess\.com<\/a>/);
  const many = Array.from({ length: 60 }, (_, i) => game({ t: NOW - i * 60, v: `p${i}` }));
  const listed = app.renderGames(many);
  assert.match(listed, /Your 50 most recent of 60 fetched Games/);
  assert.equal((listed.match(/<tr>/g) || []).length, 51); // the heading row and 50 Games
  assert.match(listed, /p0</);
  assert.match(listed, /p49</);
  assert.doesNotMatch(listed, /p50</);
});

test("a Game can be walked through, and so can the newest one after a fetch", () => {
  assert.match(app.renderGames([game({ t: 50 })]), /<a href="walkthrough\.html#1\/50">Walk through<\/a>/);
  const games = [game({ t: 10 }), game({ t: 30, v: "<New>", u: "https://www.chess.com/game/live/3" }), game({ t: 20 })];
  assert.equal(app.fetchedNote(games, 30), "");
  const one = app.fetchedNote(games, 20);
  assert.match(one, /1 new game fetched\. <a href="walkthrough\.html#3\/30">Walk through the newest, against &#60;New&#62;<\/a>\./);
  assert.match(app.fetchedNote(games, 10), /2 new games fetched.*choose another one/);
});

test("a Game in the report, and the newest one after a fetch, can be made a Favourite", async () => {
  const { favouritePlace } = await import("../../src/chess_opening_lab/web/html.mjs");
  const { opponent, ...rest } = { number: "1", time: 50, colour: "white", opponent: '<"O">', outcome: "win", opening: "Old Benoni Defense", kind: "blitz" };
  const place = favouritePlace({ opponent, ...rest, more: 1 });
  const record = game({ t: 50, v: opponent, r: "win", k: "blitz" });
  assert.ok(app.renderGames([record]).includes(place), app.renderGames([record]));
  assert.ok(app.fetchedNote([record, game({ t: 40 })], 30).endsWith(place));
});

test("Problem Lines link their study page and fall back to every Line when none reach 3", () => {
  const three = [game(), game(), game()];
  const html = app.renderLines(three, { "white:d4 c5": "abc" });
  assert.match(html, /<a href="line-abc.html">Study this line<\/a>/);
  assert.doesNotMatch(html, /single Games count too/);
  assert.match(app.renderLines([game()], {}), /single Games count too/);
});

test("a Problem Line says what to play, and links its position until it has a study page", () => {
  const three = [game(), game(), game()];
  const render = (solutions, studies = {}) => app.renderLines(three, studies, undefined, solutions);
  const replaced = render({ "white:d4 c5": { b: "d4 c5", m: "d5", i: "c3" } });
  assert.match(replaced, /<b class="ok"><span data-before="d4 c5"[^>]*>2\.d5<\/span><\/b> instead of <span[^>]*>c3</);
  const plan = render({ "white:d4 c5": { b: "d4 c5 c3 e6", m: "e4", i: "" } });
  assert.match(plan, /Go on with <b class="ok"><span[^>]*>3\.e4</);
  assert.match(render({}), /Not worked out yet/);
  assert.match(render({}), /href="https:\/\/lichess\.org\/analysis\/pgn\/d4_c5">Explore on Lichess</);
  assert.doesNotMatch(render({}, { "white:d4 c5": "abc" }), /Lichess/);
});

const line = (l, d) => ({ l: l.split(" "), m: "a3", b: "player", d, s: 0, g: false, p: null });
const times = (n, overrides) => Array.from({ length: n }, () => game(overrides));

test("Problem Lines and Strong Lines show their Opening above the moves", () => {
  const games = [
    ...times(3, { x: line("d4 d5", -0.1), o: "Queens <Pawn>" }),
    ...times(2, { x: line("f4 f5", 0.2), o: "Birds Opening" }),
    game({ x: line("f4 f5", 0.2), o: "Dutch Defense" }),
    ...times(3, { x: line("g4 g5", 0.2), o: "" }),
  ];
  const problems = app.renderLines(games, {});
  assert.match(problems, /<span class="opening">Birds Opening<\/span><span [^>]*>1\.f4 f5</);
  assert.match(problems, /<div class="line"><span data-before[^>]*>1\.g4 g5</);
  assert.doesNotMatch(problems, /Dutch Defense/);
  assert.match(app.renderStrengths(games, {}), /<span class="opening">Queens &#60;Pawn&#62;<\/span>/);
  // A filter that leaves only the odd Game out doesn't rename the Line.
  assert.match(app.renderLines([games[5]], {}, app.lineOpenings(games)), /Birds Opening/);
});

test("Strong Lines need an average gain of 5%, ranked by Games times gain", () => {
  const games = [
    ...times(3, { x: line("e4 e5", -0.3) }),
    ...times(10, { x: line("d4 d5", -0.1) }),
    ...times(20, { x: line("c4 c5", -0.04) }),
    ...times(3, { x: line("f4 f5", 0.2) }),
    ...times(2, { x: line("g4 g5", -0.5) }),
  ];
  const strong = app.strongest(app.problemLines(games));
  assert.deepEqual(strong.map((l) => l.theoryMoves.join(" ")), ["d4 d5", "e4 e5"]);
});

test("a Line is never both a Problem Line and a Strength", () => {
  const games = [
    ...times(3, { x: line("d4 d5", -0.1) }),
    ...times(3, { x: line("f4 f5", 0.2) }),
  ];
  const problems = app.renderLines(games, {});
  assert.match(problems, /1\.f4 f5/);
  assert.doesNotMatch(problems, /1\.d4 d5/);
  const strengths = app.renderStrengths(games, { "white:d4 d5": "abc" });
  assert.match(strengths, /1\.d4 d5/);
  assert.match(strengths, /\+10%/);
  assert.match(strengths, /<a href="line-abc.html">Study this line<\/a>/);
  assert.doesNotMatch(strengths, /1\.f4 f5/);
  assert.match(app.renderLines(games.slice(0, 3), {}), /No Problem Lines here/);
});

test("Gifts Punished at least 80% of the time are Strengths, not missed Gifts", () => {
  const gift = (m, p) => ({ x: { l: ["e4", "e5"], m, b: "opponent", d: 0, s: 0, g: true, p } });
  const games = [
    ...times(4, gift("Qh4", true)),
    ...times(1, gift("Qh4", false)),
    ...times(3, gift("f6", true)),
    ...times(1, gift("f6", false)),
  ];
  assert.deepEqual(app.strongGifts(app.giftLines(games)).map((g) => g.line.at(-1)), ["Qh4"]);
  assert.match(app.renderStrengths(games, {}), /1\.e4 e5 2\.Qh4.*4 \(80%\)/);
  assert.doesNotMatch(app.renderGifts(games), /Qh4/);
  assert.match(app.renderGifts(games), /2\.f6/);
});

test("Strengths include Endgame Types that go well, and say when there are none", () => {
  const eg = (k, d) => ({ x: undefined, e: { k, w: false, h: true, d, s: 0 } });
  const games = [...times(3, eg("Rook endgame", -0.08)), ...times(3, eg("Pawn endgame", 0.1))];
  const html = app.renderStrengths(games, {});
  assert.match(html, /Rook endgame.*\+8%/);
  assert.doesNotMatch(html, /Pawn endgame/);
  assert.match(app.renderStrengths([game()], {}), /No clear Strengths/);
});

test("opponents' names are escaped", () => {
  assert.match(app.renderGames([game({ v: "<b>x</b>" })]), /&#60;b&#62;x/);
});

test("the fetch plan estimates Stockfish's time from the Games to analyse, capped at 8 minutes", () => {
  const plan = app.fetchPlan(3, 10);
  assert.deepEqual(plan.map((s) => s.key), ["start", "sync", "analyse", "walkthroughs", "report", "commit", "publish"]);
  assert.equal(plan[1].label, "Fetching 3 new games");
  assert.ok(Math.abs(plan[2].seconds - 13 * 2.6) < 1e-9);
  assert.equal(app.fetchPlan(1, 5000)[2].seconds, 480);
  assert.deepEqual([0, 3, 50].map((n) => app.fetchPlan(n, 0)[3].seconds), [5, 45, 180]);
  assert.equal(app.fetchPlan(1, 0)[1].label, "Fetching 1 new game");
});

test("progress follows the run's steps and counts down", () => {
  const plan = app.fetchPlan(2, 0); // 25 + 5 + 10 + 30 + 130 + 5 + 75 = 280 seconds
  const t = (s) => new Date((NOW + s) * 1000).toISOString();
  const status = (steps, extra = {}) => ({ status: "in_progress", started: t(0), steps, ...extra });

  let p = app.fetchProgress(plan, status([]), NOW + 10);
  assert.equal(p.step, 1);
  assert.equal(p.label, "Starting");
  assert.equal(p.secondsLeft, 270);

  const sync = { name: "Run uv run chess-opening-lab --data data-branch sync", status: "completed", started_at: t(20), completed_at: t(24) };
  const analyse = { name: "Run uv run chess-opening-lab --data data-branch analyse --limit 1000", status: "in_progress", started_at: t(24), completed_at: null };
  p = app.fetchProgress(plan, status([sync, analyse]), NOW + 29);
  assert.equal(p.label, "Analysing with Stockfish");
  assert.equal(p.step, 3);
  assert.equal(p.secondsLeft, 280 - 30 - 5);

  // A step that runs long stops at 95% of its estimate instead of finishing the bar.
  p = app.fetchProgress(plan, status([sync, analyse]), NOW + 500);
  assert.equal(p.secondsLeft, Math.round(280 - 30 - 0.95 * 10));
  assert.ok(p.fraction < 1);

  p = app.fetchProgress(plan, status([], { status: "completed", finished: t(300) }), NOW + 330);
  assert.equal(p.label, "Publishing");
  assert.equal(p.secondsLeft, 75 - 30);
});

test("workflow steps map to the plan by name", () => {
  assert.equal(app.stepKey("Run uv run chess-opening-lab --data data-branch report --study-minutes 2"), "report");
  assert.equal(app.stepKey("Run uv run chess-opening-lab --data data-branch walkthroughs --max-minutes 3"), "walkthroughs");
  assert.equal(app.stepKey("Commit and push new data"), "commit");
  assert.equal(app.stepKey("Run actions/checkout@v6"), null);
});

test("the summary says its totals cover the fetched Games and how many are analysed", () => {
  const state = { period: "all", opening: "" };
  const done = app.renderSummary([game(), game()], state, 5);
  assert.match(done, /2 of 5 fetched Games/);
  assert.match(done, /All of them are analysed\./);
  const partly = app.renderSummary([game(), game({ a: false, x: undefined })], state, 5);
  assert.match(partly, /1 of them is analysed\./);
});
