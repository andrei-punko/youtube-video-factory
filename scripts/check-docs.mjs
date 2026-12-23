// Checks relative markdown links and heading anchors across the repository docs.
// Usage: node scripts/check-docs.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".venv",
  "content",
  "out",
  "models",
  "public",
  "logs",
  "runner",
]);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function stripCodeBlocks(text) {
  // Replace fenced code blocks with blank lines, keeping line numbers stable.
  return text.replace(/^```[\s\S]*?^```/gm, (m) => m.replace(/[^\n]/g, ""));
}

function githubSlug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function collectAnchors(text) {
  const anchors = new Map();
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const base = githubSlug(m[2]);
    const seen = anchors.get(base) ?? 0;
    anchors.set(base, seen + 1);
    const slug = seen === 0 ? base : `${base}-${seen}`;
    anchors.set(slug, 1);
  }
  return anchors;
}

const files = walk(ROOT).sort();
const parsed = new Map();
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  parsed.set(file, { text: stripCodeBlocks(text), raw: text });
}

const errors = [];
let linkCount = 0;

for (const file of files) {
  const { text } = parsed.get(file);
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const lines = text.split(/\r?\n/);

  const checkInlinePaths = path.basename(file) !== "CODEBASE_REVIEW.md";
  // Java harness paths exist only inside generated Maven work dirs (runner/work/<slug>/src/main/java).
  const INLINE_PATH_EXCEPTIONS = new Set(["src/main/java"]);
  lines.forEach((line, idx) => {
    if (checkInlinePaths) {
      for (const m of line.matchAll(/`([^`\n]+)`/g)) {
        const token = m[1].trim().replace(/:\d+(?:[–-]\d+)?$/, "");
        if (!/^(src|scripts|remotion|docs|tests|\.github)\//.test(token)) continue;
        if (INLINE_PATH_EXCEPTIONS.has(token)) continue;
        if (/[*<>{}()[\]\s|]/.test(token)) continue;
        if (!fs.existsSync(path.resolve(ROOT, token))) {
          errors.push(`${rel}:${idx + 1}: inline path not found -> ${token}`);
        }
      }
    }
    for (const m of line.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
      const raw = m[1].trim().replace(/^<|>$/g, "");
      const target = raw.split(/\s+/)[0];
      if (!target) continue;
      if (/^(?:https?:|mailto:|tel:|data:|\/\/)/i.test(target)) continue;

      linkCount++;
      const hashAt = target.indexOf("#");
      const pathPart = hashAt >= 0 ? target.slice(0, hashAt) : target;
      const anchor = hashAt >= 0 ? target.slice(hashAt + 1) : "";
      let decodedPath = pathPart;
      try {
        decodedPath = decodeURIComponent(pathPart);
      } catch {
        // keep raw path
      }

      let targetFile = file;
      if (decodedPath) {
        targetFile = path.resolve(path.dirname(file), decodedPath);
        if (!fs.existsSync(targetFile)) {
          errors.push(`${rel}:${idx + 1}: missing file -> ${raw}`);
          continue;
        }
        if (fs.statSync(targetFile).isDirectory()) continue;
      }

      if (!anchor) continue;
      if (!targetFile.toLowerCase().endsWith(".md")) continue;
      let targetParsed = parsed.get(targetFile);
      if (!targetParsed) {
        const targetText = fs.readFileSync(targetFile, "utf8");
        targetParsed = { text: stripCodeBlocks(targetText), raw: targetText };
        parsed.set(targetFile, targetParsed);
      }
      const anchors = collectAnchors(targetParsed.raw);
      if (!anchors.has(anchor)) {
        errors.push(`${rel}:${idx + 1}: bad anchor -> ${raw}`);
      }
    }
  });
}

if (errors.length > 0) {
  console.error(`check-docs: ${errors.length} problem(s)`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
} else {
  console.log(`check-docs: OK (${files.length} markdown files, ${linkCount} relative links)`);
}
