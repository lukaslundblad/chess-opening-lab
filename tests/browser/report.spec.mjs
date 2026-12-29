// The report: its filters, the board behind a move, and the way to a study page.
import { expect, expectNoSidewaysScroll, test } from "./demo.mjs";

const gamesFound = async (page) =>
  Number(/^([\d,]+) of/.exec(await page.locator("#summary b").innerText())[1].replace(",", ""));

test("the filters choose the Games, and are kept between the tabs", async ({ page, press }) => {
  await page.goto("index.html");
  await expect(page.locator("#summary")).toContainText("(all time)");
  const all = await gamesFound(page);

  await page.getByLabel("Period").selectOption({ label: "Last 3 months" });
  await expect(page.locator("#summary")).toContainText("(last 3 months)");
  const recent = await gamesFound(page);
  expect(recent).toBeGreaterThan(0);
  expect(recent).toBeLessThan(all);

  await page.locator("#opening").fill("Caro");
  await expect(page.locator("#summary")).toContainText("matching “Caro”");
  expect(await gamesFound(page)).toBeLessThan(recent);
  for (const opening of await page.locator("#games-out tbody td:nth-child(4)").allInnerTexts()) {
    expect(opening).toContain("Caro");
  }

  const tabs = page.getByRole("navigation", { name: "Pages" });
  await press(tabs.getByRole("link", { name: "Strengths" }));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Strengths and weaknesses");
  await press(tabs.getByRole("link", { name: "Report" }));
  await expect(page.locator("#summary")).toContainText("matching “Caro”");
  await expect(page.locator("#opening")).toHaveValue("Caro");
  await expect(page.getByLabel("Period")).toHaveValue("3m");

  await page.locator("#opening").fill("no such opening");
  await expect(page.locator("#summary")).toContainText("No Games");
});

test("pointing at a move shows its position", async ({ page, isMobile, press }) => {
  await page.goto("index.html");
  const move = page.locator("#lines-out [data-before]").first();
  // Below the bar that stays at the top.
  await move.evaluate((element) => element.scrollIntoView({ block: "center" }));
  // On the first word, because between two moves there is nothing to show.
  const position = { x: 10, y: 10 };
  await (isMobile ? move.tap({ position }) : move.hover({ position }));
  const preview = page.locator(".board.preview");
  await expect(preview).toBeVisible();
  await expect(preview.locator("svg").first()).toBeVisible();
  const outside = page.getByRole("heading", { name: "Problem Lines" });
  await (isMobile ? press(outside) : outside.hover());
  await expect(preview).toHaveCount(0);
});

test("a Problem Line leads to its study page, and to practising it", async ({ page, press }) => {
  await page.goto("index.html");
  await press(page.getByRole("link", { name: "Study this line" }).first());
  await expect(page.getByRole("heading", { name: "How to solve it" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await press(page.locator('main a[href^="openings.html#try/"]').first());
  await expect(page.getByRole("heading", { name: /^Practise/ })).toBeVisible();
  await expect(page.locator(".board")).toBeVisible();
  await press(page.getByRole("link", { name: "← Study page" }));
  await expect(page.getByRole("heading", { name: "How to solve it" })).toBeVisible();
});

test("Strengths and Weaknesses are shown one at a time", async ({ page, press }) => {
  await page.goto("strengths.html");
  const [strengths, weaknesses] = ["Strengths", "Weaknesses"].map((name) => page.getByRole("region", { name }));
  await expect(strengths).toBeVisible();
  await expect(weaknesses).toBeHidden();
  await press(page.locator("label", { hasText: "Practise these" }));
  await expect(weaknesses).toBeVisible();
  await expect(strengths).toBeHidden();
});

test("a Game can be saved as a Favourite, opened again and taken away", async ({ page, press }) => {
  // The star changes before the Demo has stored it, and leaving the page at once would stop that.
  const stored = (count) => expect.poll(() => page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.includes(":favourite:")).length)).toBe(count);
  const star = (scope) => scope.getByRole("button", { name: /^Favourite: the game against / });
  await page.goto("index.html");
  const row = page.locator("#games-out tbody tr").first();
  const opponent = await row.locator("td").nth(2).innerText();
  await expect(star(row)).toHaveAttribute("aria-pressed", "false");
  await press(star(row));
  await expect(star(row)).toHaveAttribute("aria-pressed", "true");
  // The table is drawn again, and still knows it.
  await page.locator("#opening").fill("no such opening");
  await page.locator("#opening").fill("");
  await expect(star(row)).toHaveAttribute("aria-pressed", "true");
  await stored(1);

  await press(page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Favourites" }));
  const saved = page.locator(".favourites li");
  await expect(saved).toHaveCount(1);
  await expectNoSidewaysScroll(page);
  await press(saved.getByRole("link", { name: opponent }));
  await expect(page.getByRole("heading", { name: new RegExp(`against ${opponent}$`) })).toBeVisible();
  await expect(star(page)).toHaveAttribute("aria-pressed", "true");
  await expectNoSidewaysScroll(page);

  await page.goto("favourites.html");
  await press(star(saved));
  await expect(star(saved)).toHaveAttribute("aria-pressed", "false");
  await stored(0);
  await page.reload();
  await expect(page.getByText("You have no favourite games yet.")).toBeVisible();
});

test("a block on the Opening Map opens what comes after it", async ({ page, press }) => {
  await page.goto("map.html");
  await press(page.getByRole("link", { name: /^1\.d4 Nf6 2\.c4: / }));
  await expect(page).toHaveURL(/#white\/d4%20Nf6%20c4$/);
  await expect(page.getByRole("link", { name: /^1\.d4 Nf6 2\.c4 e6 3\.\w+/ }).first()).toBeVisible();
});
