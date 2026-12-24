import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { assertSlug, writeFileAtomic } from "../paths.js";
import { TaskRequestSchema, type TaskRequest } from "../schemas.js";

export type TaskOptions = { force: boolean; generate: boolean };

export type TaskRecord = {
  id: string;
  slug: string;
  options: TaskOptions;
  priority: number;
  submittedAt: string;
  /** Stages still left from the interrupted run when a paused task is resumed. */
  resumeStages?: string[];
};

export type TaskResult = {
  status: "done" | "failed" | "cancelled" | "skipped";
  startedAt?: string;
  finishedAt: string;
  error?: string;
  reason?: string;
  timings?: Record<string, number>;
  stages?: string[];
  /** Cancel audit: true only after all per-slug files were removed. */
  filesDeleted?: boolean;
  deletedAt?: string;
  deletedPaths?: string[];
  cleanupError?: string;
};

export type ActiveRuntime = {
  brokerPid?: number;
  batchId?: string;
  claimedAt?: string;
  stage?: string;
  stagePid?: number;
  stageStartedAt?: string;
};

export type ActiveTask = TaskRecord & { runtime: ActiveRuntime };
export type PausedTask = TaskRecord & { pausedAt: string; pausedStage?: string };
export type ArchivedTask = TaskRecord & { result: TaskResult };

export type QueuePaths = {
  root: string;
  pending: string;
  active: string;
  paused: string;
  cancel: string;
  done: string;
  failed: string;
  cancelled: string;
  lock: string;
};

export function queueDir(): string {
  return process.env.PIPELINE_QUEUE_DIR ? path.resolve(process.env.PIPELINE_QUEUE_DIR) : path.join("logs", "queue");
}

export function queuePaths(root = queueDir()): QueuePaths {
  const dir = path.resolve(root);
  return {
    root: dir,
    pending: path.join(dir, "pending"),
    active: path.join(dir, "active"),
    paused: path.join(dir, "paused"),
    cancel: path.join(dir, "cancel"),
    done: path.join(dir, "done"),
    failed: path.join(dir, "failed"),
    cancelled: path.join(dir, "cancelled"),
    lock: path.join(dir, "broker.lock"),
  };
}

export async function ensureQueueDirs(paths = queuePaths()): Promise<void> {
  await Promise.all([
    mkdir(paths.pending, { recursive: true }),
    mkdir(paths.active, { recursive: true }),
    mkdir(paths.paused, { recursive: true }),
    mkdir(paths.cancel, { recursive: true }),
    mkdir(paths.done, { recursive: true }),
    mkdir(paths.failed, { recursive: true }),
    mkdir(paths.cancelled, { recursive: true }),
  ]);
}

function taskFile(dir: string, id: string): string {
  return path.join(dir, `${id}.json`);
}

function safeId(value: string): boolean {
  return /^[A-Za-z0-9_.-]+$/.test(value);
}

export function newTaskId(): string {
  return `t-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
}

function canonicalTask(input: TaskRequest, id: string, submittedAt: string): TaskRecord {
  const slug = assertSlug(input.slug);
  return {
    id,
    slug,
    options: { force: input.options?.force === true, generate: input.options?.generate === true },
    priority: input.priority ?? 0,
    submittedAt,
    ...(input.resumeStages?.length ? { resumeStages: [...input.resumeStages] } : {}),
  };
}

function parseStoredTask(raw: unknown, source: string, fallbackId?: string): TaskRecord {
  const parsed = TaskRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new Error(`${source}: invalid task: ${issues}`);
  }
  const id = parsed.data.id ?? fallbackId;
  if (!id) throw new Error(`${source}: task is missing id`);
  if (fallbackId && id !== fallbackId) throw new Error(`${source}: task id ${id} does not match file name ${fallbackId}`);
  return canonicalTask(parsed.data, id, parsed.data.submittedAt ?? new Date().toISOString());
}

export type EnqueueResult =
  | { ok: true; task: TaskRecord }
  | { ok: false; code: "invalid" | "duplicate" | "exists"; error: string; existingTaskId?: string };

export async function enqueueTask(
  input: unknown,
  opts: { root?: string; id?: string; submittedAt?: string } = {},
): Promise<EnqueueResult> {
  const paths = queuePaths(opts.root);
  await ensureQueueDirs(paths);
  const parsed = TaskRequestSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    return { ok: false, code: "invalid", error: issues };
  }
  let slug: string;
  try {
    slug = assertSlug(parsed.data.slug);
  } catch (e) {
    return { ok: false, code: "invalid", error: (e as Error).message };
  }
  const id = opts.id ?? parsed.data.id ?? newTaskId();
  if (!safeId(id)) return { ok: false, code: "invalid", error: `invalid task id ${JSON.stringify(id)}` };
  for (const dir of [paths.pending, paths.active, paths.paused, paths.done, paths.failed, paths.cancelled]) {
    if (existsSync(taskFile(dir, id))) {
      return { ok: false, code: "exists", error: `task id ${id} already exists`, existingTaskId: id };
    }
  }
  // A slug may only be queued once at a time; finished tasks can be resubmitted.
  for (const dir of [paths.pending, paths.active, paths.paused]) {
    if (!existsSync(dir)) continue;
    for (const entry of await readdir(dir)) {
      if (!entry.endsWith(".json")) continue;
      try {
        const raw = JSON.parse(await readFile(path.join(dir, entry), "utf8")) as { slug?: unknown };
        if (raw.slug === slug) {
          return {
            ok: false,
            code: "duplicate",
            error: `slug ${slug} is already pending or active (task ${entry.replace(/\.json$/, "")})`,
            existingTaskId: entry.replace(/\.json$/, ""),
          };
        }
      } catch {
        // malformed files are handled by the broker recovery/claim path
      }
    }
  }
  const task = canonicalTask(parsed.data, id, opts.submittedAt ?? parsed.data.submittedAt ?? new Date().toISOString());
  await writeFileAtomic(taskFile(paths.pending, id), `${JSON.stringify(task, null, 2)}\n`);
  return { ok: true, task };
}

export async function listPending(root = queueDir()): Promise<TaskRecord[]> {
  const paths = queuePaths(root);
  if (!existsSync(paths.pending)) return [];
  const out: TaskRecord[] = [];
  for (const entry of (await readdirSafe(paths.pending)).sort()) {
    if (!entry.endsWith(".json")) continue;
    try {
      out.push(
        parseStoredTask(
          JSON.parse(await readFile(path.join(paths.pending, entry), "utf8")),
          entry,
          entry.replace(/\.json$/, ""),
        ),
      );
    } catch {
      // leave malformed files for the broker tick, which archives them as failed
    }
  }
  out.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id));
  return out;
}

async function readdirSafe(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

export async function claimPending(root: string, id: string, runtime: ActiveRuntime): Promise<ActiveTask> {
  const paths = queuePaths(root);
  const pendingPath = taskFile(paths.pending, id);
  const activePath = taskFile(paths.active, id);
  const raw = JSON.parse(await readFile(pendingPath, "utf8")) as unknown;
  const task = parseStoredTask(raw, pendingPath, id);
  await rename(pendingPath, activePath);
  const active: ActiveTask = { ...task, runtime };
  await writeFileAtomic(activePath, `${JSON.stringify(active, null, 2)}\n`);
  return active;
}

export async function readActive(root: string, id: string): Promise<ActiveTask | undefined> {
  const paths = queuePaths(root);
  const file = taskFile(paths.active, id);
  if (!existsSync(file)) return undefined;
  const raw = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
  const runtime =
    typeof raw.runtime === "object" && raw.runtime !== null ? (raw.runtime as ActiveRuntime) : {};
  const { runtime: _runtime, ...taskRaw } = raw;
  const task = parseStoredTask(taskRaw, file, id);
  return { ...task, runtime };
}

export function readActiveSync(root: string, id: string): ActiveTask | undefined {
  const paths = queuePaths(root);
  const file = taskFile(paths.active, id);
  if (!existsSync(file)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const runtime = typeof raw.runtime === "object" && raw.runtime !== null ? (raw.runtime as ActiveRuntime) : {};
    const { runtime: _runtime, ...taskRaw } = raw;
    const task = parseStoredTask(taskRaw, file, id);
    return { ...task, runtime };
  } catch {
    return undefined;
  }
}

export function writeActiveSync(root: string, active: ActiveTask): void {
  const paths = queuePaths(root);
  mkdirSync(paths.active, { recursive: true });
  const file = taskFile(paths.active, active.id);
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  writeFileSync(tmp, `${JSON.stringify(active, null, 2)}\n`, "utf8");
  renameSync(tmp, file);
}

export function updateActiveRuntimeSync(root: string, id: string, patch: Partial<ActiveRuntime>): void {
  const active = readActiveSync(root, id);
  if (!active) return;
  active.runtime = { ...active.runtime, ...patch };
  writeActiveSync(root, active);
}

function parsePausedTask(raw: unknown, source: string, id: string): PausedTask {
  if (typeof raw !== "object" || raw === null) throw new Error(`${source}: invalid paused task`);
  const record = raw as Record<string, unknown>;
  const { pausedAt, pausedStage, ...taskRaw } = record;
  const task = parseStoredTask(taskRaw, source, id);
  return {
    ...task,
    pausedAt: typeof pausedAt === "string" ? pausedAt : new Date().toISOString(),
    ...(typeof pausedStage === "string" && pausedStage ? { pausedStage } : {}),
  };
}

export async function readPaused(root: string, id: string): Promise<PausedTask | undefined> {
  const paths = queuePaths(root);
  const file = taskFile(paths.paused, id);
  if (!existsSync(file)) return undefined;
  return parsePausedTask(JSON.parse(await readFile(file, "utf8")), file, id);
}

export async function pausePending(root: string, id: string): Promise<PausedTask | undefined> {
  const paths = queuePaths(root);
  const src = taskFile(paths.pending, id);
  if (!existsSync(src)) return undefined;
  const raw = JSON.parse(await readFile(src, "utf8")) as unknown;
  const task = parseStoredTask(raw, src, id);
  const paused: PausedTask = { ...task, pausedAt: new Date().toISOString() };
  await writeFileAtomic(taskFile(paths.paused, id), `${JSON.stringify(paused, null, 2)}\n`);
  await rm(src, { force: true });
  return paused;
}

export async function pauseActive(root: string, id: string, resumeStages?: string[]): Promise<PausedTask | undefined> {
  const paths = queuePaths(root);
  const active = await readActive(root, id);
  if (!active) return undefined;
  const { runtime, ...task } = active;
  const paused: PausedTask = {
    ...task,
    pausedAt: new Date().toISOString(),
    ...(runtime.stage ? { pausedStage: runtime.stage } : {}),
    ...(resumeStages?.length ? { resumeStages } : {}),
  };
  await writeFileAtomic(taskFile(paths.paused, id), `${JSON.stringify(paused, null, 2)}\n`);
  await rm(taskFile(paths.active, id), { force: true });
  return paused;
}

export async function resumePaused(root: string, id: string): Promise<TaskRecord | undefined> {
  const paths = queuePaths(root);
  const paused = await readPaused(root, id);
  if (!paused) return undefined;
  const { pausedAt: _pausedAt, pausedStage: _pausedStage, ...task } = paused;
  await writeFileAtomic(taskFile(paths.pending, id), `${JSON.stringify(task, null, 2)}\n`);
  await rm(taskFile(paths.paused, id), { force: true });
  return task;
}

export async function archiveTask(
  root: string,
  id: string,
  from: "pending" | "active" | "paused",
  to: "done" | "failed" | "cancelled",
  result: TaskResult,
): Promise<ArchivedTask | undefined> {
  const paths = queuePaths(root);
  const src = taskFile(paths[from], id);
  if (!existsSync(src)) return undefined;
  let task: TaskRecord;
  if (from === "active") {
    const active = await readActive(root, id);
    if (!active) return undefined;
    const { runtime: _runtime, ...rest } = active;
    task = rest;
  } else if (from === "paused") {
    const paused = await readPaused(root, id);
    if (!paused) return undefined;
    const { pausedAt: _pausedAt, pausedStage: _pausedStage, ...rest } = paused;
    task = rest;
  } else {
    task = parseStoredTask(JSON.parse(await readFile(src, "utf8")), src, id);
  }
  const archived: ArchivedTask = { ...task, result };
  await writeFileAtomic(taskFile(paths[to], id), `${JSON.stringify(archived, null, 2)}\n`);
  await rm(src, { force: true });
  await rm(cancelMarkerPath(paths, id), { force: true });
  return archived;
}

export async function purgeArchivedSlugTasks(
  root: string,
  slug: string,
): Promise<{ removedIds: string[]; removedPaths: string[] }> {
  const paths = queuePaths(root);
  const removedIds: string[] = [];
  const removedPaths: string[] = [];
  for (const dir of [paths.done, paths.failed, paths.cancelled]) {
    if (!existsSync(dir)) continue;
    for (const entry of (await readdirSafe(dir)).sort()) {
      if (!entry.endsWith(".json")) continue;
      const file = path.join(dir, entry);
      let matches = false;
      try {
        const raw = JSON.parse(await readFile(file, "utf8")) as { slug?: unknown };
        matches = raw.slug === slug;
      } catch {
        // malformed files are not linked to a slug
      }
      if (!matches) continue;
      await rm(file, { force: true });
      const id = entry.replace(/\.json$/, "");
      removedIds.push(id);
      removedPaths.push(path.relative(process.cwd(), file));
      clearCancelMarkerSync(root, id);
    }
  }
  return { removedIds, removedPaths };
}

export async function archiveRawTaskFailure(
  root: string,
  id: string,
  from: "pending" | "active",
  error: string,
): Promise<void> {
  const paths = queuePaths(root);
  const src = taskFile(paths[from], id);
  if (!existsSync(src)) return;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(await readFile(src, "utf8")) as Record<string, unknown>;
  } catch {
    payload = { id };
  }
  const { runtime: _runtime, ...task } = payload;
  const archived = {
    ...task,
    id,
    result: { status: "failed", finishedAt: new Date().toISOString(), error },
  };
  await writeFileAtomic(taskFile(paths.failed, id), `${JSON.stringify(archived, null, 2)}\n`);
  await rm(src, { force: true });
  await rm(cancelMarkerPath(paths, id), { force: true });
}

export async function requeueActive(root: string, id: string): Promise<boolean> {
  const paths = queuePaths(root);
  const activePath = taskFile(paths.active, id);
  if (!existsSync(activePath)) return false;
  const raw = JSON.parse(await readFile(activePath, "utf8")) as Record<string, unknown>;
  const { runtime: _runtime, ...taskRaw } = raw;
  const task = parseStoredTask(taskRaw, activePath, id);
  await writeFileAtomic(taskFile(paths.pending, id), `${JSON.stringify(task, null, 2)}\n`);
  await rm(activePath, { force: true });
  return true;
}

export function cancelMarkerPath(paths: QueuePaths, id: string): string {
  return path.join(paths.cancel, id);
}

export async function writeCancelMarker(root: string, id: string): Promise<void> {
  const paths = queuePaths(root);
  await mkdir(paths.cancel, { recursive: true });
  await writeFileAtomic(cancelMarkerPath(paths, id), `${new Date().toISOString()}\n`);
}

export function writeCancelMarkerSync(root: string, id: string): void {
  const paths = queuePaths(root);
  mkdirSync(paths.cancel, { recursive: true });
  writeFileSync(cancelMarkerPath(paths, id), `${new Date().toISOString()}\n`, "utf8");
}

export function hasCancelMarker(root: string, id: string): boolean {
  return existsSync(cancelMarkerPath(queuePaths(root), id));
}

export function clearCancelMarkerSync(root: string, id: string): void {
  try {
    unlinkSync(cancelMarkerPath(queuePaths(root), id));
  } catch {
    // already removed
  }
}

export async function cancelPendingTask(
  root: string,
  id: string,
  reason = "cancelled by user",
): Promise<ArchivedTask | undefined> {
  return archiveTask(root, id, "pending", "cancelled", {
    status: "cancelled",
    finishedAt: new Date().toISOString(),
    reason,
  });
}

export type TaskState = "pending" | "active" | "paused" | "done" | "failed" | "cancelled" | "unknown";

export type TaskStatus = {
  id: string;
  state: TaskState;
  task?: TaskRecord;
  result?: TaskResult;
  runtime?: ActiveRuntime;
  pausedAt?: string;
  pausedStage?: string;
  cancelRequested?: boolean;
};

export async function getTaskStatus(root: string, id: string): Promise<TaskStatus> {
  const paths = queuePaths(root);
  if (!safeId(id)) return { id, state: "unknown" };
  const cancelRequested = hasCancelMarker(root, id);
  if (existsSync(taskFile(paths.pending, id))) {
    const task = parseStoredTask(JSON.parse(await readFile(taskFile(paths.pending, id), "utf8")), id, id);
    return { id, state: "pending", task, ...(cancelRequested ? { cancelRequested } : {}) };
  }
  if (existsSync(taskFile(paths.active, id))) {
    const active = await readActive(root, id);
    if (!active) return { id, state: "active", ...(cancelRequested ? { cancelRequested } : {}) };
    const { runtime, ...task } = active;
    return { id, state: "active", task, runtime, ...(cancelRequested ? { cancelRequested } : {}) };
  }
  if (existsSync(taskFile(paths.paused, id))) {
    const paused = await readPaused(root, id);
    if (paused) {
      const { pausedAt, pausedStage, ...task } = paused;
      return {
        id,
        state: "paused",
        task,
        pausedAt,
        ...(pausedStage ? { pausedStage } : {}),
        ...(cancelRequested ? { cancelRequested } : {}),
      };
    }
  }
  for (const state of ["done", "failed", "cancelled"] as const) {
    const file = taskFile(paths[state], id);
    if (!existsSync(file)) continue;
    const archived = JSON.parse(await readFile(file, "utf8")) as ArchivedTask;
    const { result, ...task } = archived;
    return { id, state, task, result };
  }
  return { id, state: "unknown" };
}

export type QueueSnapshot = {
  root: string;
  pending: TaskRecord[];
  active: ActiveTask[];
  paused: PausedTask[];
  counts: { pending: number; active: number; paused: number; done: number; failed: number; cancelled: number };
};

export async function queueSnapshot(root = queueDir()): Promise<QueueSnapshot> {
  const paths = queuePaths(root);
  const pending = await listPending(root);
  const active: ActiveTask[] = [];
  const activeEntries = await readdirSafe(paths.active);
  for (const entry of activeEntries.sort()) {
    if (!entry.endsWith(".json")) continue;
    const id = entry.replace(/\.json$/, "");
    const task = await readActive(root, id);
    if (task) active.push(task);
  }
  const paused: PausedTask[] = [];
  for (const entry of (await readdirSafe(paths.paused)).sort()) {
    if (!entry.endsWith(".json")) continue;
    const id = entry.replace(/\.json$/, "");
    try {
      const task = await readPaused(root, id);
      if (task) paused.push(task);
    } catch {
      // malformed paused files are reported by the broker tick on resume
    }
  }
  const count = async (dir: string) => (await readdirSafe(dir)).filter((e) => e.endsWith(".json")).length;
  return {
    root: paths.root,
    pending,
    active,
    paused,
    counts: {
      pending: await count(paths.pending),
      active: await count(paths.active),
      paused: await count(paths.paused),
      done: await count(paths.done),
      failed: await count(paths.failed),
      cancelled: await count(paths.cancelled),
    },
  };
}
