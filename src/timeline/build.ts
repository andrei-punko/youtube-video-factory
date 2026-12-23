import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createHighlighter, type Highlighter } from "shiki";
import { javaStubFromSnippet } from "../fetch/leetcode.js";
import { loadScript } from "../content/script.js";
import { slugPaths, writeFileAtomic } from "../paths.js";
import { autoTerminalLineFrames } from "./timing.js";
import { AudioManifestSchema, type AudioManifest, type Scene, type SegmentAudio } from "../schemas.js";
import type { ValidationResult } from "../validate/java.js";
import type {
  Accent,
  Caption,
  ConceptSceneT,
  DiagramSceneT,
  DiagramStateT,
  CompareSceneT,
  FlowSceneT,
  SolutionSceneT,
  StatementSceneT,
  SummarySceneT,
  TerminalLineT,
  TerminalSceneT,
  TestsSceneT,
  TimelineScene,
  TimelineSegment,
  TitlePreview,
  TitleSceneT,
  TokenLine,
  VideoProps,
  WordFrame,
} from "../../remotion/types.js";

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

type Timing = { leadMs: number; gapMs: number; tailMs: number };

const TIMING: Record<string, Timing> = {
  title: { leadMs: 900, gapMs: 450, tailMs: 1300 },
  statement: { leadMs: 600, gapMs: 380, tailMs: 900 },
  concept: { leadMs: 600, gapMs: 380, tailMs: 950 },
  diagram: { leadMs: 650, gapMs: 430, tailMs: 2200 },
  flow: { leadMs: 650, gapMs: 400, tailMs: 1700 },
  compare: { leadMs: 650, gapMs: 400, tailMs: 1900 },
  tests: { leadMs: 700, gapMs: 380, tailMs: 1000 },
  terminal: { leadMs: 800, gapMs: 450, tailMs: 1300 },
  solution: { leadMs: 700, gapMs: 450, tailMs: 1000 },
  summary: { leadMs: 750, gapMs: 450, tailMs: 1700 },
};

// Code typing sync: a test block / solution block starts typing this many ms before its narration
// segment starts, and finishes when this fraction of the segment has elapsed (slightly before speech ends).
const TYPE_LEAD_MS = Number(process.env.TYPE_LEAD_MS ?? 500);
const TYPE_END_FRACTION = Number(process.env.TYPE_END_FRACTION ?? 0.93);
const TYPE_MIN_FRAMES = 8;

const SECTION_LABELS: Record<string, string> = {
  title: "Введение",
  statement: "Условие",
  naive: "Теория",
  idea: "Алгоритм",
  invariant: "Сложность",
  tests: "Тесты",
  red: "RED",
  solution: "Решение",
  walkthrough: "Трассировка",
  green: "GREEN",
  summary: "Итоги",
};

const SHIKI_THEME = "github-dark-default";

function msToFrames(ms: number, fps: number): number {
  return Math.round((ms * fps) / 1000);
}

function ceilFrames(ms: number, fps: number): number {
  return Math.ceil((ms * fps) / 1000);
}

async function tokenizeJava(highlighter: Highlighter, code: string): Promise<TokenLine[]> {
  const res = highlighter.codeToTokens(code, { lang: "java", theme: SHIKI_THEME });
  return res.tokens.map((line) => line.map((t) => ({ content: t.content, color: t.color, fontStyle: t.fontStyle })));
}

function joinCaptionText(words: WordFrame[]): string {
  return words
    .map((w) => w.text)
    .join(" ")
    .replace(/\s+([,.!?;:…])/g, "$1")
    .replace(/\s+-/g, "-")
    .replace(/^[—–-]\s*/, "— ");
}

/** Group word timings into short readable caption cards for the bottom overlay. */
function buildCaptions(seg: SegmentAudio, startFrame: number, durationFrames: number, fps: number): { words: WordFrame[]; captions: Caption[] } {
  const segEnd = startFrame + durationFrames;
  const rawWords: WordFrame[] = seg.words
    .map((w) => {
      const s = startFrame + msToFrames(w.startMs, fps);
      const e = Math.min(segEnd, startFrame + msToFrames(w.endMs, fps));
      return { text: w.text.trim(), startFrame: Math.max(startFrame, s), endFrame: Math.max(Math.max(startFrame, s) + 1, e) };
    })
    .filter((w) => w.text.length > 0);

  // Whisper often splits hyphenated words into "хэш" + "-таблице". Glue such clitics back so a caption
  // never breaks inside "хэш-таблице" and subtitles never show a dangling "-таблице".
  const words: WordFrame[] = [];
  for (const w of rawWords) {
    if (words.length > 0 && /^-[^\s-]/.test(w.text)) {
      const prev = words[words.length - 1]!;
      prev.text = prev.text + w.text;
      prev.endFrame = Math.max(prev.endFrame, w.endFrame);
    } else {
      words.push({ ...w });
    }
  }

  const groups: WordFrame[][] = [];
  let cur: WordFrame[] = [];
  const flush = () => {
    if (cur.length) groups.push(cur);
    cur = [];
  };
  for (const w of words) {
    const candidateLen = joinCaptionText([...cur, w]).length;
    if (cur.length && (candidateLen > 46 || cur.length >= 8)) flush();
    cur.push(w);
    if (/[.!?…]$/.test(w.text) && cur.length >= 2) flush();
  }
  flush();

  const starts = groups.map((g) => Math.max(startFrame, g[0]!.startFrame - 2));
  const captions: Caption[] = groups.map((g, i) => {
    const start = starts[i]!;
    const nextStart = i + 1 < groups.length ? starts[i + 1]! : segEnd;
    const end = Math.min(segEnd, nextStart, g[g.length - 1]!.endFrame + 8);
    return { text: joinCaptionText(g), startFrame: start, endFrame: Math.max(start + 1, end), words: g };
  });
  return { words, captions };
}

type ResolvedSegment = { seg: TimelineSegment; sceneIndex: number };

const GRADLE_FAIL_RE = /^\[ERROR\]\s+([\w$]+)\.([\w$]+)\s+--\s+Time elapsed:.*<<<\s+(ERROR|FAILURE)!/;
type GradleFailure = { className: string; method: string; kind: string; error: string };

function cleanJavaMessage(line: string): string {
  const cleaned = line
    .replace(
      /\b(?:java\.lang\.|java\.util\.|javax\.|jdk\.|sun\.|org\.opentest4j\.|org\.junit\.(?:jupiter\.api\.)?|org\.hamcrest\.|org\.assertj\.[\w.]+\.|org\.mockito\.[\w.]+\.)/g,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 150 ? cleaned.slice(0, 147).trimEnd() + "…" : cleaned;
}

/** Parse the real Maven surefire output into per-test failures (test class, method, exception message). */
function parseGradleFailures(validation: ValidationResult): GradleFailure[] {
  const lines = validation.red.output.split(/\r?\n/);
  const failures: GradleFailure[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.trim().match(GRADLE_FAIL_RE);
    if (!m) continue;
    let error = "";
    for (let j = i + 1; j < lines.length; j++) {
      const raw = lines[j]!.trim();
      if (!raw) continue;
      if (/^\[(ERROR|INFO|WARNING)\]/.test(raw)) break;
      if (!/^at\s/.test(raw)) {
        error = raw;
        break;
      }
    }
    if (!error) {
      error = m[3] === "ERROR" ? "java.lang.UnsupportedOperationException: not implemented yet" : "org.opentest4j.AssertionFailedError";
    }
    failures.push({ className: m[1]!, method: m[2]!, kind: m[3]!, error: cleanJavaMessage(error) });
  }
  return failures;
}

function terminalMethodName(name: string): string {
  return name.includes("(") || name.includes("[") ? name : `${name}()`;
}

/** Gradle-style console lines derived from the real validation.json run (the test harness itself is Maven/JUnit). */
export function autoTerminalLines(phase: "red" | "green", validation: ValidationResult): TerminalLineT[] {
  if (phase === "green") {
    const s = validation.green.summary!;
    const passed = Math.max(0, s.run - s.skipped);
    const lines: TerminalLineT[] = [{ text: "> Task :test", tone: "cyan" }];
    const greenTests = validation.green.tests;
    if (greenTests?.length) {
      for (const t of greenTests) {
        if (t.status === "skipped") continue;
        const ok = t.status === "passed";
        lines.push({ text: `${t.className} > ${terminalMethodName(t.name)} ${ok ? "PASSED" : "FAILED"}`, tone: ok ? "green" : "red" });
        if (!ok && t.message) lines.push({ text: `    ${cleanJavaMessage(t.message)}`, tone: "red" });
      }
    } else {
      // Older validation.json without per-test results: parse RED stdout failures as the test list.
      const tests = parseGradleFailures(validation);
      if (tests.length === s.run) {
        for (const t of tests) lines.push({ text: `${t.className} > ${t.method}() PASSED`, tone: "green" });
      } else {
        lines.push({ text: `${validation.testClass ?? "SolutionTest"} > tests PASSED`, tone: "green" });
      }
    }
    lines.push({ text: `${s.run} tests completed, ${passed} passed${s.skipped ? `, ${s.skipped} skipped` : ""}`, tone: "bold" });
    lines.push({ text: "BUILD SUCCESSFUL", tone: "green" });
    return lines;
  }
  const s = validation.red.summary!;
  const failed = s.failures + s.errors;
  const lines: TerminalLineT[] = [{ text: "> Task :test FAILED", tone: "red" }];
  const redTests = validation.red.tests;
  if (redTests?.length) {
    for (const t of redTests) {
      if (t.status !== "failed" && t.status !== "error") continue;
      lines.push({ text: `${t.className} > ${terminalMethodName(t.name)} FAILED`, tone: "red" });
      if (t.message) lines.push({ text: `    ${cleanJavaMessage(t.message)}`, tone: "red" });
    }
  } else {
    const tests = parseGradleFailures(validation);
    if (tests.length) {
      for (const t of tests) {
        lines.push({ text: `${t.className} > ${t.method}() FAILED`, tone: "red" });
        lines.push({ text: `    ${t.error}`, tone: "red" });
      }
    } else {
      // Do not invent an exception line: without per-test data only the summary is known.
      lines.push({ text: `${validation.testClass ?? "SolutionTest"} > tests FAILED`, tone: "red" });
    }
  }
  lines.push({ text: `${s.run} tests completed, ${failed} failed`, tone: "bold" });
  lines.push({ text: "BUILD FAILED", tone: "red" });
  return lines;
}

/** Title card preview is derived from the final state of the `idea` diagram (output/array + vars «ответ»/«target» + map/set) and the initial state (source inputs). */
function deriveTitlePreview(script: { scenes: Scene[] }): TitlePreview | undefined {
  const idea =
    script.scenes.find((s) => s.type === "diagram" && s.id === "idea") ??
    script.scenes.find((s) => s.type === "diagram" && !s.code);
  if (!idea || idea.type !== "diagram") return undefined;
  const last = idea.states[idea.states.length - 1];
  const first = idea.states[0];
  if (!last || !first) return undefined;
  const visual = last.array ?? last.linkedList;
  const grid = last.grid;
  if (!visual && !grid) return undefined;
  const vars = last.vars ?? [];
  const answer = vars.find((v) => /^(ответ|answer|result)$/i.test(v.label.trim()));
  const target = vars.find((v) => /^(target|цель)$/i.test(v.label.trim()));
  const entries = last.map ?? [];
  const lastEntry = entries[entries.length - 1];
  const note =
    !grid && last.mapTitle && lastEntry
      ? { label: last.mapTitle, value: `${lastEntry.key} → ${lastEntry.value}` }
      : last.set
        ? { label: last.set.title ?? "seen", value: `{ ${last.set.values.join(", ")} }` }
        : undefined;
  const arrayLabel = grid ? grid.title ?? "grid" : last.array ? idea.arrayLabel ?? "nums" : last.linkedList?.title ?? "list";
  // Source inputs present in the first state's vars (source linked lists, the second input array, ...).
  const inputs = (first.vars ?? [])
    .filter((v) => {
      const label = v.label.trim();
      if (label === arrayLabel) return false;
      if (!/^(nums?\d*|list\d+|l\d+)$/i.test(label)) return false;
      return /[\[→]/.test(v.value);
    })
    .map((v) => ({ label: v.label.trim(), value: v.value.trim(), accent: v.accent as Accent | undefined }));
  const mainText = visual ? `[${visual.values.join(", ")}]` : undefined;
  const result = answer?.value && answer.value !== mainText ? answer.value : undefined;
  return {
    arrayLabel,
    values: visual?.values ?? [],
    highlights: visual?.highlights ?? [],
    badge: target ? `${target.label} = ${target.value}` : undefined,
    note,
    result,
    inputs: inputs.length ? inputs : undefined,
    grid: grid ? { cells: grid.cells, highlights: grid.highlights } : undefined,
  };
}

export type BuildResult = { props: VideoProps; manifest: AudioManifest };

export async function buildTimeline(opts: {
  slug: string;
  contentDir?: string;
  publicDir?: string;
  fps?: number;
  /** Defaults to content/<slug>/audio/manifest.json; variants pass their own manifest. */
  manifestPath?: string;
}): Promise<BuildResult> {
  const contentDir = opts.contentDir ?? "content";
  const fps = opts.fps ?? FPS;
  const paths = slugPaths(opts.slug, { contentBase: contentDir });
  const script = await loadScript(contentDir, paths.slug);
  const manifestPath = opts.manifestPath ?? paths.manifestPath;
  const manifest = AudioManifestSchema.parse(JSON.parse(await readFile(manifestPath, "utf8")));
  const validationPath = paths.validationPath;
  const validation: ValidationResult | null = existsSync(validationPath)
    ? (JSON.parse(await readFile(validationPath, "utf8")) as ValidationResult)
    : null;

  const highlighter = await createHighlighter({ themes: [SHIKI_THEME], langs: ["java"] });
  const scenes: TimelineScene[] = [];
  const narration: TimelineSegment[] = [];
  let cursorFrame = 0;

  try {
    for (let si = 0; si < script.scenes.length; si++) {
      const scene: Scene = script.scenes[si]!;
      const t = TIMING[scene.type] ?? { leadMs: 600, gapMs: 400, tailMs: 1000 };
      const sceneStart = cursorFrame;
      const leadF = msToFrames(t.leadMs, fps);
      const gapF = msToFrames(t.gapMs, fps);
      const tailF = msToFrames(t.tailMs, fps);

      const sceneSegments: TimelineSegment[] = [];
      let segCursor = sceneStart + leadF;
      scene.segments.forEach((s, i) => {
        const audio = manifest.segments[s.id];
        if (!audio) throw new Error(`audio manifest has no segment "${s.id}" (run voice first)`);
        const durationFrames = ceilFrames(audio.durationMs, fps);
        const startFrame = segCursor;
        const { words, captions } = buildCaptions(audio, startFrame, durationFrames, fps);
        const seg: TimelineSegment = {
          id: s.id,
          sceneId: scene.id ?? `scene-${si + 1}`,
          text: s.text,
          audio: audio.file,
          startFrame,
          durationFrames,
          words,
          captions,
        };
        sceneSegments.push(seg);
        narration.push(seg);
        segCursor = startFrame + durationFrames + (i < scene.segments.length - 1 ? gapF : 0);
      });
      const sceneEnd = segCursor + tailF;
      cursorFrame = sceneEnd;
      const sceneId = scene.id ?? `scene-${si + 1}`;
      const segById = new Map(sceneSegments.map((s) => [s.id, s]));
      const firstSeg = sceneSegments[0]!;
      const segStart = (id: string | undefined): number => {
        if (!id) return firstSeg.startFrame;
        const s = segById.get(id);
        if (!s) throw new Error(`${sceneId}: unknown segment "${id}"`);
        return s.startFrame;
      };
      const base = {
        id: sceneId,
        startFrame: sceneStart,
        durationFrames: sceneEnd - sceneStart,
        sectionLabel: scene.sectionLabel ?? SECTION_LABELS[sceneId] ?? sceneId,
        segments: sceneSegments,
      };
      const lastSeg = sceneSegments[sceneSegments.length - 1]!;

      switch (scene.type) {
        case "title": {
          const out: TitleSceneT = {
            ...base,
            type: "title",
            subtitle: scene.subtitle,
            badge: scene.badge,
            chips: scene.chips.map((c) => ({ text: c.text, accent: (c.accent ?? "violet") as Accent })),
            preview: deriveTitlePreview(script),
          };
          scenes.push(out);
          break;
        }
        case "statement": {
          const out: StatementSceneT = {
            ...base,
            type: "statement",
            statement: scene.statement,
            examples: scene.examples.map((e) => ({
              input: e.input,
              output: e.output,
              explanation: e.explanation,
              atFrame: e.atSegment ? segStart(e.atSegment) : undefined,
            })),
          };
          scenes.push(out);
          break;
        }
        case "concept": {
          const out: ConceptSceneT = {
            ...base,
            type: "concept",
            title: scene.title,
            kicker: scene.kicker,
            formula: scene.formula,
            footnote: scene.footnote,
            cards: scene.cards.map((c) => ({
              title: c.title,
              text: c.text,
              accent: c.accent as Accent,
              tag: c.tag,
              atFrame: segStart(c.atSegment),
            })),
          };
          scenes.push(out);
          break;
        }
        case "diagram": {
          const afterMode = scene.stateTiming === "after";
          const states: DiagramStateT[] = scene.states.map((st, i) => {
            // Default ("during"): the state is shown as its narration segment starts (never before the speech).
            // "after" mode: the previous state stays during narration (with source highlights), and the next
            // state (result of the described step) appears only when that segment's narration ends.
            const s = segById.get(st.atSegment)!;
            const atFrame = !afterMode ? s.startFrame : i === 0 ? s.startFrame : s.startFrame + s.durationFrames;
            return {
              atFrame,
              array: st.array,
              mapTitle: st.mapTitle,
              mapType: st.mapType,
              mapCaption: st.mapCaption,
              focusKeys: st.focusKeys,
              focusVars: st.focusVars,
              map: st.map,
              set: st.set,
              stack: st.stack,
              grid: st.grid,
              linkedList: st.linkedList,
              tree: st.tree,
              vars: st.vars,
              caption: st.caption,
            };
          });
          let code: DiagramSceneT["code"];
          if (scene.code) {
            const tokens = await tokenizeJava(highlighter, scene.code.code);
            // Sequential line highlights: entries sharing one narration segment are revealed in order,
            // aligned to sentence starts. A multi-line range (from..to) is expanded into single-line
            // intermediate frames spread over its time slot, so only one line is highlighted at a time.
            const bySeg = new Map<string, number[]>();
            scene.code.activeLines.forEach((a, idx) => {
              const list = bySeg.get(a.atSegment) ?? [];
              list.push(idx);
              bySeg.set(a.atSegment, list);
            });
            const resolvedActive: { from: number; to: number; atFrame: number }[] = [];
            for (const [segId, idxs] of bySeg) {
              const seg = segById.get(segId)!;
              const segEnd = seg.startFrame + seg.durationFrames;
              const sentences = seg.text.replace(/\s+/g, " ").trim().split(/(?<=[.!?…])\s+/).filter(Boolean);
              const totalChars = Math.max(1, seg.text.replace(/\s+/g, "").length);
              const sentenceFrames: number[] = [seg.startFrame];
              let offset = 0;
              for (let i = 1; i < sentences.length; i++) {
                offset += sentences[i - 1]!.replace(/\s+/g, "").length;
                const frac = offset / totalChars;
                const words = seg.words ?? [];
                let f = seg.startFrame + Math.round(frac * seg.durationFrames);
                if (words.length) {
                  const wi = Math.min(words.length - 1, Math.max(0, Math.floor(frac * words.length)));
                  f = words[wi]!.startFrame;
                }
                sentenceFrames.push(f);
              }
              const groupStarts = idxs.map((_entryIdx, k) => {
                let f: number;
                if (idxs.length === 1) f = seg.startFrame;
                else if (sentences.length >= idxs.length) f = sentenceFrames[k] ?? sentenceFrames[sentenceFrames.length - 1]!;
                else f = seg.startFrame + Math.round((k / idxs.length) * seg.durationFrames);
                return Math.max(seg.startFrame, Math.min(segEnd - 1, f));
              });
              let lastFrame = seg.startFrame - 1;
              idxs.forEach((entryIdx, k) => {
                const a = scene.code!.activeLines[entryIdx]!;
                const start = groupStarts[k]!;
                const nextStart = k + 1 < idxs.length ? groupStarts[k + 1]! : segEnd;
                const from = Math.max(1, a.from);
                const to = Math.max(from, a.to);
                const count = to - from + 1;
                for (let j = 0; j < count; j++) {
                  let f = count === 1 ? start : start + Math.round(((nextStart - start) * j) / count);
                  f = Math.max(seg.startFrame, Math.min(segEnd - 1, f));
                  if (f <= lastFrame) f = Math.min(segEnd - 1, lastFrame + 1);
                  lastFrame = f;
                  resolvedActive.push({ from: from + j, to: from + j, atFrame: f });
                }
              });
            }
            code = {
              fileName: scene.code.fileName,
              tokens,
              activeLines: resolvedActive,
            };
          }
          const out: DiagramSceneT = {
            ...base,
            type: "diagram",
            title: scene.title,
            subtitle: scene.subtitle,
            arrayLabel: scene.arrayLabel,
            stateTiming: scene.stateTiming,
            states,
            code,
          };
          scenes.push(out);
          break;
        }
        case "flow": {
          const out: FlowSceneT = {
            ...base,
            type: "flow",
            title: scene.title,
            kicker: scene.kicker,
            subtitle: scene.subtitle,
            stages: scene.stages.map((st) => ({
              label: st.label,
              detail: st.detail,
              tech: st.tech,
              result: st.result,
              accent: st.accent as Accent,
              atFrame: st.atSegment ? segStart(st.atSegment) : firstSeg.startFrame,
            })),
            note: scene.note,
          };
          scenes.push(out);
          break;
        }
        case "compare": {
          const resolveColumn = (col: typeof scene.left): CompareSceneT["left"] => ({
            title: col.title,
            kicker: col.kicker,
            accent: col.accent as Accent,
            items: col.items.map((it) => ({
              title: it.title,
              metric: it.metric,
              text: it.text,
              accent: it.accent as Accent | undefined,
              atFrame: it.atSegment ? segStart(it.atSegment) : firstSeg.startFrame,
            })),
          });
          const out: CompareSceneT = {
            ...base,
            type: "compare",
            title: scene.title,
            kicker: scene.kicker,
            subtitle: scene.subtitle,
            left: resolveColumn(scene.left),
            right: resolveColumn(scene.right),
            takeaway: scene.takeaway,
            takeawayAtFrame: scene.takeaway
              ? scene.takeawayAtSegment
                ? segStart(scene.takeawayAtSegment)
                : lastSeg.startFrame + lastSeg.durationFrames
              : undefined,
            footnote: scene.footnote,
          };
          scenes.push(out);
          break;
        }
        case "tests": {
          const tokens = await tokenizeJava(highlighter, scene.code);
          const typeLeadF = msToFrames(TYPE_LEAD_MS, fps);
          const testStarts: number[] = [];
          {
            let at = scene.code.indexOf("@Test");
            while (at !== -1) {
              testStarts.push(at);
              at = scene.code.indexOf("@Test", at + 5);
            }
          }
          let typingChunks: TestsSceneT["typingChunks"] = [];
          if (testStarts.length === scene.bullets.length && scene.bullets.length > 0) {
            let prevEnd = -1;
            typingChunks = scene.bullets.map((b, k) => {
              const s = b.atSegment ? segById.get(b.atSegment) : undefined;
              if (!s) throw new Error(`${sceneId}: tests bullet ${k} has no valid atSegment`);
              const fromChar = k === 0 ? 0 : testStarts[k]!;
              const toChar = k + 1 < testStarts.length ? testStarts[k + 1]! : scene.code.length;
              const typeStartFrame = Math.max(sceneStart + TYPE_MIN_FRAMES, s.startFrame - typeLeadF, prevEnd + 1);
              const targetEnd = s.startFrame + Math.round(s.durationFrames * TYPE_END_FRACTION);
              const typeEndFrame = Math.max(typeStartFrame + TYPE_MIN_FRAMES, targetEnd);
              prevEnd = typeEndFrame;
              return { fromChar, toChar, typeStartFrame, typeEndFrame };
            });
          } else {
            const rawStart = firstSeg.startFrame + 2;
            const rawEnd = lastSeg.startFrame + lastSeg.durationFrames - 8;
            typingChunks = [{ fromChar: 0, toChar: scene.code.length, typeStartFrame: rawStart, typeEndFrame: rawEnd }];
          }
          const out: TestsSceneT = {
            ...base,
            type: "tests",
            title: scene.title,
            fileName: scene.fileName,
            tokens,
            codeLength: scene.code.length,
            typingStartFrame: typingChunks[0]!.typeStartFrame,
            typingEndFrame: typingChunks[typingChunks.length - 1]!.typeEndFrame,
            typingChunks,
            bullets: scene.bullets.map((b) => ({
              text: b.text,
              accent: b.accent as Accent,
              atFrame: b.atSegment ? segStart(b.atSegment) : sceneStart,
            })),
          };
          scenes.push(out);
          break;
        }
        case "terminal": {
          const revealStartFrame = firstSeg.startFrame + 2;
          const revealEndFrame = lastSeg.startFrame + lastSeg.durationFrames - 8;
          let rawLines: TerminalLineT[];
          if (scene.auto) {
            if (!validation || !validation.ok) throw new Error("terminal scene with auto lines requires a successful validation (run validate first)");
            rawLines = autoTerminalLines(scene.auto, validation);
            const frames = autoTerminalLineFrames(rawLines.length, revealStartFrame, revealEndFrame);
            rawLines = rawLines.map((l, i) => ({ ...l, atFrame: frames[i] }));
          } else {
            rawLines = scene.lines.map((l) => ({
              text: l.text,
              tone: l.tone,
              atFrame: l.atSegment ? segStart(l.atSegment) : undefined,
            }));
            // lines without explicit timing: distribute across narration; lines sharing a segment cascade
            const n = rawLines.length;
            const fallback = (i: number) => revealStartFrame + Math.round(((i + 1) / (n + 1)) * (revealEndFrame - revealStartFrame));
            let prev = revealStartFrame - 1;
            rawLines = rawLines.map((l, i) => {
              let f = l.atFrame ?? fallback(i);
              if (f <= prev) f = prev + 6;
              prev = f;
              return { ...l, atFrame: f };
            });
          }
          let stub: TerminalSceneT["stub"];
          if (scene.auto === "red") {
            const problemPath = paths.problemPath;
            if (existsSync(problemPath)) {
              const problem = JSON.parse(await readFile(problemPath, "utf8")) as { javaCode?: string };
              if (problem.javaCode) {
                const stubCode = javaStubFromSnippet(problem.javaCode);
                stub = { code: stubCode, tokens: await tokenizeJava(highlighter, stubCode) };
              }
            }
          }
          const out: TerminalSceneT = {
            ...base,
            type: "terminal",
            title: scene.title,
            kicker: scene.kicker,
            windowTitle: scene.windowTitle,
            windowRight: scene.windowRight,
            command: /^mvn\b/i.test(scene.command) ? `gradle test --tests ${validation?.testClass ?? "SolutionTest"}` : scene.command,
            lines: rawLines,
            stub,
            badge: scene.badge
              ? {
                  label:
                    scene.auto === "red" && validation?.red.summary
                      ? `RED · ${validation.red.summary.failures + validation.red.summary.errors} из ${validation.red.summary.run} тестов падают`
                      : scene.auto === "green" && validation?.green.summary
                        ? `GREEN · ${validation.green.summary.run - validation.green.summary.skipped} из ${validation.green.summary.run} тестов прошли`
                        : scene.badge.label,
                  tone: scene.badge.tone,
                  atFrame: scene.badge.atSegment ? segStart(scene.badge.atSegment) : revealEndFrame,
                }
              : undefined,
            revealStartFrame,
            revealEndFrame,
          };
          scenes.push(out);
          break;
        }
        case "solution": {
          const tokens = await tokenizeJava(highlighter, scene.code);
          const codeLines = scene.code.replace(/\n$/, "").split("\n");
          const lineStartChars: number[] = [];
          let offset = 0;
          for (const line of codeLines) {
            lineStartChars.push(offset);
            offset += line.length + 1;
          }
          const codeLength = scene.code.length;
          const typeLeadF = msToFrames(TYPE_LEAD_MS, fps);
          let prevTypeEnd = -1;
          const out: SolutionSceneT = {
            ...base,
            type: "solution",
            title: scene.title,
            fileName: scene.fileName,
            tokens,
            codeLength,
            lineStartChars,
            blocks: scene.blocks.map((b) => {
              const s = segById.get(b.atSegment)!;
              const typeStartFrame = Math.max(sceneStart + TYPE_MIN_FRAMES, s.startFrame - typeLeadF, prevTypeEnd + 1);
              const targetEnd = s.startFrame + Math.round(s.durationFrames * TYPE_END_FRACTION);
              const typeEndFrame = Math.max(typeStartFrame + TYPE_MIN_FRAMES, targetEnd);
              prevTypeEnd = typeEndFrame;
              return { fromLine: b.fromLine, toLine: b.toLine, atFrame: s.startFrame, typeStartFrame, typeEndFrame };
            }),
            plan: scene.plan.map((p) => ({ title: p.title, detail: p.detail, atFrame: segStart(p.atSegment) })),
          };
          scenes.push(out);
          break;
        }
        case "summary": {
          const out: SummarySceneT = {
            ...base,
            type: "summary",
            title: scene.title,
            cards: scene.cards.map((c) => ({ label: c.label, value: c.value, detail: c.detail, accent: c.accent as Accent })),
            footer: scene.footer,
          };
          scenes.push(out);
          break;
        }
      }
    }
  } finally {
    highlighter.dispose();
  }

  const props: VideoProps = {
    fps,
    width: WIDTH,
    height: HEIGHT,
    totalFrames: cursorFrame,
    slug: script.slug,
    title: script.title,
    titleRu: script.titleRu,
    kind: script.kind,
    brand: script.brand,
    number: script.number ?? 0,
    difficulty: script.difficulty ?? "Project",
    tags: script.tags,
    scenes,
    narration,
    showSubtitles: false,
  };
  return { props, manifest };
}

function srtWords(text: string): string[] {
  return text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
}

/** Heuristic duration weight of a word from the original script text (letters + punctuation pauses). */
function srtWordWeight(word: string): number {
  const letters = word.replace(/[^\p{L}\p{N}]/gu, "").length;
  let weight = Math.max(1, letters);
  if (/[.!?…]$/.test(word)) weight += 4;
  else if (/[,;:]$/.test(word)) weight += 2;
  return weight;
}

function chunkSrtWords(words: string[]): string[][] {
  const chunks: string[][] = [];
  let cur: string[] = [];
  let len = 0;
  const flush = () => {
    if (cur.length) chunks.push(cur);
    cur = [];
    len = 0;
  };
  for (const w of words) {
    const candidateLen = cur.length ? len + 1 + w.length : w.length;
    if (cur.length && (candidateLen > 44 || cur.length >= 7)) flush();
    cur.push(w);
    len = cur.length === 1 ? w.length : len + 1 + w.length;
    if (/[.!?…]$/.test(w) && cur.length >= 2) flush();
  }
  flush();
  return chunks;
}

/**
 * YouTube SRT subtitles: readable script text (original spelling, not the Whisper transcript), with
 * per-segment word timing used to distribute chunks proportionally across the actually spoken span.
 */
export function toSrt(narration: TimelineSegment[], fps: number): string {
  const tc = (frame: number) => {
    const ms = Math.max(0, Math.round((frame / fps) * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    const p = (n: number, w = 2) => String(n).padStart(w, "0");
    return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
  };
  const cues: { startFrame: number; endFrame: number; text: string }[] = [];
  for (const seg of narration) {
    const words = srtWords(seg.text);
    if (!words.length) continue;
    const chunks = chunkSrtWords(words);
    const segStart = seg.startFrame;
    const segEnd = segStart + seg.durationFrames;
    const spoken = seg.words.filter((w) => w.text.trim().length > 0);
    const from = spoken.length ? Math.max(segStart, Math.min(segEnd - 1, spoken[0]!.startFrame)) : segStart;
    const rawTo = spoken.length ? Math.max(from + 1, Math.min(segEnd, spoken[spoken.length - 1]!.endFrame)) : segEnd;
    const to = Math.max(from + 1, rawTo);
    const weights = chunks.map((ch) => ch.reduce((sum, w) => sum + srtWordWeight(w), 0));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
    let acc = 0;
    chunks.forEach((chunk, i) => {
      const startFrame = from + Math.round(((to - from) * acc) / totalWeight);
      acc += weights[i]!;
      const endFrame = i === chunks.length - 1 ? to : from + Math.round(((to - from) * acc) / totalWeight);
      cues.push({ startFrame, endFrame: Math.max(startFrame + 1, endFrame), text: chunk.join(" ") });
    });
  }
  return cues.map((c, i) => `${i + 1}\n${tc(c.startFrame)} --> ${tc(c.endFrame)}\n${c.text}\n`).join("\n");
}

export async function writeTimelineArtifacts(
  result: BuildResult,
  opts: { slug: string; contentDir?: string; publicDir?: string; outDir?: string; fps?: number; propsOut?: string; timelineOut?: string; writeSrt?: boolean },
): Promise<{ propsPath: string; timelinePath: string; srtPath?: string }> {
  const paths = slugPaths(opts.slug, {
    contentBase: opts.contentDir ?? "content",
    publicBase: opts.publicDir ?? "public",
    outDir: opts.outDir,
  });
  const outDir = paths.outDir;
  const fps = opts.fps ?? FPS;
  await mkdir(outDir, { recursive: true });
  const propsPath = opts.propsOut ?? paths.propsPath;
  await writeFileAtomic(propsPath, JSON.stringify(result.props, null, 2) + "\n");
  const timelinePath = opts.timelineOut ?? paths.timelinePath;
  await writeFileAtomic(
    timelinePath,
    JSON.stringify({ totalFrames: result.props.totalFrames, fps, scenes: result.props.scenes.map((s) => ({ id: s.id, type: s.type, startFrame: s.startFrame, durationFrames: s.durationFrames })) }, null, 2) + "\n",
  );
  let srtPath: string | undefined;
  if (opts.writeSrt ?? true) {
    srtPath = path.join(outDir, "subtitles.srt");
    await writeFileAtomic(srtPath, toSrt(result.props.narration, fps));
  }
  return { propsPath, timelinePath, srtPath };
}
