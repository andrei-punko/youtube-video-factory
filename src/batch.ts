import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { mkdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { emitEvent } from "./events.js";
import { assertSlug, slugPaths, venvPython } from "./paths.js";
import { isValidationFresh } from "./validate/freshness.js";

export type BatchStage = "fetch" | "generate" | "validate" | "voice" | "timeline" | "render";
type Lane = "content" | "gpu" | "timeline" | "render";

export type BatchOptions = {
  slugs: string[];
  slugsFiles: string[];
  dryRun: boolean;
  force: boolean;
  generate: boolean;
  failFast: boolean;
  render: number;
  gpus: string[] | null;
};

type JobStatus = "pending" | "running" | "done" | "failed" | "skipped" | "cancelled";

type Job = {
  slug: string;
  paths: ReturnType<typeof slugPaths>;
  stages: BatchStage[];
  index: number;
  inflight: boolean;
  status: JobStatus;
  reason?: string;
  error?: string;
  timings: Partial<Record<BatchStage, number>>;
};

const TSX_CLI = path.join("node_modules", "tsx", "dist", "cli.mjs");
const CLI = path.join("src", "cli.ts");

const STAGE_LANE: Record<BatchStage, Lane> = {
  fetch: "content",
  generate: "content",
  validate: "timeline",
  voice: "gpu",
  timeline: "timeline",
  render: "render",
};

export function batchUsage(): string {
  return [
    "usage: cli batch <slug...> [options]",
    "",
    "Options:",
    "  --slugs-file <file>  read additional slugs from a file (one per line, # comments allowed)",
    "  --dry-run            print the planned stages and exit without running",
    "  --force              re-run slugs even if out/<slug>/video.mp4 already exists",
    "  --generate           for slugs without script.json run fetch/generate first (one slug at a time)",
    "  --fail-fast          stop scheduling new stages after the first failure",
    "  --gpus <list>        GPU devices for voice slots, e.g. 0,1 (default: all visible NVIDIA GPUs)",
    "  --render <n>         parallel render stages, default 1",
  ].join("\n");
}

function parsePositiveInt(value: string | undefined, name: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} expects a positive integer, got ${JSON.stringify(value)}`);
  return n;
}

export function parseBatchArgs(rest: string[]): BatchOptions {
  let parsed: { values: Record<string, unknown>; positionals: string[] };
  try {
    parsed = parseArgs({
      args: rest,
      options: {
        "dry-run": { type: "boolean" },
        force: { type: "boolean" },
        generate: { type: "boolean" },
        "fail-fast": { type: "boolean" },
        render: { type: "string" },
        "slugs-file": { type: "string", multiple: true },
        gpus: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    const message = (e as Error).message;
    const unknown = /Unknown option '([^']+)'/.exec(message);
    throw new Error(unknown ? `unknown option ${unknown[1]}` : message);
  }
  const v = parsed.values as unknown as {
    "dry-run"?: boolean;
    force?: boolean;
    generate?: boolean;
    "fail-fast"?: boolean;
    render?: string;
    "slugs-file"?: string[];
    gpus?: string;
    help?: boolean;
  };
  if (v.help) throw new Error("__HELP__");
  let gpus: string[] | null = null;
  if (v.gpus !== undefined) {
    gpus = v.gpus
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!gpus.length) throw new Error("--gpus expects a comma-separated list of device ids, e.g. 0,1");
  }
  return {
    slugs: parsed.positionals,
    slugsFiles: v["slugs-file"] ?? [],
    dryRun: v["dry-run"] === true,
    force: v.force === true,
    generate: v.generate === true,
    failFast: v["fail-fast"] === true,
    render: v.render !== undefined ? parsePositiveInt(v.render, "--render") : 1,
    gpus,
  };
}

/** Devices visible to the batch: inherited CUDA_VISIBLE_DEVICES, --gpus, or all NVIDIA GPUs from nvidia-smi. */
function detectGpuDevices(explicit: string[] | null): string[] {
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

function planStages(slug: string, opts: BatchOptions): { paths: ReturnType<typeof slugPaths>; stages: BatchStage[]; skipReason?: string } {
  const paths = slugPaths(slug);
  const videoPath = path.join(paths.outDir, "video.mp4");
  if (!opts.force && existsSync(videoPath)) {
    return { paths, stages: [], skipReason: `${path.join(paths.outDir, "video.mp4")} already exists (use --force)` };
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

function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    // Children are spawned detached as process-group leaders, so kill the whole group.
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      try {
        child.kill("SIGTERM");
      } catch {
        // already exited
      }
    }
  }
}

function tailLines(file: string, count: number): string {
  try {
    return readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-count).join("\n");
  } catch {
    return "";
  }
}

export async function runBatch(argv: string[]): Promise<number> {
  let opts: BatchOptions;
  try {
    opts = parseBatchArgs(argv);
  } catch (e) {
    const msg = (e as Error).message;
    if (msg !== "__HELP__") console.error(`[batch] ${msg}`);
    console.error(batchUsage());
    return msg === "__HELP__" ? 0 : 1;
  }

  for (const file of opts.slugsFiles) {
    const text = await readFile(file, "utf8");
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/#.*$/, "").trim();
      if (line) opts.slugs.push(line);
    }
  }
  // Validate and deduplicate while preserving order.
  const uniqueSlugs: string[] = [];
  for (const slug of opts.slugs) {
    assertSlug(slug);
    if (!uniqueSlugs.includes(slug)) uniqueSlugs.push(slug);
  }
  opts.slugs = uniqueSlugs;
  if (!opts.slugs.length) {
    console.error("[batch] no slugs given");
    console.error(batchUsage());
    return 1;
  }

  const jobs: Job[] = opts.slugs.map((slug) => {
    const plan = planStages(slug, opts);
    return {
      slug,
      paths: plan.paths,
      stages: plan.stages,
      index: 0,
      inflight: false,
      status: plan.skipReason ? "skipped" : plan.stages.length ? "pending" : "done",
      reason: plan.skipReason,
      timings: {},
    };
  });

  if (opts.dryRun) {
    for (const job of jobs) {
      if (job.status === "skipped") console.log(`[dry-run] ${job.slug}: skipped — ${job.reason}`);
      else console.log(`[dry-run] ${job.slug}: ${job.stages.map((s) => `${s}(${STAGE_LANE[s]})`).join(" → ")}`);
    }
    return 0;
  }

  const batchId = `b-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  process.env.PIPELINE_BATCH_ID = batchId;
  process.env.PIPELINE_EVENTS_FILE = path.resolve(process.env.PIPELINE_EVENTS_FILE ?? path.join("logs", "events.jsonl"));
  emitEvent({
    type: "batch_started",
    batchId,
    pid: process.pid,
    options: { generate: opts.generate, force: opts.force, render: opts.render, gpus: opts.gpus },
    slugs: jobs.map((j) => j.slug),
  });
  for (const job of jobs) {
    if (job.status === "skipped") {
      emitEvent({ type: "job_planned", batchId, slug: job.slug, stages: [], skipped: true, reason: job.reason });
    } else {
      emitEvent({ type: "job_planned", batchId, slug: job.slug, stages: job.stages });
    }
  }

  const gpuDevices = detectGpuDevices(opts.gpus);
  const freeDevices = [...gpuDevices];
  const laneCapacity: Record<Lane, number> = {
    // fetch/generate run one slug at a time: concurrent OpenCode CLI processes hang (see docs/PIPELINE.md).
    content: 1,
    gpu: gpuDevices.length,
    timeline: Math.max(1, Math.min(2, os.cpus().length)),
    render: opts.render,
  };
  const activeByLane: Record<Lane, number> = { content: 0, gpu: 0, timeline: 0, render: 0 };

  console.log(
    `[batch] ${jobs.length} slug(s): gpus=${gpuDevices.join(",")}, render=${opts.render}` +
      (opts.force ? ", force" : "") +
      (opts.generate ? ", generate" : ""),
  );
  for (const job of jobs) {
    if (job.status === "skipped") console.log(`[batch] ${job.slug}: skipped — ${job.reason}`);
  }

  const activeChildren = new Set<ChildProcess>();
  let interrupted = false;
  const onSigint = () => {
    interrupted = true;
    for (const child of activeChildren) killTree(child);
  };
  process.once("SIGINT", onSigint);

  type GpuWorker = { child: ChildProcess; url: string; device: string };
  const gpuWorkers = new Map<string, Promise<GpuWorker | undefined>>();
  const startedWorkers: GpuWorker[] = [];
  const ensureGpuWorker = (device: string): Promise<GpuWorker | undefined> => {
    const existing = gpuWorkers.get(device);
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
      activeChildren.add(child);
      const configuredStartTimeout = Number(process.env.GPU_WORKER_START_TIMEOUT_MS);
      const startTimeoutMs =
        Number.isFinite(configuredStartTimeout) && configuredStartTimeout >= 5000 ? configuredStartTimeout : 90000;
      let settled = false;
      let buf = "";
      let stderrTail = "";
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        gpuWorkers.delete(device);
        activeChildren.delete(child);
        killTree(child);
        if (stderrTail.trim()) console.warn(`[batch] gpu worker stderr (device ${device}):\n${stderrTail.trim()}`);
        console.warn(
          `[batch] gpu worker on device ${device} did not start in ${Math.round(startTimeoutMs / 1000)}s; using one-shot voice scripts`,
        );
        resolve(undefined);
      }, startTimeoutMs);
      child.stdout?.on("data", (d) => {
        buf += d.toString();
        const match = buf.match(/WORKER_READY port=(\d+)/);
        if (match && !settled) {
          settled = true;
          clearTimeout(timer);
          const worker: GpuWorker = { child, url: `http://127.0.0.1:${match[1]}`, device };
          startedWorkers.push(worker);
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
        gpuWorkers.delete(device);
        activeChildren.delete(child);
        console.warn(`[batch] gpu worker on device ${device} failed to start: ${err.message}; using one-shot voice scripts`);
        resolve(undefined);
      });
      child.on("exit", (code, signal) => {
        activeChildren.delete(child);
        gpuWorkers.delete(device);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (stderrTail.trim()) console.warn(`[batch] gpu worker stderr (device ${device}):\n${stderrTail.trim()}`);
          console.warn(`[batch] gpu worker on device ${device} exited early (${code ?? signal}); using one-shot voice scripts`);
          resolve(undefined);
        }
      });
    });
    gpuWorkers.set(device, promise);
    return promise;
  };

  const running = new Set<Promise<void>>();
  let stopScheduling = false;

  const runStage = (job: Job, stage: BatchStage, device: string | undefined): Promise<void> => {
    const logDir = job.paths.logsDir;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const logPath = path.join(logDir, `batch-${stage}-${stamp}.log`);
    const p = (async () => {
      await mkdir(logDir, { recursive: true });
      const fd = openSync(logPath, "a");
      const stageStartedMs = Date.now();
      try {
        const env: NodeJS.ProcessEnv = { ...process.env };
        if (stage === "voice" && device !== undefined) {
          env.CUDA_VISIBLE_DEVICES = device;
          // The slot owns one visible device; make env defaults match cuda:0 inside the child.
          env.TTS_DEVICE = "cuda:0";
          env.ALIGN_DEVICE = "cuda:0";
          const worker = await ensureGpuWorker(device);
          if (worker) env.VOICE_WORKER_URL = worker.url;
        }
        const started = Date.now();
        const startedAt = new Date().toISOString().slice(11, 19);
        const laneLabel = stage === "voice" ? `gpu ${device ?? "default"}` : STAGE_LANE[stage];
        console.log(`[batch ${startedAt}] ${job.slug}: ${stage} start (${laneLabel}) → ${logPath}`);
        const child = spawn(process.execPath, [TSX_CLI, CLI, stage, job.slug], {
          cwd: process.cwd(),
          env,
          stdio: ["ignore", fd, fd],
          windowsHide: true,
          detached: process.platform !== "win32",
        });
        emitEvent({ type: "stage_started", batchId, slug: job.slug, stage, pid: child.pid });
        activeChildren.add(child);
        const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; spawnError?: Error }>((resolve) => {
          child.on("error", (err) => resolve({ code: null, signal: null, spawnError: err }));
          child.on("close", (code, signal) => resolve({ code, signal }));
        });
        activeChildren.delete(child);
        const sec = (Date.now() - started) / 1000;
        job.timings[stage] = Number(sec.toFixed(1));
        const ok = result.code === 0 && !result.spawnError;
        const now = new Date().toISOString().slice(11, 19);
        const failDetail = result.spawnError ? result.spawnError.message : result.signal ? `signal ${result.signal}` : `exit ${result.code}`;
        emitEvent({
          type: "stage_finished",
          batchId,
          slug: job.slug,
          stage,
          ok,
          ms: Date.now() - stageStartedMs,
          ...(ok ? {} : { error: failDetail }),
        });
        if (ok) {
          console.log(`[batch ${now}] ${job.slug}: ${stage} done in ${sec.toFixed(1)}s`);
        } else {
          const detail = failDetail;
          console.log(`[batch ${now}] ${job.slug}: ${stage} FAILED (${detail}) in ${sec.toFixed(1)}s — ${logPath}`);
          const tail = tailLines(logPath, 12);
          if (tail) console.log(tail.replace(/^/gm, "    "));
        }
        // The scheduler handles job state transitions after each stage finishes.
        return { ok, sec };
      } finally {
        closeSync(fd);
      }
    })();
    // Use a wrapper so the scheduler can observe the outcome.
    const tracked = p.then((outcome) => {
      job.inflight = false;
      if (outcome.ok) {
        job.index++;
        if (job.index >= job.stages.length) {
          job.status = "done";
          emitEvent({ type: "job_done", batchId, slug: job.slug, status: "done" });
          console.log(`[batch] ${job.slug}: done (${job.stages.map((s) => `${s}=${(job.timings[s] ?? 0).toFixed(1)}s`).join(", ")})`);
        } else {
          job.status = "pending";
        }
      } else {
        job.status = "failed";
        job.error = `${stage} failed`;
        emitEvent({ type: "job_done", batchId, slug: job.slug, status: "failed", error: job.error });
        if (opts.failFast) {
          stopScheduling = true;
          console.log("[batch] --fail-fast: not starting new stages");
        }
      }
    });
    return tracked;
  };

  try {
    while (true) {
      if (!stopScheduling) {
        for (const job of jobs) {
          if (job.status !== "pending" || job.inflight) continue;
          if (job.index >= job.stages.length) {
            job.status = "done";
            continue;
          }
          const stage = job.stages[job.index]!;
          const lane = STAGE_LANE[stage];
          if (activeByLane[lane] >= laneCapacity[lane]) continue;
          let device: string | undefined;
          if (lane === "gpu") {
            device = freeDevices.shift();
            if (device === undefined) continue;
          }
          job.inflight = true;
          job.status = "running";
          activeByLane[lane]++;
          const jobRef = job;
          const laneRef = lane;
          const deviceRef = device;
          const promise = runStage(jobRef, stage, deviceRef)
            .catch((e) => {
              jobRef.status = "failed";
              jobRef.error = `${stage}: ${(e as Error).message}`;
              console.error(`[batch] ${jobRef.slug}: ${jobRef.error}`);
            })
            .finally(() => {
              activeByLane[laneRef]--;
              if (deviceRef !== undefined) freeDevices.push(deviceRef);
              running.delete(promise);
            });
          running.add(promise);
        }
      }
      if (running.size === 0) break;
      await Promise.race(running);
    }
  } finally {
    process.off("SIGINT", onSigint);
    for (const worker of startedWorkers) {
      activeChildren.delete(worker.child);
      killTree(worker.child);
    }
  }

  if (interrupted) {
    for (const job of jobs) {
      if (job.status === "pending" || job.status === "running") job.status = "cancelled";
    }
  } else if (stopScheduling) {
    for (const job of jobs) {
      if (job.status === "pending") job.status = "cancelled";
    }
  }
  for (const job of jobs) {
    if (job.status === "cancelled") {
      emitEvent({ type: "job_done", batchId, slug: job.slug, status: "cancelled" });
    }
  }
  emitEvent({
    type: "batch_finished",
    batchId,
    interrupted,
    jobs: jobs.map((j) => ({ slug: j.slug, status: j.status })),
  });

  const usedStages: BatchStage[] = ["fetch", "generate", "validate", "voice", "timeline", "render"];
  console.log("\n[batch] summary:");
  console.log(`${"slug".padEnd(28)} ${"status".padEnd(9)} ${usedStages.map((s) => s.padStart(9)).join(" ")}`);
  for (const job of jobs) {
    const cells = usedStages.map((s) => (job.timings[s] !== undefined ? `${job.timings[s]?.toFixed(1)}s` : "-").padStart(9));
    const suffix = job.reason ? ` (${job.reason})` : job.error ? ` (${job.error})` : "";
    console.log(`${job.slug.padEnd(28)} ${job.status.padEnd(9)} ${cells.join(" ")}${suffix}`);
  }
  const counts = { done: 0, skipped: 0, failed: 0, cancelled: 0 };
  for (const job of jobs) {
    if (job.status === "done") counts.done++;
    else if (job.status === "skipped") counts.skipped++;
    else if (job.status === "failed") counts.failed++;
    else if (job.status === "cancelled") counts.cancelled++;
  }
  console.log(
    `[batch] done=${counts.done} skipped=${counts.skipped} failed=${counts.failed}` +
      (counts.cancelled ? ` cancelled=${counts.cancelled}` : ""),
  );
  if (interrupted) return 130;
  return counts.failed > 0 || counts.cancelled > 0 ? 1 : 0;
}
