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
  await press(page.getByRole("link", { name: "All games" }));
  await expect(waiting).toHaveCount(4);
  await expect(page.getByText("2 games you have been through")).toBeVisible();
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
