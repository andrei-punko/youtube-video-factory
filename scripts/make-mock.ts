/** Build a fake audio manifest for layout previews: same script, fixed 4s segments, one reusable mp3. */
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { ScriptSchema, AudioManifestSchema, type AudioManifest } from "../src/schemas.js";
import { buildTimeline, writeTimelineArtifacts } from "../src/timeline/build.js";

const slug = "mock";
await mkdir(`content/${slug}/audio`, { recursive: true });
await mkdir(`public/audio/${slug}`, { recursive: true });
const raw = JSON.parse(await readFile(`content/two-sum/script.json`, "utf8")) as Record<string, unknown>;
raw.slug = slug;
await writeFile(`content/${slug}/script.json`, `${JSON.stringify(raw, null, 2)}\n`);
await cp("content/two-sum/Solution.java", `content/${slug}/Solution.java`);
await cp("content/two-sum/SolutionTest.java", `content/${slug}/SolutionTest.java`);
await cp("content/two-sum/validation.json", `content/${slug}/validation.json`);
await cp("voice/stock/dmitry-edge.mp3", `public/audio/${slug}/sample.mp3`);

const script = ScriptSchema.parse(raw);
const dur = 4000;
const segments: AudioManifest["segments"] = {};
for (const scene of script.scenes) {
  for (const seg of scene.segments) {
    const parts = seg.text.split(/\s+/);
    const weights = parts.map((w) => Math.max(2, w.length));
    const total = weights.reduce((a, b) => a + b, 0);
    let t = 0;
    const words = parts.map((w, i) => {
      const d = (weights[i]! / total) * (dur - 150);
      const startMs = Math.round(t);
      t += d;
      return { text: w, startMs, endMs: Math.round(t) };
    });
    segments[seg.id] = { id: seg.id, text: seg.text, file: `audio/${slug}/sample.mp3`, durationMs: dur, words };
  }
}
const manifest: AudioManifest = { slug, engine: "mock", voice: "mock", segments };
AudioManifestSchema.parse(manifest);
await writeFile(`content/${slug}/audio/manifest.json`, JSON.stringify(manifest, null, 2));

const result = await buildTimeline({ slug });
const artifacts = await writeTimelineArtifacts(result, { slug });
console.log("mock timeline:", result.props.totalFrames, "frames", (result.props.totalFrames / 30).toFixed(1), "s");
for (const s of result.props.scenes) {
  console.log(`${s.id.padEnd(12)} start=${String(s.startFrame).padStart(6)} dur=${String(s.durationFrames).padStart(5)} mid=${s.startFrame + Math.floor(s.durationFrames / 2)}`);
}
console.log(artifacts);
