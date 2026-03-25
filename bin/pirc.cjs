#!/usr/bin/env node

const { execFileSync } = require("child_process");
const { join } = require("path");

const entry = join(__dirname, "..", "client", "index.ts");

try {
  execFileSync("npx", ["tsx", entry, ...process.argv.slice(2)], {
    stdio: "inherit",
    env: process.env,
  });
} catch (e) {
  process.exit(e.status ?? 1);
}
