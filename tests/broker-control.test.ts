import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TaskBroker } from "../src/broker/index.js";
import { enqueueTask, getTaskStatus, queueSnapshot } from "../src/broker/queue.js";
import { readEvents } from "../src/events.js";
import type { StageRunner } from "../src/scheduler.js";
import { reduceEvents } from "../src/status.js";

async function waitUntil(check: () => boolean | Promise<boolean>, label: string, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
}

function seedSlug(root: string, slug: string): string[] {
  const rels = [
    `content/${slug}/script.json`,
    `content/${slug}/Solution.java`,
    `content/${slug}/audio/raw/x.wav`,
    `out/${slug}/video.mp4`,
    `public/audio/${slug}/x.wav`,
    `public/props/${slug}.json`,
    `public/props/${slug}/variant.json`,
    `runner/work/${slug}/tmp.txt`,
    `logs/${slug}/stage.log`,
  ];
  for (const rel of rels) {
    const file = path.join(root, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "x", "utf8");
  }
  return rels;
}

test("pause stops a running stage, resume continues and completes the task", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-pause-"));
  const prevCwd = process.cwd();
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  try {
    process.chdir(root);
    process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
    mkdirSync(path.join(root, "content", "pause-task"), { recursive: true });
    writeFileSync(path.join(root, "content", "pause-task", "script.json"), JSON.stringify({ scenes: [] }), "utf8");
    const queueRoot = path.join(root, "queue");
    const enqueued = await enqueueTask({ slug: "pause-task", options: { force: true } }, { root: queueRoot });
    assert.equal(enqueued.ok, true);
    if (!enqueued.ok) return;

    let voiceCalls = 0;
    let voiceStarted!: () => void;
    const voiceStartedP = new Promise<void>((resolve) => {
      voiceStarted = resolve;
    });
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      if (ctx.stage === "voice") {
        voiceCalls++;
        if (voiceCalls === 1) {
          voiceStarted();
          await new Promise<void>((resolve) => {
            if (ctx.signal.aborted) resolve();
            else ctx.signal.addEventListener("abort", () => resolve(), { once: true });
          });
          return { ok: false, error: "paused" };
        }
      }
      return { ok: true };
    };
    const broker = new TaskBroker({ root: queueRoot, port: 0, gpus: ["0"], pollMs: 20, dashboard: false, stageRunner: runner });
    try {
      await broker.start();
      await voiceStartedP;
      const paused = await broker.pauseTask(enqueued.task.id);
      assert.equal(paused.status, 200);
      assert.equal((paused.body as { state: string }).state, "paused");
      assert.equal((await getTaskStatus(queueRoot, enqueued.task.id)).state, "paused");
      assert.equal((await queueSnapshot(queueRoot)).counts.paused, 1);
      const types = (readEvents() as { type: string; taskId?: string }[]).map((e) => e.type);
      assert.ok(types.includes("stage_paused"));
      assert.ok(!types.includes("job_done") || (readEvents() as { type: string; status?: string }[]).some((e) => e.type === "job_done" && e.status === "paused"));

      const resumed = await broker.resumeTask(enqueued.task.id);
      assert.equal(resumed.status, 202);
      await waitUntil(async () => (await getTaskStatus(queueRoot, enqueued.task.id)).state === "done", "resumed task done");
      assert.equal(voiceCalls, 2);
      assert.equal((await queueSnapshot(queueRoot)).counts.paused, 0);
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

test("cancel stops the task, deletes all slug files, then archives cancelled with audit", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-cancel-"));
  const prevCwd = process.cwd();
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  try {
    process.chdir(root);
    process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
    const rels = seedSlug(root, "cancel-task");
    const queueRoot = path.join(root, "queue");
    const enqueued = await enqueueTask({ slug: "cancel-task", options: { force: true } }, { root: queueRoot });
    assert.equal(enqueued.ok, true);
    if (!enqueued.ok) return;

    let voiceStarted!: () => void;
    const voiceStartedP = new Promise<void>((resolve) => {
      voiceStarted = resolve;
    });
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      if (ctx.stage === "voice") {
        voiceStarted();
        await new Promise<void>((resolve) => {
          if (ctx.signal.aborted) resolve();
          else ctx.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        return { ok: false, error: "cancelled" };
      }
      return { ok: true };
    };
    const broker = new TaskBroker({ root: queueRoot, port: 0, gpus: ["0"], pollMs: 20, dashboard: false, stageRunner: runner });
    try {
      await broker.start();
      await voiceStartedP;
      const cancelled = await broker.cancelTask(enqueued.task.id);
      assert.equal(cancelled.status, 200);
      assert.equal((cancelled.body as { state: string }).state, "cancelled");
      for (const rel of rels) assert.equal(existsSync(path.join(root, rel)), false, `${rel} should be deleted`);
      assert.equal(existsSync(path.join(root, "content", "cancel-task")), false);
      const archived = JSON.parse(
        readFileSync(path.join(queueRoot, "cancelled", `${enqueued.task.id}.json`), "utf8"),
      ) as { result: { status: string; filesDeleted: boolean; deletedPaths: string[] } };
      assert.equal(archived.result.status, "cancelled");
      assert.equal(archived.result.filesDeleted, true);
      assert.ok(archived.result.deletedPaths.length >= 2);
      const events = readEvents() as { type: string; taskId?: string; status?: string }[];
      assert.ok(events.some((e) => e.type === "job_done" && e.taskId === enqueued.task.id && e.status === "cancelled"));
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

test("delete failed task removes slug files, queue archives, and dashboard history", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-delete-"));
  const prevCwd = process.cwd();
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  try {
    process.chdir(root);
    process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
    const rels = seedSlug(root, "delete-task");
    const queueRoot = path.join(root, "queue");
    mkdirSync(path.join(queueRoot, "done"), { recursive: true });
    const oldDone = path.join(queueRoot, "done", "t-old-done.json");
    writeFileSync(
      oldDone,
      JSON.stringify({
        id: "t-old-done",
        slug: "delete-task",
        options: { force: true, generate: false },
        priority: 0,
        submittedAt: "2026-01-01T00:00:00.000Z",
        result: { status: "done", finishedAt: "2026-01-01T00:00:01.000Z" },
      }),
      "utf8",
    );
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      return { ok: false, error: "boom" };
    };
    const broker = new TaskBroker({ root: queueRoot, port: 0, gpus: ["0"], pollMs: 20, stageRunner: runner });
    try {
      const { url } = await broker.start();
      assert.ok(url);
      const base = url!;
      const submitted = await fetch(`${base}api/tasks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: "delete-task", options: { force: true } }),
      });
      assert.equal(submitted.status, 202);
      const task = (await submitted.json()) as { taskId: string };
      await waitUntil(async () => {
        const st = (await fetch(`${base}api/tasks/${task.taskId}`).then((r) => r.json())) as { state: string };
        return st.state === "failed";
      }, "task failed");
      for (const rel of rels) assert.equal(existsSync(path.join(root, rel)), true, `${rel} should exist before delete`);
      const before = (await fetch(`${base}api/status`).then((r) => r.json())) as {
        batches: { jobs: { taskId?: string; slug: string; status: string }[] }[];
      };
      assert.ok(before.batches.flatMap((b) => b.jobs).some((j) => j.taskId === task.taskId && j.status === "failed"));

      const deleted = await fetch(`${base}api/tasks/${task.taskId}/delete`, { method: "POST" });
      assert.equal(deleted.status, 200);
      const body = (await deleted.json()) as { deleted: boolean; slug: string; removedTaskIds: string[] };
      assert.equal(body.deleted, true);
      assert.equal(body.slug, "delete-task");
      assert.ok(body.removedTaskIds.includes(task.taskId));
      assert.ok(body.removedTaskIds.includes("t-old-done"));
      for (const rel of rels) assert.equal(existsSync(path.join(root, rel)), false, `${rel} should be deleted`);
      assert.equal(existsSync(path.join(queueRoot, "failed", `${task.taskId}.json`)), false);
      assert.equal(existsSync(oldDone), false);

      const after = (await fetch(`${base}api/status`).then((r) => r.json())) as {
        batches: { jobs: { slug: string }[] }[];
      };
      assert.equal(after.batches.flatMap((b) => b.jobs).some((j) => j.slug === "delete-task"), false);
      const queue = (await fetch(`${base}api/queue`).then((r) => r.json())) as {
        counts: { failed: number; done: number };
      };
      assert.equal(queue.counts.failed, 0);
      assert.equal(queue.counts.done, 0);

      const again = await fetch(`${base}api/tasks/${task.taskId}/delete`, { method: "POST" });
      assert.equal(again.status, 404);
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

test("delete cancelled task removes its archive and hides dashboard history", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-delete-cancelled-"));
  const prevCwd = process.cwd();
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  try {
    process.chdir(root);
    process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
    seedSlug(root, "cancel-delete");
    const queueRoot = path.join(root, "queue");
    const enqueued = await enqueueTask({ slug: "cancel-delete", options: { force: true } }, { root: queueRoot });
    assert.equal(enqueued.ok, true);
    if (!enqueued.ok) return;

    let started!: () => void;
    const startedP = new Promise<void>((resolve) => {
      started = resolve;
    });
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      started();
      await new Promise<void>((resolve) => {
        if (ctx.signal.aborted) resolve();
        else ctx.signal.addEventListener("abort", () => resolve(), { once: true });
      });
      return { ok: false, error: "cancelled" };
    };
    const broker = new TaskBroker({ root: queueRoot, port: 0, gpus: ["0"], pollMs: 20, dashboard: false, stageRunner: runner });
    try {
      await broker.start();
      await startedP;
      const cancelled = await broker.cancelTask(enqueued.task.id);
      assert.equal(cancelled.status, 200);
      assert.equal((cancelled.body as { state: string }).state, "cancelled");
      const archive = path.join(queueRoot, "cancelled", `${enqueued.task.id}.json`);
      assert.equal(existsSync(archive), true);
      const active = reduceEvents(readEvents()).batches.flatMap((b) => b.jobs).find((j) => j.taskId === enqueued.task.id);
      assert.equal(active?.status, "cancelled");

      const deleted = await broker.deleteTask(enqueued.task.id);
      assert.equal(deleted.status, 200);
      assert.equal((deleted.body as { deleted: boolean }).deleted, true);
      assert.equal(existsSync(archive), false);
      const hidden = reduceEvents(readEvents()).batches.flatMap((b) => b.jobs).some((j) => j.taskId === enqueued.task.id);
      assert.equal(hidden, false);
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

test("resume after pause during render skips already completed stages", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-resume-render-"));
  const prevCwd = process.cwd();
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  try {
    process.chdir(root);
    process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
    mkdirSync(path.join(root, "content", "resume-render"), { recursive: true });
    writeFileSync(path.join(root, "content", "resume-render", "script.json"), JSON.stringify({ scenes: [] }), "utf8");
    const queueRoot = path.join(root, "queue");
    const enqueued = await enqueueTask({ slug: "resume-render", options: { force: true } }, { root: queueRoot });
    assert.equal(enqueued.ok, true);
    if (!enqueued.ok) return;

    const calls: string[] = [];
    let renderCalls = 0;
    let renderStarted!: () => void;
    const renderStartedP = new Promise<void>((resolve) => {
      renderStarted = resolve;
    });
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      calls.push(ctx.stage);
      if (ctx.stage === "render") {
        renderCalls++;
        if (renderCalls === 1) {
          renderStarted();
          await new Promise<void>((resolve) => {
            if (ctx.signal.aborted) resolve();
            else ctx.signal.addEventListener("abort", () => resolve(), { once: true });
          });
          return { ok: false, error: "paused" };
        }
      }
      return { ok: true };
    };
    const broker = new TaskBroker({ root: queueRoot, port: 0, gpus: ["0"], pollMs: 20, dashboard: false, stageRunner: runner });
    try {
      await broker.start();
      await renderStartedP;
      assert.equal(calls.filter((s) => s === "voice").length, 1);
      assert.equal(calls.filter((s) => s === "timeline").length, 1);
      const paused = await broker.pauseTask(enqueued.task.id);
      assert.equal(paused.status, 200);
      const pausedRecord = JSON.parse(
        readFileSync(path.join(queueRoot, "paused", `${enqueued.task.id}.json`), "utf8"),
      ) as { resumeStages?: string[] };
      assert.deepEqual(pausedRecord.resumeStages, ["render"]);

      const resumed = await broker.resumeTask(enqueued.task.id);
      assert.equal(resumed.status, 202);
      await waitUntil(async () => (await getTaskStatus(queueRoot, enqueued.task.id)).state === "done", "resumed render done");
      assert.equal(calls.filter((s) => s === "voice").length, 1, "voice must not run again");
      assert.equal(calls.filter((s) => s === "timeline").length, 1, "timeline must not run again");
      assert.equal(calls.filter((s) => s === "render").length, 2, "only the interrupted render reruns");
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
