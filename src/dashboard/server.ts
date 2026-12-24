import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { getTaskStatus, queueDir, queueSnapshot } from "../broker/queue.js";
import { readEvents } from "../events.js";
import { isProcessAlive, SLUG_RE, slugPaths } from "../paths.js";
import { annotateLiveness, reduceEvents, sortJobsForDisplay, type StatusSnapshot } from "../status.js";

export type DashboardBrokerApi = {
  enqueue(input: unknown): Promise<{ status: number; body: unknown }>;
  taskStatus(id: string): Promise<{ status: number; body: unknown }>;
  cancelTask(id: string): Promise<{ status: number; body: unknown }>;
  queueInfo(): Promise<unknown>;
};

export type DashboardOptions = { port?: number; host?: string; broker?: DashboardBrokerApi };

function readValidation(slug: string): { ok: boolean; tests?: number; redFailed?: number; greenFailed?: number } | undefined {
  try {
    const file = slugPaths(slug).validationPath;
    if (!existsSync(file)) return undefined;
    const v = JSON.parse(readFileSync(file, "utf8")) as {
      ok?: boolean;
      red?: { summary?: { run?: number; failures?: number; errors?: number } };
      green?: { summary?: { run?: number; failures?: number; errors?: number } };
    };
    const rs = v.red?.summary;
    const gs = v.green?.summary;
    return {
      ok: v.ok === true,
      ...(gs?.run !== undefined ? { tests: gs.run } : {}),
      ...(rs ? { redFailed: (rs.failures ?? 0) + (rs.errors ?? 0) } : {}),
      ...(gs ? { greenFailed: (gs.failures ?? 0) + (gs.errors ?? 0) } : {}),
    };
  } catch {
    return undefined;
  }
}

export function currentSnapshot(): StatusSnapshot {
  const snapshot = annotateLiveness(reduceEvents(readEvents()), isProcessAlive);
  for (const batch of snapshot.batches) {
    for (const job of batch.jobs) {
      const validation = readValidation(job.slug);
      if (validation) job.validation = validation;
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
