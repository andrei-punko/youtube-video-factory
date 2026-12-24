import { spawn, spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { existsSync, statSync, writeSync } from "node:fs";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { loadScript } from "./content/script.js";
import { currentSnapshot, startDashboard } from "./dashboard/server.js";
import { emitProgress } from "./events.js";
import { saveProblem } from "./fetch/leetcode.js";
import { writePackageExtras } from "./package.js";
import { parseVideoProps } from "./props-schema.js";
import { acquireSlugLock, assertSlug, renameWithRetry, sanitizeLabel, slugPaths, venvPython, writeFileAtomic } from "./paths.js";
import { statusText } from "./status.js";
import { buildTimeline, toSrt, writeTimelineArtifacts } from "./timeline/build.js";
import { validateJava } from "./validate/java.js";
import { isValidationFresh } from "./validate/freshness.js";
import { loadVoiceConfig, runVoice } from "./voice/tts.js";

function usage() {
  console.log(`usage: cli <command> [slug] [options]

Commands:
  fetch <slug>       download problem statement from LeetCode → content/<slug>/
  generate <slug>    generate script/tests/solution with OpenCode (headless, opencode-go model)
  validate <slug>    run Maven/JUnit: stub must be RED, solution must be GREEN
  voice <slug>       synthesize narration (uses voice.json; --config <file>, --manifest <path>)
  timeline <slug>    build public/props/<slug>.json + content/<slug>/timeline.json
  render <slug>      render out/<slug>/video.mp4 + thumbnail.png + subtitles.srt (+ flicker check)
  flicker <slug>     check a rendered video for after-mode transition flicker (--props, --video)
  build <slug>       validate (if stale) → voice → timeline → render → flicker check (cached steps are reused; --config <file> overrides voice.json)
  variant <slug> [--config <voice-config.json>]
                     full pipeline for one voice variant (config defaults to VOICE_CONFIG):
                     voice → timeline → render → out/<slug>/variants/<label>/video.mp4
  check <slug>       schema + reference consistency check for script.json
  stress <slug>      accentize narration (Silero Stress) + flag stress homographs → content/<slug>/stress/
  status             print current pipeline state from logs/events.jsonl
  dashboard          local swimlane dashboard (--port 8787) over logs/events.jsonl
  batch <slug...>    process multiple slugs in resource lanes (voice/render/generate), see batch --help
  broker             persistent queue broker + dashboard/API (--port 8787, --gpus, --render, --queue-dir)
  submit <slug>      enqueue a task for the broker (--force, --generate, --priority, --id)
  queue              show broker queue counts and pending/active/paused tasks
  pause <taskId>     pause a pending/active/queued task (resume with cli resume)
  resume <taskId>    resume a paused task from its cached progress
  cancel <taskId>    cancel a task and delete all files for its slug (keeps audit records)`);
}

const REMOTION_CLI = path.join("node_modules", "@remotion", "cli", "remotion-cli.js");
const DEFAULT_RENDER_CONCURRENCY = "8";

/** Remotion concurrency for one render: explicit --concurrency > RENDER_CONCURRENCY env > default 8. */
function resolveRenderConcurrencyArg(explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim();
  const env = process.env.RENDER_CONCURRENCY?.trim();
  if (env && /^[1-9]\d*$/.test(env)) return env;
  return DEFAULT_RENDER_CONCURRENCY;
}
const CLI_OPTIONS = {
  config: { type: "string" },
  manifest: { type: "string" },
  props: { type: "string" },
  "out-dir": { type: "string" },
  frames: { type: "string" },
  concurrency: { type: "string" },
  label: { type: "string" },
  video: { type: "string" },
  port: { type: "string" },
  "skip-voice": { type: "boolean" },
  "no-render": { type: "boolean" },
  "no-fix": { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

/** Render to a partial file so a failed post-render check never leaves a fresh `video.mp4` behind. */
function partialVideoPath(outDir: string): string {
  return path.join(outDir, `.video.partial-${process.pid}-${Date.now()}.mp4`);
}

function logTimings(slug: string, parts: Record<string, number | undefined>): void {
  const text = Object.entries(parts)
    .filter(([, ms]) => ms !== undefined)
    .map(([name, ms]) => `${name}=${(ms! / 1000).toFixed(1)}s`)
    .join(" ");
  console.log(`[timings] ${slug}: ${text}`);
}

/** Synchronous log write so final failure diagnostics survive an immediate process.exit(1). */
function logSync(msg: string, fd: 1 | 2 = 1): void {
  try {
    writeSync(fd, msg.endsWith("\n") ? msg : `${msg}\n`);
  } catch {
    // logging must never mask the original error
  }
}

function runRemotion(args: string[], title: string): void {
  console.log(`$ node ${REMOTION_CLI} ${args.join(" ")}`);
  const started = Date.now();
  const res = spawnSync(process.execPath, [REMOTION_CLI, ...args], { stdio: "inherit" });
  const ms = Date.now() - started;
  const detail = `exit=${res.status ?? "null"} signal=${res.signal ?? "none"} elapsed=${(ms / 1000).toFixed(1)}s${res.error ? ` error=${res.error.message}` : ""}`;
  logSync(`[remotion] ${title}: ${detail}`, res.status === 0 ? 1 : 2);
  if (res.error) throw new Error(`${title} failed to start: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`${title} failed: ${detail}`);
}

function spawnAsync(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd ?? process.cwd(),
      env: opts.env ?? process.env,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

/**
 * Staging public dir with only audio/<slug> so Remotion copies ~13 MB instead of all 131 MB.
 * Also isolates parallel renders from audio written by voice jobs of other slugs.
 */
async function withRenderPublic<T>(slug: string, outDir: string, fn: (publicDir: string | undefined) => Promise<T>): Promise<T> {
  const src = path.join("public", "audio", slug);
  if (!existsSync(src)) return fn(undefined);
  const staging = path.join(outDir, ".render-public");
  await rm(staging, { recursive: true, force: true });
  await mkdir(path.join(staging, "audio"), { recursive: true });
  await cp(src, path.join(staging, "audio", slug), { recursive: true });
  try {
    return await fn(staging);
  } finally {
    await rm(staging, { recursive: true, force: true }).catch((err) => {
      logSync(`[render] ${slug}: failed to remove staging ${staging}: ${(err as Error).message}`, 2);
    });
  }
}

/** Final audio mastering for YouTube: two-pass EBU R128 loudnorm to -16 LUFS (user A/B choice), true peak <= -1.5 dBTP, 48 kHz AAC. */
async function masterForYouTube(file: string): Promise<{ tmpPath: string; message: string }> {
  const filter = "loudnorm=I=-16:TP=-1.5:LRA=11";
  const measure = await spawnAsync("ffmpeg", [
    "-hide_banner", "-nostats", "-i", file, "-vn", "-af", `${filter}:print_format=json`, "-f", "null", "-",
  ]);
  if (measure.code !== 0) throw new Error(`audio loudness measurement failed: ${measure.stderr.slice(-400)}`);
  const matches = [...measure.stderr.matchAll(/\{[\s\S]*?\}/g)].map((m) => m[0]).filter((s) => s.includes("input_i"));
  if (!matches.length) throw new Error("loudnorm measurement JSON not found");
  const m = JSON.parse(matches[matches.length - 1]!) as Record<string, string>;
  const filter2 =
    `${filter}:measured_I=${m.input_i}:measured_LRA=${m.input_lra}:measured_TP=${m.input_tp}` +
    `:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=summary`;
  const tmp = `${file}.master.mp4`;
  const res = await spawnAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error", "-i", file,
    "-c:v", "copy", "-af", filter2,
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
    "-movflags", "+faststart", tmp,
  ]);
  if (res.code !== 0 || !existsSync(tmp)) {
    await rm(tmp, { force: true }).catch(() => {});
    throw new Error(`YouTube audio mastering failed: ${res.stderr.slice(-400)}`);
  }
  return {
    tmpPath: tmp,
    message: `[master] YouTube audio: ${file} → -16 LUFS / TP ≤ -1.5 dBTP (measured I=${m.input_i} LUFS, TP=${m.input_tp} dBTP)`,
  };
}

function renderVideoFile(opts: { propsPath: string; output: string; concurrency?: string; frames?: string; publicDir?: string }): { remotionMs: number } {
  const args = [
    "render",
    "remotion/index.tsx",
    "TddVideo",
    opts.output,
    `--props=${opts.propsPath}`,
    `--concurrency=${resolveRenderConcurrencyArg(opts.concurrency)}`,
    "--codec=h264",
    "--crf=18",
    "--overwrite",
  ];
  if (opts.publicDir) args.push(`--public-dir=${opts.publicDir}`);
  if (opts.frames) args.push(`--frames=${opts.frames}`);
  const t0 = Date.now();
  runRemotion(args, "remotion render");
  return { remotionMs: Date.now() - t0 };
}

async function renderThumbnail(propsPath: string, outDir: string, publicDir?: string): Promise<void> {
  const props = parseVideoProps(JSON.parse(await readFile(propsPath, "utf8")), propsPath);
  const title = props.scenes[0]!;
  const frame = title.startFrame + Math.floor(title.durationFrames * 0.5);
  console.log(`[thumbnail] frame ${frame}`);
  const args = ["still", "remotion/index.tsx", "TddVideo", path.join(outDir, "thumbnail.png"), `--frame=${frame}`, `--props=${propsPath}`, "--overwrite"];
  if (publicDir) args.push(`--public-dir=${publicDir}`);
  const res = await spawnAsync(process.execPath, [REMOTION_CLI, ...args]);
  if (res.code !== 0) console.warn("[thumbnail] render failed, continuing without thumbnail");
}

/** Visual regression check: after-mode state transitions must be instant snaps, not crossfade/flicker. */
async function checkFlicker(videoPath: string, propsPath: string): Promise<void> {
  const py = venvPython();
  const script = path.join("scripts", "check_flicker.py");
  const pyIsPath = py.includes("/") || py.includes("\\");
  if ((pyIsPath && !existsSync(py)) || !existsSync(script)) throw new Error("flicker check requires .venv and scripts/check_flicker.py");
  const res = await spawnAsync(py, [script, "--props", propsPath, "--video", videoPath], {
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.code !== 0) {
    if (res.stderr) process.stderr.write(res.stderr);
    throw new Error(`flicker check failed for ${videoPath}`);
  }
}

/** Run audio mastering, thumbnail, srt and flicker concurrently, then atomically swap in the mastered video. */
async function runPostRender(opts: {
  slug: string;
  output: string;
  outDir: string;
  propsPath: string;
  publicDir?: string;
  thumbnail: boolean;
  flicker: boolean;
  srt?: string;
}): Promise<{ masterMs: number; thumbnailMs?: number; srtMs?: number; flickerMs?: number; postMs: number }> {
  const started = Date.now();
  let masterMs = 0;
  let thumbnailMs: number | undefined;
  let srtMs: number | undefined;
  let flickerMs: number | undefined;
  let master: { tmpPath: string; message: string } | undefined;
  const tasks: Promise<void>[] = [];

  tasks.push(
    (async () => {
      const t = Date.now();
      emitProgress(opts.slug, "render", { phase: "master", detail: "loudnorm −16 LUFS" });
      try {
        master = await masterForYouTube(opts.output);
      } finally {
        masterMs = Date.now() - t;
        emitProgress(opts.slug, "render", { phase: "master", done: 1, total: 1 });
      }
    })(),
  );
  if (opts.thumbnail) {
    tasks.push(
      (async () => {
        const t = Date.now();
        emitProgress(opts.slug, "render", { phase: "thumbnail" });
        try {
          await renderThumbnail(opts.propsPath, opts.outDir, opts.publicDir);
        } finally {
          thumbnailMs = Date.now() - t;
          emitProgress(opts.slug, "render", { phase: "thumbnail", done: 1, total: 1 });
        }
      })(),
    );
  }
  if (opts.flicker) {
    tasks.push(
      (async () => {
        const t = Date.now();
        emitProgress(opts.slug, "render", { phase: "flicker" });
        try {
          await checkFlicker(opts.output, opts.propsPath);
        } finally {
          flickerMs = Date.now() - t;
          emitProgress(opts.slug, "render", { phase: "flicker", done: 1, total: 1 });
        }
      })(),
    );
  }

  const settled = await Promise.allSettled(tasks);
  const errors = settled.filter((s): s is PromiseRejectedResult => s.status === "rejected").map((s) => s.reason);
  if (errors.length) {
    // Do not swap in the mastered video and do not update SRT when any post-render check failed.
    if (master) await rm(master.tmpPath, { force: true }).catch(() => {});
    throw errors[0];
  }
  if (master) {
    await renameWithRetry(master.tmpPath, opts.output);
    console.log(master.message);
  }
  if (opts.srt !== undefined) {
    const t = Date.now();
    emitProgress(opts.slug, "render", { phase: "srt" });
    await writeFileAtomic(path.join(opts.outDir, "subtitles.srt"), opts.srt);
    srtMs = Date.now() - t;
    emitProgress(opts.slug, "render", { phase: "srt", done: 1, total: 1 });
  }
  return { masterMs, thumbnailMs, srtMs, flickerMs, postMs: Date.now() - started };
}

/** Shared full-render path for `render`/`build`/`variant`: render to a partial file and commit only after post-render checks. */
async function renderFullVideo(opts: {
  slug: string;
  outDir: string;
  propsPath: string;
  output: string;
  concurrency?: string;
  thumbnail: boolean;
  srt: string;
}): Promise<{ remotionMs: number; post: Awaited<ReturnType<typeof runPostRender>> }> {
  const partial = partialVideoPath(opts.outDir);
  return await withRenderPublic(opts.slug, opts.outDir, async (publicDir) => {
    const started = Date.now();
    let committed = false;
    let partialStarted = false;
    try {
      emitProgress(opts.slug, "render", { phase: "remotion", detail: "Remotion render" });
      logSync(
        `[render] ${opts.slug}: start pid=${process.pid} props=${opts.propsPath} output=${opts.output} partial=${partial} publicDir=${publicDir ?? "default"} concurrency=${resolveRenderConcurrencyArg(opts.concurrency)} rss=${Math.round(process.memoryUsage().rss / 1048576)}MB`,
      );
      partialStarted = true;
      const renderTiming = renderVideoFile({
        propsPath: opts.propsPath,
        output: partial,
        concurrency: opts.concurrency,
        publicDir,
      });
      emitProgress(opts.slug, "render", {
        phase: "remotion",
        done: 1,
        total: 1,
        detail: `${(renderTiming.remotionMs / 1000).toFixed(1)}s`,
      });
      const post = await runPostRender({
        slug: opts.slug,
        output: partial,
        outDir: opts.outDir,
        propsPath: opts.propsPath,
        publicDir,
        thumbnail: opts.thumbnail,
        flicker: true,
        srt: opts.srt,
      });
      await renameWithRetry(partial, opts.output);
      committed = true;
      logSync(
        `[render] ${opts.slug}: done in ${((Date.now() - started) / 1000).toFixed(1)}s remotion=${(renderTiming.remotionMs / 1000).toFixed(1)}s post=${(post.postMs / 1000).toFixed(1)}s`,
      );
      return { remotionMs: renderTiming.remotionMs, post };
    } catch (e) {
      const partialState = partialStarted && existsSync(partial)
        ? `${partial} (${statSync(partial).size} bytes)`
        : `${partial} (missing)`;
      const err = e instanceof Error ? e : new Error(String(e));
      logSync(`[render] ${opts.slug}: FAILED after ${((Date.now() - started) / 1000).toFixed(1)}s; partial=${partialState}; rss=${Math.round(process.memoryUsage().rss / 1048576)}MB`, 2);
      throw err;
    } finally {
      if (!committed) await rm(partial, { force: true }).catch(() => {});
    }
  });
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const KNOWN_COMMANDS = new Set([
    "fetch",
    "generate",
    "validate",
    "voice",
    "timeline",
    "render",
    "flicker",
    "build",
    "variant",
    "check",
    "stress",
    "status",
    "dashboard",
    "batch",
    "broker",
    "submit",
    "queue",
    "pause",
    "resume",
    "cancel",
  ]);
  const MUTATING_COMMANDS = new Set(["fetch", "generate", "validate", "voice", "timeline", "render", "stress", "build", "variant"]);
  if (!cmd || !KNOWN_COMMANDS.has(cmd)) {
    if (cmd === "--help" || cmd === "-h" || cmd === "help") {
      usage();
      return;
    }
    usage();
    if (cmd) process.exitCode = 1;
    return;
  }
  if (cmd === "batch") {
    const { runBatch } = await import("./batch.js");
    const code = await runBatch(rest);
    if (code) process.exitCode = code;
    return;
  }
  if (cmd === "broker" || cmd === "submit" || cmd === "queue" || cmd === "cancel" || cmd === "pause" || cmd === "resume") {
    const broker = await import("./broker/index.js");
    const fn =
      cmd === "broker"
        ? broker.runBroker
        : cmd === "submit"
          ? broker.runSubmit
          : cmd === "queue"
            ? broker.runQueue
            : cmd === "cancel"
              ? broker.runCancel
              : cmd === "pause"
                ? broker.runPause
                : broker.runResume;
    const code = await fn(rest);
    if (code) process.exitCode = code;
    return;
  }
  let parsedArgs: ReturnType<typeof parseArgs<{ options: typeof CLI_OPTIONS; allowPositionals: true }>>;
  try {
    parsedArgs = parseArgs({ args: rest, options: CLI_OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    console.error((e as Error).message);
    usage();
    process.exitCode = 1;
    return;
  }
  const values = parsedArgs.values as Record<string, string | boolean | undefined>;
  const opt = (name: string): string | undefined => {
    const value = values[name.slice(2)];
    return typeof value === "string" ? value : undefined;
  };
  const hasFlag = (name: string) => values[name.slice(2)] === true;
  if (hasFlag("--help")) {
    usage();
    return;
  }
  if (cmd === "status") {
    console.log(statusText(currentSnapshot()));
    return;
  }
  if (cmd === "dashboard") {
    const port = Number(opt("--port") ?? 8787);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`invalid --port ${JSON.stringify(opt("--port"))}`);
    const { url } = await startDashboard({ port });
    console.log(`[dashboard] ${url} (Ctrl+C to stop)`);
    return;
  }
  const slugArg = parsedArgs.positionals[0];
  if (!slugArg) {
    console.error("missing <slug>");
    usage();
    process.exitCode = 1;
    return;
  }
  const slug = assertSlug(slugArg);
  const paths = slugPaths(slug);
  const lock = MUTATING_COMMANDS.has(cmd) ? acquireSlugLock(slug) : undefined;

  try {
    await runCommand();
  } finally {
    lock?.release();
  }

  async function runCommand(): Promise<void> {
    if (cmd === "fetch") {
      const p = await saveProblem(slug, "content");
      console.log(`${p.questionId}. ${p.title} [${p.difficulty}] → content/${slug}/problem.json, statement.md`);
      return;
    }

    if (cmd === "check") {
      const script = await loadScript("content", slug);
      let total = 0;
      for (const s of script.scenes) {
        total += s.segments.length;
        console.log(`${(s.id ?? s.type).padEnd(12)} ${s.type.padEnd(9)} segments=${s.segments.length}`);
      }
      console.log(`OK: ${script.scenes.length} scenes, ${total} narration segments`);
      return;
    }

    if (cmd === "stress") {
      const res = spawnSync(
        venvPython(),
        ["scripts/stress_lint.py", "--script", paths.scriptPath, "--out-dir", path.join(paths.contentRoot, "stress")],
        { stdio: "inherit", env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
      );
      if (res.status !== 0) process.exitCode = res.status ?? 1;
      return;
    }

    if (cmd === "validate") {
      const result = await validateJava({ slug, contentDir: "content", runnerDir: "runner" });
      console.log("JDK:", result.jdkHome);
      console.log("RED  :", JSON.stringify(result.red.summary), "exit", result.red.exitCode);
      console.log("GREEN:", JSON.stringify(result.green.summary), "exit", result.green.exitCode);
      console.log("OK:", result.ok, result.problems);
      if (!result.ok) process.exitCode = 2;
      return;
    }

    if (cmd === "generate") {
      const { generateWithOpenCode } = await import("./generate/opencode.js");
      emitProgress(slug, "generate", { phase: "start", detail: "OpenCode" });
      const res = await generateWithOpenCode({ slug, contentDir: "content", projectRoot: process.cwd(), fix: !hasFlag("--no-fix") });
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 2;
      return;
    }

    if (cmd === "voice") {
      const cfg = await loadVoiceConfig(opt("--config") ?? process.env.VOICE_CONFIG ?? "voice.json");
      console.log(`[voice] engine=${cfg.engine} label=${cfg.label}`);
      await runVoice({ slug, config: cfg, manifestPath: opt("--manifest") });
      return;
    }

    if (cmd === "timeline") {
      emitProgress(slug, "timeline", { phase: "build" });
      const result = await buildTimeline({ slug, manifestPath: opt("--manifest") });
      const outDir = opt("--out-dir");
      const propsOut = opt("--props");
      const artifacts = await writeTimelineArtifacts(result, { slug, outDir, propsOut, writeSrt: true });
      const pkg = await writePackageExtras({ slug, propsPath: artifacts.propsPath, outDir });
      emitProgress(slug, "timeline", { phase: "done", done: 1, total: 1 });
      console.log("package:", pkg.descriptionPath);
      console.log(`timeline: ${result.props.scenes.length} scenes, ${result.props.totalFrames} frames = ${(result.props.totalFrames / result.props.fps).toFixed(1)}s`);
      for (const s of result.props.scenes) {
        console.log(`  ${s.id.padEnd(12)} ${String(s.startFrame).padStart(6)} → ${String(s.startFrame + s.durationFrames).padStart(6)} (${(s.durationFrames / result.props.fps).toFixed(1)}s)`);
      }
      console.log("artifacts:", artifacts);
      return;
    }

    if (cmd === "render") {
      const outDir = opt("--out-dir") ?? paths.outDir;
      await mkdir(outDir, { recursive: true });
      const propsPath = opt("--props") ?? paths.propsPath;
      if (!existsSync(propsPath)) throw new Error(`${propsPath} is missing — run \`timeline\` first`);
      const frames = opt("--frames");
      if (frames) {
        const preview = path.join(outDir, "preview.mp4");
        await withRenderPublic(slug, outDir, async (publicDir) => {
          let committed = false;
          try {
            const renderTiming = renderVideoFile({ propsPath, output: preview, concurrency: opt("--concurrency"), frames, publicDir });
            await writeFileAtomic(path.join(outDir, "render-last.log"), `rendered ${preview} at ${new Date().toISOString()}\n`);
            committed = true;
            console.log("video:", preview);
            logTimings(slug, { remotion: renderTiming.remotionMs });
          } finally {
            if (!committed) await rm(preview, { force: true }).catch(() => {});
          }
        });
        return;
      }
      const output = path.join(outDir, "video.mp4");
      const props = parseVideoProps(JSON.parse(await readFile(propsPath, "utf8")), propsPath);
      const { remotionMs, post } = await renderFullVideo({
        slug,
        outDir,
        propsPath,
        output,
        concurrency: opt("--concurrency"),
        thumbnail: true,
        srt: toSrt(props.narration, props.fps),
      });
      await writeFileAtomic(path.join(outDir, "render-last.log"), `rendered ${output} at ${new Date().toISOString()}\n`);
      console.log("video:", output);
      logTimings(slug, {
        remotion: remotionMs,
        master: post.masterMs,
        thumbnail: post.thumbnailMs,
        srt: post.srtMs,
        flicker: post.flickerMs,
        post: post.postMs,
      });
      return;
    }

    if (cmd === "flicker") {
      const propsPath = opt("--props") ?? paths.propsPath;
      const videoPath = opt("--video") ?? path.join(paths.outDir, "video.mp4");
      await checkFlicker(videoPath, propsPath);
      return;
    }

    if (cmd === "build") {
      const manifestPath = opt("--manifest");
      if (!hasFlag("--skip-validate")) {
        const script = await loadScript("content", slug);
        if (script.kind !== "project" && !isValidationFresh(paths)) {
          console.log("[validate] validation.json is missing or stale — running validate");
          const v = await validateJava({ slug, contentDir: "content", runnerDir: "runner" });
          console.log("JDK:", v.jdkHome);
          console.log("RED  :", JSON.stringify(v.red.summary), "exit", v.red.exitCode);
          console.log("GREEN:", JSON.stringify(v.green.summary), "exit", v.green.exitCode);
          console.log("OK:", v.ok, v.problems);
          if (!v.ok) throw new Error(`validation failed: ${v.problems.join("; ")}`);
        }
      }
      if (!hasFlag("--skip-voice")) {
        const cfg = await loadVoiceConfig(opt("--config") ?? process.env.VOICE_CONFIG ?? "voice.json");
        console.log(`[voice] engine=${cfg.engine} label=${cfg.label}`);
        await runVoice({ slug, config: cfg, manifestPath });
      }
      emitProgress(slug, "timeline", { phase: "build" });
      const result = await buildTimeline({ slug, manifestPath });
      const noRender = hasFlag("--no-render");
      const artifacts = await writeTimelineArtifacts(result, { slug, writeSrt: noRender });
      const outDir = paths.outDir;
      await writePackageExtras({ slug, propsPath: artifacts.propsPath, outDir });
      emitProgress(slug, "timeline", { phase: "done", done: 1, total: 1 });
      console.log(`timeline: ${result.props.totalFrames} frames = ${(result.props.totalFrames / result.props.fps).toFixed(1)}s`);
      if (noRender) return;
      await mkdir(outDir, { recursive: true });
      const output = path.join(outDir, "video.mp4");
      const { remotionMs, post } = await renderFullVideo({
        slug,
        outDir,
        propsPath: artifacts.propsPath,
        output,
        concurrency: opt("--concurrency"),
        thumbnail: true,
        srt: toSrt(result.props.narration, result.props.fps),
      });
      console.log("video:", output);
      logTimings(slug, {
        remotion: remotionMs,
        master: post.masterMs,
        thumbnail: post.thumbnailMs,
        flicker: post.flickerMs,
        post: post.postMs,
      });
      return;
    }

    if (cmd === "variant") {
      const configPath = opt("--config") ?? process.env.VOICE_CONFIG;
      if (!configPath) throw new Error("variant requires --config <voice-config.json> or VOICE_CONFIG");
      const cfg = await loadVoiceConfig(configPath);
      const label = sanitizeLabel(opt("--label") ?? cfg.label);
      const manifestPath = paths.variantManifestPath(label);
      const propsPath = paths.variantPropsPath(label);
      const outDir = paths.variantOutDir(label);
      await mkdir(outDir, { recursive: true });
      console.log(`[variant] ${label}: engine=${cfg.engine} config=${configPath}`);
      await runVoice({ slug, config: cfg, manifestPath });
      emitProgress(slug, "timeline", { phase: "build" });
      const result = await buildTimeline({ slug, manifestPath });
      const noRender = hasFlag("--no-render");
      await writeTimelineArtifacts(result, {
        slug,
        outDir,
        propsOut: propsPath,
        timelineOut: path.join(outDir, "timeline.json"),
        writeSrt: noRender,
      });
      await writePackageExtras({ slug, propsPath, outDir });
      emitProgress(slug, "timeline", { phase: "done", done: 1, total: 1 });
      console.log(`[variant] ${label}: timeline ${result.props.totalFrames} frames = ${(result.props.totalFrames / result.props.fps).toFixed(1)}s`);
      if (noRender) return;
      const output = path.join(outDir, "video.mp4");
      const { remotionMs, post } = await renderFullVideo({
        slug,
        outDir,
        propsPath,
        output,
        concurrency: opt("--concurrency"),
        thumbnail: false,
        srt: toSrt(result.props.narration, result.props.fps),
      });
      console.log(`[variant] ${label}: video ${output}`);
      logTimings(slug, {
        remotion: remotionMs,
        master: post.masterMs,
        flicker: post.flickerMs,
        post: post.postMs,
      });
      return;
    }

    usage();
  }
}

main().catch((e) => {
  const err = e instanceof Error ? e : new Error(String(e));
  const mem = process.memoryUsage();
  logSync(
    `[fatal] ${new Date().toISOString()} pid=${process.pid} argv=${JSON.stringify(process.argv.slice(2))} rss=${Math.round(mem.rss / 1048576)}MB heap=${Math.round(mem.heapUsed / 1048576)}MB\n${err.stack ?? err.message}`,
    2,
  );
  process.exit(1);
});
