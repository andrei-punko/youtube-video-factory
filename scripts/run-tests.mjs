// @ts-check
// Cross-platform test runner: discovers tests/*.test.ts itself instead of relying on shell glob expansion
// (Windows cmd does not expand globs, and npm wrappers differ between bash/cmd/PowerShell).
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testsDir = path.join(ROOT, "tests");
const files = readdirSync(testsDir)
  .filter((f) => f.endsWith(".test.ts"))
  .sort()
  .map((f) => path.relative(ROOT, path.join(testsDir, f)).replace(/\\/g, "/"));

if (files.length === 0) {
  console.error(`[test] no *.test.ts files found in ${testsDir}`);
  process.exit(1);
}

const res = spawnSync(process.execPath, ["--import", "tsx", "--test", ...process.argv.slice(2), ...files], {
  cwd: ROOT,
  stdio: "inherit",
  env: process.env,
});
if (res.error) {
  console.error(`[test] failed to start node --test: ${res.error.message}`);
  process.exit(1);
}
process.exit(res.status ?? 1);
