/**
 * Render one Remotion still per scene type using fake silent audio (no TTS/GPU/models).
 * Catches Remotion bundle/component/type errors on CI before a full render.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadScript } from "../src/content/script.js";
import { parseVideoProps } from "../src/props-schema.js";
import { buildTimeline } from "../src/timeline/build.js";
import { collectSegments, spreadWords } from "../src/voice/tts.js";

const REMOTION_CLI = path.join("node_modules", "@remotion", "cli", "remotion-cli.js");
const SMOKE_AUDIO = path.join("public", "audio", "smoke", "silence.mp3");
const SLUGS = ["two-sum", "project-overview"];
const DURATION_MS = 2000;

function makeSilence(): void {
  mkdirSync(path.dirname(SMOKE_AUDIO), { recursive: true });
  const res = spawnSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "0.2", "-codec:a", "libmp3lame", SMOKE_AUDIO],
    { encoding: "utf8" },
  );
  if (res.status !== 0) throw new Error(`ffmpeg failed to create smoke audio: ${res.stderr}`);
}

async function main(): Promise<void> {
  const work = mkdtempSync(path.join(os.tmpdir(), "yvf-smoke-"));
  let createdAudio = false;
  try {
    makeSilence();
    createdAudio = true;
    const renderedTypes = new Set<string>();
    for (const slug of SLUGS) {
      const script = await loadScript("content", slug);
      const segments = collectSegments(script);
      const manifest = {
        slug,
        engine: "smoke",
        voice: "smoke",
        segments: Object.fromEntries(
          segments.map((s) => [
            s.id,
            { id: s.id, text: s.text, file: "audio/smoke/silence.mp3", durationMs: DURATION_MS, words: spreadWords(s.text, DURATION_MS) },
          ]),
        ),
      };
      const manifestPath = path.join(work, `${slug}-manifest.json`);
      writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");
      const result = await buildTimeline({ slug, manifestPath });
      parseVideoProps(result.props, `${slug} timeline`);
      const propsPath = path.join(work, `${slug}-props.json`);
      writeFileSync(propsPath, JSON.stringify(result.props), "utf8");
      for (const scene of result.props.scenes) {
        if (renderedTypes.has(scene.type)) continue;
        renderedTypes.add(scene.type);
        const frame = scene.startFrame + Math.max(0, Math.floor(scene.durationFrames * 0.5));
        const out = path.join(work, `${scene.type}.png`);
        const res = spawnSync(
          process.execPath,
          [REMOTION_CLI, "still", "remotion/index.tsx", "TddVideo", out, `--frame=${frame}`, `--props=${propsPath}`, "--overwrite"],
          { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
        );
        if (res.status !== 0) {
          throw new Error(`remotion still failed for ${slug}/${scene.type} (frame ${frame}):\n${res.stdout}\n${res.stderr}`);
        }
        console.log(`[smoke] ${slug}: ${scene.type} frame ${frame} OK`);
      }
    }
    console.log(`[smoke] rendered ${renderedTypes.size} scene type(s): ${[...renderedTypes].join(", ")}`);
  } finally {
    if (createdAudio) rmSync(path.join("public", "audio", "smoke"), { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
