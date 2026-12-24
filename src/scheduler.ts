import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { emitEvent, eventsFile } from "./events.js";
import { slugPaths, venvPython, type SlugPaths } from "./paths.js";
import { isValidationFresh } from "./validate/freshness.js";

export type BatchStage = "fetch" | "generate" | "validate" | "voice" | "timeline" | "render";
export type Lane = "content" | "gpu" | "timeline" | "render";

export type JobStatus = "pending" | "running" | "paused" | "done" | "failed" | "skipped" | "cancelled";

export const STAGE_LANE: Record<BatchStage, Lane> = {
  fetch: "content",
  generate: "content",
  validate: "timeline",
  voice: "gpu",
  timeline: "timeline",
  render: "render",
};

const TSX_CLI = path.join("node_modules", "tsx", "dist", "cli.mjs");
const CLI = path.join("src", "cli.ts");

export type SchedulerJob = {
  taskId?: string;
  slug: string;
  paths: SlugPaths;
  /** Higher values are scheduled before lower ones among pending jobs (broker voice progress). */
  priority?: number;
  stages: BatchStage[];
  index: number;
  inflight: boolean;
  status: JobStatus;
  reason?: string;
  error?: string;
  timings: Partial<Record<BatchStage, number>>;
  order: number;
  options?: { force?: boolean; generate?: boolean };
  cancelRequested?: boolean;
  cancelReason?: "user" | "shutdown";
  /** Voice stage is being stopped to let a higher-progress pending task run; job returns to pending. */
  preemptRequested?: boolean;
  /** User pause request: stop current stage, keep progress/cache, job becomes paused. */
  pauseRequested?: boolean;
  settled: boolean;
  settledPromise: Promise<void>;
  resolveSettled: () => void;
  /** Internal runtime hooks (not part of the public summary). */
  abort?: AbortController;
};

export type StageRunContext = {
  job: SchedulerJob;
  stage: BatchStage;
  device?: string;
  env: NodeJS.ProcessEnv;
  logPath: string;
  logFd: number;
  signal: AbortSignal;
  onStarted: (pid?: number) => void;
};

export type StageRunner = (ctx: StageRunContext) => Promise<{ ok: boolean; error?: string }>;

export type SchedulerOptions = {
  batchId: string;
  gpus?: string[] | null;
  render: number;
  renderConcurrency?: number;
  failFast?: boolean;
  stageRunner?: StageRunner;
  onStageStarted?: (job: SchedulerJob, stage: BatchStage, pid?: number) => void;
  onJobTerminal?: (job: SchedulerJob) => void | Promise<void>;
};

/**
 * Remotion frame-render concurrency for one render slot. Keeps total frame workers below the
 * CPU budget (leaving one core for ffmpeg/post-processing and the broker) and caps at the
 * historical default of 8 per render.
 */
export function defaultRenderConcurrency(renderSlots: number, cpuCount = os.cpus().length): number {
  const slots = Math.max(1, Math.floor(renderSlots));
  const budget = Math.max(0, Math.max(1, Math.floor(cpuCount)) - 1);
  return Math.min(8, Math.max(1, Math.floor(budget / slots)));
}

/** Precedence: explicit broker option > RENDER_CONCURRENCY env > CPU-derived default. */
export function resolveRenderConcurrency(
  renderSlots: number,
  explicit?: number,
  envValue = process.env.RENDER_CONCURRENCY,
  cpuCount = os.cpus().length,
): number {
  if (explicit !== undefined && Number.isInteger(explicit) && explicit >= 1) return explicit;
  const env = Number(envValue);
  if (envValue !== undefined && envValue !== "" && Number.isInteger(env) && env >= 1) return env;
  return defaultRenderConcurrency(renderSlots, cpuCount);
}

/** Devices visible to the batch: inherited CUDA_VISIBLE_DEVICES, explicit list, or all NVIDIA GPUs. */
export function detectGpuDevices(explicit: string[] | null | undefined): string[] {
  if (explicit) return explicit;
  const env = process.env.CUDA_VISIBLE_DEVICES;
  if (env !== undefined) {
    const list = env
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length) return list;
  }
  const res = spawnSync("nvidia-smi", ["--query-gpu=index", "--format=csv,noheader"], { encoding: "utf8" });
  if (res.status === 0) {
    const list = (res.stdout ?? "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length) return list;
  }
  console.warn("[batch] nvidia-smi did not report any GPUs; assuming device 0");
  return ["0"];
}

export function planStages(
  slug: string,
  opts: { force: boolean; generate: boolean },
): { paths: SlugPaths; stages: BatchStage[]; skipReason?: string } {
  const paths = slugPaths(slug);
  const videoPath = path.join(paths.outDir, "video.mp4");
  if (!opts.force && existsSync(videoPath)) {
    return { paths, stages: [], skipReason: `${videoPath} already exists (use --force)` };
  }
  const stages: BatchStage[] = [];
  if (!existsSync(paths.scriptPath)) {
    if (!opts.generate) {
      return { paths, stages: [], skipReason: `${paths.scriptPath} is missing (use --generate to run fetch/generate)` };
    }
    if (!existsSync(paths.problemPath)) stages.push("fetch");
    stages.push("generate");
  } else if (!isValidationFresh(paths)) {
    // Missing or stale validation.json would either crash the timeline or render old RED/GREEN results.
    stages.push("validate");
  }
  stages.push("voice", "timeline", "render");
  return { paths, stages };
}

export function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  killPidTree(child.pid);
}

export function killPidTree(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  // Children are spawned detached as process-group leaders, so kill the whole group.
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already exited
    }
  }
  const timer = setTimeout(() => {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // already exited
      }
    }
  }, 3000);
  timer.unref?.();
}

function tailLines(file: string, count: number): string {
  try {
    return readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-count).join("\n");
  } catch {
    return "";
  }
}

async function defaultStageRunner(ctx: StageRunContext): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [TSX_CLI, CLI, ctx.stage, ctx.job.slug], {
      cwd: process.cwd(),
      env: ctx.env,
      stdio: ["ignore", ctx.logFd, ctx.logFd],
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    ctx.onStarted(child.pid);
    let settled = false;
    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      ctx.signal.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const onAbort = () => {
      killTree(child);
    };
    if (ctx.signal.aborted) onAbort();
    else ctx.signal.addEventListener("abort", onAbort, { once: true });
    child.on("error", (err) => finish({ ok: false, error: err.message }));
    child.on("close", (code, signal) => {
      if (signal) finish({ ok: false, error: `signal ${signal}` });
      else finish({ ok: code === 0, error: code === 0 ? undefined : `exit ${code ?? "?"}` });
    });
  });
}

/** Long-lived scheduler: lanes, GPU workers, dynamic jobs, cancellation and graceful shutdown. */
export class PipelineScheduler {
  readonly jobs: SchedulerJob[] = [];
  readonly batchId: string;
  private readonly opts: SchedulerOptions;
  private readonly gpuDevices: string[];
  private readonly freeDevices: string[];
  private readonly laneCapacity: Record<Lane, number>;
  private readonly renderConcurrency: number;
  private readonly activeByLane: Record<Lane, number> = { content: 0, gpu: 0, timeline: 0, render: 0 };
  private readonly running = new Set<Promise<void>>();
  private readonly terminalHooks = new Set<Promise<unknown>>();
  private readonly activeChildren = new Set<ChildProcess>();
  private readonly gpuWorkers = new Map<string, Promise<GpuWorker | undefined>>();
  private readonly startedWorkers: GpuWorker[] = [];
  private readonly runner: StageRunner;
  private stopping = false;
  private stopReason = "shutdown";
  private stopScheduling = false;
  private maxOrder = 0;

  constructor(opts: SchedulerOptions) {
    this.opts = opts;
    this.batchId = opts.batchId;
    this.runner = opts.stageRunner ?? defaultStageRunner;
    this.gpuDevices = detectGpuDevices(opts.gpus);
    this.freeDevices = [...this.gpuDevices];
    this.laneCapacity = {
      // fetch/generate run one slug at a time: concurrent OpenCode CLI processes hang.
      content: 1,
      gpu: this.gpuDevices.length,
      timeline: Math.max(1, Math.min(2, os.cpus().length)),
      render: Math.max(1, opts.render),
    };
    this.renderConcurrency = resolveRenderConcurrency(this.laneCapacity.render, opts.renderConcurrency);
  }

  get gpus(): string[] {
    return [...this.gpuDevices];
  }

  get renderConcurrencyValue(): number {
    return this.renderConcurrency;
  }

  get hasRunningWork(): boolean {
    return this.running.size > 0;
  }

  /**
   * Preempt a running voice stage when a pending task has more cached voice progress.
   * The interrupted job returns to pending (keeping its cache) and is tried again later.
   */
  enforceVoicePriority(): void {
    if (this.stopping || this.stopScheduling) return;
    const pendingVoice = this.jobs.filter(
      (job) => job.status === "pending" && !job.inflight && job.stages[job.index] === "voice",
    );
    if (!pendingVoice.length) return;
    const best = pendingVoice.reduce((a, b) => ((b.priority ?? 0) > (a.priority ?? 0) ? b : a));
    const bestPriority = best.priority ?? 0;
    for (const job of this.jobs) {
      if (job.status !== "running" || !job.inflight || job.cancelRequested || job.preemptRequested) continue;
      if (job.stages[job.index] !== "voice") continue;
      if (bestPriority > (job.priority ?? 0)) {
        job.preemptRequested = true;
        console.log(
          `[batch] ${job.slug}: voice preempted for ${best.slug} (progress ${(job.priority ?? 0).toFixed(2)} < ${bestPriority.toFixed(2)})`,
        );
        job.abort?.abort();
      }
    }
  }

  addJob(input: {
    taskId?: string;
    slug: string;
    stages: BatchStage[];
    skipReason?: string;
    options?: { force?: boolean; generate?: boolean };
    priority?: number;
  }): SchedulerJob {
    const paths = slugPaths(input.slug);
    let resolveSettled!: () => void;
    const settledPromise = new Promise<void>((resolve) => {
      resolveSettled = resolve;
    });
    const status: JobStatus = input.skipReason ? "skipped" : input.stages.length ? "pending" : "done";
    const job: SchedulerJob = {
      ...(input.taskId ? { taskId: input.taskId } : {}),
      slug: input.slug,
      paths,
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      stages: input.stages,
      index: 0,
      inflight: false,
      status,
      ...(input.skipReason ? { reason: input.skipReason } : {}),
      timings: {},
      order: this.maxOrder++,
      ...(input.options ? { options: input.options } : {}),
      settled: false,
      settledPromise,
      resolveSettled,
    };
    this.jobs.push(job);
    emitEvent({
      type: "job_planned",
      batchId: this.batchId,
      ...this.jobFields(job),
      stages: input.stages,
      ...(input.skipReason ? { skipped: true, reason: input.skipReason } : {}),
      ...(input.options ? { options: input.options } : {}),
    });
    if (job.status === "skipped" || job.status === "done") {
      void this.finalizeJob(job);
    } else {
      this.schedule();
    }
    return job;
  }

  private jobFields(job: SchedulerJob): { slug: string; taskId?: string } {
    return { slug: job.slug, ...(job.taskId ? { taskId: job.taskId } : {}) };
  }

  private onceTerminal(job: SchedulerJob, hook: Promise<unknown>): void {
    this.terminalHooks.add(hook);
    void hook.finally(() => {
      this.terminalHooks.delete(hook);
    });
  }

  private finalizeJob(job: SchedulerJob): Promise<void> {
    const fn = async () => {
      if (job.settled) return;
      job.settled = true;
      emitEvent({
        type: "job_done",
        batchId: this.batchId,
        ...this.jobFields(job),
        status: job.status,
        ...(job.error ? { error: job.error } : {}),
        ...(job.reason ? { reason: job.reason } : {}),
      });
      try {
        await this.opts.onJobTerminal?.(job);
      } catch (e) {
        console.error(`[scheduler] onJobTerminal failed for ${job.slug}: ${(e as Error).message}`);
      }
      job.resolveSettled();
    };
    const p = fn();
    this.onceTerminal(job, p);
    return p;
  }

  private ensureGpuWorker(device: string): Promise<GpuWorker | undefined> {
    const existing = this.gpuWorkers.get(device);
    if (existing) return existing;
    const promise = new Promise<GpuWorker | undefined>((resolve) => {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        CUDA_VISIBLE_DEVICES: device,
        TTS_DEVICE: "cuda:0",
        ALIGN_DEVICE: "cuda:0",
      };
      const child = spawn(
        venvPython(),
        ["scripts/gpu_worker.py", "--device", "cuda:0", "--keep-whisper", process.env.GPU_WORKER_KEEP_WHISPER ?? "auto"],
        { cwd: process.cwd(), env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" },
      );
      this.activeChildren.add(child);
      const configuredStartTimeout = Number(process.env.GPU_WORKER_START_TIMEOUT_MS);
      const startTimeoutMs = Number.isFinite(configuredStartTimeout) && configuredStartTimeout >= 5000 ? configuredStartTimeout : 90000;
      let settled = false;
      let buf = "";
      let stderrTail = "";
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.gpuWorkers.delete(device);
        this.activeChildren.delete(child);
        killTree(child);
        if (stderrTail.trim()) console.warn(`[batch] gpu worker stderr (device ${device}):\n${stderrTail.trim()}`);
        console.warn(`[batch] gpu worker on device ${device} did not start in ${Math.round(startTimeoutMs / 1000)}s; using one-shot voice scripts`);
        resolve(undefined);
      }, startTimeoutMs);
      child.stdout?.on("data", (d) => {
        buf += d.toString();
        const match = buf.match(/WORKER_READY port=(\d+)/);
        if (match && !settled) {
          settled = true;
          clearTimeout(timer);
          const worker: GpuWorker = { child, url: `http://127.0.0.1:${match[1]}`, device };
          this.startedWorkers.push(worker);
          console.log(`[batch] gpu worker ready on device ${device} → ${worker.url}`);
          resolve(worker);
        }
      });
      child.stderr?.on("data", (d) => {
        const text = d.toString();
        stderrTail = (stderrTail + text).slice(-4000);
        if (/error|traceback|exception/i.test(text)) process.stderr.write(`[gpu-worker ${device}] ${text}`);
      });
      child.on("error", (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.gpuWorkers.delete(device);
        this.activeChildren.delete(child);
        console.warn(`[batch] gpu worker on device ${device} failed to start: ${err.message}; using one-shot voice scripts`);
        resolve(undefined);
      });
      child.on("exit", (code, signal) => {
        this.activeChildren.delete(child);
        this.gpuWorkers.delete(device);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (stderrTail.trim()) console.warn(`[batch] gpu worker stderr (device ${device}):\n${stderrTail.trim()}`);
          console.warn(`[batch] gpu worker on device ${device} exited early (${code ?? signal}); using one-shot voice scripts`);
          resolve(undefined);
        }
      });
    });
    this.gpuWorkers.set(device, promise);
    return promise;
  }

  private schedule(): void {
    if (this.stopping || this.stopScheduling) return;
    // Broker adds a voice-progress priority: among jobs ready for a slot, run the one with
    // the most cached voice work first; ties keep FIFO admission order.
    const pending = this.jobs
      .filter((job) => job.status === "pending" && !job.inflight)
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.order - b.order);
    for (const job of pending) {
      if (job.index >= job.stages.length) {
        job.status = "done";
        continue;
      }
      const stage = job.stages[job.index]!;
      const lane = STAGE_LANE[stage];
      if (this.activeByLane[lane] >= this.laneCapacity[lane]) continue;
      let device: string | undefined;
      if (lane === "gpu") {
        device = this.freeDevices.shift();
        if (device === undefined) continue;
      }
      this.startStage(job, stage, device);
    }
  }

  private startStage(job: SchedulerJob, stage: BatchStage, device: string | undefined): void {
    const lane = STAGE_LANE[stage];
    job.inflight = true;
    job.status = "running";
    this.activeByLane[lane]++;
    const abort = new AbortController();
    job.abort = abort;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const logPath = path.join(job.paths.logsDir, `batch-${stage}-${stamp}.log`);
    const stageStartedMs = Date.now();

    let p!: Promise<void>;
    p = (async () => {
      let outcome: { ok: boolean; error?: string } = { ok: false, error: "not started" };
      let preempted = false;
      let paused = false;
      let fd: number | undefined;
      try {
        await mkdir(job.paths.logsDir, { recursive: true });
        fd = openSync(logPath, "a");
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          PIPELINE_BATCH_ID: this.batchId,
          PIPELINE_EVENTS_FILE: path.resolve(eventsFile()),
        };
        if (job.taskId) env.PIPELINE_TASK_ID = job.taskId;
        else delete env.PIPELINE_TASK_ID;
        if (stage === "voice" && device !== undefined) {
          env.CUDA_VISIBLE_DEVICES = device;
          env.TTS_DEVICE = "cuda:0";
          env.ALIGN_DEVICE = "cuda:0";
          if (!this.opts.stageRunner) {
            const worker = await this.ensureGpuWorker(device);
            if (worker) env.VOICE_WORKER_URL = worker.url;
          }
        }
        if (stage === "render") {
          env.RENDER_CONCURRENCY = String(this.renderConcurrency);
        }
        const startedAt = new Date().toISOString().slice(11, 19);
        const laneLabel = stage === "voice" ? `gpu ${device ?? "default"}` : STAGE_LANE[stage];
        console.log(`[batch ${startedAt}] ${job.slug}: ${stage} start (${laneLabel}) → ${logPath}`);
        let startedEmitted = false;
        const onStarted = (pid?: number) => {
          if (startedEmitted) return;
          startedEmitted = true;
          emitEvent({
            type: "stage_started",
            batchId: this.batchId,
            ...this.jobFields(job),
            stage,
            ...(device !== undefined ? { device } : {}),
            ...(pid !== undefined ? { pid } : {}),
          });
          try {
            this.opts.onStageStarted?.(job, stage, pid);
          } catch (e) {
            console.error(`[scheduler] onStageStarted failed for ${job.slug}: ${(e as Error).message}`);
          }
        };
        outcome = await this.runner({
          job,
          stage,
          ...(device !== undefined ? { device } : {}),
          env,
          logPath,
          logFd: fd,
          signal: abort.signal,
          onStarted,
        });
        if (!startedEmitted) onStarted();
        const sec = (Date.now() - stageStartedMs) / 1000;
        job.timings[stage] = Number(sec.toFixed(1));
        const now = new Date().toISOString().slice(11, 19);
        paused = job.pauseRequested === true && !job.cancelRequested && !this.stopping;
        preempted = !paused && job.preemptRequested === true && !job.cancelRequested && !this.stopping;
        if (paused) {
          emitEvent({
            type: "stage_paused",
            batchId: this.batchId,
            ...this.jobFields(job),
            stage,
            ...(device !== undefined ? { device } : {}),
            ms: Date.now() - stageStartedMs,
          });
          console.log(`[batch ${now}] ${job.slug}: ${stage} paused in ${sec.toFixed(1)}s`);
        } else if (preempted) {
          emitEvent({
            type: "stage_preempted",
            batchId: this.batchId,
            ...this.jobFields(job),
            stage,
            ...(device !== undefined ? { device } : {}),
            ms: Date.now() - stageStartedMs,
          });
          console.log(`[batch ${now}] ${job.slug}: ${stage} preempted in ${sec.toFixed(1)}s`);
        } else {
          const ok = outcome.ok && !job.cancelRequested && !this.stopping;
          emitEvent({
            type: "stage_finished",
            batchId: this.batchId,
            ...this.jobFields(job),
            stage,
            ...(device !== undefined ? { device } : {}),
            ok,
            ms: Date.now() - stageStartedMs,
            ...(ok ? {} : { error: outcome.error ?? "failed" }),
          });
          if (ok) {
            console.log(`[batch ${now}] ${job.slug}: ${stage} done in ${sec.toFixed(1)}s`);
          } else if (job.cancelRequested || this.stopping) {
            console.log(`[batch ${now}] ${job.slug}: ${stage} cancelled in ${sec.toFixed(1)}s`);
          } else {
            const detail = outcome.error ?? "failed";
            console.log(`[batch ${now}] ${job.slug}: ${stage} FAILED (${detail}) in ${sec.toFixed(1)}s — ${logPath}`);
            const tail = tailLines(logPath, 12);
            if (tail) console.log(tail.replace(/^/gm, "    "));
          }
        }
      } catch (e) {
        const msg = (e as Error).message;
        job.timings[stage] = Number(((Date.now() - stageStartedMs) / 1000).toFixed(1));
        outcome = { ok: false, error: msg };
        paused = job.pauseRequested === true && !job.cancelRequested && !this.stopping;
        preempted = !paused && job.preemptRequested === true && !job.cancelRequested && !this.stopping;
        if (paused) {
          emitEvent({
            type: "stage_paused",
            batchId: this.batchId,
            ...this.jobFields(job),
            stage,
            ...(device !== undefined ? { device } : {}),
            ms: Date.now() - stageStartedMs,
          });
          console.log(`[batch] ${job.slug}: ${stage} paused`);
        } else if (preempted) {
          emitEvent({
            type: "stage_preempted",
            batchId: this.batchId,
            ...this.jobFields(job),
            stage,
            ...(device !== undefined ? { device } : {}),
            ms: Date.now() - stageStartedMs,
          });
          console.log(`[batch] ${job.slug}: ${stage} preempted`);
        } else {
          emitEvent({
            type: "stage_finished",
            batchId: this.batchId,
            ...this.jobFields(job),
            stage,
            ...(device !== undefined ? { device } : {}),
            ok: false,
            ms: Date.now() - stageStartedMs,
            error: msg,
          });
          console.error(`[batch] ${job.slug}: ${stage} failed to start: ${msg}`);
        }
      } finally {
        if (fd !== undefined) closeSync(fd);
      }

      job.inflight = false;
      job.abort = undefined;
      this.activeByLane[lane]--;
      if (device !== undefined) this.freeDevices.push(device);

      if (this.stopping) {
        job.status = "cancelled";
        job.reason = this.stopReason;
        job.cancelReason = "shutdown";
        await this.finalizeJob(job);
      } else if (job.cancelRequested || job.cancelReason === "user") {
        job.status = "cancelled";
        job.reason = "cancelled by user";
        job.cancelReason = "user";
        await this.finalizeJob(job);
      } else if (paused) {
        job.pauseRequested = false;
        job.preemptRequested = false;
        job.status = "paused";
        await this.finalizeJob(job);
      } else if (preempted) {
        job.preemptRequested = false;
        job.status = "pending";
      } else if (outcome.ok) {
        job.index++;
        if (job.index >= job.stages.length) {
          job.status = "done";
          console.log(`[batch] ${job.slug}: done (${job.stages.map((s) => `${s}=${(job.timings[s] ?? 0).toFixed(1)}s`).join(", ")})`);
          await this.finalizeJob(job);
        } else {
          job.status = "pending";
        }
      } else {
        job.status = "failed";
        job.error = `${stage} failed`;
        if (this.opts.failFast) {
          this.stopScheduling = true;
          console.log("[batch] --fail-fast: not starting new stages");
        }
        await this.finalizeJob(job);
      }
      this.running.delete(p);
      this.schedule();
    })();
    this.running.add(p);
  }

  /** Wait for all current jobs (used by one-shot `batch`). */
  async drain(): Promise<void> {
    for (;;) {
      this.schedule();
      if (this.running.size === 0) break;
      await Promise.race([...this.running]);
    }
    if (this.stopScheduling) {
      for (const job of this.jobs) {
        if (job.status === "pending" && !job.inflight) {
          job.status = "cancelled";
          job.reason = "not started (--fail-fast)";
          await this.finalizeJob(job);
        }
      }
    }
    await Promise.all([...this.terminalHooks]);
    await Promise.all(this.jobs.map((j) => j.settledPromise));
  }

  async pauseJob(taskId: string): Promise<"paused" | "not_found" | "already_finished"> {
    const job = this.jobs.find((j) => j.taskId === taskId);
    if (!job) return "not_found";
    if (job.settled || job.status === "done" || job.status === "failed" || job.status === "cancelled") {
      return "already_finished";
    }
    if (job.status === "paused") return "paused";
    job.pauseRequested = true;
    if (!job.inflight) {
      job.status = "paused";
      await this.finalizeJob(job);
      return "paused";
    }
    job.abort?.abort();
    await job.settledPromise;
    const finalStatus = String(job.status);
    return finalStatus === "paused" ? "paused" : "already_finished";
  }

  async cancelJob(taskId: string): Promise<"cancelled" | "not_found" | "already_finished"> {
    const job = this.jobs.find((j) => j.taskId === taskId);
    if (!job) return "not_found";
    if (job.settled) return "already_finished";
    job.cancelRequested = true;
    job.cancelReason = "user";
    if (!job.inflight) {
      job.status = "cancelled";
      job.reason = "cancelled by user";
      await this.finalizeJob(job);
      return "cancelled";
    }
    job.abort?.abort();
    await job.settledPromise;
    return "cancelled";
  }

  async shutdown(reason = "broker interrupted; requeued"): Promise<void> {
    if (this.stopping) {
      await Promise.allSettled([...this.running]);
      return;
    }
    this.stopping = true;
    this.stopReason = reason;
    for (const job of this.jobs) {
      if (job.settled) continue;
      if (!job.inflight) {
        job.status = "cancelled";
        job.reason = reason;
        job.cancelReason = "shutdown";
        await this.finalizeJob(job);
      } else {
        job.cancelReason = "shutdown";
        job.abort?.abort();
      }
    }
    for (const worker of this.startedWorkers) {
      this.activeChildren.delete(worker.child);
      killTree(worker.child);
    }
    for (const child of this.activeChildren) killTree(child);
    await Promise.allSettled([...this.running]);
    await Promise.allSettled([...this.terminalHooks]);
  }
}

type GpuWorker = { child: ChildProcess; url: string; device: string };
