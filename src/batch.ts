import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { emitEvent } from "./events.js";
import { assertSlug } from "./paths.js";
import { PipelineScheduler, planStages, STAGE_LANE, type BatchStage, type SchedulerJob } from "./scheduler.js";

export type { BatchStage };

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

  const plans = opts.slugs.map((slug) => ({ slug, plan: planStages(slug, opts) }));
  if (opts.dryRun) {
    for (const { slug, plan } of plans) {
      if (plan.skipReason) console.log(`[dry-run] ${slug}: skipped — ${plan.skipReason}`);
      else console.log(`[dry-run] ${slug}: ${plan.stages.map((s) => `${s}(${STAGE_LANE[s]})`).join(" → ")}`);
    }
    return 0;
  }

  const batchId = `b-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  process.env.PIPELINE_BATCH_ID = batchId;
  process.env.PIPELINE_EVENTS_FILE = path.resolve(process.env.PIPELINE_EVENTS_FILE ?? path.join("logs", "events.jsonl"));
  const scheduler = new PipelineScheduler({
    batchId,
    gpus: opts.gpus,
    render: opts.render,
    failFast: opts.failFast,
  });

  emitEvent({
    type: "batch_started",
    batchId,
    pid: process.pid,
    options: { generate: opts.generate, force: opts.force, render: opts.render, gpus: opts.gpus },
    slugs: plans.map((p) => p.slug),
  });

  console.log(
    `[batch] ${plans.length} slug(s): gpus=${scheduler.gpus.join(",")}, render=${opts.render}` +
      (opts.force ? ", force" : "") +
      (opts.generate ? ", generate" : ""),
  );
  const jobs: SchedulerJob[] = [];
  for (const { slug, plan } of plans) {
    const job = scheduler.addJob({
      slug,
      stages: plan.stages,
      ...(plan.skipReason ? { skipReason: plan.skipReason } : {}),
      options: { force: opts.force, generate: opts.generate },
    });
    jobs.push(job);
    if (job.status === "skipped") console.log(`[batch] ${slug}: skipped — ${job.reason}`);
  }

  let interrupted = false;
  const onSigint = () => {
    interrupted = true;
    void scheduler.shutdown("interrupted by SIGINT");
  };
  process.once("SIGINT", onSigint);
  try {
    await scheduler.drain();
  } finally {
    process.off("SIGINT", onSigint);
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
