import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  archiveTask,
  cancelPendingTask,
  claimPending,
  enqueueTask,
  ensureQueueDirs,
  getTaskStatus,
  hasCancelMarker,
  queuePaths,
  queueSnapshot,
  requeueActive,
  writeCancelMarkerSync,
  writeActiveSync,
  readActive,
} from "../src/broker/queue.js";

function tempRoot(): string {
  return mkdtempSync(path.join(os.tmpdir(), "yvf-queue-"));
}

test("queue enqueue validates, reserves priority, rejects duplicate slug and duplicate id", async () => {
  const root = tempRoot();
  try {
    const first = await enqueueTask({ slug: "two-sum", options: { force: true }, priority: 5 }, { root });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.match(first.task.id, /^t-/);
    assert.deepEqual(first.task.options, { force: true, generate: false });
    assert.equal(first.task.priority, 5);
    assert.ok(existsSync(path.join(queuePaths(root).pending, `${first.task.id}.json`)));

    const duplicate = await enqueueTask({ slug: "two-sum" }, { root });
    assert.equal(duplicate.ok, false);
    if (!duplicate.ok) {
      assert.equal(duplicate.code, "duplicate");
      assert.equal(duplicate.existingTaskId, first.task.id);
    }

    const explicit = await enqueueTask({ slug: "binary-search", id: "custom-id" }, { root });
    assert.equal(explicit.ok, true);
    if (explicit.ok) assert.equal(explicit.task.id, "custom-id");
    assert.equal(explicit.ok && explicit.task.priority, 0);

    const sameId = await enqueueTask({ slug: "valid-palindrome", id: "custom-id" }, { root });
    assert.equal(sameId.ok, false);
    if (!sameId.ok) assert.equal(sameId.code, "exists");

    const badSlug = await enqueueTask({ slug: "Bad Slug" }, { root });
    assert.equal(badSlug.ok, false);
    if (!badSlug.ok) assert.equal(badSlug.code, "invalid");

    const badOptions = await enqueueTask({ slug: "two-sum", options: { foo: true } }, { root });
    assert.equal(badOptions.ok, false);
    if (!badOptions.ok) assert.equal(badOptions.code, "invalid");

    const snap = await queueSnapshot(root);
    assert.equal(snap.counts.pending, 2);
    assert.equal(snap.counts.active, 0);
    assert.deepEqual(
      snap.pending.map((t) => t.slug),
      ["two-sum", "binary-search"],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("queue claim/active runtime/requeue/archive transitions are atomic and stateful", async () => {
  const root = tempRoot();
  try {
    const res = await enqueueTask({ slug: "two-sum", id: "task-1" }, { root, submittedAt: "2026-01-01T00:00:00.000Z" });
    assert.equal(res.ok, true);
    const active = await claimPending(root, "task-1", {
      brokerPid: 1234,
      batchId: "broker-test",
      claimedAt: "2026-01-01T00:00:01.000Z",
      stage: "voice",
      stagePid: 5678,
    });
    assert.equal(active.id, "task-1");
    assert.equal(active.runtime.stage, "voice");
    assert.equal(existsSync(path.join(queuePaths(root).pending, "task-1.json")), false);
    assert.equal(existsSync(path.join(queuePaths(root).active, "task-1.json")), true);

    const st = await getTaskStatus(root, "task-1");
    assert.equal(st.state, "active");
    assert.equal(st.runtime?.stagePid, 5678);

    // Sync runtime update used by onStageStarted.
    const loaded = await readActive(root, "task-1");
    assert.ok(loaded);
    writeActiveSync(root, { ...loaded, runtime: { ...loaded.runtime, stage: "timeline" } });
    assert.equal((await getTaskStatus(root, "task-1")).runtime?.stage, "timeline");

    assert.equal(await requeueActive(root, "task-1"), true);
    assert.equal((await getTaskStatus(root, "task-1")).state, "pending");
    await claimPending(root, "task-1", { brokerPid: 1234, batchId: "broker-test" });
    const archived = await archiveTask(root, "task-1", "active", "done", {
      status: "done",
      finishedAt: "2026-01-01T00:00:10.000Z",
    });
    assert.equal(archived?.id, "task-1");
    const done = await getTaskStatus(root, "task-1");
    assert.equal(done.state, "done");
    assert.equal(done.result?.status, "done");
    assert.equal(await requeueActive(root, "task-1"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("queue accepts external pending JSON without id (id falls back to filename) and cancel pending", async () => {
  const root = tempRoot();
  try {
    const paths = queuePaths(root);
    await ensureQueueDirs(paths);
    writeFileSync(path.join(paths.pending, "external-1.json"), JSON.stringify({ slug: "two-sum" }), "utf8");
    const active = await claimPending(root, "external-1", { claimedAt: "2026-01-01T00:00:00.000Z" });
    assert.equal(active.id, "external-1");
    assert.equal(active.options.force, false);

    await requeueActive(root, "external-1");
    writeCancelMarkerSync(root, "external-1");
    assert.equal(hasCancelMarker(root, "external-1"), true);
    const cancelled = await cancelPendingTask(root, "external-1", "cancelled by user");
    assert.equal(cancelled?.result.status, "cancelled");
    assert.equal(hasCancelMarker(root, "external-1"), false);
    const status = await getTaskStatus(root, "external-1");
    assert.equal(status.state, "cancelled");

    mkdirSync(paths.pending, { recursive: true });
    writeFileSync(path.join(paths.pending, "broken.json"), "{not json", "utf8");
    const snap = await queueSnapshot(root);
    assert.equal(snap.counts.pending, 1);
    assert.equal(readFileSync(path.join(paths.cancelled, "external-1.json"), "utf8").includes("cancelled by user"), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
