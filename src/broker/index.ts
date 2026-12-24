import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { startDashboard } from "../dashboard/server.js";
import { emitEvent } from "../events.js";
import { isProcessAlive } from "../paths.js";
import { PipelineScheduler, killPidTree, planStages, type SchedulerJob, type StageRunner } from "../scheduler.js";
import {
  archiveRawTaskFailure,
  archiveTask,
  cancelPendingTask,
  claimPending,
  clearCancelMarkerSync,
  enqueueTask,
  ensureQueueDirs,
  getTaskStatus,
  hasCancelMarker,
  listPending,
  queueDir,
  queuePaths,
  queueSnapshot,
  readActive,
  requeueActive,
  updateActiveRuntimeSync,
  writeCancelMarker,
  writeCancelMarkerSync,
  type ActiveTask,
  type QueuePaths,
} from "./queue.js";

export type BrokerApiResponse = { status: number; body: unknown };

export type BrokerOptions = {
  root?: string;
  port?: number;
  host?: string;
  gpus?: string[] | null;
  render?: number;
  pollMs?: number;
  stageRunner?: StageRunner;
  dashboard?: boolean;
};

export type BrokerLock = { path: string; token: string; release: () => void };

export function acquireBrokerLock(root = queueDir()): BrokerLock {
  const paths = queuePaths(root);
  mkdirSync(paths.root, { recursive: true });
  const token = randomBytes(8).toString("hex");
  const payload = `${JSON.stringify({ pid: process.pid, at: new Date().toISOString(), token })}\n`;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      writeFileSync(paths.lock, payload, { encoding: "utf8", flag: "wx" });
      let released = false;
      return {
        path: paths.lock,
        token,
        release() {
          if (released) return;
          released = true;
          try {
            const current = JSON.parse(readFileSync(paths.lock, "utf8")) as { token?: string };
            if (current.token === token) unlinkSync(paths.lock);
          } catch {
            // already gone
          }
        },
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let holder: { pid?: number; at?: string; token?: string } = {};
      let raw = "";
      try {
        raw = readFileSync(paths.lock, "utf8");
        holder = JSON.parse(raw) as { pid?: number; at?: string; token?: string };
      } catch {
        holder = {};
      }
      if (holder.pid && isProcessAlive(holder.pid)) {
        throw new Error(`broker is already running (pid ${holder.pid}, started ${holder.at ?? "unknown"}) — ${paths.lock}`);
      }
      try {
        if (readFileSync(paths.lock, "utf8") === raw) unlinkSync(paths.lock);
      } catch {
        // raced with another process
      }
    }
  }
  throw new Error(`could not acquire broker lock: ${paths.lock}`);
}

async function waitProcessGone(pid: number, timeoutMs = 1500): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return !isProcessAlive(pid);
}

function safeTaskId(id: string): boolean {
  return /^[A-Za-z0-9_.-]+$/.test(id);
}

export class TaskBroker {
  readonly root: string;
  readonly paths: QueuePaths;
  readonly pollMs: number;
  private readonly opts: BrokerOptions;
  private readonly port: number;
  private readonly host: string;
  private readonly render: number;
  private readonly stageRunner?: StageRunner;
  private readonly dashboardEnabled: boolean;
  private scheduler!: PipelineScheduler;
  batchId = "";
  startedAtMs = 0;
  url: string | undefined;
  private server: import("node:http").Server | undefined;
  private lock: BrokerLock | undefined;
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;
  private stopping = false;
  private stoppingPromise: Promise<void> | undefined;
  private activeTasks = new Map<string, ActiveTask>();

  constructor(opts: BrokerOptions = {}) {
    this.opts = opts;
    this.root = path.resolve(opts.root ?? queueDir());
    this.paths = queuePaths(this.root);
    this.pollMs = opts.pollMs ?? 500;
    this.port = opts.port ?? 8787;
    this.host = opts.host ?? "127.0.0.1";
    this.render = opts.render ?? 1;
    this.stageRunner = opts.stageRunner;
    this.dashboardEnabled = opts.dashboard !== false;
  }

  async start(): Promise<{ url?: string }> {
    if (this.scheduler) throw new Error("broker already started");
    await ensureQueueDirs(this.paths);
    this.lock = acquireBrokerLock(this.root);
    if (!process.env.PIPELINE_EVENTS_FILE) {
      process.env.PIPELINE_EVENTS_FILE = path.resolve(path.join("logs", "events.jsonl"));
    }
    this.batchId = `broker-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    this.startedAtMs = Date.now();
    this.scheduler = new PipelineScheduler({
      batchId: this.batchId,
      gpus: this.opts.gpus ?? null,
      render: this.render,
      ...(this.stageRunner ? { stageRunner: this.stageRunner } : {}),
      onStageStarted: (job, stage, pid) => this.onStageStarted(job, stage, pid),
      onJobTerminal: (job) => this.handleTerminal(job),
    });
    try {
      if (this.dashboardEnabled) {
        const dash = await startDashboard({ port: this.port, host: this.host, broker: this });
        this.server = dash.server;
        this.url = dash.url;
      }
      emitEvent({
        type: "batch_started",
        batchId: this.batchId,
        pid: process.pid,
        options: {
          broker: true,
          gpus: this.opts.gpus ?? null,
          render: this.render,
          queueDir: this.root,
        },
        slugs: [],
      });
      await this.recoverActive();
      await this.tick();
      this.timer = setInterval(() => {
        void this.tick();
      }, this.pollMs);
      return { ...(this.url ? { url: this.url } : {}) };
    } catch (e) {
      await this.cleanupStartFailure();
      throw e;
    }
  }

  private async cleanupStartFailure(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = undefined;
    }
    this.lock?.release();
    this.lock = undefined;
  }

  private async recoverActive(): Promise<void> {
    const ids = (await readdirSafe(this.paths.active)).filter((f) => f.endsWith(".json"));
    const interruptedBatches = new Set<string>();
    for (const entry of ids.sort()) {
      const id = entry.replace(/\.json$/, "");
      let active: ActiveTask;
      try {
        const loaded = await readActive(this.root, id);
        if (!loaded) continue;
        active = loaded;
      } catch (e) {
        await archiveRawTaskFailure(this.root, id, "active", `invalid active task: ${(e as Error).message}`);
        continue;
      }
      if (active.runtime.batchId && active.runtime.batchId !== this.batchId) interruptedBatches.add(active.runtime.batchId);
      const orphanOk = await this.killOrphan(active);
      if (!orphanOk) {
        await archiveRawTaskFailure(this.root, id, "active", "orphan stage process is still alive after broker recovery");
        continue;
      }
      if (hasCancelMarker(this.root, id)) {
        await archiveTask(this.root, id, "active", "cancelled", {
          status: "cancelled",
          finishedAt: new Date().toISOString(),
          reason: "cancelled by user",
        });
        clearCancelMarkerSync(this.root, id);
        continue;
      }
      await requeueActive(this.root, id);
    }
    for (const oldBatchId of interruptedBatches) {
      emitEvent({ type: "batch_finished", batchId: oldBatchId, interrupted: true, jobs: [] });
    }
  }

  private async killOrphan(active: ActiveTask): Promise<boolean> {
    const pids = new Set<number>();
    if (active.runtime.stagePid && isProcessAlive(active.runtime.stagePid)) pids.add(active.runtime.stagePid);
    try {
      const lockFile = path.join("content", active.slug, ".lock");
      if (existsSync(lockFile)) {
        const holder = JSON.parse(readFileSync(lockFile, "utf8")) as { pid?: number };
        if (holder.pid && holder.pid !== process.pid && isProcessAlive(holder.pid)) pids.add(holder.pid);
      }
    } catch {
      // ignore unreadable lock; slug lock will reclaim its own stale file
    }
    let ok = true;
    for (const pid of pids) {
      killPidTree(pid);
      if (!(await waitProcessGone(pid))) ok = false;
    }
    return ok;
  }

  private onStageStarted(job: SchedulerJob, stage: string, pid?: number): void {
    if (!job.taskId) return;
    const active = this.activeTasks.get(job.taskId);
    if (!active) return;
    active.runtime = {
      ...active.runtime,
      stage,
      ...(pid !== undefined ? { stagePid: pid } : {}),
      stageStartedAt: new Date().toISOString(),
    };
    try {
      updateActiveRuntimeSync(this.root, job.taskId, {
        stage,
        ...(pid !== undefined ? { stagePid: pid } : {}),
        stageStartedAt: active.runtime.stageStartedAt,
      });
    } catch {
      // runtime metadata is best-effort; queue payload remains authoritative
    }
  }

  private async handleTerminal(job: SchedulerJob): Promise<void> {
    if (!job.taskId || this.stopping) return;
    const id = job.taskId;
    const active = this.activeTasks.get(id);
    if (!active) return;
    const base = {
      startedAt: active.runtime.claimedAt,
      finishedAt: new Date().toISOString(),
      timings: job.timings as Record<string, number>,
      stages: job.stages,
    };
    try {
      if (job.status === "cancelled") {
        const reason = hasCancelMarker(this.root, id) || job.cancelReason === "user" ? "cancelled by user" : job.reason ?? "cancelled";
        await archiveTask(this.root, id, "active", "cancelled", { status: "cancelled", ...base, reason });
      } else if (job.status === "skipped") {
        await archiveTask(this.root, id, "active", "done", { status: "skipped", ...base, reason: job.reason });
      } else if (job.status === "done") {
        await archiveTask(this.root, id, "active", "done", { status: "done", ...base });
      } else {
        await archiveTask(this.root, id, "active", "failed", {
          status: "failed",
          ...base,
          error: job.error ?? `status ${job.status}`,
        });
      }
    } finally {
      this.activeTasks.delete(id);
    }
  }

  private isSlugBusy(slug: string): boolean {
    for (const active of this.activeTasks.values()) {
      if (active.slug === slug) return true;
    }
    return false;
  }

  private async processCancelMarkers(): Promise<void> {
    const entries = (await readdirSafe(this.paths.cancel)).sort();
    for (const id of entries) {
      if (!safeTaskId(id)) continue;
      if (existsSync(path.join(this.paths.pending, `${id}.json`))) {
        await archiveTask(this.root, id, "pending", "cancelled", {
          status: "cancelled",
          finishedAt: new Date().toISOString(),
          reason: "cancelled by user",
        });
        clearCancelMarkerSync(this.root, id);
        continue;
      }
      const activePath = path.join(this.paths.active, `${id}.json`);
      if (existsSync(activePath)) {
        if (this.activeTasks.has(id)) {
          void this.scheduler
            .cancelJob(id)
            .then(async (result) => {
              if (result !== "cancelled" && existsSync(activePath)) {
                await archiveTask(this.root, id, "active", "cancelled", {
                  status: "cancelled",
                  finishedAt: new Date().toISOString(),
                  reason: "cancelled by user",
                }).catch(() => {});
                this.activeTasks.delete(id);
              }
            })
            .catch(() => {});
        } else {
          try {
            await archiveTask(this.root, id, "active", "cancelled", {
              status: "cancelled",
              finishedAt: new Date().toISOString(),
              reason: "cancelled by user",
            });
          } catch (e) {
            await archiveRawTaskFailure(this.root, id, "active", `cancel failed: ${(e as Error).message}`);
          }
        }
        continue;
      }
      // No pending/active task: marker is stale (finished task or unknown id).
      if (
        existsSync(path.join(this.paths.done, `${id}.json`)) ||
        existsSync(path.join(this.paths.failed, `${id}.json`)) ||
        existsSync(path.join(this.paths.cancelled, `${id}.json`))
      ) {
        clearCancelMarkerSync(this.root, id);
      } else {
        clearCancelMarkerSync(this.root, id);
      }
    }
  }

  async tick(): Promise<void> {
    if (this.stopping || this.ticking || !this.scheduler) return;
    this.ticking = true;
    try {
      await this.processCancelMarkers();
      const entries = (await readdirSafe(this.paths.pending)).filter((f) => f.endsWith(".json"));
      const records: { id: string; sortKey: string; raw: unknown }[] = [];
      for (const entry of entries) {
        const id = entry.replace(/\.json$/, "");
        try {
          const raw = JSON.parse(await readFile(path.join(this.paths.pending, entry), "utf8")) as Record<string, unknown>;
          const sortKey = typeof raw.submittedAt === "string" ? raw.submittedAt : "";
          records.push({ id, sortKey, raw });
        } catch (e) {
          await archiveRawTaskFailure(this.root, id, "pending", `invalid task JSON: ${(e as Error).message}`);
        }
      }
      records.sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.id.localeCompare(b.id));
      for (const rec of records) {
        if (this.stopping) break;
        if (hasCancelMarker(this.root, rec.id)) {
          // processCancelMarkers handles it on the next tick; avoid claiming it.
          continue;
        }
        const raw = rec.raw as Record<string, unknown>;
        const slug = typeof raw.slug === "string" ? raw.slug : "";
        if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
          await archiveRawTaskFailure(this.root, rec.id, "pending", "invalid slug in task");
          continue;
        }
        if (this.isSlugBusy(slug)) continue;
        let active: ActiveTask;
        try {
          active = await claimPending(this.root, rec.id, {
            brokerPid: process.pid,
            batchId: this.batchId,
            claimedAt: new Date().toISOString(),
          });
        } catch (e) {
          await archiveRawTaskFailure(this.root, rec.id, "pending", `cannot claim task: ${(e as Error).message}`);
          continue;
        }
        if (this.stopping) {
          await requeueActive(this.root, rec.id);
          break;
        }
        this.activeTasks.set(rec.id, active);
        const plan = planStages(active.slug, { force: active.options.force, generate: active.options.generate });
        this.scheduler.addJob({
          taskId: active.id,
          slug: active.slug,
          stages: plan.stages,
          ...(plan.skipReason ? { skipReason: plan.skipReason } : {}),
          options: { force: active.options.force, generate: active.options.generate },
        });
      }
    } finally {
      this.ticking = false;
    }
  }

  async enqueue(input: unknown): Promise<BrokerApiResponse> {
    const res = await enqueueTask(input, { root: this.root });
    if (res.ok) return { status: 202, body: { taskId: res.task.id, status: "pending", task: res.task } };
    if (res.code === "invalid") return { status: 400, body: { error: res.error } };
    return { status: 409, body: { error: res.error, ...(res.existingTaskId ? { existingTaskId: res.existingTaskId } : {}) } };
  }

  async taskStatus(id: string): Promise<BrokerApiResponse> {
    if (!safeTaskId(id)) return { status: 404, body: { error: "task not found" } };
    const status = await getTaskStatus(this.root, id);
    if (status.state === "unknown") return { status: 404, body: { error: "task not found", id } };
    return { status: 200, body: status };
  }

  async cancelTask(id: string): Promise<BrokerApiResponse> {
    if (!safeTaskId(id)) return { status: 404, body: { error: "task not found" } };
    const status = await getTaskStatus(this.root, id);
    if (status.state === "unknown") return { status: 404, body: { error: "task not found", id } };
    if (status.state === "done" || status.state === "failed" || status.state === "cancelled") {
      return { status: 409, body: { error: "task already finished", id, state: status.state } };
    }
    await writeCancelMarker(this.root, id);
    if (status.state === "pending") {
      const archived = await cancelPendingTask(this.root, id, "cancelled by user");
      clearCancelMarkerSync(this.root, id);
      return { status: 200, body: { id, state: "cancelled", result: archived?.result } };
    }
    if (this.activeTasks.has(id)) {
      const result = await this.scheduler.cancelJob(id);
      if (result === "not_found") {
        await archiveTask(this.root, id, "active", "cancelled", {
          status: "cancelled",
          finishedAt: new Date().toISOString(),
          reason: "cancelled by user",
        });
      }
      const after = await getTaskStatus(this.root, id);
      return { status: 200, body: { id, state: after.state === "unknown" ? "cancelled" : after.state, result: after.result } };
    }
    await archiveTask(this.root, id, "active", "cancelled", {
      status: "cancelled",
      finishedAt: new Date().toISOString(),
      reason: "cancelled by user",
    });
    clearCancelMarkerSync(this.root, id);
    return { status: 200, body: { id, state: "cancelled" } };
  }

  async retryTask(id: string): Promise<BrokerApiResponse> {
    if (!safeTaskId(id)) return { status: 404, body: { error: "task not found" } };
    const status = await getTaskStatus(this.root, id);
    if (status.state === "unknown") return { status: 404, body: { error: "task not found", id } };
    if (status.state === "pending" || status.state === "active") {
      return { status: 409, body: { error: "task is still pending or active", id, state: status.state } };
    }
    const task = status.task;
    if (!task) return { status: 404, body: { error: "task record not found", id } };
    const res = await enqueueTask(
      { slug: task.slug, options: { force: true, generate: task.options.generate } },
      { root: this.root },
    );
    if (res.ok) {
      return {
        status: 202,
        body: { taskId: res.task.id, status: "pending", retryOf: id, task: res.task },
      };
    }
    if (res.code === "invalid") return { status: 400, body: { error: res.error } };
    return { status: 409, body: { error: res.error, ...(res.existingTaskId ? { existingTaskId: res.existingTaskId } : {}) } };
  }

  async queueInfo(): Promise<unknown> {
    const snap = await queueSnapshot(this.root);
    return {
      broker: {
        running: !this.stopping,
        pid: process.pid,
        batchId: this.batchId,
        startedAt: new Date(this.startedAtMs).toISOString(),
        uptimeMs: Date.now() - this.startedAtMs,
        gpus: this.scheduler?.gpus ?? [],
        render: this.render,
      },
      ...snap,
    };
  }

  async stop(reason = "broker interrupted; requeued"): Promise<void> {
    if (this.stoppingPromise) return this.stoppingPromise;
    this.stopping = true;
    this.stoppingPromise = (async () => {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
      try {
        await this.scheduler?.shutdown(reason);
      } catch (e) {
        console.error(`[broker] scheduler shutdown error: ${(e as Error).message}`);
      }
      for (const [id, active] of [...this.activeTasks.entries()]) {
        try {
          if (hasCancelMarker(this.root, id)) {
            await archiveTask(this.root, id, "active", "cancelled", {
              status: "cancelled",
              finishedAt: new Date().toISOString(),
              reason: "cancelled by user",
            });
          } else if (existsSync(path.join(this.paths.active, `${id}.json`))) {
            await requeueActive(this.root, id);
          }
        } catch (e) {
          console.error(`[broker] failed to requeue ${id} (${active.slug}): ${(e as Error).message}`);
        }
      }
      this.activeTasks.clear();
      if (this.batchId) {
        emitEvent({
          type: "batch_finished",
          batchId: this.batchId,
          interrupted: true,
          jobs: this.scheduler?.jobs.map((j) => ({ slug: j.slug, ...(j.taskId ? { taskId: j.taskId } : {}), status: j.status })) ?? [],
        });
      }
      if (this.server) {
        await new Promise<void>((resolve) => this.server!.close(() => resolve()));
        this.server = undefined;
      }
      this.lock?.release();
      this.lock = undefined;
    })();
    return this.stoppingPromise;
  }
}

async function readdirSafe(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

function usageBroker(): string {
  return [
    "usage: cli broker [options]",
    "",
    "Options:",
    "  --port <port>        dashboard/API port (default 8787; 0 = random)",
    "  --gpus <list>        GPU devices for voice slots, e.g. 0,1",
    "  --render <n>         parallel render stages, default 1",
    "  --queue-dir <dir>    queue directory (default logs/queue or PIPELINE_QUEUE_DIR)",
  ].join("\n");
}

function parseBrokerInt(value: string | undefined, name: string, min = 1): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) throw new Error(`${name} expects an integer >= ${min}, got ${JSON.stringify(value)}`);
  return n;
}

export async function runBroker(argv: string[]): Promise<number> {
  let parsed: { values: Record<string, unknown>; positionals: string[] };
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        port: { type: "string" },
        gpus: { type: "string" },
        render: { type: "string" },
        "queue-dir": { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: false,
      strict: true,
    });
  } catch (e) {
    console.error(`[broker] ${(e as Error).message}`);
    console.error(usageBroker());
    return 1;
  }
  const v = parsed.values as Record<string, string | boolean | undefined>;
  if (v.help) {
    console.log(usageBroker());
    return 0;
  }
  let port = 8787;
  let render = 1;
  let gpus: string[] | null = null;
  try {
    if (v.port !== undefined) port = parseBrokerInt(String(v.port), "--port", 0);
    if (port > 65535) throw new Error("--port must be <= 65535");
    if (v.render !== undefined) render = parseBrokerInt(String(v.render), "--render", 1);
    if (v.gpus !== undefined) {
      gpus = String(v.gpus)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (!gpus.length) throw new Error("--gpus expects a comma-separated list, e.g. 0,1");
    }
  } catch (e) {
    console.error(`[broker] ${(e as Error).message}`);
    console.error(usageBroker());
    return 1;
  }
  const root = v["queue-dir"] ? path.resolve(String(v["queue-dir"])) : queueDir();
  const broker = new TaskBroker({ root, port, gpus, render });
  try {
    const started = await broker.start();
    console.log(`[broker] dashboard/API: ${started.url ?? "(disabled)"} · queue: ${broker.root} · pid ${process.pid}`);
    console.log(`[broker] submit: cli submit <slug>; stop: Ctrl+C`);
  } catch (e) {
    console.error(`[broker] failed to start: ${(e as Error).message}`);
    return 1;
  }
  await new Promise<void>((resolve) => {
    let shuttingDown = false;
    const shutdown = () => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log("\n[broker] stopping; active tasks return to pending…");
      void broker
        .stop("broker interrupted; requeued")
        .catch((e) => console.error(`[broker] stop failed: ${(e as Error).message}`))
        .finally(() => resolve());
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });
  return 0;
}

function usageSubmit(): string {
  return [
    "usage: cli submit <slug> [options]",
    "",
    "Options:",
    "  --force              rebuild even if out/<slug>/video.mp4 exists",
    "  --generate           allow fetch/generate when script.json is missing",
    "  --priority <int>     reserved priority field (not used by the FIFO scheduler yet)",
    "  --id <id>            explicit task id",
    "  --queue-dir <dir>    queue directory (default logs/queue or PIPELINE_QUEUE_DIR)",
  ].join("\n");
}

export async function runSubmit(argv: string[]): Promise<number> {
  let parsed: { values: Record<string, unknown>; positionals: string[] };
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        force: { type: "boolean" },
        generate: { type: "boolean" },
        priority: { type: "string" },
        id: { type: "string" },
        "queue-dir": { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    console.error(`[submit] ${(e as Error).message}`);
    console.error(usageSubmit());
    return 1;
  }
  const v = parsed.values as Record<string, string | boolean | undefined>;
  if (v.help) {
    console.log(usageSubmit());
    return 0;
  }
  const slug = parsed.positionals[0];
  if (!slug || parsed.positionals.length > 1) {
    console.error("[submit] exactly one <slug> is required");
    console.error(usageSubmit());
    return 1;
  }
  let priority: number | undefined;
  if (v.priority !== undefined) {
    const n = Number(v.priority);
    if (!Number.isInteger(n)) {
      console.error(`[submit] --priority expects an integer, got ${JSON.stringify(v.priority)}`);
      return 1;
    }
    priority = n;
  }
  const root = v["queue-dir"] ? path.resolve(String(v["queue-dir"])) : queueDir();
  const result = await enqueueTask(
    {
      slug,
      options: { force: v.force === true, generate: v.generate === true },
      ...(priority !== undefined ? { priority } : {}),
      ...(v.id !== undefined ? { id: String(v.id) } : {}),
    },
    { root },
  );
  if (!result.ok) {
    console.error(`[submit] ${result.code}: ${result.error}`);
    return 1;
  }
  console.log(`[submit] queued task=${result.task.id} slug=${result.task.slug} priority=${result.task.priority}`);
  return 0;
}

export async function runQueue(argv: string[]): Promise<number> {
  let queueRoot = queueDir();
  try {
    const parsed = parseArgs({
      args: argv,
      options: { "queue-dir": { type: "string" }, help: { type: "boolean", short: "h" } },
      allowPositionals: false,
      strict: true,
    });
    const v = parsed.values as Record<string, string | boolean | undefined>;
    if (v.help) {
      console.log("usage: cli queue [--queue-dir <dir>]");
      return 0;
    }
    if (v["queue-dir"] !== undefined) queueRoot = path.resolve(String(v["queue-dir"]));
  } catch (e) {
    console.error(`[queue] ${(e as Error).message}`);
    return 1;
  }
  const snap = await queueSnapshot(queueRoot);
  console.log(
    `[queue] ${snap.root}: pending=${snap.counts.pending} active=${snap.counts.active} done=${snap.counts.done} failed=${snap.counts.failed} cancelled=${snap.counts.cancelled}`,
  );
  const pending = await listPending(queueRoot);
  for (const task of pending) {
    console.log(`  pending ${task.id} ${task.slug} force=${task.options.force} generate=${task.options.generate} submitted=${task.submittedAt}`);
  }
  for (const active of snap.active) {
    console.log(
      `  active  ${active.id} ${active.slug} stage=${active.runtime.stage ?? "queued"} pid=${active.runtime.stagePid ?? "-"} claimed=${active.runtime.claimedAt ?? "-"}`,
    );
  }
  return 0;
}

export async function runCancel(argv: string[]): Promise<number> {
  let parsed: { values: Record<string, unknown>; positionals: string[] };
  try {
    parsed = parseArgs({
      args: argv,
      options: { "queue-dir": { type: "string" }, help: { type: "boolean", short: "h" } },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    console.error(`[cancel] ${(e as Error).message}`);
    return 1;
  }
  const v = parsed.values as Record<string, string | boolean | undefined>;
  if (v.help) {
    console.log("usage: cli cancel <taskId> [--queue-dir <dir>]");
    return 0;
  }
  const id = parsed.positionals[0];
  if (!id || parsed.positionals.length > 1) {
    console.error("[cancel] exactly one <taskId> is required");
    return 1;
  }
  if (!safeTaskId(id)) {
    console.error(`[cancel] invalid task id ${JSON.stringify(id)}`);
    return 1;
  }
  const root = v["queue-dir"] ? path.resolve(String(v["queue-dir"])) : queueDir();
  const status = await getTaskStatus(root, id);
  if (status.state === "unknown") {
    console.error(`[cancel] task not found: ${id}`);
    return 1;
  }
  if (status.state === "done" || status.state === "failed" || status.state === "cancelled") {
    console.error(`[cancel] task ${id} is already ${status.state}`);
    return 1;
  }
  writeCancelMarkerSync(root, id);
  if (status.state === "pending") {
    const archived = await cancelPendingTask(root, id, "cancelled by user");
    clearCancelMarkerSync(root, id);
    console.log(`[cancel] cancelled ${id}${archived ? "" : " (raced)"}`);
    return 0;
  }
  console.log(`[cancel] requested cancellation for active task ${id}`);
  return 0;
}


