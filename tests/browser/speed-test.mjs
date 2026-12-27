// Measures how fast the Demo opens on a phone, and its Lighthouse scores, and prints the tables
// of docs/accessibility-and-speed.md. It isn't one of the tests, because the times depend on the
// computer. In this folder, after `uv run chess-opening-lab demo` at the top of the repository:
//
//   node speed-test.mjs [folder of the website] [--lighthouse]
//
// The website is served from this computer, compressed and over HTTP/2 like on the real hosts,
// with the network and the processor slowed down to an ordinary phone's.
import { chromium } from "@playwright/test";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createSecureServer } from "node:http2";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";

const LIGHTHOUSE = "lighthouse@13.9.1";
const RUNS = 5;
// What Lighthouse calls a slow 4G connection and a mid-range phone.
const NETWORK = { offline: false, latency: 150, downloadThroughput: 204_800, uploadThroughput: 93_750 };
const SLOWER_CPU = 4;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2",
};

const folder = resolve(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "../../demo-site");
const study = readdirSync(folder).filter((name) => /^line-.*\.html$/.test(name)).sort()[0];
// Name, address, and what is there once the page can be used.
const PAGES = [
  ["Report", "index.html", "#lines-out table"],
  ["Strengths", "strengths.html", ".choices"],
  ["My openings", "openings.html", ".rows li"],
  ["Practise", "practise.html", ".today ol"],
  ["Explore", "recommendations.html", "main h2"],
  ["Walkthrough", "walkthrough.html", ".checked li"],
  ["Opening Map", "map.html", ".block"],
  ["Top players' games", "top-games.html", ".model-games a"],
  ["Your clock", "clock.html", ".clocks svg"],
  ["Study page", study, "main table"],
];

const scratch = mkdtempSync(join(tmpdir(), "speed-"));

function serve() {
  const [key, cert] = ["key.pem", "cert.pem"].map((name) => join(scratch, name));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
    "-keyout", key, "-out", cert], { stdio: "ignore" });
  const options = { key: readFileSync(key), cert: readFileSync(cert), allowHTTP1: true };
  const server = createSecureServer(options, (request, response) => {
    let path = join(folder, decodeURIComponent(new URL(request.url, "https://localhost").pathname));
    if (existsSync(path) && statSync(path).isDirectory()) path = join(path, "index.html");
    if (!existsSync(path)) return response.writeHead(404).end();
    const headers = { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "cache-control": "max-age=600" };
    if (extname(path) === ".woff2") return response.writeHead(200, headers).end(readFileSync(path));
    response.writeHead(200, { ...headers, "content-encoding": "gzip" }).end(gzipSync(readFileSync(path)));
  });
  return new Promise((ready) => server.listen(0, "127.0.0.1", () => ready(server)));
}

async function open(browser, base, address, usable) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.emulateNetworkConditions", NETWORK);
  await session.send("Emulation.setCPUThrottlingRate", { rate: SLOWER_CPU });
  let bytes = 0;
  session.on("Network.loadingFinished", ({ encodedDataLength }) => { bytes += encodedDataLength; });
  await page.addInitScript((selector) => {
    window.moved = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.moved += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
    const look = () => {
      requestAnimationFrame(document.querySelector(selector) ? () => { window.usable = performance.now(); } : look);
    };
    look();
  }, usable);
  await page.goto(`${base}/${address}`);
  await page.waitForFunction(() => window.usable);
  await page.waitForTimeout(1000);
  const result = await page.evaluate(() => ({
    first: performance.getEntriesByName("first-contentful-paint")[0].startTime, usable: window.usable, moved: window.moved,
  }));
  await context.close();
  return { ...result, bytes };
}

const middle = (results, key) => results.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(results.length / 2)];

async function lighthouse(base, address) {
  const file = join(scratch, "lighthouse.json");
  await promisify(execFile)("npx", ["--yes", LIGHTHOUSE, `${base}/${address}`, "--quiet", "--output=json", `--output-path=${file}`,
    "--chrome-flags=--headless --no-sandbox --ignore-certificate-errors"],
  { env: { ...process.env, CHROME_PATH: chromium.executablePath() } });
  const { categories } = JSON.parse(readFileSync(file, "utf8"));
  return ["performance", "accessibility", "best-practices", "seo"].map((name) => Math.round(categories[name].score * 100));
}

const server = await serve();
const base = `https://localhost:${server.address().port}`;
try {
  const browser = await chromium.launch();
  console.log("| Page | First text | Ready to use | Moved while loading | Downloaded |\n|---|---:|---:|---:|---:|");
  for (const [name, address, usable] of PAGES) {
    const results = [];
    for (let i = 0; i < RUNS; i += 1) results.push(await open(browser, base, address, usable));
    const [first, ready] = ["first", "usable"].map((key) => `${(middle(results, key) / 1000).toFixed(1)} s`);
    console.log(`| ${name} | ${first} | ${ready} | ${middle(results, "moved").toFixed(2)} | ${Math.round(middle(results, "bytes") / 1024)} kB |`);
  }
  await browser.close();
  if (process.argv.includes("--lighthouse")) {
    console.log("\n| Page | Performance | Accessibility | Best practices | SEO |\n|---|---:|---:|---:|---:|");
    for (const [name, address] of PAGES) console.log(`| ${name} | ${(await lighthouse(base, address)).join(" | ")} |`);
  }
} finally {
  server.close();
  server.closeAllConnections?.();
  rmSync(scratch, { recursive: true, force: true });
}
process.exit();
