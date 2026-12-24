import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TaskBroker } from "../src/broker/index.js";
import {
  claimPending,
  enqueueTask,
  getTaskStatus,
  hasCancelMarker,
  queueSnapshot,
  writeCancelMarkerSync,
} from "../src/broker/queue.js";
import { readEvents, type PipelineEvent } from "../src/events.js";
import { isProcessAlive } from "../src/paths.js";
import type { StageRunner } from "../src/scheduler.js";

async function waitUntil(check: () => boolean | Promise<boolean>, label: string, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function setupEnv(root: string): () => void {
  const prev = process.env.PIPELINE_EVENTS_FILE;
  const file = path.join(root, "events.jsonl");
  process.env.PIPELINE_EVENTS_FILE = file;
  return () => {
    if (prev === undefined) delete process.env.PIPELINE_EVENTS_FILE;
    else process.env.PIPELINE_EVENTS_FILE = prev;
  };
}

const REPO_CWD = process.cwd();

/** Destructive cancel deletes per-slug files: run broker tests in a temp cwd with copied fixtures. */
function setupTempCwd(root: string, slugs: string[]): () => void {
  for (const slug of slugs) {
    cpSync(path.join(REPO_CWD, "content", slug), path.join(root, "content", slug), { recursive: true });
  }
  const prev = process.cwd();
  process.chdir(root);
  return () => process.chdir(prev);
}

test("second broker refuses to start on the same queue root while lock is held", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-broker-"));
  const restoreEnv = setupEnv(root);
  const runner: StageRunner = async (ctx) => {
    ctx.onStarted();
    return { ok: true };
  };
  const first = new TaskBroker({ root, port: 0, gpus: ["0"], pollMs: 30, stageRunner: runner });
  const second = new TaskBroker({ root, port: 0, gpus: ["0"], pollMs: 30, stageRunner: runner });
  try {
    await first.start();
    await assert.rejects(() => second.start(), /broker is already running/);
  } finally {
    await first.stop();
    restoreEnv();
    rmSync(root, { recursive: true, force: true });
  }
});

test("broker picks up new tasks while running without restart, keeps one batch session, and completes both", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-broker-"));
  const restoreEnv = setupEnv(root);
  try {
    const a = await enqueueTask({ slug: "two-sum", options: { force: true } }, { root });
    assert.equal(a.ok, true);
    if (!a.ok) return;
    const started = deferred();
    let release!: () => void;
    const calls: string[] = [];
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      calls.push(`${ctx.job.taskId}:${ctx.stage}`);
      if (ctx.job.taskId === a.task.id && ctx.stage === "voice") {
        started.resolve();
        await new Promise<void>((resolve) => {
          release = resolve;
          ctx.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        if (ctx.signal.aborted) return { ok: false, error: "cancelled" };
      }
      return { ok: true };
    };
    const broker = new TaskBroker({ root, port: 0, gpus: ["0"], pollMs: 30, stageRunner: runner });
    try {
      const startedResult = await broker.start();
      assert.match(startedResult.url ?? "", /^http:\/\/127\.0\.0\.1:\d+\/$/);
      await started.promise;
      const b = await broker.enqueue({ slug: "binary-search", options: { force: true } });
      assert.equal(b.status, 202);
      const taskBId = (b.body as { taskId: string }).taskId;
      await broker.tick();
      const snap = await queueSnapshot(root);
      assert.equal(snap.counts.active, 2);
      release();
      await waitUntil(async () => {
        const stA = await getTaskStatus(root, a.task.id);
        const stB = await getTaskStatus(root, taskBId);
        return stA.state === "done" && stB.state === "done";
      }, "both dynamic tasks done");
      assert.ok(calls.includes(`${taskBId}:voice`));
      assert.ok(calls.includes(`${taskBId}:timeline`));
      assert.ok(calls.includes(`${taskBId}:render`));
      const events = readEvents() as PipelineEvent[];
      assert.equal(events.filter((e) => e.type === "batch_started").length, 1);
      assert.deepEqual(
        events.filter((e) => e.type === "job_planned").map((e) => e.taskId).sort(),
        [a.task.id, taskBId].sort(),
      );
    } finally {
      await broker.stop();
    }
  } finally {
    restoreEnv();
    rmSync(root, { recursive: true, force: true });
  }
});

test("broker cancels queued and actively running tasks; cancel marker is cleaned up", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-broker-"));
  const restoreEnv = setupEnv(root);
  const restoreCwd = setupTempCwd(root, ["two-sum", "binary-search"]);
  try {
    const a = await enqueueTask({ slug: "two-sum", options: { force: true } }, { root });
    assert.equal(a.ok, true);
    if (!a.ok) return;
    const started = deferred();
    const abortSeen = deferred();
    const calls: string[] = [];
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      calls.push(`${ctx.job.taskId}:${ctx.stage}`);
      if (ctx.job.taskId === a.task.id && ctx.stage === "voice") {
        started.resolve();
        await new Promise<void>((resolve) => {
          ctx.signal.addEventListener("abort", () => {
            abortSeen.resolve();
            resolve();
          });
        });
        return { ok: false, error: "cancelled" };
      }
      return { ok: true };
    };
    const broker = new TaskBroker({ root, port: 0, gpus: ["0"], pollMs: 30, stageRunner: runner });
    try {
      await broker.start();
      await started.promise;
      const b = await broker.enqueue({ slug: "binary-search", options: { force: true } });
      assert.equal(b.status, 202);
      const taskBId = (b.body as { taskId: string }).taskId;
      await broker.tick();
      const cancelledQueued = await broker.cancelTask(taskBId);
      assert.equal(cancelledQueued.status, 200);
      assert.equal((cancelledQueued.body as { state: string }).state, "cancelled");
      assert.equal(calls.includes(`${taskBId}:voice`), false);
      assert.equal((await getTaskStatus(root, taskBId)).state, "cancelled");

      const cancelledActive = await broker.cancelTask(a.task.id);
      assert.equal(cancelledActive.status, 200);
      await abortSeen.promise;
      const st = await getTaskStatus(root, a.task.id);
      assert.equal(st.state, "cancelled");
      assert.equal(st.result?.reason, "cancelled by user");
      assert.equal(hasCancelMarker(root, a.task.id), false);
      const snap = await queueSnapshot(root);
      assert.equal(snap.counts.active, 0);
      assert.equal(snap.counts.cancelled, 2);
    } finally {
      await broker.stop();
    }
  } finally {
    restoreEnv();
    restoreCwd();
    rmSync(root, { recursive: true, force: true });
  }
});

test("graceful broker stop returns active task to pending and a new broker resumes it", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-broker-"));
  const restoreEnv = setupEnv(root);
  try {
    const a = await enqueueTask({ slug: "two-sum", options: { force: true } }, { root });
    assert.equal(a.ok, true);
    if (!a.ok) return;
    const started = deferred();
    const runner1: StageRunner = async (ctx) => {
      ctx.onStarted();
      if (ctx.job.taskId === a.task.id && ctx.stage === "voice") {
        started.resolve();
        await new Promise<void>((resolve) => {
          ctx.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        return { ok: false, error: "cancelled" };
      }
      return { ok: true };
    };
    const broker1 = new TaskBroker({ root, port: 0, gpus: ["0"], pollMs: 30, stageRunner: runner1 });
    await broker1.start();
    await started.promise;
    await broker1.stop();
    const afterStop = await getTaskStatus(root, a.task.id);
    assert.equal(afterStop.state, "pending");
    assert.equal(existsSync(path.join(root, "active", `${a.task.id}.json`)), false);
    assert.equal(existsSync(path.join(root, "pending", `${a.task.id}.json`)), true);
    const events = readEvents() as PipelineEvent[];
    assert.equal(events.filter((e) => e.type === "batch_finished" && e.interrupted === true).length, 1);

    const calls: string[] = [];
    const runner2: StageRunner = async (ctx) => {
      ctx.onStarted();
      calls.push(`${ctx.stage}`);
      return { ok: true };
    };
    const broker2 = new TaskBroker({ root, port: 0, gpus: ["0"], pollMs: 30, stageRunner: runner2 });
    try {
      await broker2.start();
      await waitUntil(async () => (await getTaskStatus(root, a.task.id)).state === "done", "resumed task done");
      assert.deepEqual(calls, ["voice", "timeline", "render"]);
    } finally {
      await broker2.stop();
    }
  } finally {
    restoreEnv();
    rmSync(root, { recursive: true, force: true });
  }
});

test("crash recovery requeues active task, kills orphan pid, honors cancel marker, and fails malformed pending", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-broker-"));
  const restoreEnv = setupEnv(root);
  const restoreCwd = setupTempCwd(root, ["two-sum", "binary-search"]);
  let orphan: ReturnType<typeof spawn> | undefined;
  try {
    const a = await enqueueTask({ slug: "two-sum", id: "active-1", options: { force: true } }, { root });
    assert.equal(a.ok, true);
    orphan = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], {
      detached: process.platform !== "win32",
      stdio: "ignore",
      windowsHide: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const orphanPid = orphan.pid;
    assert.ok(orphanPid && isProcessAlive(orphanPid));
    await claimPending(root, "active-1", {
      brokerPid: 999999,
      batchId: "dead-broker",
      claimedAt: "2026-01-01T00:00:00.000Z",
      stage: "voice",
      stagePid: orphanPid,
    });

    await enqueueTask({ slug: "binary-search", id: "active-cancelled", options: { force: true } }, { root });
    await claimPending(root, "active-cancelled", {
      brokerPid: 999999,
      batchId: "dead-broker",
      claimedAt: "2026-01-01T00:00:00.000Z",
      stage: "voice",
    });
    writeCancelMarkerSync(root, "active-cancelled");
    const pendingDir = path.join(root, "pending");
    writeFileSync(path.join(pendingDir, "broken-pending.json"), "{not json", "utf8");

    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      return { ok: true };
    };
    const broker = new TaskBroker({ root, port: 0, gpus: ["0"], pollMs: 30, stageRunner: runner });
    try {
      await broker.start();
      await waitUntil(async () => (await getTaskStatus(root, "active-1")).state === "done", "recovered task done");
      assert.equal(isProcessAlive(orphanPid!), false);
      const cancelled = await getTaskStatus(root, "active-cancelled");
      assert.equal(cancelled.state, "cancelled");
      const bad = await getTaskStatus(root, "broken-pending");
      assert.equal(bad.state, "failed");
      assert.equal((await queueSnapshot(root)).counts.active, 0);
      assert.ok(existsSync(pendingDir));
    } finally {
      await broker.stop();
    }
  } finally {
    if (orphan?.pid && isProcessAlive(orphan.pid)) {
      try {
        process.kill(process.platform === "win32" ? orphan.pid : -orphan.pid, "SIGKILL");
      } catch {
        try {
          process.kill(orphan.pid, "SIGKILL");
        } catch {
          // already dead
        }
      }
    }
    restoreEnv();
    restoreCwd();
    rmSync(root, { recursive: true, force: true });
  }
});
