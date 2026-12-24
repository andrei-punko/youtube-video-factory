import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Append-only pipeline event journal (JSON Lines).
 *
 * Every process (batch orchestrator and stage children) appends short JSON lines to one file;
 * the dashboard and `cli status` only read this file and fold it with `reduceEvents` in
 * `src/status.ts`. Logging must never break the pipeline, so write errors are swallowed.
 */
export type PipelineEvent = {
  ts: number;
  type: string;
  batchId?: string;
  taskId?: string;
  slug?: string;
  stage?: string;
  [key: string]: unknown;
};

export function eventsFile(): string {
  return process.env.PIPELINE_EVENTS_FILE ?? path.join("logs", "events.jsonl");
}

export function emitEvent(ev: Omit<PipelineEvent, "ts"> & { ts?: number }): void {
  const full: PipelineEvent = { ts: Date.now(), ...ev } as PipelineEvent;
  try {
    const file = eventsFile();
    mkdirSync(path.dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(full)}\n`, "utf8");
  } catch {
    // observability must never break a render/generation
  }
}

export function currentBatchId(): string | undefined {
  return process.env.PIPELINE_BATCH_ID || undefined;
}

export function currentTaskId(): string | undefined {
  return process.env.PIPELINE_TASK_ID || undefined;
}

/** Emit a structured progress update for the currently running stage. */
export function emitProgress(
  slug: string,
  stage: string,
  fields: { phase: string; done?: number; total?: number; unit?: string; detail?: string; [key: string]: unknown },
): void {
  const batchId = currentBatchId();
  const taskId = currentTaskId();
  emitEvent({
    type: "stage_progress",
    ...(batchId ? { batchId } : {}),
    ...(taskId ? { taskId } : {}),
    slug,
    stage,
    ...fields,
  });
}

export function readEvents(file = eventsFile()): PipelineEvent[] {
  if (!existsSync(file)) return [];
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const out: PipelineEvent[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const ev = JSON.parse(trimmed) as PipelineEvent;
      if (ev && typeof ev.type === "string" && typeof ev.ts === "number") out.push(ev);
    } catch {
      // ignore a torn last line while another process is mid-append
    }
  }
  return out;
}
