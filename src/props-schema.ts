import { z } from "zod";

const Accent = z.enum(["violet", "cyan", "green", "amber", "red", "blue"]);
const Token = z.object({ content: z.string(), color: z.string().optional(), fontStyle: z.number().optional() });
const TokenLine = z.array(Token);
const WordFrame = z.object({ text: z.string(), startFrame: z.number(), endFrame: z.number() });
const Caption = z.object({ text: z.string(), startFrame: z.number(), endFrame: z.number(), words: z.array(WordFrame) });
const TimelineSegment = z.object({
  id: z.string(),
  sceneId: z.string(),
  text: z.string(),
  audio: z.string(),
  startFrame: z.number(),
  durationFrames: z.number(),
  words: z.array(WordFrame),
  captions: z.array(Caption),
});
const Base = z.object({
  id: z.string(),
  startFrame: z.number(),
  durationFrames: z.number(),
  sectionLabel: z.string(),
  segments: z.array(TimelineSegment),
});
const TitlePreview = z.object({
  arrayLabel: z.string(),
  values: z.array(z.union([z.number(), z.string()])),
  highlights: z.array(z.object({ index: z.number(), accent: Accent })),
  badge: z.string().optional(),
  note: z.object({ label: z.string(), value: z.string() }).optional(),
  result: z.string().optional(),
  inputs: z.array(z.object({ label: z.string(), value: z.string(), accent: Accent.optional() })).optional(),
  grid: z
    .object({
      cells: z.array(z.array(z.union([z.number(), z.string()]))),
      highlights: z.array(z.object({ row: z.number(), col: z.number(), accent: Accent })).optional(),
    })
    .optional(),
});
const TitleScene = Base.extend({
  type: z.literal("title"),
  subtitle: z.string().optional(),
  badge: z.string().optional(),
  chips: z.array(z.object({ text: z.string(), accent: Accent })),
  preview: TitlePreview.optional(),
});
const StatementScene = Base.extend({
  type: z.literal("statement"),
  statement: z.object({ lead: z.string(), body: z.array(z.string()), note: z.string().optional() }),
  examples: z.array(
    z.object({ input: z.string(), output: z.string(), explanation: z.string().optional(), atFrame: z.number().optional() }),
  ),
});
const ConceptScene = Base.extend({
  type: z.literal("concept"),
  title: z.string(),
  kicker: z.string().optional(),
  formula: z.string().optional(),
  footnote: z.string().optional(),
  cards: z.array(
    z.object({
      title: z.string(),
      text: z.string(),
      accent: Accent,
      tag: z.string().optional(),
      atFrame: z.number(),
    }),
  ),
});
const DiagramState = z.object({
  atFrame: z.number(),
  array: z
    .object({
      values: z.array(z.union([z.number(), z.string()])),
      pointers: z
        .array(z.object({ index: z.number(), label: z.string(), accent: Accent.optional() }))
        .optional(),
      highlights: z.array(z.object({ index: z.number(), accent: Accent })).optional(),
    })
    .optional(),
  mapTitle: z.string().optional(),
  mapType: z.string().optional(),
  mapCaption: z.string().optional(),
  focusKeys: z.array(z.string()).optional(),
  focusVars: z.array(z.string()).optional(),
  map: z
    .array(z.object({ key: z.string(), value: z.string(), accent: Accent.optional(), isNew: z.boolean().optional() }))
    .optional(),
  set: z
    .object({
      title: z.string().optional(),
      values: z.array(z.union([z.number(), z.string()])),
      highlights: z
        .array(z.object({ index: z.number(), accent: Accent, isNew: z.boolean().optional() }))
        .optional(),
    })
    .optional(),
  stack: z.object({ title: z.string().optional(), values: z.array(z.union([z.number(), z.string()])) }).optional(),
  grid: z
    .object({
      title: z.string().optional(),
      cells: z.array(z.array(z.union([z.number(), z.string()]))),
      highlights: z.array(z.object({ row: z.number(), col: z.number(), accent: Accent })).optional(),
    })
    .optional(),
  linkedList: z
    .object({
      title: z.string().optional(),
      values: z.array(z.union([z.number(), z.string()])),
      highlights: z.array(z.object({ index: z.number(), accent: Accent })).optional(),
    })
    .optional(),
  tree: z
    .object({
      title: z.string().optional(),
      values: z.array(z.union([z.number(), z.string(), z.null()])),
      highlights: z.array(z.object({ index: z.number(), accent: Accent })).optional(),
    })
    .optional(),
  vars: z.array(z.object({ label: z.string(), value: z.string(), accent: Accent.optional() })).optional(),
  caption: z.string().optional(),
});
const DiagramScene = Base.extend({
  type: z.literal("diagram"),
  title: z.string(),
  subtitle: z.string().optional(),
  arrayLabel: z.string(),
  stateTiming: z.enum(["during", "after"]).optional(),
  states: z.array(DiagramState).min(1),
  code: z
    .object({
      fileName: z.string(),
      tokens: z.array(TokenLine),
      activeLines: z.array(z.object({ from: z.number(), to: z.number(), atFrame: z.number() })),
    })
    .optional(),
});
const FlowScene = Base.extend({
  type: z.literal("flow"),
  title: z.string(),
  kicker: z.string().optional(),
  subtitle: z.string().optional(),
  stages: z.array(
    z.object({
      label: z.string(),
      detail: z.string(),
      tech: z.array(z.string()),
      result: z.string().optional(),
      accent: Accent,
      atFrame: z.number(),
    }),
  ),
  note: z.string().optional(),
});
const CompareItem = z.object({
  title: z.string(),
  metric: z.string().optional(),
  text: z.string().optional(),
  accent: Accent.optional(),
  atFrame: z.number(),
});
const CompareScene = Base.extend({
  type: z.literal("compare"),
  title: z.string(),
  kicker: z.string().optional(),
  subtitle: z.string().optional(),
  left: z.object({ title: z.string(), kicker: z.string().optional(), accent: Accent, items: z.array(CompareItem) }),
  right: z.object({ title: z.string(), kicker: z.string().optional(), accent: Accent, items: z.array(CompareItem) }),
  takeaway: z.string().optional(),
  takeawayAtFrame: z.number().optional(),
  footnote: z.string().optional(),
});
const TestsScene = Base.extend({
  type: z.literal("tests"),
  title: z.string(),
  fileName: z.string(),
  tokens: z.array(TokenLine),
  codeLength: z.number(),
  typingStartFrame: z.number(),
  typingEndFrame: z.number(),
  typingChunks: z.array(
    z.object({ fromChar: z.number(), toChar: z.number(), typeStartFrame: z.number(), typeEndFrame: z.number() }),
  ),
  bullets: z.array(z.object({ text: z.string(), accent: Accent, atFrame: z.number() })),
});
const TerminalTone = z.enum(["plain", "dim", "red", "green", "amber", "bold", "cyan"]);
const TerminalScene = Base.extend({
  type: z.literal("terminal"),
  title: z.string(),
  kicker: z.string().optional(),
  windowTitle: z.string().optional(),
  windowRight: z.string().optional(),
  command: z.string(),
  lines: z.array(z.object({ text: z.string(), tone: TerminalTone, atFrame: z.number().optional() })),
  stub: z.object({ code: z.string(), tokens: z.array(TokenLine) }).optional(),
  badge: z
    .object({ label: z.string(), tone: z.enum(["red", "green", "amber", "cyan"]), atFrame: z.number() })
    .optional(),
  revealStartFrame: z.number(),
  revealEndFrame: z.number(),
});
const SolutionScene = Base.extend({
  type: z.literal("solution"),
  title: z.string(),
  fileName: z.string(),
  tokens: z.array(TokenLine),
  codeLength: z.number(),
  lineStartChars: z.array(z.number()),
  blocks: z.array(
    z.object({ fromLine: z.number(), toLine: z.number(), atFrame: z.number(), typeStartFrame: z.number(), typeEndFrame: z.number() }),
  ),
  plan: z.array(z.object({ title: z.string(), detail: z.string(), atFrame: z.number() })),
});
const SummaryScene = Base.extend({
  type: z.literal("summary"),
  title: z.string(),
  cards: z.array(
    z.object({ label: z.string(), value: z.string(), detail: z.string().optional(), accent: Accent }),
  ),
  footer: z.string().optional(),
});

export const TimelineSceneSchema = z.discriminatedUnion("type", [
  TitleScene,
  StatementScene,
  ConceptScene,
  DiagramScene,
  FlowScene,
  CompareScene,
  TestsScene,
  TerminalScene,
  SolutionScene,
  SummaryScene,
]);

export const VideoPropsSchema = z.object({
  fps: z.number().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  totalFrames: z.number().int().nonnegative(),
  slug: z.string().min(1),
  title: z.string(),
  titleRu: z.string().optional(),
  kind: z.enum(["leetcode", "project"]).optional(),
  brand: z.object({ badge: z.string().optional(), label: z.string().optional(), chip: z.string().optional(), repoUrl: z.string().optional() }).optional(),
  number: z.number(),
  difficulty: z.string(),
  tags: z.array(z.string()),
  scenes: z.array(TimelineSceneSchema).min(1),
  narration: z.array(TimelineSegment),
  showSubtitles: z.boolean().optional(),
});

// Single source of truth for timeline/props types: inferred from the Zod schemas above.
export type Accent = z.infer<typeof Accent>;
export type Token = z.infer<typeof Token>;
export type TokenLine = z.infer<typeof TokenLine>;
export type WordFrame = z.infer<typeof WordFrame>;
export type Caption = z.infer<typeof Caption>;
export type TimelineSegment = z.infer<typeof TimelineSegment>;
export type TitlePreview = z.infer<typeof TitlePreview>;
export type TitleSceneT = z.infer<typeof TitleScene>;
export type StatementSceneT = z.infer<typeof StatementScene>;
export type ExampleT = z.infer<typeof StatementScene>["examples"][number];
export type ConceptSceneT = z.infer<typeof ConceptScene>;
export type DiagramStateT = z.infer<typeof DiagramState>;
export type DiagramSceneT = z.infer<typeof DiagramScene>;
export type FlowStageT = z.infer<typeof FlowScene>["stages"][number];
export type FlowSceneT = z.infer<typeof FlowScene>;
export type CompareItemT = z.infer<typeof CompareItem>;
export type CompareColumnT = z.infer<typeof CompareScene>["left"];
export type CompareSceneT = z.infer<typeof CompareScene>;
export type TestsSceneT = z.infer<typeof TestsScene>;
export type TerminalTone = z.infer<typeof TerminalTone>;
export type TerminalLineT = z.infer<typeof TerminalScene>["lines"][number];
export type TerminalSceneT = z.infer<typeof TerminalScene>;
export type SolutionSceneT = z.infer<typeof SolutionScene>;
export type SummarySceneT = z.infer<typeof SummaryScene>;
export type TimelineScene = z.infer<typeof TimelineSceneSchema>;
export type VideoProps = z.infer<typeof VideoPropsSchema>;

/** Parse and validate props.json with a clear error instead of failing deep inside Remotion. */
export function parseVideoProps(raw: unknown, source: string): VideoProps {
  const parsed = VideoPropsSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 12)
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n - ");
    throw new Error(`props.json ${source} is invalid:\n - ${issues}`);
  }
  return raw as VideoProps;
}
