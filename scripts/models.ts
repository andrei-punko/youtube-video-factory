// Check or download the local model folders required by the voice/alignment pipeline.
// Usage:
//   npm run models:check      — verify required folders/files under models/
//   npm run models:download   — download missing models via Hugging Face CLI from .venv
//   npm run models:download -- --force  — re-download all models
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { venvPython } from "../src/paths.js";

type ModelSpec = {
  name: string;
  repo: string;
  /** Files (relative to models/<name>) that must exist for the model to be usable. */
  required: string[];
  size: string;
};

export const MODELS: ModelSpec[] = [
  {
    name: "Qwen3-TTS-Tokenizer-12Hz",
    repo: "Qwen/Qwen3-TTS-Tokenizer-12Hz",
    required: ["config.json", "model.safetensors"],
    size: "~0.6 GB",
  },
  {
    name: "Qwen3-TTS-12Hz-1.7B-Base",
    repo: "Qwen/Qwen3-TTS-12Hz-1.7B-Base",
    required: ["config.json", "model.safetensors", "speech_tokenizer/model.safetensors"],
    size: "~4.6 GB",
  },
  {
    name: "Qwen3-TTS-12Hz-1.7B-CustomVoice",
    repo: "Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice",
    required: ["config.json", "model.safetensors", "speech_tokenizer/model.safetensors"],
    size: "~4.6 GB",
  },
  {
    name: "whisper-large-v3",
    repo: "Systran/faster-whisper-large-v3",
    required: ["config.json", "model.bin", "tokenizer.json", "vocabulary.json"],
    size: "~2.9 GB",
  },
];

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODELS_DIR = path.join(ROOT, "models");

function modelDir(spec: ModelSpec): string {
  return path.join(MODELS_DIR, spec.name);
}

function missingFiles(spec: ModelSpec): string[] {
  const dir = modelDir(spec);
  return spec.required.filter((file) => !existsSync(path.join(dir, file)));
}

function printStatus(spec: ModelSpec, missing: string[]): void {
  const rel = path.relative(ROOT, modelDir(spec)).replace(/\\/g, "/");
  if (missing.length === 0) {
    console.log(`[models:check] OK      ${rel}`);
  } else {
    console.log(`[models:check] MISSING ${rel} (${missing.join(", ")})`);
  }
}

function checkModels(): boolean {
  let ok = true;
  for (const spec of MODELS) {
    const missing = missingFiles(spec);
    printStatus(spec, missing);
    if (missing.length > 0) ok = false;
  }
  if (!ok) {
    console.error("[models:check] some models are missing. Run `npm run models:download` (and check the Python venv setup).");
  }
  return ok;
}

function downloadModels(force: boolean): boolean {
  const python = venvPython();
  if (!existsSync(python)) {
    console.error(
      `[models:download] Python venv interpreter not found: ${python}\n` +
        "Create .venv and install requirements.txt first (see docs/SETUP_LINUX.md or docs/SETUP_WINDOWS.md).",
    );
    return false;
  }

  let failed = false;
  for (const spec of MODELS) {
    const missing = missingFiles(spec);
    if (missing.length === 0 && !force) {
      console.log(`[models:download] already present: models/${spec.name}`);
      continue;
    }
    const target = modelDir(spec);
    console.log(`[models:download] downloading ${spec.repo} -> models/${spec.name} (${spec.size})`);
    const res = spawnSync(
      python,
      ["-m", "huggingface_hub.commands.huggingface_cli", "download", spec.repo, "--local-dir", target],
      { cwd: ROOT, stdio: "inherit", env: process.env },
    );
    if (res.error) {
      console.error(`[models:download] failed to start download for ${spec.name}: ${res.error.message}`);
      failed = true;
      continue;
    }
    if (res.status !== 0) {
      console.error(`[models:download] download failed for ${spec.name} (exit code ${res.status}).`);
      failed = true;
      continue;
    }
    const stillMissing = missingFiles(spec);
    if (stillMissing.length > 0) {
      console.error(`[models:download] ${spec.name} is still incomplete after download: ${stillMissing.join(", ")}`);
      failed = true;
    }
  }

  if (failed) return false;
  return checkModels();
}

export function main(argv = process.argv.slice(2)): number {
  const knownArgs = new Set(["--check", "--download", "--force"]);
  for (const arg of argv) {
    if (!knownArgs.has(arg)) {
      console.error(`[models] unknown argument: ${arg}`);
      console.error("Usage: tsx scripts/models.ts [--check | --download [--force]]");
      return 2;
    }
  }
  if (argv.includes("--download")) return downloadModels(argv.includes("--force")) ? 0 : 1;
  return checkModels() ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exit(main());
}
