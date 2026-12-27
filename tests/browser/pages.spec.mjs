// Every page of the Demo opens and shows its content, and no link leads nowhere.
import { expect, expectNoSidewaysScroll, test } from "./demo.mjs";

// Address, the tab it belongs to, and something that is only there once the page has worked.
const PAGES = [
  ["index.html", "Report", (page) => page.locator("#games-out tbody tr").first()],
  ["week.html", "Report", (page) => page.getByRole("link", { name: /^Practise next/ })],
  ["clock.html", "Report", (page) => page.getByRole("img", { name: /^Average time left after each move/ })],
  ["walkthrough.html", "Report", (page) => page.getByRole("link", { name: "Walk through your latest game" })],
  ["strengths.html", "Strengths", (page) => page.getByRole("region", { name: "Strengths" })],
  ["map.html", "Strengths", (page) => page.getByRole("link", { name: /^1\.d4: \d+ Games/ })],
  ["openings.html", "My openings", (page) => page.getByRole("link", { name: /^My Caro-Kann/ })],
  ["openings.html#sheet", "My openings", (page) => page.getByRole("cell", { name: "2.c4", exact: true }).first()],
  ["openings.html#find", "My openings", (page) => page.locator(".results [data-action=pick]").first()],
  ["practise.html", "Practise", (page) => page.getByRole("heading", { name: /^Today: \d+ minutes?$/ })],
  ["practise.html#clock", "Practise", (page) => page.getByRole("button", { name: "Start the clock" })],
  ["practise.html#quick", "Practise", (page) => page.getByRole("heading", { name: "A good move in 5 seconds" })],
  ["practise.html#puzzles", "Practise", (page) => page.locator(".board.playable")],
  ["practise.html#speed", "Practise", (page) => page.getByRole("button", { name: "Start", exact: true })],
  ["practise.html#listen", "Practise", (page) => page.getByRole("button", { name: "Listen", exact: true })],
  ["practise.html#plans", "Practise", (page) => page.getByRole("link", { name: "Play it from here" })],
  ["practise.html#main", "Practise", (page) => page.locator("[data-action=main]").first()],
  ["practise.html#games", "Practise", (page) => page.locator('a[href^="#games/"]').first()],
  ["practise.html#missing", "Practise", (page) => page.getByText(/^As (White|Black), \d+ Games? last year/).first()],
  ["top-games.html", "Practise", (page) => page.locator(".model-games a").first()],
  ["endgames.html", "Practise", (page) => page.getByRole("table").first()],
  ["recommendations.html", "Explore", (page) => page.getByRole("heading", { name: "New openings to explore" })],
];

for (const [address, tab, content] of PAGES) {
  test(`${address} opens`, async ({ page }) => {
    await page.goto(address);
    await expect(content(page)).toBeVisible();
    await expect(page.locator(".tabs a[aria-current]")).toHaveText(tab);
    await expect(page.getByText("Demo with made-up games.")).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}

test("no link or file on any page is missing", async ({ request, baseURL, isMobile }) => {
  test.skip(isMobile, "The files are the same on a phone.");
  const { studies } = await (await request.get("games.json")).json();
  const waiting = ["index.html", ...Object.values(studies).map((slug) => `line-${slug}.html`)];
  const seen = new Set(waiting);
  const missing = [];
  let pages = 0;
  const visit = async (name) => {
    const response = await request.get(name);
    if (!response.ok()) return missing.push(name);
    if (!name.endsWith(".html")) return;
    pages += 1;
    for (const [, link] of (await response.text()).matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      const url = new URL(link.replaceAll("&amp;", "&"), new URL(name, baseURL));
      const next = url.href.slice(baseURL.length).replace(/[?#].*/, "");
      if (!url.href.startsWith(baseURL)) {
        if (url.origin === new URL(baseURL).origin) missing.push(`${link} in ${name}`);
      } else if (next && !seen.has(next)) {
        seen.add(next);
        waiting.push(next);
      }
    }
  };
  while (waiting.length) await Promise.all(waiting.splice(0, 8).map(visit));
  expect(missing).toEqual([]);
  expect(pages).toBeGreaterThan(50);
});
