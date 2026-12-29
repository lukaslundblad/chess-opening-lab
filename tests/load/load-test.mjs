#!/usr/bin/env node
// The load test of the website (see docs/load-test.md).
//
//   node tests/load/load-test.mjs <folder from make_site.py>   the whole test, on this computer only
//   node tests/load/load-test.mjs --live <address>             100 requests, one at a time, for the login page
//
// The whole test refuses any address that isn't this computer: on Cloudflare's free plan it
// would use up the day's requests and take the website down until midnight UTC.
import { readFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

export const LIVE_REQUESTS = 100;
const LIVE_PAUSE_MS = 200;
const TIMEOUT_MS = 30_000;
// Simulated visitors at the same time. They never pause, so each does the work of many real ones.
const VISITORS = [1, 10, 50, 100, 250];
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

// What the browser asks the Worker for when a page opens. Left out: /api/new-games, which
// contacts chess.com. /api/fetch-games would start a real job and is never sent either.
const SCRIPTS = (names) => names.split(" ").map((name) => `/${name}.mjs`);
export const PAGES = {
  report: [
    "/", "/board.css", "/icon.svg", "/fonts/figtree.woff2", "/nav.js", "/preview.mjs", "/app.js", "/games.json",
  ],
  practise: [
    "/practise", "/board.css", "/icon.svg", "/fonts/figtree.woff2", "/openings.css", "/practise.css",
    "/walkthrough.css", "/top-games.css", "/nav.js",
    ...SCRIPTS(
      "preview practise board board-input chess clock-exercise engine explain focus html lessons line-check line-pages " +
        "line-practice line-reasons listening lost-win main-moves model-game move-judge openings-frequent " +
        "openings-model model-pgn opponent practice-log puzzle-exercise quick-round reasons showing speed-round today " +
        "trial walkthrough walkthrough-view watches",
    ),
    "/lessons.json", "/reasons.json", "/usual-moves.json", "/frequent-openings.json", "/game-moves.json",
    "/practice.json", "/puzzles.json", "/lost-wins.json", "/quick-decisions.json", "/top-games.json",
    "/api/openings", "/api/main-moves", "/api/practice",
  ],
};

export function isLocal(address) {
  return LOCAL.has(new URL(address).hostname);
}

// The time that a share of the requests stayed within, by the nearest-rank method.
export function percentile(sorted, share) {
  return sorted.length ? sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] : NaN;
}

export function summary(times, failures, seconds) {
  const sorted = Float64Array.from(times).sort();
  return {
    requests: sorted.length,
    failures,
    perSecond: sorted.length / seconds,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: percentile(sorted, 1),
  };
}

// Sends requests to one address, over connections that stay open like a browser's.
export class Client {
  constructor(address) {
    this.url = new URL(address);
    const secure = this.url.protocol === "https:";
    this.http = secure ? https : http;
    // Some computers only reach the internet through the proxy in HTTPS_PROXY.
    this.agent = new this.http.Agent({ keepAlive: true, ...(secure && { proxyEnv: process.env }) });
  }

  send(method, target, { cookie, body, type = "application/json" } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) Object.assign(headers, { "content-type": type, "content-length": Buffer.byteLength(body) });
    return new Promise((resolve, reject) => {
      const options = { method, headers, agent: this.agent, timeout: TIMEOUT_MS };
      const request = this.http.request(new URL(target, this.url), options, (response) => {
        const parts = [];
        response.on("data", (part) => parts.push(part));
        response.on("error", reject);
        response.on("end", () =>
          resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts) }),
        );
      });
      request.on("timeout", () => request.destroy(new Error("timeout")));
      request.on("error", reject);
      request.end(body);
    });
  }

  close() {
    this.agent.destroy();
  }
}

// Lets `visitors` run `visit(send, visitor, round)` over and over for some seconds. `send` times
// each request, and counts it as failed unless it has the status that is expected.
export async function load(client, visitors, seconds, visit) {
  const times = [];
  const problems = new Map();
  let failures = 0;
  const send = async (method, target, options = {}, expected = 200) => {
    const start = performance.now();
    let problem = null;
    let response = null;
    try {
      response = await client.send(method, target, options);
      if (response.status !== expected) problem = `${method} ${target}: ${response.status}`;
    } catch (error) {
      problem = `${method} ${target}: ${error.code ?? error.message}`;
    }
    times.push(performance.now() - start);
    if (problem) {
      failures += 1;
      problems.set(problem, (problems.get(problem) ?? 0) + 1);
    }
    return response;
  };
  const start = performance.now();
  const end = start + seconds * 1000;
  await Promise.all(
    Array.from({ length: visitors }, async (_, visitor) => {
      for (let round = 0; performance.now() < end; round += 1) await visit(send, visitor, round);
    }),
  );
  return { ...summary(times, failures, (performance.now() - start) / 1000), problems };
}

const COLUMNS = ["Visitors", "Requests", "Failed", "Per second", "Half within", "95% within", "99% within", "Slowest"];
const ms = (value) => `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;

export function row(visitors, r) {
  const times = [r.p50, r.p95, r.p99, r.max].map(ms);
  return `| ${[visitors, r.requests, r.failures, Math.round(r.perSecond), ...times].join(" | ")} |`;
}

function heading(title) {
  console.log(`\n### ${title}\n\n| ${COLUMNS.join(" | ")} |\n|${"---:|".repeat(COLUMNS.length)}`);
}

// One table: the same visit with more and more visitors. Returns how many requests failed.
async function table(title, client, seconds, visit) {
  heading(title);
  let failures = 0;
  const problems = new Map();
  for (const visitors of VISITORS) {
    const result = await load(client, visitors, seconds, visit);
    console.log(row(visitors, result));
    failures += result.failures;
    for (const [problem, count] of result.problems) problems.set(problem, (problems.get(problem) ?? 0) + count);
  }
  for (const [problem, count] of [...problems].slice(0, 10)) console.log(`\nFailed ${count} times: ${problem}`);
  return failures;
}

const json = (response) => JSON.parse(response.body.toString());
// The Practice Log's key for exercise 0, 1, 2 and so on, up to MAX_LOG: moves of a line, which
// the Worker only checks one by one. They are as long as the lines that people practise.
export const MAX_LOG = 5000;
const STARTS = ["a3", "a4", "b3", "b4", "c3", "c4", "d3", "d4", "e3", "e4"];
const ENDS = ["a6", "a5", "b6", "b5", "c6", "c5", "d6", "d5", "e6", "e5"];
export function lineOf(number) {
  const digits = [Math.floor(number / 1000), Math.floor(number / 100) % 10, Math.floor(number / 10) % 10, number % 10];
  const moves = digits.flatMap((digit) => [STARTS[digit], ENDS[digit]]);
  return `line:white:${moves.join(" ")} Nf3 Nf6 Nc3 Nc6 Be2 Be7 O-O O-O`;
}
const entry = (at) => ({ level: 1, at, right: 1, wrong: 0, first: 1 });

// Many devices change the same opening at once: exactly one may win each round, and nothing
// that was confirmed may be lost.
export async function checkSaves(client, cookie, devices = 50, rounds = 20) {
  const opening = { id: "load-test", name: "Load test", colour: "white", lines: [], notes: {} };
  await client.send("DELETE", "/api/openings/load-test", { cookie });
  const problems = [];
  for (let version = 0; version < rounds; version += 1) {
    const answers = await Promise.all(
      Array.from({ length: devices }, (_, device) => {
        const body = JSON.stringify({ ...opening, name: `Device ${device}`, version });
        return client.send("PUT", "/api/openings/load-test", { cookie, body });
      }),
    );
    const saved = answers.filter((a) => a.status === 200);
    const refused = answers.filter((a) => a.status === 409);
    if (saved.length !== 1 || refused.length !== devices - 1) {
      problems.push(`round ${version}: ${saved.length} saved, ${refused.length} refused`);
      continue;
    }
    const { openings } = json(await client.send("GET", "/api/openings", { cookie }));
    const stored = openings.find((o) => o.id === "load-test");
    if (stored?.name !== json(saved[0]).name) problems.push(`round ${version}: another device's save was stored`);
  }
  await client.send("DELETE", "/api/openings/load-test", { cookie });
  return problems;
}

// Every visitor stores its own exercises in the Practice Log at the same time, `entries` in
// all. All of them have to be there afterwards.
export async function checkPracticeLog(client, cookie, entries = 1000) {
  const sent = Array.from({ length: entries }, (_, n) => [lineOf(n), entry(n + 1)]);
  const answers = await Promise.all(
    sent.map(([key, value]) =>
      client.send("POST", "/api/practice", { cookie, body: JSON.stringify({ [key]: value }) }),
    ),
  );
  const refused = answers.filter((a) => a.status !== 200).length;
  const { log } = json(await client.send("GET", "/api/practice", { cookie }));
  const lost = sent.filter(([key, value]) => log[key]?.at !== value.at).length;
  return [...(refused ? [`${refused} refused`] : []), ...(lost ? [`${lost} lost`] : [])];
}

async function wholeTest(folder, address, seconds) {
  if (!isLocal(address)) throw new Error("The whole test only runs against this computer. See docs/load-test.md.");
  const client = new Client(address);
  const password = (await readFile(path.join(folder, "password.txt"), "utf8")).trim();
  const form = { type: "application/x-www-form-urlencoded", body: new URLSearchParams({ password }).toString() };
  const login = await client.send("POST", "/", form);
  if (login.status !== 303) throw new Error(`The login answered ${login.status}.`);
  const cookie = login.headers["set-cookie"][0].split(";")[0];
  const wrong = { ...form, body: "password=wrong" };

  const open = (page) => async (send) => {
    // The page itself first, and then its files six at a time, like a browser.
    const [first, ...files] = PAGES[page];
    await send("GET", first, { cookie });
    const next = files.values();
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (const file of next) await send("GET", file, { cookie });
    }));
  };

  // Results left from an earlier run would make the storage slower than it says below.
  const { log } = json(await client.send("GET", "/api/practice", { cookie }));
  if (Object.keys(log).length) throw new Error("The storage isn't empty. Delete .wrangler in the website's folder and start again.");

  let failures = 0;
  failures += await table("Not logged in: the login page", client, seconds, (send) => send("GET", "/", {}, 401));
  failures += await table("Logging in, every fourth time with a wrong password", client, seconds, (send, _, round) =>
    round % 4 === 3 ? send("POST", "/", wrong, 401) : send("POST", "/", form, 303));
  failures += await table(`Opening the report (${PAGES.report.length} requests)`, client, seconds, open("report"));
  failures += await table(`Opening Practise (${PAGES.practise.length} requests)`, client, seconds, open("practise"));
  // As many different exercises as a keen player might have, each stored again and again.
  failures += await table("Saving an exercise in the Practice Log", client, seconds, (send, visitor, round) =>
    send("POST", "/api/practice", { cookie, body: JSON.stringify({ [lineOf((visitor * 7 + round) % 500)]: entry(1) }) }));

  console.log("\n### Is everything still right?\n");
  const checks = {
    "50 devices saving the same opening at once, 20 times: one wins each time": await checkSaves(client, cookie),
    "1,000 exercises saved at once: all are stored": await checkPracticeLog(client, cookie),
  };
  for (let first = 0; first < MAX_LOG; first += 100) {
    const batch = Object.fromEntries(Array.from({ length: 100 }, (_, n) => [lineOf(first + n), entry(first + n + 1)]));
    await client.send("POST", "/api/practice", { cookie, body: JSON.stringify(batch) });
  }
  const full = Object.keys(json(await client.send("GET", "/api/practice", { cookie })).log).length;
  checks[`The Practice Log holds its ${MAX_LOG} entries`] = full === MAX_LOG ? [] : [`it has ${full}`];
  const locked = await load(client, 100, seconds, (send, _, round) =>
    send("GET", ["/games.json", "/api/openings", "/api/practice"][round % 3], {}, 401));
  checks[`${locked.requests} requests without the password: none gets in`] = locked.failures ? [`${locked.failures} did`] : [];
  for (const [name, problems] of Object.entries(checks)) {
    console.log(`- ${problems.length ? "FAILED" : "OK"}: ${name}${problems.length ? ` (${problems.join("; ")})` : ""}`);
    failures += problems.length;
  }
  failures += await table(`Reading the Practice Log with ${MAX_LOG} entries`, client, seconds, (send) =>
    send("GET", "/api/practice", { cookie }));
  failures += await table(`Saving an exercise with ${MAX_LOG} entries`, client, seconds, (send, visitor, round) =>
    send("POST", "/api/practice", { cookie, body: JSON.stringify({ [lineOf((visitor * 7 + round) % MAX_LOG)]: entry(1) }) }));
  client.close();
  return failures;
}

// A fixed, small number of requests, one at a time with a pause, that only ask for the login page.
export async function liveCheck(address, pause = LIVE_PAUSE_MS) {
  const client = new Client(address);
  const times = [];
  const statuses = {};
  const start = performance.now();
  for (let n = 0; n < LIVE_REQUESTS; n += 1) {
    const sent = performance.now();
    const { status } = await client.send("GET", "/");
    times.push(performance.now() - sent);
    statuses[status] = (statuses[status] ?? 0) + 1;
    // Anything but the login page means that something is wrong, so stop bothering the site.
    if (status !== 401) break;
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
  client.close();
  const failures = times.length - (statuses[401] ?? 0);
  return { ...summary(times, failures, (performance.now() - start) / 1000), statuses };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      live: { type: "string" },
      url: { type: "string", default: "http://127.0.0.1:8787" },
      seconds: { type: "string", default: "10" },
    },
  });
  if (values.live) {
    const result = await liveCheck(values.live);
    heading("The live website: the login page, one request at a time");
    console.log(row(1, result));
    return result.failures;
  }
  if (positionals.length !== 1) throw new Error("Give the folder from make_site.py, or --live <address>.");
  return wholeTest(positionals[0], values.url, Number(values.seconds));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (failures) => (process.exitCode = failures ? 1 : 0),
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
