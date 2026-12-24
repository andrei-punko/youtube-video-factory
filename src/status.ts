import type { PipelineEvent } from "./events.js";

export type StageStatus = "pending" | "running" | "paused" | "done" | "failed" | "skipped";
export type JobStatus = "queued" | "running" | "paused" | "done" | "failed" | "skipped" | "cancelled" | "stale";

export type PhaseProgress = {
  phase: string;
  startedAt: number;
  updatedAt: number;
  done?: number;
  total?: number;
  unit?: string;
  detail?: string;
  iteration?: number;
  problems?: number;
};

export type StageState = {
  stage: string;
  status: StageStatus;
  /** GPU device index/label assigned to this stage run (voice lane). */
  device?: string;
  startedAt?: number;
  finishedAt?: number;
  ms?: number;
  error?: string;
  pid?: number;
  progress?: PhaseProgress;
  phases: PhaseProgress[];
};

export type JobValidation = {
  ok: boolean;
  tests?: number;
  redFailed?: number;
  greenFailed?: number;
};

export type JobState = {
  taskId?: string;
  slug: string;
  status: JobStatus;
  stages: StageState[];
  currentStage?: string;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  reason?: string;
  /** Enriched by the dashboard server from content/<slug>/validation.json. */
  validation?: JobValidation;
  /** Enriched by the dashboard server: earlier lifecycle step durations (ms) recovered from logs/events. */
  priorStageMs?: Record<string, number>;
  /** Enriched by the dashboard server: cumulative ms spent per stage across earlier attempts of this slug. */
  previousStageMs?: Record<string, number>;
  /** Enriched by the dashboard server: raw voice segments already cached in content/<slug>/audio/raw. */
  voiceCache?: { done: number; total: number };
  /** Enriched by the dashboard server: out/<slug>/video.mp4 exists. */
  videoReady?: boolean;
};

export type BatchState = {
  batchId: string;
  pid?: number;
  startedAt: number;
  finishedAt?: number;
  options?: Record<string, unknown>;
  jobs: JobState[];
  active: boolean;
  interrupted?: boolean;
};

export type StatusSnapshot = {
  generatedAt: number;
  /** Latest batch (kept for convenience / backwards compatibility). */
  batch: BatchState | null;
  /** All batches in the journal, oldest first. */
  batches: BatchState[];
  batchCount: number;
};

type MutableJob = JobState & { order: number };

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function progressFields(ev: PipelineEvent): Omit<PhaseProgress, "phase" | "startedAt" | "updatedAt"> {
  return {
    ...(isNum(ev.done) ? { done: ev.done } : {}),
    ...(isNum(ev.total) ? { total: ev.total } : {}),
    ...(typeof ev.unit === "string" ? { unit: ev.unit } : {}),
    ...(typeof ev.detail === "string" ? { detail: ev.detail } : {}),
    ...(isNum(ev.iteration) ? { iteration: ev.iteration } : {}),
    ...(isNum(ev.problems) ? { problems: ev.problems } : {}),
  };
}

/** Fold the append-only journal into the current state of the latest batch. */
export function reduceEvents(events: PipelineEvent[]): StatusSnapshot {
  const batches = new Map<string, { state: BatchState; order: number }>();
  let latestBatchId: string | null = null;
  let batchCount = 0;
  let maxOrder = 0;

  for (const ev of events) {
    if (ev.type === "batch_started") {
      const batchId = String(ev.batchId ?? `batch-${ev.ts}`);
      batchCount++;
      const state: BatchState = {
        batchId,
        ...(isNum(ev.pid) ? { pid: ev.pid } : {}),
        startedAt: ev.ts,
        options: typeof ev.options === "object" && ev.options !== null ? (ev.options as Record<string, unknown>) : undefined,
        jobs: [],
        active: true,
      };
      batches.set(batchId, { state, order: maxOrder++ });
      latestBatchId = batchId;
      continue;
    }
    if (ev.type === "task_deleted") {
      // Destructive delete tombstones the slug: hide all jobs for it recorded so far. Later
      // job_planned events (a fresh submit for the same slug) appear normally.
      const deletedSlug = typeof ev.slug === "string" ? ev.slug : undefined;
      const deletedTaskId = typeof ev.taskId === "string" ? ev.taskId : undefined;
      if (!deletedSlug && !deletedTaskId) continue;
      for (const [batchId, entry] of [...batches.entries()]) {
        const jobs = entry.state.jobs;
        if (!jobs.length) continue;
        const kept = jobs.filter((job) => {
          if (deletedSlug && job.slug === deletedSlug) return false;
          if (deletedTaskId && job.taskId === deletedTaskId) return false;
          return true;
        });
        if (kept.length !== jobs.length) {
          entry.state.jobs = kept;
          if (!kept.length && !entry.state.active) batches.delete(batchId);
        }
      }
      continue;
    }
    if (!ev.batchId) continue;
    const entry = batches.get(ev.batchId);
    if (!entry) continue;
    const batch = entry.state;
    if (ev.type === "batch_finished") {
      batch.finishedAt = ev.ts;
      batch.active = false;
      batch.interrupted = ev.interrupted === true;
      continue;
    }
    const slug = ev.slug;
    if (!slug) continue;
    const evTaskId = typeof ev.taskId === "string" && ev.taskId ? ev.taskId : undefined;
    const jobs = batch.jobs as MutableJob[];
    const findJob = (): MutableJob | undefined =>
      evTaskId ? jobs.find((j) => j.taskId === evTaskId) : jobs.find((j) => j.slug === slug);
    const ensureJob = (): MutableJob => {
      let job = findJob();
      if (!job) {
        job = { ...(evTaskId ? { taskId: evTaskId } : {}), slug, status: "queued", stages: [], order: maxOrder++ };
        jobs.push(job);
      }
      return job;
    };
    const findStage = (job: MutableJob, stage: string): StageState => {
      let s = job.stages.find((x) => x.stage === stage);
      if (!s) {
        s = { stage, status: "pending", phases: [] };
        job.stages.push(s);
      }
      return s;
    };

    if (ev.type === "job_planned") {
      const job = ensureJob();
      job.order = maxOrder++;
      const stages = Array.isArray(ev.stages) ? ev.stages.filter((s): s is string => typeof s === "string") : [];
      job.stages = stages.map((stage) => ({ stage, status: "pending", phases: [] }));
      if (ev.skipped) {
        job.status = "skipped";
        job.reason = typeof ev.reason === "string" ? ev.reason : undefined;
      } else {
        job.status = stages.length ? "queued" : "done";
      }
    } else if (ev.type === "stage_started") {
      const job = ensureJob();
      const stage = findStage(job, String(ev.stage ?? ""));
      stage.status = "running";
      stage.startedAt = ev.ts;
      stage.finishedAt = undefined;
      stage.error = undefined;
      if (typeof ev.device === "string" && ev.device) stage.device = ev.device;
      if (isNum(ev.pid)) stage.pid = ev.pid;
      job.currentStage = stage.stage;
      if (job.status === "queued" || job.status === "skipped") job.status = "running";
      if (job.startedAt === undefined) job.startedAt = ev.ts;
    } else if (ev.type === "stage_progress") {
      const job = findJob();
      const stageName = String(ev.stage ?? job?.currentStage ?? "");
      // Only accept progress for the stage the orchestrator actually started: a helper process
      // (e.g. an OpenCode sub-command running `cli validate` during generate) may emit events for
      // other stages under the same batch id, and those must not create phantom swimlane blocks.
      const stage = job?.stages.find((s) => s.stage === stageName);
      if (job && stage && stage.status === "running") {
        const phaseName = String(ev.phase ?? "progress");
        const fields = progressFields(ev);
        let last = stage.phases[stage.phases.length - 1];
        if (!last || last.phase !== phaseName) {
          last = { phase: phaseName, startedAt: ev.ts, updatedAt: ev.ts, ...fields };
          stage.phases.push(last);
        } else {
          Object.assign(last, fields, { updatedAt: ev.ts });
        }
        stage.progress = { ...last };
        if (job.startedAt === undefined) job.startedAt = ev.ts;
      }
    } else if (ev.type === "stage_paused") {
      const job = findJob();
      if (!job) continue;
      const stage = job.stages.find((s) => s.stage === String(ev.stage ?? job.currentStage ?? ""));
      if (!stage) continue;
      stage.status = "paused";
      stage.finishedAt = ev.ts;
      stage.error = undefined;
      if (isNum(ev.ms)) stage.ms = ev.ms;
      if (job.currentStage === stage.stage) job.currentStage = undefined;
      if (job.status === "running" || job.status === "queued") job.status = "paused";
    } else if (ev.type === "stage_preempted") {
      const job = findJob();
      if (!job) continue;
      const stage = job.stages.find((s) => s.stage === String(ev.stage ?? job.currentStage ?? ""));
      if (!stage) continue;
      // Paused for a higher-progress task; keep cached progress and return the job to the queue.
      stage.status = "pending";
      stage.finishedAt = undefined;
      stage.error = undefined;
      if (job.currentStage === stage.stage) job.currentStage = undefined;
      if (job.status === "running") job.status = "queued";
    } else if (ev.type === "stage_finished") {
      const job = findJob();
      if (!job) continue;
      const stage = job.stages.find((s) => s.stage === String(ev.stage ?? job.currentStage ?? ""));
      if (!stage) continue;
      const ok = ev.ok !== false;
      stage.status = ok ? "done" : "failed";
      stage.finishedAt = ev.ts;
      if (isNum(ev.ms)) stage.ms = ev.ms;
      if (typeof ev.error === "string" && ev.error) stage.error = ev.error;
      stage.progress = stage.progress && ok ? { ...stage.progress } : stage.progress;
      if (ok) {
        if (job.currentStage === stage.stage) job.currentStage = undefined;
      } else {
        job.status = "failed";
        job.error = typeof ev.error === "string" ? ev.error : `stage ${stage.stage} failed`;
        job.finishedAt = ev.ts;
      }
    } else if (ev.type === "job_done") {
      const job = findJob();
      if (!job) continue;
      const status = String(ev.status ?? "done");
      if (["done", "failed", "skipped", "cancelled", "paused"].includes(status)) job.status = status as JobStatus;
      if (status === "cancelled") job.error = undefined;
      else if (typeof ev.error === "string" && ev.error) job.error = ev.error;
      if (typeof ev.reason === "string" && ev.reason) job.reason = ev.reason;
      job.finishedAt = ev.ts;
      job.currentStage = undefined;
    }
  }

  const list = [...batches.values()].map((e) => e.state).sort((a, b) => a.startedAt - b.startedAt);
  for (const state of list) {
    // Normalize: jobs with all stages done but no job_done event.
    for (const job of state.jobs) {
      if (job.status !== "running" && job.status !== "queued") continue;
      if (job.stages.length && job.stages.every((s) => s.status === "done" || s.status === "skipped")) {
        job.status = "done";
      } else if (job.stages.some((s) => s.status === "failed")) {
        job.status = "failed";
      }
    }
    state.jobs.sort((a, b) => (a as MutableJob).order - (b as MutableJob).order);
  }
  const batch = list.length ? list[list.length - 1]! : null;
  return { generatedAt: Date.now(), batch, batches: list, batchCount };
}

/**
 * Mark processes that disappeared without a finish event as stale, so the UI never shows a
 * forever-running job after a crash/Ctrl+C.
 */
export function annotateLiveness(snapshot: StatusSnapshot, isAlive: (pid: number) => boolean): StatusSnapshot {
  for (const batch of snapshot.batches) {
    const batchDead = batch.pid !== undefined && !isAlive(batch.pid);
    if (batch.active && batchDead) {
      batch.active = false;
      batch.interrupted = true;
    }
    for (const job of batch.jobs) {
      const current = job.stages.find((s) => s.stage === job.currentStage);
      if (job.status === "running" && current?.status === "running" && current.pid !== undefined && !isAlive(current.pid)) {
        job.status = "stale";
        job.error = job.error ?? `process ${current.pid} is not running`;
      }
      if (job.status === "queued" && batchDead) {
        job.status = "cancelled";
      }
    }
  }
  return snapshot;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  if (m < 60) return `${m}m${rs ? ` ${rs}s` : ""}`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function pendingStageName(job: JobState): string | undefined {
  return job.stages.find((s) => s.status === "pending")?.stage;
}

export function formatProgress(job: JobState): string {
  const stage = job.stages.find((s) => s.stage === job.currentStage);
  const p = stage?.progress;
  if (!p) {
    if (job.status === "running" || job.status === "queued") {
      const next = pendingStageName(job);
      if (next) return `waiting → ${next}`;
    }
    return job.currentStage ?? "";
  }
  const parts: string[] = [p.phase];
  if (p.iteration !== undefined) parts.push(`pass ${p.iteration}`);
  if (p.done !== undefined && p.total !== undefined) parts.push(`${p.done}/${p.total}${p.unit ? ` ${p.unit}` : ""}`);
  else if (p.done !== undefined) parts.push(String(p.done));
  if (p.detail) parts.push(p.detail);
  return parts.join(" · ");
}

function batchText(batch: BatchState, now: number): string {
  const elapsed = (batch.finishedAt ?? now) - batch.startedAt;
  const lines: string[] = [];
  lines.push(
    `Batch ${batch.batchId} · started ${new Date(batch.startedAt).toISOString()} · ${batch.active ? "running" : batch.interrupted ? "interrupted" : "finished"} · ${formatDuration(elapsed)}`,
  );
  const slugW = Math.max(12, ...batch.jobs.map((j) => j.slug.length)) + 2;
  lines.push(`${"slug".padEnd(slugW)} ${"status".padEnd(9)} ${"stage".padEnd(9)} progress`);
  for (const job of batch.jobs) {
    const stageLabel = job.status === "skipped" || job.status === "queued" ? "—" : (job.currentStage ?? pendingStageName(job) ?? "—");
    const detail =
      job.status === "failed" || job.status === "stale"
        ? (job.error ?? "")
        : job.status === "skipped"
          ? (job.reason ?? "")
          : formatProgress(job);
    lines.push(`${job.slug.padEnd(slugW)} ${job.status.padEnd(9)} ${stageLabel.padEnd(9)} ${detail}`.trimEnd());
    if (job.stages.some((s) => s.ms !== undefined)) {
      const parts = job.stages
        .filter((s) => s.status === "done" || s.status === "failed")
        .map((s) => `${s.stage}=${s.ms !== undefined ? formatDuration(s.ms) : "?"}`);
      if (parts.length) lines.push(`${" ".repeat(slugW)} timings: ${parts.join(", ")}`);
    }
  }
  return lines.join("\n");
}

/**
 * Dashboard/list order: actively running jobs first (the more completed stages, the higher),
 * then queued jobs, then failed/cancelled/skipped/stale jobs, and finally completed jobs.
 */
export function sortJobsForDisplay<T extends JobState>(jobs: T[]): T[] {
  const key = (job: T): { group: number; progress: number } => {
    if (job.status === "running" || job.stages.some((st) => st.status === "running")) {
      const done = job.stages.filter((st) => st.status === "done").length;
      return { group: 0, progress: -done };
    }
    if (job.status === "queued") return { group: 1, progress: 0 };
    if (job.status === "paused") return { group: 2, progress: 0 };
    if (job.status === "done") return { group: 4, progress: 0 };
    return { group: 3, progress: 0 };
  };
  return jobs
    .map((job, index) => ({ job, index, ...key(job) }))
    .sort((a, b) => a.group - b.group || a.progress - b.progress || a.index - b.index)
    .map((entry) => entry.job);
}

export function statusText(snapshot: StatusSnapshot): string {
  const active = snapshot.batches.filter((b) => b.active);
  const visible = active.length ? active : snapshot.batch ? [snapshot.batch] : [];
  if (!visible.length) return "No pipeline events yet (logs/events.jsonl).";
  return visible.map((b) => batchText(b, snapshot.generatedAt)).join("\n\n");
}
