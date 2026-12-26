import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const guard = JSON.parse(readFileSync(`${root}package.json`, "utf8")).bin.wrangler;

function run(env) {
  const { WORKERS_CI, WORKERS_CI_BRANCH, ...rest } = process.env;
  return spawnSync(process.execPath, [guard, "versions", "upload"], {
    cwd: root,
    env: { ...rest, ...env },
    encoding: "utf8",
  });
}

test("a Cloudflare build of a branch with no website passes and publishes nothing", () => {
  const result = run({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Nothing to publish from main/);
});

test("the stand-in never passes for the data branch, so a missed deploy shows", () => {
  assert.equal(run({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "data" }).status, 1);
});

test("the stand-in never passes outside Cloudflare or when the branch is unknown", () => {
  assert.equal(run({}).status, 1);
  assert.equal(run({ WORKERS_CI: "1" }).status, 1);
});
