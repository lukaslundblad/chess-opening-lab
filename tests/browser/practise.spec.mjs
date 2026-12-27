// The Practise tab and the Walkthrough.
import { expect, statusOf, test } from "./demo.mjs";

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
  await expect(page.getByText(/In the game you played \S+ after \d+ seconds\./)).toBeVisible();
});

test("Today has quick moves, which can be skipped", async ({ page, press }) => {
  // Without lines, Rules and Puzzles, the quick moves come first.
  await page.route("**/demo-start.json", async (route) => {
    const start = await (await route.fetch()).json();
    await route.fulfill({ json: { ...start, openings: [] } });
  });
  for (const name of ["frequent-openings", "practice", "puzzles"]) {
    await page.route(`**/${name}.json`, (route) => route.fulfill({ json: [] }));
  }
  await page.goto("practise.html#today");
  await expect(page.getByRole("heading", { name: "Quick moves" })).toBeVisible();
  await press(page.getByRole("button", { name: "Start", exact: true }));
  await expect(page.locator(".countdown")).toBeVisible();
  await press(page.getByRole("button", { name: "Skip" }));
  await expect(page.getByText(/^Task 2 of \d+$/)).toBeVisible();
});
