// The website works for everyone: axe-core finds nothing wrong on any page, and everything can
// be done with only a keyboard. The scores are written up in docs/accessibility-and-speed.md.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./demo.mjs";
import { PAGES } from "./pages.mjs";

// WCAG 2.2 at levels A and AA, and axe's own advice.
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

async function expectNoProblems(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(RULES).analyze();
  const found = violations.map(({ id, nodes }) => `${id}: ${nodes.length} times, such as ${nodes[0].html.slice(0, 200)}`);
  expect(found, "problems that axe-core found").toEqual([]);
}

for (const [address, , content] of PAGES) {
  test(`axe-core finds no problem on ${address}`, async ({ page }) => {
    await page.goto(address);
    await expect(content(page)).toBeVisible();
    await expectNoProblems(page);
  });
}

test("axe-core finds no problem on a study page, a New Opening, an opening, Practice, a Walkthrough, a Model Game, a Move Tree and Sparring", async ({ page, request }) => {
  const { games, watches } = await (await request.get("top-games.json")).json();
  const { studies } = await (await request.get("games.json")).json();
  const explore = await (await request.get("recommendations.html")).text();
  const [opening] = /try-[0-9a-f]+\.html/.exec(explore);
  const pages = [
    [`line-${Object.values(studies)[0]}.html`, (p) => p.getByRole("heading", { name: "How to solve it" })],
    [opening, (p) => p.getByRole("heading", { name: /The masters' main line/ })],
    ["openings.html#demo-caro-kann", (p) => p.getByRole("heading", { name: "My Caro-Kann" })],
    ["practise.html#today", (p) => p.locator(".board.playable")],
    ["walkthrough.html#latest", (p) => p.getByRole("heading", { name: "The start of the game" })],
    [`top-games.html#${games[0].id}`, (p) => p.getByRole("heading", { name: /^Look at it as/ })],
    [`top-games.html#moves/${watches[0].tree.replace(/^top-moves-|\.json$/g, "")}`, (p) => p.locator(".top-moves table")],
    [`top-games.html#spar/${watches[0].tree.replace(/^top-moves-|\.json$/g, "")}`, (p) => p.locator(".top-moves .board")],
  ];
  for (const [address, content] of pages) {
    await page.goto("about:blank");
    await page.goto(address);
    await expect(content(page)).toBeVisible();
    await expectNoProblems(page);
  }
});

test.describe("with only a keyboard", () => {
  test.skip(({ isMobile }) => isMobile, "A phone has no keyboard.");

  test("the first stop skips the tabs", async ({ page }) => {
    await page.goto("strengths.html");
    // The Demo's own line comes before the page.
    const skip = page.getByRole("link", { name: "Skip to the content" });
    for (let i = 0; i < 4 && !(await skip.evaluate((link) => link === document.activeElement)); i += 1) {
      await page.keyboard.press("Tab");
    }
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("#content")).toBeFocused();
  });

  test("a Puzzle can be asked for help, solved and left", async ({ page }) => {
    await page.goto("practise.html#puzzles");
    const help = page.locator("[data-action=help]");
    await help.focus();
    await page.keyboard.press("Enter");
    await expect(help).toHaveText("Show the move");
    await expect(help).toBeFocused();
    await page.keyboard.press("Enter");
    // The button is gone, so the page's title has the place.
    await expect(page.getByRole("heading", { name: "Your own mistakes" })).toBeFocused();
    await page.locator("[data-action=next-puzzle]").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".count").first()).toContainText("Position 2 of");
    await expect(page.getByRole("heading", { name: "Your own mistakes" })).toBeFocused();
  });

  test("the arrow keys and Enter play a move", async ({ page }) => {
    await page.goto("openings.html#demo-queens-gambit");
    await page.getByRole("button", { name: "First move" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Add line" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".board.playable")).toBeVisible();
    // One stop for the whole board.
    await expect(page.locator('.board [data-square][tabindex="0"]')).toHaveCount(1);
    await page.locator('.board [data-square][tabindex="0"]').focus();
    const square = (name) => page.locator(`.board [data-square="${name}"]`);
    await expect(square("e2")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(square("e2")).toHaveAttribute("aria-pressed", "true");
    await expect(square("e4")).toHaveAccessibleName("e4, can move here");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(page.locator("form[data-form=record]")).toContainText("1.e4");
    await expect(square("e4")).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "White played e4" })).toBeAttached();
  });

  test("opening a page moves on to its title, and a form to its first field", async ({ page }) => {
    await page.goto("openings.html");
    await page.getByRole("link", { name: /^My Caro-Kann/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "My Caro-Kann" })).toBeFocused();
    await page.getByRole("button", { name: "Name and colour" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  });

  test("a deletion is asked about, with the safe answer first", async ({ page }) => {
    await page.goto("openings.html#demo-caro-kann");
    await page.getByRole("button", { name: "Delete opening" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Keep it" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Delete opening" })).toBeFocused();
  });

  test("a Model Game can be gone through", async ({ page }) => {
    await page.goto("top-games.html");
    await page.locator(".model-games a").first().focus();
    await page.keyboard.press("Enter");
    const comment = page.locator(".comment");
    await expect(comment.getByRole("heading", { name: /^Look at it as/ })).toBeVisible();
    await expect(page.locator(".page-title")).toBeFocused();
    await page.getByRole("button", { name: /^Play along/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Show me" })).toBeFocused();
    await page.reload();
    const on = page.getByRole("button", { name: "One move on" });
    await on.focus();
    await page.keyboard.press("Enter");
    await expect(on).toBeFocused();
    const heading = comment.getByRole("heading");
    await expect(heading).toHaveText(/ played 1\./);
    // Read aloud too.
    await expect(page.getByRole("status").filter({ hasText: await heading.textContent() })).toBeAttached();
    // At the last move the button makes way for the one back to the start.
    await page.getByRole("button", { name: "Next key moment" }).focus();
    const start = page.getByRole("button", { name: "Back to the start" });
    for (let i = 0; i < 40 && !(await start.count()); i += 1) await page.keyboard.press("Enter");
    await expect(start).toBeFocused();
  });

  test("a Move Tree can be explored", async ({ page }) => {
    await page.goto("top-games.html#moves");
    await page.getByRole("link", { name: "Explore their moves" }).first().focus();
    await page.keyboard.press("Enter");
    const moves = page.locator(".top-moves table").getByRole("button");
    const path = page.locator(".top-moves .path");
    await expect(moves.first()).toBeVisible();
    const before = await path.textContent();
    await moves.first().focus();
    await page.keyboard.press("Enter");
    await expect(path).not.toHaveText(before);
    // On to the first of the next moves, which is also read aloud.
    await expect(moves.first()).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: / played / })).toBeAttached();
  });

  test("a player of the same lines can be opened, and comments asked for", async ({ page }) => {
    await page.goto("top-games.html#players");
    const player = page.locator(".role-models details").filter({ has: page.locator("[data-action=wish]") }).first();
    await player.locator("summary").focus();
    await page.keyboard.press("Enter");
    await player.getByRole("button", { name: "Ask for comments" }).first().focus();
    await page.keyboard.press("Enter");
    const asked = page.getByRole("button", { name: "The comments come with the next update" });
    await expect(asked).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "The comments come with the next update" })).toBeAttached();
    await expectNoProblems(page);
  });

  test("a Model Game plays by itself, and stops", async ({ page }) => {
    await page.goto("top-games.html");
    await page.locator(".model-games a").first().focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Let it play" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Let it play" })).toBeFocused();
  });

  test("Quick moves goes straight to the board, and says how the move was", async ({ page }) => {
    await page.goto("practise.html#quick");
    await page.getByRole("button", { name: "Start", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator('.board [data-square][tabindex="0"]')).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "Your opponent just played" })).toBeAttached();
    // Nothing is played, so the time runs out.
    await expect(page.getByRole("status").filter({ hasText: "Time is up." })).toBeAttached({ timeout: 10_000 });
    await expect(page.locator('.board [data-square][tabindex="0"]')).toBeFocused();
    await expectNoProblems(page);
  });

  test("Sparring says what the top players chose", async ({ page }) => {
    await page.goto("top-games.html#moves");
    await page.getByRole("link", { name: "Play against their moves" }).first().focus();
    await page.keyboard.press("Enter");
    const show = page.getByRole("button", { name: "Show their move" });
    await show.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "is what most top players chose" })).toBeAttached();
    const again = page.getByRole("button", { name: "Play again" });
    for (let i = 0; i < 12 && !(await again.count()); i += 1) await page.keyboard.press("Enter");
    await expect(again).toBeFocused();
    await expectNoProblems(page);
  });

  test("a link to a part of the page leads there, and a player can be followed", async ({ page }) => {
    await page.goto("top-games.html");
    await page.getByRole("link", { name: "Who plays your lines" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Who plays your lines" })).toBeFocused();
    await page.keyboard.press("Tab");
    const summary = page.locator("#players ~ .groups summary").first();
    await expect(summary).toBeFocused();
    await page.keyboard.press("Enter");
    const follow = page.locator("#players ~ .groups").first().getByRole("button", { name: /^Follow / });
    await expect(follow).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(follow).toBeFocused();
    await page.keyboard.press("Enter");
    const stop = page.locator("#players ~ .groups").first().getByRole("button", { name: /^Stop following/ });
    await expect(stop).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: /^You follow / })).toBeAttached();
  });

  test("an opening can be followed and left", async ({ page }) => {
    await page.goto("top-games.html#following");
    await page.getByRole("button", { name: "Stop following My Caro-Kann" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "You no longer follow My Caro-Kann" })).toBeAttached();
    await expect(page.getByRole("button", { name: /^Stop following/ })).toBeFocused();
  });

  test("the moves in the report show their positions", async ({ page }) => {
    await page.goto("index.html");
    const table = page.locator("#lines-out table");
    await expect(table.locator("[data-stop]")).toHaveCount(1);
    await page.getByRole("link", { name: "Openings that win and lose you points" }).focus();
    await page.keyboard.press("Tab");
    const preview = page.locator(".board.preview");
    await expect(preview).toBeVisible();
    const first = await page.evaluate(() => document.activeElement.textContent);
    await page.keyboard.press("ArrowRight");
    await expect(preview).toBeVisible();
    expect(await page.evaluate(() => document.activeElement.textContent)).not.toBe(first);
    await expect(page.locator("#strengths-out table").first().locator("[data-stop]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
  });
});

test("nothing moves when the report's Games arrive", async ({ page }) => {
  await page.route("**/games.json", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.addInitScript(() => {
    window.moved = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.moved += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("index.html#games");
  await expect(page.locator("#games-out tbody tr").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Games", exact: true })).toBeInViewport();
  // Google calls less than 0.1 good.
  expect(await page.evaluate(() => window.moved)).toBeLessThan(0.1);
});
