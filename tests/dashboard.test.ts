import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TaskBroker } from "../src/broker/index.js";
import { startDashboard } from "../src/dashboard/server.js";
import type { StageRunner } from "../src/scheduler.js";

async function waitUntil(check: () => boolean | Promise<boolean>, label: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
}

test("broker HTTP API and dashboard are served together; tasks can be submitted, read, and cancelled", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-dash-"));
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
  const runner: StageRunner = async (ctx) => {
    ctx.onStarted();
    return { ok: true };
  };
  const broker = new TaskBroker({ root, port: 0, gpus: ["0"], pollMs: 20, stageRunner: runner });
  try {
    const { url } = await broker.start();
    assert.ok(url);
    const base = url!;

    const html = await fetch(base).then((r) => r.text());
    assert.match(html, /broker-bar/);
    assert.match(html, /Incomplete/);

    const queue = (await fetch(`${base}api/queue`).then((r) => r.json())) as {
      broker: { running: boolean; pid: number };
      counts: { pending: number; active: number; done: number };
    };
    assert.equal(queue.broker.running, true);
    assert.equal(queue.broker.pid, process.pid);
    assert.equal(queue.counts.pending, 0);

    const bad = await fetch(`${base}api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "Bad Slug" }),
    });
    assert.equal(bad.status, 400);
    assert.match(JSON.stringify(await bad.json()), /invalid slug/i);

    const badJson = await fetch(`${base}api/tasks`, { method: "POST", body: "{not json" });
    assert.equal(badJson.status, 400);

    const submitted = await fetch(`${base}api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "two-sum", options: { force: true } }),
    });
    assert.equal(submitted.status, 202);
    const task = (await submitted.json()) as { taskId: string; status: string; task: { options: { force: boolean } } };
    assert.equal(task.status, "pending");
    assert.equal(task.task.options.force, true);

    await waitUntil(async () => {
      const st = (await fetch(`${base}api/tasks/${task.taskId}`).then((r) => r.json())) as { state: string };
      return st.state === "done";
    }, "submitted task done");
    const status = (await fetch(`${base}api/tasks/${task.taskId}`).then((r) => r.json())) as {
      state: string;
      result?: { status: string };
    };
    assert.equal(status.state, "done");
    assert.equal(status.result?.status, "done");

    const cancelDone = await fetch(`${base}api/tasks/${task.taskId}/cancel`, { method: "POST" });
    assert.equal(cancelDone.status, 409);
    const deleteDone = await fetch(`${base}api/tasks/${task.taskId}/delete`, { method: "POST" });
    assert.equal(deleteDone.status, 409);
    assert.match(JSON.stringify(await deleteDone.json()), /only failed or cancelled tasks can be deleted/i);

    const pausedDone = await fetch(`${base}api/tasks/${task.taskId}/pause`, { method: "POST" });
    assert.equal(pausedDone.status, 409);
    const resumedDone = await fetch(`${base}api/tasks/${task.taskId}/resume`, { method: "POST" });
    assert.equal(resumedDone.status, 409);

    const missing = await fetch(`${base}api/tasks/t-does-not-exist`);
    assert.equal(missing.status, 404);

    const snap = (await fetch(`${base}api/status`).then((r) => r.json())) as {
      batches: { jobs: { taskId?: string; slug: string; status: string }[] }[];
    };
    const job = snap.batches.flatMap((b) => b.jobs).find((j) => j.taskId === task.taskId);
    assert.ok(job);
    assert.equal(job?.status, "done");

    const q2 = (await fetch(`${base}api/queue`).then((r) => r.json())) as { counts: { done: number } };
    assert.equal(q2.counts.done, 1);
  } finally {
    await broker.stop();
    if (prevEvents === undefined) delete process.env.PIPELINE_EVENTS_FILE;
    else process.env.PIPELINE_EVENTS_FILE = prevEvents;
    rmSync(root, { recursive: true, force: true });
  }
});

test("standalone dashboard remains read-only for task mutations", async () => {
  const started = await startDashboard({ port: 0 });
  try {
    const queue = (await fetch(`${started.url}api/queue`).then((r) => r.json())) as { broker: null };
    assert.equal(queue.broker, null);
    const post = await fetch(`${started.url}api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "two-sum" }),
    });
    assert.equal(post.status, 503);
    const del = await fetch(`${started.url}api/tasks/t-x/delete`, { method: "POST" });
    assert.equal(del.status, 503);
  } finally {
    await new Promise<void>((resolve) => started.server.close(() => resolve()));
  }
});
