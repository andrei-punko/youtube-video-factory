import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TaskBroker } from "../src/broker/index.js";
import { enqueueTask, getTaskStatus } from "../src/broker/queue.js";
import type { StageRunner } from "../src/scheduler.js";
import { readVoiceProgress } from "../src/voice/progress.js";

async function waitUntil(check: () => boolean | Promise<boolean>, label: string, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
}

function writeScript(root: string, slug: string, segments: number): void {
  const dir = path.join(root, "content", slug);
  mkdirSync(path.join(dir, "audio", "raw"), { recursive: true });
  const scenes = [{ id: "s1", type: "title", segments: Array.from({ length: segments }, (_, i) => ({ id: `s${i}`, text: `text ${i}` })) }];
  writeFileSync(path.join(dir, "script.json"), JSON.stringify({ slug, scenes }), "utf8");
}

function writeRawWavs(root: string, slug: string, count: number): void {
  const rawDir = path.join(root, "content", slug, "audio", "raw");
  mkdirSync(rawDir, { recursive: true });
  for (let i = 0; i < count; i++) {
    writeFileSync(path.join(rawDir, `${i.toString(16).padStart(16, "0")}.wav`), "");
  }
  writeFileSync(path.join(rawDir, "temp.tmp-1.wav"), "");
}

test("readVoiceProgress counts cached hash wavs against script segments", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-voice-progress-"));
  try {
    writeScript(root, "sample-task", 4);
    writeRawWavs(root, "sample-task", 3);
    const progress = readVoiceProgress("sample-task", { contentBase: path.join(root, "content") });
    assert.deepEqual(progress, { done: 3, total: 4, ratio: 0.75 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("broker preempts a low-progress voice task when a higher-progress task is queued", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-broker-preempt-"));
  const prevCwd = process.cwd();
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  try {
    process.chdir(root);
    process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
    writeScript(root, "low-progress", 4);
    writeScript(root, "high-progress", 4);
    writeRawWavs(root, "high-progress", 3);

    const queueRoot = path.join(root, "queue");
    const low = await enqueueTask({ slug: "low-progress", options: { force: true } }, { root: queueRoot });
    assert.equal(low.ok, true);
    if (!low.ok) return;

    let lowStarts = 0;
    let lowStarted!: () => void;
    const lowStartedP = new Promise<void>((resolve) => {
      lowStarted = resolve;
    });
    const voiceOrder: string[] = [];
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      if (ctx.stage === "voice") {
        voiceOrder.push(ctx.job.slug);
        if (ctx.job.slug === "low-progress") {
          lowStarts++;
          if (lowStarts === 1) {
            lowStarted();
            await new Promise<void>((resolve) => {
              if (ctx.signal.aborted) resolve();
              else ctx.signal.addEventListener("abort", () => resolve(), { once: true });
            });
            return { ok: false, error: "preempted" };
          }
        }
      }
      return { ok: true };
    };
    const broker = new TaskBroker({
      root: queueRoot,
      port: 0,
      gpus: ["0"],
      pollMs: 20,
      dashboard: false,
      stageRunner: runner,
    });
    try {
      await broker.start();
      await lowStartedP;
      const high = await enqueueTask({ slug: "high-progress", options: { force: true } }, { root: queueRoot });
      assert.equal(high.ok, true);
      if (!high.ok) return;
      await waitUntil(async () => {
        const a = await getTaskStatus(queueRoot, low.task.id);
        const b = await getTaskStatus(queueRoot, high.task.id);
        return a.state === "done" && b.state === "done";
      }, "preempted and high tasks done");
      assert.equal(voiceOrder[0], "low-progress");
      assert.equal(voiceOrder[1], "high-progress");
      assert.equal(voiceOrder[2], "low-progress");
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

test("broker schedules pending tasks by cached voice progress first", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "yvf-broker-priority-"));
  const prevCwd = process.cwd();
  const prevEvents = process.env.PIPELINE_EVENTS_FILE;
  try {
    process.chdir(root);
    process.env.PIPELINE_EVENTS_FILE = path.join(root, "events.jsonl");
    writeScript(root, "low-progress", 4);
    writeScript(root, "mid-progress", 4);
    writeRawWavs(root, "mid-progress", 2);
    writeScript(root, "high-progress", 4);
    writeRawWavs(root, "high-progress", 3);

    const queueRoot = path.join(root, "queue");
    const ids = new Map<string, string>();
    for (const slug of ["low-progress", "mid-progress", "high-progress"]) {
      const res = await enqueueTask({ slug, options: { force: true } }, { root: queueRoot });
      assert.equal(res.ok, true);
      if (res.ok) ids.set(slug, res.task.id);
    }

    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const voiceOrder: string[] = [];
    const runner: StageRunner = async (ctx) => {
      ctx.onStarted();
      if (ctx.stage === "voice") {
        voiceOrder.push(ctx.job.slug);
        if (ctx.job.slug === "high-progress") await blocked;
      }
      return { ok: true };
    };
    const broker = new TaskBroker({
      root: queueRoot,
      port: 0,
      gpus: ["0"],
      pollMs: 20,
      dashboard: false,
      stageRunner: runner,
    });
    try {
      await broker.start();
      await waitUntil(() => voiceOrder.includes("high-progress"), "high-progress voice start");
      release();
      await waitUntil(async () => {
        const states = await Promise.all(
          ["low-progress", "mid-progress", "high-progress"].map(
            async (slug) => (await getTaskStatus(queueRoot, ids.get(slug)!)).state === "done",
          ),
        );
        return states.every(Boolean);
      }, "priority tasks done");
      assert.deepEqual(voiceOrder, ["high-progress", "mid-progress", "low-progress"]);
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
