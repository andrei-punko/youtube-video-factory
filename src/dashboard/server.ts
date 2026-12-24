import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { getTaskStatus, queueDir, queueSnapshot } from "../broker/queue.js";
import { readEvents } from "../events.js";
import { isProcessAlive, SLUG_RE, slugPaths } from "../paths.js";
import { annotateLiveness, reduceEvents, sortJobsForDisplay, type StatusSnapshot } from "../status.js";

export type DashboardBrokerApi = {
  enqueue(input: unknown): Promise<{ status: number; body: unknown }>;
  taskStatus(id: string): Promise<{ status: number; body: unknown }>;
  cancelTask(id: string): Promise<{ status: number; body: unknown }>;
  retryTask(id: string): Promise<{ status: number; body: unknown }>;
  queueInfo(): Promise<unknown>;
};

export type DashboardOptions = { port?: number; host?: string; broker?: DashboardBrokerApi };

type ValidationRead = {
  validation: { ok: boolean; tests?: number; redFailed?: number; greenFailed?: number };
  /** Sum of Maven "Total time" from the RED and GREEN test runs, when available. */
  durationMs?: number;
};

function mavenTotalMs(output: unknown): number | undefined {
  if (typeof output !== "string") return undefined;
  let total = 0;
  let found = false;
  for (const m of output.matchAll(/Total time:\s*([\d.]+)\s*s/g)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) {
      total += n;
      found = true;
    }
  }
  return found ? Math.round(total * 1000) : undefined;
}

function readValidation(slug: string): ValidationRead | undefined {
  try {
    const file = slugPaths(slug).validationPath;
    if (!existsSync(file)) return undefined;
    const v = JSON.parse(readFileSync(file, "utf8")) as {
      ok?: boolean;
      red?: { summary?: { run?: number; failures?: number; errors?: number }; output?: unknown };
      green?: { summary?: { run?: number; failures?: number; errors?: number }; output?: unknown };
    };
    const rs = v.red?.summary;
    const gs = v.green?.summary;
    const redMs = mavenTotalMs(v.red?.output);
    const greenMs = mavenTotalMs(v.green?.output);
    const durationMs = redMs != null || greenMs != null ? (redMs ?? 0) + (greenMs ?? 0) : undefined;
    return {
      validation: {
        ok: v.ok === true,
        ...(gs?.run !== undefined ? { tests: gs.run } : {}),
        ...(rs ? { redFailed: (rs.failures ?? 0) + (rs.errors ?? 0) } : {}),
        ...(gs ? { greenFailed: (gs.failures ?? 0) + (gs.errors ?? 0) } : {}),
      },
      ...(durationMs !== undefined ? { durationMs } : {}),
    };
  } catch {
    return undefined;
  }
}

function logStampMs(m: RegExpExecArray): number {
  const frac = m[8]!.padEnd(3, "0").slice(0, 3);
  return Date.UTC(Number(m[2]), Number(m[3]) - 1, Number(m[4]), Number(m[5]), Number(m[6]), Number(m[7]), Number(frac));
}

/** Duration of the newest `batch-generate-*.log` / `batch-validate-*.log` in logs/<slug>. */
function batchLogTiming(dir: string, stage: "generate" | "validate"): { start: number; ms: number } | undefined {
  if (!existsSync(dir)) return undefined;
  const re = /^batch-(generate|validate)-(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d+)Z\.log$/;
  let best: { start: number; ms: number } | undefined;
  for (const name of readdirSync(dir)) {
    const m = re.exec(name);
    if (!m || m[1] !== stage) continue;
    const start = logStampMs(m);
    const ms = Math.round(statSync(path.join(dir, name)).mtimeMs - start);
    if (ms <= 0) continue;
    if (!best || start > best.start) best = { start, ms };
  }
  return best;
}

/** Old one-shot generate logs live in logs/generate-<slug>-<stamp>.log. */
function rawGenerateLogMs(slug: string): number | undefined {
  const root = "logs";
  if (!existsSync(root)) return undefined;
  const prefix = `generate-${slug}-`;
  const re = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d+)Z\.log$/;
  let best: { start: number; ms: number } | undefined;
  for (const name of readdirSync(root)) {
    if (!name.startsWith(prefix) || !name.endsWith(".log")) continue;
    const m = re.exec(name.slice(prefix.length, -4));
    if (!m) continue;
    const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), Number(m[7]!.padEnd(3, "0").slice(0, 3)));
    const ms = Math.round(statSync(path.join(root, name)).mtimeMs - start);
    if (ms <= 0) continue;
    if (!best || start > best.start) best = { start, ms };
  }
  return best?.ms;
}

/** Recover durations for lifecycle steps completed before the current batch (synthetic generate/validate columns). */
function priorStageMsFor(
  slug: string,
  validationMavenMs: number | undefined,
  history: Record<string, number> | undefined,
): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  const paths = slugPaths(slug);
  const validateLog = batchLogTiming(paths.logsDir, "validate");
  const validateMs = history?.validate ?? validateLog?.ms ?? validationMavenMs;
  if (validateMs != null && validateMs > 0) out.validate = validateMs;

  let generateMs: number | undefined;
  if (history?.generate != null) {
    // generate runs validation internally, so keep the authoring part separate from validate.
    generateMs = Math.max(0, history.generate - (validateMs ?? 0));
  } else {
    const genLog = batchLogTiming(paths.logsDir, "generate");
    if (genLog) {
      if (validateMs != null && genLog.ms > validateMs + 1000) {
        generateMs = Math.max(0, genLog.ms - validateMs);
      } else if (genLog.ms > 30_000) {
        generateMs = genLog.ms;
      } else if (validateMs != null) {
        // Interrupted/legacy batch log: approximate authoring time until script.json was written.
        try {
          const authored = Math.round(statSync(paths.scriptPath).mtimeMs - genLog.start);
          if (authored > 0) generateMs = authored;
        } catch {
          // ignore
        }
      }
    }
    if (generateMs === undefined) {
      const rawMs = rawGenerateLogMs(slug);
      if (rawMs !== undefined) generateMs = rawMs;
    }
  }
  if (generateMs != null && generateMs > 0) out.generate = generateMs;
  return Object.keys(out).length ? out : undefined;
}

/** Count cached raw voice WAVs against the script's total segment count. */
function readVoiceCache(slug: string): { done: number; total: number } | undefined {
  try {
    const paths = slugPaths(slug);
    if (!existsSync(paths.scriptPath) || !existsSync(paths.rawDir)) return undefined;
    const script = JSON.parse(readFileSync(paths.scriptPath, "utf8")) as {
      scenes?: { segments?: unknown[] }[];
    };
    let total = 0;
    for (const scene of script.scenes ?? []) {
      if (Array.isArray(scene.segments)) total += scene.segments.length;
    }
    if (!total) return undefined;
    let done = 0;
    for (const name of readdirSync(paths.rawDir)) {
      if (/^[0-9a-f]{16}\.wav$/.test(name)) done++;
    }
    if (!done) return undefined;
    return { done: Math.min(done, total), total };
  } catch {
    return undefined;
  }
}

export function currentSnapshot(): StatusSnapshot {
  const snapshot = annotateLiveness(reduceEvents(readEvents()), isProcessAlive);
  const history = new Map<string, Record<string, number>>();
  for (const batch of snapshot.batches) {
    for (const job of batch.jobs) {
      const rec = history.get(job.slug) ?? {};
      for (const stage of job.stages) {
        if (stage.stage !== "generate" && stage.stage !== "validate") continue;
        const ms =
          stage.ms ?? (stage.startedAt != null && stage.finishedAt != null ? stage.finishedAt - stage.startedAt : undefined);
        if (ms != null && stage.status === "done") rec[stage.stage] = Math.max(rec[stage.stage] ?? 0, ms);
      }
      history.set(job.slug, rec);
    }
  }
  const validationCache = new Map<string, ValidationRead | undefined>();
  const priorCache = new Map<string, Record<string, number> | undefined>();
  const voiceCache = new Map<string, { done: number; total: number } | undefined>();
  for (const batch of snapshot.batches) {
    for (const job of batch.jobs) {
      if (!validationCache.has(job.slug)) validationCache.set(job.slug, readValidation(job.slug));
      const read = validationCache.get(job.slug);
      if (read) job.validation = read.validation;
      if (!priorCache.has(job.slug)) {
        priorCache.set(job.slug, priorStageMsFor(job.slug, read?.durationMs, history.get(job.slug)));
      }
      const prior = priorCache.get(job.slug);
      if (prior) job.priorStageMs = prior;
      if (!voiceCache.has(job.slug)) voiceCache.set(job.slug, readVoiceCache(job.slug));
      const vc = voiceCache.get(job.slug);
      if (vc) job.voiceCache = vc;
      job.videoReady = existsSync(path.join(slugPaths(job.slug).outDir, "video.mp4"));
    }
    batch.jobs = sortJobsForDisplay(batch.jobs);
  }
  return snapshot;
}

/** Stream out/<slug>/video.mp4 with byte-range support so the browser can seek/open it in a tab. */
function serveVideo(slug: string, rangeHeader: string | undefined, res: import("node:http").ServerResponse): void {
  if (!SLUG_RE.test(slug)) {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("invalid slug");
    return;
  }
  const file = path.join(slugPaths(slug).outDir, "video.mp4");
  if (!existsSync(file)) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("video not found");
    return;
  }
  const size = statSync(file).size;
  const common = { "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "no-store" };
  const m = rangeHeader ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader) : null;
  if (m && (m[1] || m[2])) {
    let start: number;
    let end: number;
    if (m[1]) {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    } else {
      const suffix = Number(m[2]);
      start = Math.max(0, size - suffix);
      end = size - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, { ...common, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...common, "content-length": size });
  createReadStream(file).pipe(res);
}

export function dashboardHtml(): string {
  return readFileSync(new URL("./index.html", import.meta.url), "utf8");
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function readJsonBody(req: IncomingMessage, maxBytes = 64 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? JSON.parse(text) : undefined);
      } catch {
        reject(new Error("invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function pathId(raw: string): string | undefined {
  try {
    const id = decodeURIComponent(raw);
    return id && id.includes("/") === false ? id : undefined;
  } catch {
    return undefined;
  }
}

export function startDashboard(opts: DashboardOptions = {}): Promise<{ url: string; server: Server }> {
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 8787;
  const broker = opts.broker;
  const server = createServer((req, res) => {
    void handleRequest(req, res).catch((e) => {
      if (!res.headersSent) sendJson(res, 500, { error: (e as Error).message });
      else res.end();
    });
  });

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const urlPath = (req.url ?? "/").split("?")[0] ?? "/";
    if (req.method === "GET" && (urlPath === "/" || urlPath === "")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(dashboardHtml());
      return;
    }
    if (req.method === "GET" && urlPath === "/health") {
      sendJson(res, 200, { ok: true, broker: Boolean(broker) });
      return;
    }
    if (req.method === "GET" && urlPath === "/api/status") {
      sendJson(res, 200, currentSnapshot());
      return;
    }
    if (req.method === "GET" && urlPath === "/api/queue") {
      if (broker) {
        sendJson(res, 200, await broker.queueInfo());
      } else {
        sendJson(res, 200, { broker: null, ...(await queueSnapshot()) });
      }
      return;
    }
    if (req.method === "POST" && urlPath === "/api/tasks") {
      if (!broker) {
        sendJson(res, 503, { error: "broker is not running (use: cli broker)" });
        return;
      }
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (e) {
        sendJson(res, 400, { error: (e as Error).message });
        return;
      }
      const result = await broker.enqueue(body);
      sendJson(res, result.status, result.body);
      return;
    }
    if (req.method === "GET" && urlPath.startsWith("/api/tasks/")) {
      const raw = urlPath.slice("/api/tasks/".length);
      const id = pathId(raw);
      if (!id) {
        sendJson(res, 404, { error: "task not found" });
        return;
      }
      if (broker) {
        const result = await broker.taskStatus(id);
        sendJson(res, result.status, result.body);
      } else {
        const status = await getTaskStatus(queueDir(), id);
        if (status.state === "unknown") sendJson(res, 404, { error: "task not found", id });
        else sendJson(res, 200, status);
      }
      return;
    }
    if (req.method === "POST" && urlPath.startsWith("/api/tasks/") && urlPath.endsWith("/cancel")) {
      const raw = urlPath.slice("/api/tasks/".length, -"/cancel".length);
      const id = pathId(raw);
      if (!id) {
        sendJson(res, 404, { error: "task not found" });
        return;
      }
      if (!broker) {
        sendJson(res, 503, { error: "broker is not running (use: cli broker)" });
        return;
      }
      const result = await broker.cancelTask(id);
      sendJson(res, result.status, result.body);
      return;
    }
    if (req.method === "POST" && urlPath.startsWith("/api/tasks/") && urlPath.endsWith("/retry")) {
      const raw = urlPath.slice("/api/tasks/".length, -"/retry".length);
      const id = pathId(raw);
      if (!id) {
        sendJson(res, 404, { error: "task not found" });
        return;
      }
      if (!broker) {
        sendJson(res, 503, { error: "broker is not running (use: cli broker)" });
        return;
      }
      const result = await broker.retryTask(id);
      sendJson(res, result.status, result.body);
      return;
    }
    if (urlPath.startsWith("/video/")) {
      const raw = urlPath.slice("/video/".length);
      let slug = raw;
      try {
        slug = decodeURIComponent(raw);
      } catch {
        // keep raw and let validation reject it
      }
      serveVideo(slug, req.headers.range, res);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  }

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : port;
      resolve({ url: `http://${host}:${actualPort}/`, server });
    });
  });
}
