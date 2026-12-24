import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Slugs are used as directory names, so keep them to lowercase ASCII letters, digits and hyphens. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function assertSlug(slug: string): string {
  if (!SLUG_RE.test(slug)) {
    throw new Error(`invalid slug "${slug}": expected lowercase letters, digits and hyphens (${SLUG_RE})`);
  }
  return slug;
}

/** Labels are used as file names (variants, voice tags); strip anything that could escape the directory. */
export function sanitizeLabel(label: string): string {
  const cleaned = label.replace(/[^A-Za-z0-9_.-]/g, "_").replace(/^\.+/, "_");
  return cleaned || "_";
}

/**
 * Interpreter of the project's virtualenv. Windows venvs keep it in Scripts/python.exe,
 * Linux/macOS in bin/python; VOICE_PYTHON overrides the lookup explicitly.
 */
export function venvPython(): string {
  if (process.env.VOICE_PYTHON) return process.env.VOICE_PYTHON;
  const candidates =
    process.platform === "win32"
      ? [path.join(".venv", "Scripts", "python.exe"), path.join(".venv", "Scripts", "python")]
      : [path.join(".venv", "bin", "python"), path.join(".venv", "bin", "python3")];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  if (process.env.VIRTUAL_ENV) {
    const fromEnv =
      process.platform === "win32"
        ? path.join(process.env.VIRTUAL_ENV, "Scripts", "python.exe")
        : path.join(process.env.VIRTUAL_ENV, "bin", "python");
    if (existsSync(fromEnv)) return fromEnv;
  }
  return candidates[0]!;
}

export type SlugPaths = {
  slug: string;
  contentRoot: string;
  scriptPath: string;
  problemPath: string;
  statementPath: string;
  validationPath: string;
  solutionPath: string;
  testPath: string;
  timelinePath: string;
  audioDir: string;
  rawDir: string;
  alignDir: string;
  audioJobsDir: string;
  manifestPath: string;
  variantManifestPath: (label: string) => string;
  publicAudioDir: string;
  propsPath: string;
  variantPropsDir: string;
  variantPropsPath: (label: string) => string;
  outDir: string;
  variantOutDir: (label: string) => string;
  runnerWorkDir: string;
  runnerRedDir: string;
  runnerGreenDir: string;
  logsDir: string;
  lockPath: string;
};

/**
 * Single source of truth for per-slug artifact paths. Everything that belongs to one slug lives under
 * its own slug directory, so different slugs can be processed in parallel without shared files.
 */
export function slugPaths(
  slugInput: string,
  opts: {
    contentBase?: string;
    publicBase?: string;
    outDir?: string;
    runnerBase?: string;
    logsBase?: string;
  } = {},
): SlugPaths {
  const slug = assertSlug(slugInput);
  const contentBase = opts.contentBase ?? "content";
  const publicBase = opts.publicBase ?? "public";
  const runnerBase = opts.runnerBase ?? "runner";
  const logsBase = opts.logsBase ?? "logs";
  const contentRoot = path.join(contentBase, slug);
  const audioDir = path.join(contentRoot, "audio");
  const propsDir = path.join(publicBase, "props");
  const propsRoot = path.join(propsDir, slug);
  const outDir = opts.outDir ?? path.join("out", slug);
  const runnerWorkDir = path.join(runnerBase, "work", slug);
  return {
    slug,
    contentRoot,
    scriptPath: path.join(contentRoot, "script.json"),
    problemPath: path.join(contentRoot, "problem.json"),
    statementPath: path.join(contentRoot, "statement.md"),
    validationPath: path.join(contentRoot, "validation.json"),
    solutionPath: path.join(contentRoot, "Solution.java"),
    testPath: path.join(contentRoot, "SolutionTest.java"),
    timelinePath: path.join(contentRoot, "timeline.json"),
    audioDir,
    rawDir: path.join(audioDir, "raw"),
    alignDir: path.join(audioDir, "align"),
    audioJobsDir: path.join(audioDir, "jobs"),
    manifestPath: path.join(audioDir, "manifest.json"),
    variantManifestPath: (label) => path.join(audioDir, "manifests", `${sanitizeLabel(label)}.json`),
    publicAudioDir: path.join(publicBase, "audio", slug),
    propsPath: path.join(propsDir, `${slug}.json`),
    variantPropsDir: propsRoot,
    variantPropsPath: (label) => path.join(propsRoot, `${sanitizeLabel(label)}.json`),
    outDir,
    variantOutDir: (label) => path.join(outDir, "variants", sanitizeLabel(label)),
    runnerWorkDir,
    runnerRedDir: path.join(runnerWorkDir, "red"),
    runnerGreenDir: path.join(runnerWorkDir, "green"),
    logsDir: path.join(logsBase, slug),
    lockPath: path.join(contentRoot, ".lock"),
  };
}

export async function renameWithRetry(from: string, to: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (e) {
      lastError = e;
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (!["EPERM", "EBUSY", "EACCES"].includes(code)) break;
      // Windows can briefly lock a freshly written/replaced file (indexer/antivirus).
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  throw lastError;
}

/** Write through a temp file in the same directory and rename, so readers never see a partial file. */
export async function writeFileAtomic(file: string, data: string | Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  try {
    await writeFile(tmp, data);
    await renameWithRetry(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

export async function copyFileAtomic(src: string, dest: string): Promise<void> {
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  try {
    await copyFile(src, tmp);
    await renameWithRetry(tmp, dest);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

export type SlugLock = { path: string; release: () => void };

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * One active mutating run per slug. A second process gets a clear error instead of racing on the
 * same content/<slug> directory. Locks left by a dead process are reclaimed automatically.
 */
export function acquireSlugLock(slug: string, opts: { contentBase?: string } = {}): SlugLock {
  const p = slugPaths(slug, { contentBase: opts.contentBase });
  mkdirSync(p.contentRoot, { recursive: true });
  const token = randomBytes(8).toString("hex");
  const payload = `${JSON.stringify({ pid: process.pid, at: new Date().toISOString(), token, argv: process.argv.slice(2) })}\n`;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      writeFileSync(p.lockPath, payload, { encoding: "utf8", flag: "wx" });
      let released = false;
      return {
        path: p.lockPath,
        release() {
          if (released) return;
          released = true;
          try {
            const current = readFileSync(p.lockPath, "utf8");
            const holder = JSON.parse(current) as { token?: string };
            // Only remove our own lock: if the file was replaced by another owner, leave it alone.
            if (holder.token !== token) return;
            unlinkSync(p.lockPath);
          } catch {
            // already removed by cleanup/manual intervention
          }
        },
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let raw: string;
      try {
        raw = readFileSync(p.lockPath, "utf8");
      } catch (readErr) {
        if ((readErr as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw readErr;
      }
      let holder: { pid?: number; at?: string } = {};
      let corrupt = false;
      try {
        holder = JSON.parse(raw) as { pid?: number; at?: string };
      } catch {
        corrupt = true;
      }
      if (corrupt) {
        // A freshly written lock can be observed mid-write; give the writer a moment before reclaiming.
        try {
          if (Date.now() - statSync(p.lockPath).mtimeMs < 1000) {
            throw new Error(`slug "${slug}" lock is being created or corrupt — ${p.lockPath}. Retry in a second.`);
          }
        } catch (statErr) {
          if ((statErr as NodeJS.ErrnoException).code === "ENOENT") continue;
          throw statErr;
        }
      } else if (holder.pid && isProcessAlive(holder.pid)) {
        throw new Error(
          `slug "${slug}" is already locked by pid ${holder.pid} (${holder.at ?? "unknown time"}) — ${p.lockPath}. ` +
            "Wait for that run to finish or remove the lock if the process is gone.",
        );
      }
      // Stale lock: remove it only if it has not changed since we read it (TOCTOU-safe reclaim).
      try {
        if (readFileSync(p.lockPath, "utf8") === raw) unlinkSync(p.lockPath);
      } catch {
        // raced with another reclaimer; the retry will either acquire or surface the new holder
      }
    }
  }
  throw new Error(`could not acquire slug lock for "${slug}": ${p.lockPath}`);
}
