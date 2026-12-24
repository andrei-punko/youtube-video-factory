/**
 * Regenerate (generate + validate) an explicit list of slugs as a tracked batch:
 * emits the same journal events as `cli batch` so the dashboard/status show progress.
 *
 * Usage: npx tsx scripts/regenerate.ts <slug...>
 */
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { emitEvent } from "../src/events.js";
import { assertSlug, slugPaths } from "../src/paths.js";

const TSX_CLI = path.join("node_modules", "tsx", "dist", "cli.mjs");
const CLI = path.join("src", "cli.ts");

function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  }
}

async function main(): Promise<void> {
  const slugs = process.argv.slice(2).map((s) => assertSlug(s));
  if (!slugs.length) {
    console.error("usage: tsx scripts/regenerate.ts <slug...>");
    process.exitCode = 1;
    return;
  }
  const batchId = `regen-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  process.env.PIPELINE_BATCH_ID = batchId;
  process.env.PIPELINE_EVENTS_FILE = path.resolve(process.env.PIPELINE_EVENTS_FILE ?? path.join("logs", "events.jsonl"));

  emitEvent({
    type: "batch_started",
    batchId,
    pid: process.pid,
    options: { command: "regenerate", slugs },
    slugs,
  });
  for (const slug of slugs) {
    emitEvent({ type: "job_planned", batchId, slug, stages: ["generate"] });
  }

  let current: ChildProcess | undefined;
  let interrupted = false;
  process.once("SIGINT", () => {
    interrupted = true;
    if (current) killTree(current);
  });

  const completed: { slug: string; ok: boolean }[] = [];
  for (let i = 0; i < slugs.length; i++) {
    if (interrupted) break;
    const slug = slugs[i]!;
    const paths = slugPaths(slug);
    mkdirSync(paths.logsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const logPath = path.join(paths.logsDir, `regen-generate-${stamp}.log`);
    const fd = openSync(logPath, "a");
    const started = Date.now();
    console.log(`[regen ${i + 1}/${slugs.length}] ${slug}: generate start → ${logPath}`);
    current = spawn(process.execPath, [TSX_CLI, CLI, "generate", slug], {
      cwd: process.cwd(),
      env: { ...process.env, PIPELINE_BATCH_ID: batchId, PIPELINE_EVENTS_FILE: process.env.PIPELINE_EVENTS_FILE },
      stdio: ["ignore", fd, fd],
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    const child = current;
    emitEvent({ type: "stage_started", batchId, slug, stage: "generate", pid: child.pid });
    const code = await new Promise<number | null>((resolve) => {
      child.on("error", () => resolve(null));
      child.on("close", (c) => resolve(c));
    });
    closeSync(fd);
    current = undefined;
    const ok = code === 0;
    const ms = Date.now() - started;
    emitEvent({
      type: "stage_finished",
      batchId,
      slug,
      stage: "generate",
      ok,
      ms,
      ...(ok ? {} : { error: `generate exit ${code}` }),
    });
    emitEvent({ type: "job_done", batchId, slug, status: ok ? "done" : "failed", ...(ok ? {} : { error: `generate exit ${code}` }) });
    completed.push({ slug, ok });
    console.log(`[regen ${i + 1}/${slugs.length}] ${slug}: ${ok ? "done" : "FAILED"} in ${(ms / 1000).toFixed(1)}s`);
  }

  for (let i = completed.length; i < slugs.length; i++) {
    emitEvent({ type: "job_done", batchId, slug: slugs[i]!, status: "cancelled" });
  }
  emitEvent({
    type: "batch_finished",
    batchId,
    interrupted,
    jobs: completed.map((c) => ({ slug: c.slug, status: c.ok ? "done" : "failed" })),
  });
  const pass = completed.filter((c) => c.ok).length;
  const fail = completed.length - pass;
  console.log(`[regen] done: pass=${pass} fail=${fail}${interrupted ? " (interrupted)" : ""}`);
  if (fail > 0 || interrupted) process.exitCode = 1;
}

void main();
