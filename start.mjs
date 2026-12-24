#!/usr/bin/env node
// Root launcher for the persistent broker + dashboard application.
// Defaults: --port 8787 --render 3; Remotion concurrency stays auto (or RENDER_CONCURRENCY/--render-concurrency).
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const userArgs = process.argv.slice(2);
const hasFlag = (flag) => userArgs.some((arg) => arg === flag || arg.startsWith(`${flag}=`));

const args = ["--import", "tsx", path.join(root, "src", "cli.ts"), "broker"];
if (!hasFlag("--port")) args.push("--port", "8787");
if (!hasFlag("--render")) args.push("--render", "3");
args.push(...userArgs);

const child = spawn(process.execPath, args, { cwd: root, stdio: "inherit" });

const forward = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on("SIGINT", () => forward("SIGINT"));
process.on("SIGTERM", () => forward("SIGTERM"));

child.on("error", (err) => {
  console.error(`[start] failed to start broker: ${err.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  process.exitCode = signal ? 1 : (code ?? 1);
});
