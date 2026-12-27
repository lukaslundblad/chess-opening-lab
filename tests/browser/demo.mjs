// What every browser test shares: a `page` that fails the test when anything goes wrong behind
// the scenes, and ways to press things that work with a mouse and with a finger.
import { test as base, expect } from "@playwright/test";

const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const problems = [];
    const { origin } = new URL(baseURL);
    page.on("pageerror", (error) => problems.push(`Script error: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`Console: ${message.text()}`);
    });
    page.on("response", (response) => {
      if (response.status() >= 400) problems.push(`${response.status()} for ${response.url()}`);
    });
    // The Demo asks no other website for anything but its font, which the tests do without.
    await page.context().route(
      (url) => url.protocol.startsWith("http") && url.origin !== origin,
      (route) => {
        const address = route.request().url();
        if (FONTS.test(address)) return route.fulfill({ contentType: "text/css", body: "" });
        problems.push(`Asked another website: ${address}`);
        return route.abort();
      },
    );
    await use(page);
    expect(problems, "nothing went wrong behind the scenes").toEqual([]);
  },
  // Clicks on a computer, and taps on a phone.
  press: async ({ hasTouch }, use) => {
    await use((locator) => (hasTouch ? locator.tap() : locator.click()));
  },
  // Moves a piece on a board that can be played on.
  move: async ({ page, press }, use) => {
    await use(async (from, to) => {
      const square = (name) => page.locator(`.playable [data-square="${name}"]`);
      await press(square(from));
      await expect(square(from)).toHaveClass(/selected/);
      await press(square(to));
    });
  },
});

export { expect };

// The status line under a board. A page has one at a time.
export const statusOf = (page) => page.locator(".status");

// Nothing is wider than the screen, so that the page can't be pushed sideways.
export async function expectNoSidewaysScroll(page) {
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wider, "pixels wider than the screen").toBeLessThanOrEqual(0);
}
