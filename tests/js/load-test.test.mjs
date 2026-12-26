// Tests for the load test itself, against a small server on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  checkPracticeLog, checkSaves, Client, isLocal, lineOf, LIVE_REQUESTS, liveCheck, load, MAX_LOG, PAGES, percentile, row,
  summary,
} from "../load/load-test.mjs";
import { OpeningsStore } from "../../src/chess_opening_lab/web/worker.mjs";

const WEB = new URL("../../src/chess_opening_lab/web/", import.meta.url);

// Runs `answer(request, body)`, which gives [status, body], as a server until the test is over.
async function serve(t, answer) {
  const server = http.createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    const [status, text] = await answer(request, body);
    response.writeHead(status).end(text);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${server.address().port}`;
  const client = new Client(address);
  t.after(() => (client.close(), server.close()));
  return { address, client };
}

// The Worker's real storage class, behind a server. Like Cloudflare, it finishes one request's
// reading and writing before the next one's.
function store(change = (stored) => stored) {
  const values = new Map();
  const real = new OpeningsStore({
    storage: {
      get: async (key) => structuredClone(values.get(key)),
      put: async (key, value) => void values.set(key, change(structuredClone(value))),
      delete: async (key) => values.delete(key),
      list: async ({ prefix }) => new Map([...values].filter(([key]) => key.startsWith(prefix))),
    },
  });
  let last = Promise.resolve();
  return (request, body) => {
    last = last.then(async () => {
      const init = { method: request.method, ...(body && { body }) };
      const response = await real.fetch(new Request(`http://site.example${request.url}`, init));
      return [response.status, await response.text()];
    });
    return last;
  };
}

test("times are summed up by the nearest rank", () => {
  const times = Array.from({ length: 100 }, (_, n) => 100 - n);
  assert.deepEqual(summary(times, 2, 10), { requests: 100, failures: 2, perSecond: 10, p50: 50, p95: 95, p99: 99, max: 100 });
  assert.equal(percentile([7], 0.5), 7);
  assert.equal(row(10, summary(times, 2, 10)), "| 10 | 100 | 2 | 10 | 50 ms | 95 ms | 99 ms | 100 ms |");
});

test("the whole test only runs against this computer", () => {
  for (const address of ["http://localhost:8787", "http://127.0.0.1:8787", "http://[::1]:8787"]) assert.ok(isLocal(address));
  for (const address of ["https://site.example", "http://localhost.site.example", "http://127.0.0.1@site.example"]) {
    assert.ok(!isLocal(address));
  }
  const script = fileURLToPath(new URL("../load/load-test.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [script, "folder", "--url", "https://site.example"], { encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /only runs against this computer/);
});

test("answers with the wrong status and lost connections count as failed", async (t) => {
  let asked = 0;
  const { client } = await serve(t, () => [(asked += 1) % 2 ? 200 : 503, "x"]);
  const result = await load(client, 4, 0.2, (send) => send("GET", "/"));
  assert.equal(result.requests, asked);
  assert.equal(result.failures, Math.floor(asked / 2));
  assert.deepEqual([...result.problems.keys()], ["GET /: 503"]);

  const gone = await load(new Client("http://127.0.0.1:1"), 1, 0.05, (send) => send("GET", "/"));
  assert.equal(gone.failures, gone.requests);
});

test("the live check sends a fixed number of requests for the login page, one at a time", async (t) => {
  let asked = 0;
  let open = 0;
  const { address } = await serve(t, async (request) => {
    assert.equal(`${request.method} ${request.url}`, "GET /");
    assert.equal((open += 1), 1);
    await new Promise((resolve) => setTimeout(resolve, 1));
    open -= 1;
    asked += 1;
    return [401, "login"];
  });
  const result = await liveCheck(address, 0);
  assert.equal(asked, LIVE_REQUESTS);
  assert.equal(result.failures, 0);
});

test("the live check stops at the first answer that isn't the login page", async (t) => {
  let asked = 0;
  const { address } = await serve(t, () => [(asked += 1) < 3 ? 401 : 429, ""]);
  assert.equal((await liveCheck(address, 0)).failures, 1);
  assert.equal(asked, 3);
});

test("the made-up exercises are all different and ones the Worker accepts", async (t) => {
  assert.equal(new Set(Array.from({ length: MAX_LOG }, (_, n) => lineOf(n))).size, MAX_LOG);
  const { client } = await serve(t, store());
  assert.deepEqual(await checkPracticeLog(client, undefined, 50), []);
});

test("lost saves are noticed", async (t) => {
  const { client } = await serve(t, store((value) => ({ ...value, at: 0 })));
  assert.deepEqual(await checkPracticeLog(client, undefined, 20), ["20 lost"]);
});

test("one device wins when many save the same opening, and more than one is noticed", async (t) => {
  const { client } = await serve(t, store());
  assert.deepEqual(await checkSaves(client, undefined, 8, 3), []);
  // Every save counts as the first one, so nobody is refused.
  const broken = await serve(t, (request, body) => [200, body || JSON.stringify({ openings: [] })]);
  assert.deepEqual(await checkSaves(broken.client, undefined, 8, 1), ["round 0: 8 saved, 0 refused"]);
});

test("the Practise page is asked for with every script it loads", async () => {
  const found = new Set(["preview.mjs", "practise.mjs"]);
  for (const name of found) {
    const text = await readFile(new URL(name, WEB), "utf8");
    for (const [, imported] of text.matchAll(/^import [^;]*? from "\.\/([\w-]+\.mjs)"/gm)) found.add(imported);
  }
  const asked = PAGES.practise.filter((address) => address.endsWith(".mjs")).map((address) => address.slice(1));
  assert.deepEqual(asked.sort(), [...found].sort());
});
