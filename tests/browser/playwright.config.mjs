// Clicks through the Demo at computer and phone size. Build it first, with
// `uv run chess-opening-lab demo` at the top of the repository.
import { defineConfig, devices } from "@playwright/test";

const PORT = 8765;
const inCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: ".",
  fullyParallel: true,
  forbidOnly: inCI,
  retries: inCI ? 1 : 0,
  workers: inCI ? 2 : undefined,
  reporter: inCI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
  // Stockfish runs in the browser in some of the tests, which takes longer on a slow computer.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    // In a folder below the address, as on GitHub Pages.
    baseURL: `http://127.0.0.1:${PORT}/demo-site/`,
    locale: "en-GB",
    timezoneId: "Europe/Stockholm",
    screenshot: "only-on-failure",
    trace: "on-first-retry",
  },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory ../..`,
    url: `http://127.0.0.1:${PORT}/demo-site/index.html`,
    reuseExistingServer: !inCI,
    // It writes every request to stderr.
    stderr: "ignore",
  },
});
