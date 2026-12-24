import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TaskBroker } from "../src/broker/index.js";
import { enqueueTask, getTaskStatus } from "../src/broker/queue.js";
import { defaultRenderConcurrency, resolveRenderConcurrency, type StageRunner } from "../src/scheduler.js";

async function waitUntil(check: () => boolean | Promise<boolean>, label: string, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
}

test("render concurrency resolves explicit > env > CPU-derived budget", () => {
  assert.equal(defaultRenderConcurrency(1, 16), 8);
  assert.equal(defaultRenderConcurrency(2, 16), 7);
  assert.equal(defaultRenderConcurrency(3, 16), 5);
  assert.equal(defaultRenderConcurrency(3, 8), 2);
  assert.equal(resolveRenderConcurrency(3, 4, undefined, 16), 4);
  assert.equal(resolveRenderConcurrency(3, undefined, "6", 16), 6);
  assert.equal(resolveRenderConcurrency(3, undefined, undefined, 16), 5);
  assert.equal(resolveRenderConcurrency(3, undefined, "bad", 16), 5);
});

test("broker runs up to --render slots in parallel and passes RENDER_CONCURRENCY", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-render-parallel-"));
  const prevCwd = process.cwd();
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  try {
    process.chdir(root);
    delete process.env.RENDER_CONCURRENCY;
    process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
    const slugs = ["par-a", "par-b", "par-c", "par-d"];
    for (const slug of slugs) {
      mkdirSync(path.join(root, "content", slug), { recursive: true });
      writeFileSync(path.join(root, "content", slug, "script.json"), JSON.stringify({ scenes: [] }), "utf8");
    }
    const queueRoot = path.join(root, "queue");
    const taskIds: string[] = [];
    for (const slug of slugs) {
      const res = await enqueueTask({ slug, options: { force: true } }, { root: queueRoot });
      assert.equal(res.ok, true);
      if (res.ok) taskIds.push(res.task.id);
    }

    let activeRender = 0;
    let maxRender = 0;
    const started: string[] = [];
    const concurrencies = new Set<string>();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      if (ctx.stage !== "render") return { ok: true };
      activeRender++;
      maxRender = Math.max(maxRender, activeRender);
      started.push(ctx.job.slug);
      concurrencies.add(ctx.env.RENDER_CONCURRENCY ?? "");
      await gate;
      activeRender--;
      return { ok: true };
    };
    const broker = new TaskBroker({
      root: queueRoot,
      port: 0,
      gpus: ["0"],
      pollMs: 20,
      dashboard: false,
      render: 3,
      renderConcurrency: 4,
      stageRunner: runner,
    });
    try {
      await broker.start();
      await waitUntil(() => started.length >= 3, "three parallel renders start");
      await new Promise((resolve) => setTimeout(resolve, 120));
      assert.equal(started.length, 3, "fourth render waits for a free render slot");
      assert.equal(maxRender, 3);
      release();
      await waitUntil(async () => {
        const states = await Promise.all(taskIds.map(async (id) => (await getTaskStatus(queueRoot, id)).state));
        return states.every((state) => state === "done");
      }, "all parallel tasks done");
      assert.equal(maxRender, 3);
      assert.deepEqual([...concurrencies], ["4"]);
    } finally {
      await broker.stop();
    }
  } finally {
    process.chdir(prevCwd);
    if (prevEvents === undefined) delete process.env.PIPELINE_EVENTS_FILE;
    else process.env.PIPELINE_EVENTS_FILE = prevEvents;
    rmSync(root, { recursive: true, force: true });
  }
});
