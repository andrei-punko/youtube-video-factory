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
const SMOKE_AUDIO = path.join("public", "audio", "smoke", "silence.wav");
const SLUGS = ["two-sum", "project-overview"];
const DURATION_MS = 2000;

/** Write a tiny silent PCM WAV in pure Node (no ffmpeg needed on CI). */
function makeSilence(): void {
  mkdirSync(path.dirname(SMOKE_AUDIO), { recursive: true });
  const sampleRate = 44100;
  const channels = 1;
  const bits = 16;
  const samples = Math.round(0.2 * sampleRate);
  const dataSize = samples * channels * (bits / 8);
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * (bits / 8), 28);
  buf.writeUInt16LE(channels * (bits / 8), 32);
  buf.writeUInt16LE(bits, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  writeFileSync(SMOKE_AUDIO, buf);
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
            { id: s.id, text: s.text, file: "audio/smoke/silence.wav", durationMs: DURATION_MS, words: spreadWords(s.text, DURATION_MS) },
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
