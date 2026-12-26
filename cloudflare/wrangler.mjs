#!/usr/bin/env node
// Stands in for Cloudflare's `wrangler` on every branch except `data`.
//
// Cloudflare builds every branch, but only `data` holds a website (see docs/adr/0003).
// On the others the real tool finds nothing to publish and fails, which put a red check
// on every pull request. package.json makes `npx wrangler` run this file there instead.
// It never uploads anything. The `data` branch has no package.json, so it gets the real tool.
import process from "node:process";

const branch = process.env.WORKERS_CI_BRANCH;

if (process.env.WORKERS_CI && branch && branch !== "data") {
  console.log(`Nothing to publish from ${branch}: the website is published from the data branch.`);
} else {
  console.error("This is not the real wrangler. Use `npx wrangler@latest` in the data folder.");
  process.exitCode = 1;
}
