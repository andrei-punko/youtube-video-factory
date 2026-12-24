import { createServer, type Server } from "node:http";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { readEvents } from "../events.js";
import { isProcessAlive, SLUG_RE, slugPaths } from "../paths.js";
import { annotateLiveness, reduceEvents, type StatusSnapshot } from "../status.js";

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

export function startDashboard(opts: { port?: number; host?: string } = {}): Promise<{ url: string; server: Server }> {
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 8787;
  const server = createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/" || url.startsWith("/?")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(dashboardHtml());
      return;
    }
    if (url === "/api/status") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(currentSnapshot()));
      return;
    }
    if (url.startsWith("/video/")) {
      const raw = url.slice("/video/".length).split("?")[0] ?? "";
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
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : port;
      resolve({ url: `http://${host}:${actualPort}/`, server });
    });
  });
}
