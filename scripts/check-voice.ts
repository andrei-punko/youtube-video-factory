/** QA report for a synthesized voice manifest: durations + Whisper WER per segment. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const slug = process.argv[2] ?? "two-sum";
const dir = path.join("content", slug, "audio");
const manifestPath = process.argv[3] ?? path.join(dir, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
  engine: string;
  voice: string;
  segments: Record<string, { id: string; text: string; hash?: string; file: string; durationMs: number; words: unknown[] }>;
};

type Align = { expected?: string; recognized?: string; wer?: number; words?: { text: string; startMs: number; endMs: number }[]; alignMs?: number };
const alignDir = path.join(dir, "align");
const aligns = new Map<string, Align>();
if (existsSync(alignDir)) {
  for (const f of readdirSync(alignDir)) {
    if (!f.endsWith(".json") || f.endsWith(".words.json") || f.endsWith(".guarded.json")) continue;
    const a = JSON.parse(readFileSync(path.join(alignDir, f), "utf8")) as Align;
    if (a.expected) aligns.set(a.expected, a);
    if (a.expected && !aligns.has(normalize(a.expected))) aligns.set(normalize(a.expected), a);
  }
}
function normalize(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

const segs = Object.values(manifest.segments);
const totalMs = segs.reduce((a, s) => a + s.durationMs, 0);
console.log(`voice: ${manifest.engine} / ${manifest.voice}`);
console.log(`segments: ${segs.length}, speech: ${(totalMs / 1000).toFixed(1)}s (${Math.floor(totalMs / 60000)}m ${Math.round((totalMs % 60000) / 1000)}s)`);

const rows: { id: string; dur: number; wer: number | null; text: string; recognized?: string }[] = [];
for (const s of segs) {
  const a = (s.hash ? aligns.get(s.hash) : undefined) ?? aligns.get(normalize(s.text));
  rows.push({ id: s.id, dur: s.durationMs / 1000, wer: a?.wer ?? null, text: s.text, recognized: a?.recognized });
}
const flagged = rows.filter((r) => r.wer === null || r.wer > 0.12);
console.log(`WER available: ${rows.filter((r) => r.wer !== null).length}/${rows.length}; flagged (WER > 0.12 or missing): ${flagged.length}`);
const worst = [...rows].filter((r) => r.wer !== null).sort((a, b) => (b.wer ?? 0) - (a.wer ?? 0)).slice(0, 10);
console.log("worst WER:");
for (const r of worst) console.log(`  ${r.id.padEnd(8)} wer=${r.wer} dur=${r.dur.toFixed(1)}s  ${r.text.slice(0, 70)}`);
for (const r of flagged) {
  console.log(`\nFLAG ${r.id} (wer=${r.wer}, ${r.dur.toFixed(1)}s)\n  expected: ${r.text}\n  heard   : ${r.recognized ?? "(no alignment)"}`);
}
