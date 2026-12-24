import { test } from "node:test";
import assert from "node:assert/strict";
import { annotateLiveness, formatProgress, reduceEvents, sortJobsForDisplay, statusText, type JobState } from "../src/status.js";
import type { PipelineEvent } from "../src/events.js";

const batchId = "b-test";
const ev = (ts: number, type: string, rest: Partial<PipelineEvent> = {}): PipelineEvent => ({
  ts,
  type,
  batchId,
  ...rest,
});

test("reduceEvents folds batch lifecycle, stages, progress and timings", () => {
  const events: PipelineEvent[] = [
    ev(1, "batch_started", { pid: 10, slugs: ["a", "b"] }),
    ev(2, "job_planned", { slug: "a", stages: ["generate", "voice", "render"] }),
    ev(2, "job_planned", { slug: "b", stages: [], skipped: true, reason: "video exists" }),
    ev(3, "stage_started", { slug: "a", stage: "generate", pid: 11 }),
    ev(4, "stage_progress", { slug: "a", stage: "generate", phase: "authoring", iteration: 1 }),
    ev(10, "stage_finished", { slug: "a", stage: "generate", ok: true, ms: 7 }),
    ev(11, "stage_started", { slug: "a", stage: "voice", pid: 12 }),
    ev(12, "stage_progress", { slug: "a", stage: "voice", phase: "tts", done: 3, total: 10, unit: "segments" }),
    ev(13, "stage_progress", { slug: "a", stage: "voice", phase: "tts", done: 5, total: 10, unit: "segments" }),
  ];
  const snap = reduceEvents(events);
  assert.ok(snap.batch);
  const batch = snap.batch!;
  assert.equal(batch.active, true);
  assert.equal(batch.jobs.length, 2);
  const [a, b] = batch.jobs;
  assert.equal(a!.status, "running");
  assert.equal(a!.currentStage, "voice");
  assert.equal(a!.stages[0]!.status, "done");
  assert.equal(a!.stages[0]!.ms, 7);
  assert.equal(a!.stages[1]!.phases.length, 1);
  assert.equal(a!.stages[1]!.progress?.done, 5);
  assert.match(formatProgress(a!), /tts · 5\/10 segments/);
  assert.equal(b!.status, "skipped");
  assert.equal(b!.reason, "video exists");
  assert.match(statusText(snap), /merge|a\s+running/);
});

test("reduceEvents selects the latest batch and handles failure/cancel", () => {
  const events: PipelineEvent[] = [
    ev(1, "batch_started", { batchId: "old" }),
    ev(2, "job_planned", { slug: "old-slug", stages: ["voice"] }),
    ev(5, "batch_started", { batchId: "new", pid: 20 }),
    ev(6, "job_planned", { batchId: "new", slug: "x", stages: ["voice", "render"] }),
    ev(7, "stage_started", { batchId: "new", slug: "x", stage: "voice", pid: 21 }),
    ev(8, "stage_finished", { batchId: "new", slug: "x", stage: "voice", ok: false, error: "exit 1" }),
    ev(9, "job_done", { batchId: "new", slug: "x", status: "failed", error: "voice failed" }),
    ev(10, "batch_finished", { batchId: "new", interrupted: false }),
  ];
  const snap = reduceEvents(events);
  assert.equal(snap.batchCount, 2);
  assert.equal(snap.batch!.batchId, "new");
  assert.equal(snap.batch!.active, false);
  assert.equal(snap.batch!.jobs[0]!.status, "failed");
  assert.equal(snap.batch!.jobs[0]!.stages[0]!.status, "failed");
});

test("reduceEvents keeps multiple batches and statusText prints active ones", () => {
  const events: PipelineEvent[] = [
    ev(1, "batch_started", { batchId: "render-batch", pid: 10 }),
    ev(2, "job_planned", { batchId: "render-batch", slug: "video-a", stages: ["voice"] }),
    ev(3, "stage_started", { batchId: "render-batch", slug: "video-a", stage: "voice", pid: 11 }),
    ev(4, "batch_started", { batchId: "regen-batch", pid: 20 }),
    ev(5, "job_planned", { batchId: "regen-batch", slug: "gen-b", stages: ["generate"] }),
    ev(6, "stage_started", { batchId: "regen-batch", slug: "gen-b", stage: "generate", pid: 21 }),
    ev(7, "stage_progress", { batchId: "regen-batch", slug: "gen-b", stage: "generate", phase: "authoring" }),
  ];
  const snap = reduceEvents(events);
  assert.equal(snap.batches.length, 2);
  assert.equal(snap.batch!.batchId, "regen-batch");
  assert.equal(snap.batches[0]!.jobs[0]!.stages[0]!.status, "running");
  assert.equal(snap.batches[1]!.jobs[0]!.stages[0]!.status, "running");
  const text = statusText(snap);
  assert.match(text, /render-batch/);
  assert.match(text, /regen-batch/);
});

test("stray progress for an unplanned stage is ignored", () => {
  const snap = reduceEvents([
    ev(1, "batch_started", { pid: 1 }),
    ev(2, "job_planned", { slug: "a", stages: ["generate", "voice"] }),
    ev(3, "stage_started", { slug: "a", stage: "generate", pid: 2 }),
    // A nested helper (e.g. OpenCode running `cli validate`) emits progress for a stage that
    // was never planned/started by the orchestrator.
    ev(4, "stage_progress", { slug: "a", stage: "validate", phase: "red" }),
    ev(5, "stage_progress", { slug: "a", stage: "validate", phase: "done", done: 1, total: 1 }),
    ev(6, "stage_progress", { slug: "a", stage: "generate", phase: "authoring" }),
  ]);
  const job = snap.batch!.jobs[0]!;
  assert.deepEqual(
    job.stages.map((s) => s.stage),
    ["generate", "voice"],
  );
  assert.equal(job.currentStage, "generate");
  assert.equal(job.stages[0]!.progress?.phase, "authoring");
});

test("reduceEvents separates sequential broker tasks with the same slug by taskId", () => {
  const e = (ts: number, type: string, rest: Partial<PipelineEvent> = {}): PipelineEvent =>
    ev(ts, type, { batchId: "broker-1", ...rest });
  const events: PipelineEvent[] = [
    e(1, "batch_started", { pid: 10 }),
    e(2, "job_planned", { slug: "two-sum", taskId: "t1", stages: ["voice"] }),
    e(3, "stage_started", { slug: "two-sum", taskId: "t1", stage: "voice", pid: 11 }),
    e(4, "stage_finished", { slug: "two-sum", taskId: "t1", stage: "voice", ok: true, ms: 1 }),
    e(5, "job_done", { slug: "two-sum", taskId: "t1", status: "done" }),
    e(6, "job_planned", { slug: "two-sum", taskId: "t2", stages: ["voice"] }),
    e(7, "stage_started", { slug: "two-sum", taskId: "t2", stage: "voice", pid: 12 }),
    e(8, "stage_progress", { slug: "two-sum", taskId: "t2", stage: "voice", phase: "tts", done: 1, total: 5 }),
  ];
  const snap = reduceEvents(events);
  const jobs = snap.batch!.jobs;
  assert.equal(jobs.length, 2);
  assert.deepEqual(
    jobs.map((j) => ({ taskId: j.taskId, status: j.status })),
    [
      { taskId: "t1", status: "done" },
      { taskId: "t2", status: "running" },
    ],
  );
  assert.equal(jobs[1]!.stages[0]!.progress?.done, 1);
});

test("reduceEvents hides deleted slug tasks and keeps later retries", () => {
  const events: PipelineEvent[] = [
    ev(1, "batch_started", { batchId: "b1", pid: 10 }),
    ev(2, "job_planned", { batchId: "b1", slug: "x", taskId: "t1", stages: ["voice"] }),
    ev(3, "stage_started", { batchId: "b1", slug: "x", taskId: "t1", stage: "voice", pid: 11 }),
    ev(4, "stage_finished", { batchId: "b1", slug: "x", taskId: "t1", stage: "voice", ok: false, error: "boom" }),
    ev(5, "job_done", { batchId: "b1", slug: "x", taskId: "t1", status: "failed" }),
    ev(6, "batch_finished", { batchId: "b1", interrupted: false }),
    ev(7, "task_deleted", { batchId: "b1", slug: "x", taskId: "t1" }),
  ];
  const deleted = reduceEvents(events);
  assert.equal(deleted.batches.length, 0);
  assert.equal(deleted.batch, null);

  const retried = reduceEvents([
    ...events,
    ev(8, "batch_started", { batchId: "b2", pid: 20 }),
    ev(9, "job_planned", { batchId: "b2", slug: "x", taskId: "t2", stages: ["voice"] }),
  ]);
  assert.equal(retried.batches.length, 1);
  assert.equal(retried.batch!.batchId, "b2");
  assert.deepEqual(
    retried.batch!.jobs.map((j) => ({ taskId: j.taskId, status: j.status })),
    [{ taskId: "t2", status: "queued" }],
  );
});

test("sortJobsForDisplay puts active progress first, queued next, terminal and done last", () => {
  const mk = (slug: string, status: JobState["status"], done = 0): JobState => ({
    slug,
    status,
    stages: Array.from({ length: 3 }, (_, i) => ({
      stage: `s${i}`,
      status: i < done ? "done" : status === "running" && i === done ? "running" : "pending",
      phases: [],
    })),
  });
  const input: JobState[] = [
    mk("done-1", "done", 3),
    mk("queued-1", "queued"),
    mk("failed-1", "failed", 1),
    mk("run-1", "running", 1),
    mk("run-3", "running", 3),
    mk("run-2", "running", 2),
    mk("skipped-1", "skipped"),
    mk("cancelled-1", "cancelled"),
    mk("done-2", "done", 3),
  ];
  assert.deepEqual(
    sortJobsForDisplay(input).map((j) => j.slug),
    ["run-3", "run-2", "run-1", "queued-1", "failed-1", "skipped-1", "cancelled-1", "done-1", "done-2"],
  );
});

test("annotateLiveness marks crashed jobs stale, finished jobs untouched", () => {
  const snap = reduceEvents([
    ev(1, "batch_started", { pid: 100 }),
    ev(2, "job_planned", { slug: "crash", stages: ["voice"] }),
    ev(3, "stage_started", { slug: "crash", stage: "voice", pid: 101 }),
    ev(4, "job_planned", { slug: "fine", stages: ["validate"] }),
    ev(5, "stage_started", { slug: "fine", stage: "validate", pid: 102 }),
    ev(6, "stage_finished", { slug: "fine", stage: "validate", ok: true, ms: 1 }),
  ]);
  // Batch is "alive", process 101 is dead, 102 finished normally.
  annotateLiveness(snap, (pid) => pid === 100 || pid === 102);
  assert.equal(snap.batch!.jobs[0]!.status, "stale");
  assert.notEqual(snap.batch!.jobs[1]!.status, "stale");
});
