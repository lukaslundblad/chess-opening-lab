// Going through a top players' game, and choosing which openings to follow.
import { expect, expectNoSidewaysScroll, statusOf, test } from "./demo.mjs";

const comment = (page) => page.locator(".comment");

test("a game can be gone through from one key moment to the next", async ({ page, press }) => {
  await page.goto("top-games.html");
  const waiting = page.locator("#waiting ~ .model-games").first().locator("a");
  await expect(waiting).toHaveCount(5);
  await press(waiting.first());
  await expect(comment(page).getByRole("heading", { name: /^Look at it as (White|Black)$/ })).toBeVisible();
  await expectNoSidewaysScroll(page);
  const next = page.getByRole("button", { name: /^(Next key moment|To the end)$/ });
  let guessed = false;
  for (let i = 0; i < 40 && (await next.count()); i += 1) {
    if (!guessed && (await comment(page).getByText(/^What would you play/).isVisible())) {
      guessed = true;
      await press(page.getByRole("button", { name: "Show me" }));
      await expect(comment(page).getByRole("heading", { name: / played \d+\./ })).toBeVisible();
    } else await press(next);
  }
  expect(guessed).toBe(true);
  await expect(page.getByRole("heading", { name: "What to take with you" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add the first 10 moves to My openings" })).toBeVisible();
  await press(page.getByRole("link", { name: "All games" }));
  await expect(waiting).toHaveCount(4);
  await expect(page.getByText("2 games you have been through")).toBeVisible();
});

test("links at the top lead to the parts of the long page", async ({ page, press }) => {
  await page.goto("top-games.html");
  const parts = page.getByRole("navigation", { name: "Parts of this page" });
  await press(parts.getByRole("link", { name: "Who plays your lines" }));
  await expect(page.getByRole("heading", { name: "Who plays your lines" })).toBeInViewport();
  await expect(page.getByRole("heading", { name: "Waiting for you" })).not.toBeInViewport();
});

test("the opening to follow can be chosen, and stays chosen", async ({ page, press }) => {
  await page.goto("top-games.html#following");
  const follows = page.locator(".watches li");
  await expect(follows).toHaveCount(2);
  await press(page.getByRole("button", { name: "Stop following My Caro-Kann" }));
  await expect(statusOf(page)).toHaveText(/no longer follow My Caro-Kann/);
  const name = page.getByRole("combobox", { name: "Name of an opening" });
  await name.fill("Nonsense Opening");
  await press(page.getByRole("button", { name: "Follow", exact: true }));
  await expect(statusOf(page)).toHaveText(/no opening with that name/);
  await expect(page.locator("#opening-names option").first()).toBeAttached();
  await name.fill("catalan opening");
  await press(page.getByRole("button", { name: "Follow", exact: true }));
  await expect(statusOf(page)).toHaveText(/now follow Catalan Opening/);
  await page.getByLabel("Games waiting at a time").selectOption("3");
  await expect(statusOf(page)).toHaveText(/3 games wait/);
  await page.reload();
  await expect(follows).toHaveCount(2);
  await expect(follows.last()).toContainText("Catalan Opening");
  await expect(page.getByLabel("Games waiting at a time")).toHaveValue("3");
});

test("Today ends with a game of top players", async ({ page }) => {
  await page.goto("practise.html");
  await expect(page.locator(".today li").last()).toContainText("A game of top players");
});

test("comments can be asked for on another game", async ({ page, press }) => {
  await page.goto("top-games.html#players");
  const own = page.getByText(/You were with them for/).first();
  await press(page.getByText(/newest games? next to theirs$/).first());
  await expect(own).toBeVisible();
  const player = page.locator(".role-models details").filter({ has: page.locator("[data-action=wish]") }).first();
  await press(player.locator("summary"));
  await press(player.getByRole("button", { name: "Ask for comments" }).first());
  // The name stays open, although its game has no button any more.
  await expect(page.getByText("The comments come with the next update").first()).toBeVisible();
  await expect(own).toBeVisible();
  await page.reload();
  await press(page.locator(".role-models details").filter({ hasText: "The comments come" }).first().locator("summary"));
  await expect(page.getByText("The comments come with the next update").first()).toBeVisible();
});

test("the moves of top players can be explored on the board", async ({ page, press }) => {
  await page.goto("top-games.html#moves");
  await press(page.getByText(/newest games? next to theirs$/).first());
  await expect(page.getByText(/You were with them for/).first()).toBeVisible();
  await press(page.getByRole("link", { name: "Explore their moves" }).first());
  const table = page.locator(".top-moves table");
  await expect(table).toBeVisible();
  await expectNoSidewaysScroll(page);
  const path = page.locator(".top-moves .path");
  const before = await path.textContent();
  await press(table.getByRole("button").first());
  await expect(path).not.toHaveText(before);
  const after = await path.textContent();
  await page.reload();
  await expect(path).toHaveText(after);
  await press(page.getByRole("button", { name: "One move back" }));
  await expect(path).toHaveText(before);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Your moves and theirs" })).toBeVisible();
});

test("a player can be followed", async ({ page, press }) => {
  await page.goto("top-games.html#players");
  const player = page.locator(".role-models details").first();
  await press(player.locator("summary"));
  await press(player.getByRole("button", { name: /^Follow / }));
  await expect(player.locator("summary")).toContainText("you follow them");
  await page.reload();
  await expect(page.getByText("You also follow these players:")).toBeVisible();
  await press(page.locator(".watches").getByRole("button", { name: /^Stop following / }).last());
  await expect(page.getByText("You also follow these players:")).toBeHidden();
});

test("an opening can be played against the moves that top players met", async ({ page, press }) => {
  await page.goto("top-games.html#moves");
  await press(page.getByRole("link", { name: "Play against their moves" }).first());
  await expect(page.getByText(/^Your opponent plays/)).toBeVisible();
  await expect(page.locator(".board.playable")).toBeVisible();
  const again = page.getByRole("button", { name: "Play again" });
  for (let i = 0; i < 10 && !(await again.isVisible()); i += 1) await press(page.getByRole("button", { name: "Show their move" }));
  await expect(page.getByRole("heading", { name: /^0 of \d+ moves? were good$/ })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await press(again);
  await expect(page.getByRole("button", { name: "Show their move" })).toBeVisible();
});

test("the opening of a game can be saved in the Saved Opening it belongs to", async ({ page, press }) => {
  await page.goto("top-games.html");
  await press(page.locator(".model-games a", { hasText: "My Caro-Kann" }).first());
  for (let i = 0; i < 40; i += 1) {
    if (await page.getByRole("heading", { name: "What to take with you" }).isVisible()) break;
    await press(page.locator("[data-action=next-key]"));
  }
  await press(page.getByRole("link", { name: "Add the first 10 moves to My openings" }));
  await expect(page.locator("select[name=target] option:checked")).toHaveText(/My Caro-Kann/);
  await expect(page.getByRole("button", { name: /^Save up to 10\.\.\./ })).toBeVisible();
});

test("plans that differ from those of top players are in a table", async ({ page, press }) => {
  await page.goto("top-games.html#moves");
  const plan = page.locator(".plans").first();
  await expect(plan.getByRole("columnheader", { name: "They" })).toBeVisible();
  await expect(plan.locator("tbody tr").first()).toContainText(/\d+%.*\d+%/s);
  await press(page.getByText("What they usually do").first());
  await expect(page.getByText(/^castle kingside, around move \d+/).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("a round against top players' moves can start where the Player differs", async ({ page, press }) => {
  await page.goto("top-games.html#moves");
  await press(page.getByRole("link", { name: "play from there" }).first());
  await expect(page.getByText(/^You are (White|Black)\./)).toBeVisible();
  await press(page.getByRole("button", { name: "Show their move" }));
  await expect(page.getByText(/is what most top players chose/).first()).toBeVisible();
});

test("the newest strong games are listed", async ({ page }) => {
  // The Demo's games are older than two weeks, so one is added.
  await page.route("**/top-games.json", async (route) => {
    const index = await (await route.fetch()).json();
    const [{ id, white, black, ratings, date, url }] = index.games;
    index.watches[0].recent = { days: 14, found: 7, strongest: [{ id, white, black, ratings, date, url, score: 1 }] };
    await route.fulfill({ json: index });
  });
  await page.goto("top-games.html#recent");
  await expect(page.getByRole("heading", { name: "Played in the last 2 weeks" })).toBeInViewport();
  await expect(page.getByRole("heading", { name: /7 games$/ })).toBeVisible();
});

test("a game can play by itself", async ({ page, press }) => {
  await page.goto("top-games.html");
  await press(page.locator(".model-games a").first());
  await press(page.getByRole("button", { name: "One move on" }));
  await press(page.getByRole("button", { name: "Let it play" }));
  const comment = page.locator(".comment").getByRole("heading");
  await expect(comment).toContainText("played 1.");
  await expect(comment).toContainText("played 2.");
  await press(page.getByRole("button", { name: "Stop" }));
  await expect(page.getByRole("button", { name: "Let it play" })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("a game can be saved with its comments", async ({ page, press }) => {
  await page.goto("top-games.html");
  await press(page.locator(".model-games a").first());
  const waiting = page.waitForEvent("download");
  await press(page.getByRole("button", { name: "Save with comments" }));
  expect((await waiting).suggestedFilename()).toMatch(/^[a-z-]+-\d{4}-\d{2}-\d{2}\.pgn$/);
});
