// The Practise tab and the Walkthrough.
import { expect, expectNoSidewaysScroll, statusOf, test } from "./demo.mjs";

test("Today starts with a line, and a hint helps to play it", async ({ page, press, move }) => {
  await page.goto("practise.html");
  await press(page.getByRole("link", { name: "Start", exact: true }));
  await expect(page.getByText(/^Task 1 of \d+$/)).toBeVisible();
  // The opponent's move is played first.
  await expect(page.locator(".board.playable")).toBeVisible();
  await press(page.getByRole("button", { name: "Hint" }));
  await expect(statusOf(page)).toHaveText("Move the marked piece.");
  const from = await page.locator(".square.hint").getAttribute("data-square");
  await press(page.getByRole("button", { name: "Show the move" }));
  await expect(statusOf(page)).toContainText("Your move is");
  // The square is the end of a move such as "Nbd7", "hxg4" or "Bh7+".
  const [, to] = /^Your move is \d+\.+\S*?([a-h][1-8])[+#]?[. ]/.exec(await statusOf(page).innerText());
  await move(from, to);
  await expect(statusOf(page)).toContainText(/^(Right|Line done)\./);
});

test("a chosen Main Move is remembered", async ({ page, press }) => {
  await page.goto("practise.html#main");
  const card = () => page.locator(".main-choice", { hasText: "1.d4 d5 2.c4 e6 3.Nc3 Nf6" });
  const choice = () => card().getByRole("button", { name: /^4\.Bg5/ });
  await expect(choice()).toHaveAttribute("aria-pressed", "false");
  await press(choice());
  await expect(choice()).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(choice()).toHaveAttribute("aria-pressed", "true");
});

test("the clock runs in Beat the clock", async ({ page, press }) => {
  await page.goto("practise.html#clock");
  const time = () => page.locator(".clock.own b").innerText();
  await expect(page.getByRole("button", { name: "Start the clock" })).toBeVisible();
  const before = await time();
  await press(page.getByRole("button", { name: "Start the clock" }));
  await expect(page.locator(".board.playable")).toBeVisible();
  await expect.poll(time).not.toBe(before);
});

test("the Walkthrough judges the newest Game", async ({ page, press }) => {
  await page.goto("walkthrough.html#latest");
  const comment = page.locator('[data-part="comment"]');
  await expect(comment).toContainText("The start of the game");
  await press(page.getByRole("button", { name: "One move on" }));
  await expect(comment.getByRole("heading")).toContainText(/ is (a|the|not) /);
  const next = page.getByRole("button", { name: "Next key moment" });
  await expect(next).toBeEnabled({ timeout: 45_000 });
  await press(next);
  await expect(comment.getByRole("heading")).toContainText(/is a (mistake|strong move)$/);
});

test("the Walkthrough has the best moves in every position, and other moves can be tried", async ({ page, press, move }) => {
  await page.goto("walkthrough.html#latest");
  const comment = page.locator('[data-part="comment"]');
  const best = page.locator("[data-action=suggestion]");
  await expect(best).toHaveCount(3);
  // A suggested line can be stepped through, and each position in it has its own best moves.
  await press(best.first());
  await expect(comment.getByRole("heading")).toHaveText("Stockfish's suggestion");
  await expect(best.first()).toContainText("1...");
  await press(page.getByRole("button", { name: "One move on" }));
  await expect(best.first()).toContainText("2.");
  await press(page.getByRole("button", { name: "Back to the game" }));
  await expect(comment).toContainText("The start of the game");
  // 1.a4 isn't how a made-up Game starts.
  await move("a2", "a4");
  await expect(comment).toContainText("Your own moves");
  await expect(comment).toContainText("1.a4");
  await move("a7", "a5");
  await expect(comment).toContainText("1.a4 a5");
  await expect(best).toHaveCount(3);
  await press(page.getByRole("button", { name: "Back to the game" }));
  await expect(comment).toContainText("The start of the game");
});

test("a Walkthrough that was judged beforehand is ready at once", async ({ page }) => {
  // What walkthroughs.py stores, for a Game in which nothing stood out.
  await page.goto("walkthrough.html");
  const address = await page.getByRole("link", { name: "Walk through your latest game" }).getAttribute("href");
  const number = address.slice(1).split("/")[0];
  const moves = await page.evaluate(async () => {
    const { newestGames } = await import("./opponent.mjs");
    const { readGame } = await import("./walkthrough.mjs");
    const { player } = document.getElementById("walk-app").dataset;
    const games = await newestGames(player, 30);
    return readGame(games.sort((a, b) => b.end_time - a.end_time)[0], player).moves;
  });
  const look = { cp: 0, depth: 20, line: [], rest: [] };
  const quick = Array(moves.length + 1).fill(look);
  const stored = { version: 1, moves: moves.join(" "), quick, long: [], others: [] };
  await page.route("**/walkthroughs.json", (route) => route.fulfill({ json: [number] }));
  await page.route(`**/walkthroughs/${number}.json`, (route) => route.fulfill({ json: stored }));
  await page.goto("about:blank");
  await page.goto(`walkthrough.html${address}`);
  await expect(page.locator('[data-part="summary"]')).toContainText("You made no mistakes", { timeout: 5_000 });
});

test("the Walkthrough says what top players did in the same position", async ({ page, press, request }) => {
  const { watches } = await (await request.get("top-games.json")).json();
  const [{ url, time }] = watches[0].mine;
  await page.goto(`walkthrough.html#${url}/${time}`);
  const compare = page.getByRole("link", { name: /^Compare it with top players' games in your / });
  await expect(compare).toHaveAttribute("href", /^top-games\.html#moves\/[0-9a-f]{10}\//);
  const theirs = page.locator('[data-part="comment"]').getByRole("link", { name: "See their games" });
  const on = page.getByRole("button", { name: "One move on" });
  for (let i = 0; i < 16 && !(await theirs.isVisible()); i += 1) await press(on);
  await expect(page.locator('[data-part="comment"]')).toContainText(/top games/);
  await press(theirs);
  await expect(page.locator(".top-moves .board")).toBeVisible();
});

test("a Game named on a study page opens in the Walkthrough", async ({ page, press, request }) => {
  const { studies } = await (await request.get("games.json")).json();
  let address = null;
  for (const slug of Object.values(studies)) {
    const html = await (await request.get(`line-${slug}.html`)).text();
    if (html.includes(">one Game</a>")) address = `line-${slug}.html`;
    if (address) break;
  }
  expect(address, "a study page that names a Game").not.toBeNull();
  await page.goto(address);
  await press(page.getByRole("link", { name: "one Game" }).first());
  await expect(page.getByRole("heading", { name: /^(Won|Lost|Draw) against / })).toBeVisible();
});

test("quick moves count down, and say what was good", async ({ page, press }) => {
  await page.goto("practise.html#quick");
  await press(page.getByRole("button", { name: "Start", exact: true }));
  await expect(page.locator(".countdown")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Time is up." })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".quick").getByText(/In the game you played \S+ after \d+ seconds\./)).toBeVisible();
});

// Leaves out what comes before the quick moves in Today.
async function withoutLines(page, more = []) {
  await page.route("**/demo-start.json", async (route) => {
    const start = await (await route.fetch()).json();
    await route.fulfill({ json: { ...start, openings: [] } });
  });
  for (const name of ["frequent-openings", "practice", "puzzles", ...more]) {
    await page.route(`**/${name}.json`, (route) => route.fulfill({ json: [] }));
  }
}

test("Today asks again for a move from a game of top players", async ({ page, press }) => {
  await withoutLines(page, ["quick-decisions"]);
  await page.route("**/lost-wins.json", (route) => route.fulfill({ json: { games: [] } }));
  await page.goto("practise.html#today");
  await expect(page.getByRole("heading", { name: "A move from a game you saw" })).toBeVisible();
  await expect(page.getByText("You have been through this game.")).toBeVisible();
  await press(page.getByRole("button", { name: "Hint" }));
  await press(page.getByRole("button", { name: "Show the move" }));
  await expect(page.getByRole("heading", { name: /^The answer is / })).toBeVisible();
  await expect(page.locator('.count a[href^="top-games.html#"]')).toBeVisible();
  await press(page.getByRole("button", { name: "Next" }));
  await expect(page.getByText(/^Task 2 of \d+$/)).toBeVisible();
});

test("Today has quick moves, which can be skipped", async ({ page, press }) => {
  await withoutLines(page);
  await page.goto("practise.html#today");
  await expect(page.getByRole("heading", { name: "Quick moves" })).toBeVisible();
  await press(page.getByRole("button", { name: "Start", exact: true }));
  await expect(page.locator(".countdown")).toBeVisible();
  await press(page.getByRole("button", { name: "Skip" }));
  await expect(page.getByText(/^Task 2 of \d+$/)).toBeVisible();
});

test("a worse move is explained, and other moves can be tried", async ({ page, press, move }) => {
  const line = { id: "a", name: "", moves: "d4 d5 c4 Bf5 cxd5 Nf6 Nf3".split(" "), start: 6 };
  await page.route("**/practice.json", (route) => route.fulfill({
    json: [{ id: "asked", kind: "rule", name: "Take on d5", colour: "white", notes: {}, lines: [line] }],
  }));
  await page.goto("openings.html#try/asked");
  await move("d1", "b3");
  await expect(statusOf(page)).toContainText(/^Qb3 is \d\.\d pawns worse than the move to find\. Black answers 4\.\.\.Qxd5\./);
  await press(page.getByRole("button", { name: "See why Qb3 is worse" }));
  await expect(page.getByText("But Black answers 4...Qxd5")).toBeVisible();
  // The answer has been played on the board, and the right move isn't given away.
  await expect(page.locator('[data-square="d5"]')).toHaveAttribute("aria-label", /black queen/);
  await expect(page.locator(".trial")).not.toContainText("Nf3");
  await press(page.getByRole("button", { name: "Back to practice" }));
  await move("g1", "f3");
  await expect(statusOf(page)).toContainText("Line done.");
  await expect(page.getByRole("heading", { name: "What to do next" })).toBeVisible();
  await expect(page.getByText(/^You are (a little|clearly) better/)).toBeVisible();
  await press(page.getByRole("button", { name: "Try other moves" }));
  await press(page.getByRole("button", { name: /^Qb3/ }));
  await expect(page.getByText(/After 4\.Nf3 you meet the same 4\.\.\.Qxd5 with/)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await press(page.getByRole("button", { name: "Back to the line" }));
  await expect(page.getByRole("heading", { name: "Your position" })).toBeVisible();
});
