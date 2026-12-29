// My openings: looking through a Saved Opening, writing one down and practising it.
import { expect, expectNoSidewaysScroll, statusOf, test } from "./demo.mjs";

test("the arrows step through a Saved Line", async ({ page, press }) => {
  await page.goto("openings.html");
  await press(page.getByRole("link", { name: /^Queen's Gambit 2 lines/ }));
  await expect(page.getByLabel("Your note after 2.c4")).toHaveValue(/Not a real gambit/);
  await press(page.getByRole("button", { name: "Last move" }));
  await expect(page.locator("textarea[data-note]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next move" })).toBeDisabled();
  await press(page.getByRole("button", { name: "First move" }));
  await expect(page.getByLabel("Your note at the start")).toBeVisible();
  // Stockfish judges the position on the board.
  await expect(page.locator(".eval-text")).toContainText(/for you, by Stockfish at depth \d+/);
});

test("playing moves on an opening's board finds the line and its name", async ({ page, press, move }) => {
  await page.goto("openings.html");
  await press(page.getByRole("link", { name: /^Caro-Kann Defense/ }));
  const finder = page.locator(".finder");
  await expect(finder).toContainText(/All \d+ lines start like this/);
  for (const [from, to] of [["e2", "e4"], ["c7", "c6"], ["d2", "d4"], ["d7", "d5"]]) await move(from, to);
  await expect(finder).toContainText(/\d+ of your \d+ lines fit/);
  await expect(finder.getByRole("button", { name: /^3\.e5 Advance Variation/ })).toBeVisible();
  await move("e4", "e5");
  await expect(finder.locator("> b")).toHaveText("Advance Variation");
  await expect(finder).toContainText(/The only one of your \d+ lines that fits/);
  await expect(page.locator(".saved-line.current h3").last()).toContainText("Advance Variation");
  await expectNoSidewaysScroll(page);

  // A move that no line has stays on the board, and the way back is one press.
  await move("h7", "h5");
  await expect(finder.locator("> b")).toHaveText("None of your lines has 3...h5 here");
  await expect(page.locator("textarea[data-note]")).toHaveCount(0);
  await press(finder.getByRole("button", { name: "Back to your lines" }));
  await expect(finder.locator("> b")).toHaveText("Advance Variation");
  await press(finder.getByRole("button", { name: /^3\.\.\.Bf5/ }));
  await expect(page.getByLabel("Your note after 3...Bf5")).toBeVisible();

  // The same position by another move order is the same line.
  await press(page.getByRole("button", { name: "First move" }));
  for (const [from, to] of [["d2", "d4"], ["c7", "c6"], ["e2", "e4"], ["d7", "d5"], ["e4", "e5"]]) await move(from, to);
  await expect(finder.locator("> b")).toHaveText("Advance Variation");
  // Nothing was saved by playing.
  await page.reload();
  await expect(finder).toContainText(/All \d+ lines start like this/);
});

test("an opening can be written down, kept, practised and thrown away", async ({ page, press, move }) => {
  await page.goto("openings.html");
  await press(page.getByRole("button", { name: "Add opening" }));
  await page.getByLabel("Name").fill("Scotch for the test");
  await press(page.getByRole("button", { name: "Create" }));
  await expect(page.getByText("Play the moves for both sides on the board.")).toBeVisible();
  for (const [from, to] of [["e2", "e4"], ["e7", "e5"], ["g1", "f3"], ["b8", "c6"], ["d2", "d4"]]) await move(from, to);
  await expect(page.locator("form[data-form=record]")).toContainText("1.e4 e5 2.Nf3 Nc6 3.d4");
  await press(page.getByRole("button", { name: "Save line" }));
  await expect(statusOf(page)).toHaveText("Line saved.");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Scotch for the test" })).toBeVisible();

  await press(page.getByRole("button", { name: "Practise", exact: true }));
  await expect(page.getByRole("heading", { name: "Practise Scotch for the test" })).toBeVisible();
  // Stockfish compares a move that isn't the line's.
  await move("g2", "g4");
  await expect(statusOf(page)).toContainText(/^g4 is .+ worse than the move to find\. Black answers \S+ Try again\.$/);
  await move("e2", "e4");
  await move("g1", "f3");
  await move("d2", "d4");
  await expect(statusOf(page)).toContainText("Line done.");

  await page.goto("openings.html");
  await expect(page.getByRole("link", { name: /^Scotch for the test/ })).toBeVisible();
  await press(page.getByRole("button", { name: "start over" }));
  await expect(page.getByRole("link", { name: /^My Caro-Kann/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Scotch for the test/ })).toHaveCount(0);
});

test("a line that was found can be saved", async ({ page, press }) => {
  await page.goto("openings.html#find");
  await page.getByLabel("Search for lines").fill("Catalan Opening: Open Defense");
  await press(page.locator(".results [data-action=pick]").filter({ hasText: "Catalan Opening: Open Defense" }).first());
  await expect(page.getByLabel("Name of the opening")).toHaveValue("Catalan Opening");
  await press(page.getByRole("button", { name: /^Save up to/ }));
  await expect(statusOf(page)).toContainText("Saved in Catalan Opening.");
  await page.goto("openings.html");
  await expect(page.getByRole("link", { name: /^Catalan Opening 1 line, saved by you/ })).toBeVisible();
});

test("an opening with a star is listed first, also after a reload", async ({ page, press }) => {
  await page.goto("openings.html");
  const star = page.getByRole("button", { name: "Favourite: My Caro-Kann" });
  const titles = page.locator("#openings-app h2");
  await expect(star).toHaveAttribute("aria-pressed", "false");
  await expect(titles.first()).toHaveText("You play White");
  await press(star);
  await expect(statusOf(page)).toHaveText("My Caro-Kann is now at the top.");
  await expect(titles.first()).toHaveText("Favourites");
  await expect(star).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".rows").first().getByRole("link")).toHaveCount(1);
  await expect(page.locator(".rows").first().getByRole("link", { name: /^My Caro-Kann Black, / })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await press(star);
  await expect(star).toHaveAttribute("aria-pressed", "false");
  await expect(titles.first()).toHaveText("You play White");
});
