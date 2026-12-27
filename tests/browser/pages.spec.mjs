// Every page of the Demo opens and shows its content, and no link leads nowhere.
import { expect, expectNoSidewaysScroll, test } from "./demo.mjs";
import { PAGES } from "./pages.mjs";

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
