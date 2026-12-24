import { z } from "zod";

export const AccentSchema = z.enum(["violet", "cyan", "green", "amber", "red", "blue"]);
export type Accent = z.infer<typeof AccentSchema>;

export const SegmentSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
});
export type Segment = z.infer<typeof SegmentSchema>;

const _at = { atSegment: z.string().min(1) };

export const DiagramStateSchema = z.object({
  atSegment: z.string().min(1),
  array: z
    .object({
      values: z.array(z.union([z.number(), z.string()])),
      pointers: z
        .array(z.object({ index: z.number().int().nonnegative(), label: z.string(), accent: AccentSchema.optional() }))
        .optional(),
      highlights: z.array(z.object({ index: z.number().int().nonnegative(), accent: AccentSchema })).optional(),
    })
    .optional(),
  mapTitle: z.string().optional(),
  /** Optional map type label shown in the panel header (default: HashMap<Integer, Integer>). */
  mapType: z.string().optional(),
  /** Optional map caption shown in the panel header (default: число → индекс). */
  mapCaption: z.string().optional(),
  /** Explicit keys to highlight in the map (instead of guessing from vars). */
  focusKeys: z.array(z.string()).optional(),
  /** Explicit variable labels to highlight (e.g. linked-list heads in merge tasks). */
  focusVars: z.array(z.string()).optional(),
  map: z.array(z.object({ key: z.string(), value: z.string(), accent: AccentSchema.optional(), isNew: z.boolean().optional() })).optional(),
  /** Hash set visual (membership/uniqueness tasks, e.g. Contains Duplicate): order = insertion order. */
  set: z
    .object({
      title: z.string().optional(),
      values: z.array(z.union([z.number(), z.string()])),
      highlights: z
        .array(z.object({ index: z.number().int().nonnegative(), accent: AccentSchema, isNew: z.boolean().optional() }))
        .optional(),
    })
    .optional(),
  /** Stack visual (e.g. Valid Parentheses): bottom → top order, top is the last element. */
  stack: z.object({ title: z.string().optional(), values: z.array(z.union([z.number(), z.string()])) }).optional(),
  /** 2D grid (e.g. Island Perimeter): cells[row][col], optional highlighted cells. */
  grid: z
    .object({
      title: z.string().optional(),
      cells: z.array(z.array(z.union([z.number(), z.string()]))),
      highlights: z.array(z.object({ row: z.number().int().nonnegative(), col: z.number().int().nonnegative(), accent: AccentSchema })).optional(),
    })
    .optional(),
  /** Singly linked list (values in order, optional highlighted indices). */
  linkedList: z
    .object({
      title: z.string().optional(),
      values: z.array(z.union([z.number(), z.string()])),
      highlights: z.array(z.object({ index: z.number().int().nonnegative(), accent: AccentSchema })).optional(),
    })
    .optional(),
  /** Binary tree in LeetCode level-order (null = missing node), indices match the array positions. */
  tree: z
    .object({
      title: z.string().optional(),
      values: z.array(z.union([z.number(), z.string(), z.null()])),
      highlights: z.array(z.object({ index: z.number().int().nonnegative(), accent: AccentSchema })).optional(),
    })
    .optional(),
  vars: z.array(z.object({ label: z.string(), value: z.string(), accent: AccentSchema.optional() })).optional(),
  caption: z.string().optional(),
});
export type DiagramState = z.infer<typeof DiagramStateSchema>;

export const ExampleSchema = z.object({
  input: z.string(),
  output: z.string(),
  explanation: z.string().optional(),
  /** Narration segment during which this example is highlighted. */
  atSegment: z.string().optional(),
});
export type Example = z.infer<typeof ExampleSchema>;

const base = {
  id: z.string().min(1).optional(),
  segments: z.array(SegmentSchema).min(1),
  /** Optional chapter/section label override shown in the header and YouTube description. */
  sectionLabel: z.string().optional(),
};

export const TitleSceneSchema = z.object({
  ...base,
  type: z.literal("title"),
  subtitle: z.string().optional(),
  /** Top pill on the title card; defaults to "LeetCode #N · difficulty" for problem videos. */
  badge: z.string().optional(),
  chips: z.array(z.object({ text: z.string(), accent: AccentSchema.optional() })).default([]),
});

export const StatementSceneSchema = z.object({
  ...base,
  type: z.literal("statement"),
  statement: z.object({
    lead: z.string(),
    body: z.array(z.string()).default([]),
    note: z.string().optional(),
  }),
  examples: z.array(ExampleSchema).min(1),
});

export const ConceptSceneSchema = z.object({
  ...base,
  type: z.literal("concept"),
  title: z.string(),
  kicker: z.string().optional(),
  cards: z
    .array(
      z.object({
        title: z.string(),
        text: z.string(),
        accent: AccentSchema.default("violet"),
        atSegment: z.string().optional(),
        tag: z.string().optional(),
      }),
    )
    .min(1),
  formula: z.string().optional(),
  footnote: z.string().optional(),
});

export const DiagramSceneSchema = z.object({
  ...base,
  type: z.literal("diagram"),
  title: z.string(),
  subtitle: z.string().optional(),
  arrayLabel: z.string().default("nums"),
  /** "after" = show previous state during narration and switch to next state at segment end (step-by-step tracing). */
  stateTiming: z.enum(["during", "after"]).optional(),
  states: z.array(DiagramStateSchema).min(1),
  code: z
    .object({
      fileName: z.string(),
      code: z.string(),
      activeLines: z.array(z.object({ from: z.number().int(), to: z.number().int(), atSegment: z.string() })).default([]),
    })
    .optional(),
});

export const FlowStageSchema = z.object({
  label: z.string().min(1),
  detail: z.string().min(1),
  tech: z.array(z.string()).default([]),
  result: z.string().optional(),
  accent: AccentSchema.default("cyan"),
  /** Stage becomes active when this segment starts; omit to activate at scene start. */
  atSegment: z.string().optional(),
});
export type FlowStage = z.infer<typeof FlowStageSchema>;

export const FlowSceneSchema = z.object({
  ...base,
  type: z.literal("flow"),
  title: z.string(),
  kicker: z.string().optional(),
  subtitle: z.string().optional(),
  stages: z.array(FlowStageSchema).min(1).max(8),
  note: z.string().optional(),
});

export const CompareItemSchema = z.object({
  title: z.string().min(1),
  metric: z.string().optional(),
  text: z.string().optional(),
  accent: AccentSchema.optional(),
  atSegment: z.string().optional(),
});
export type CompareItem = z.infer<typeof CompareItemSchema>;

export const CompareColumnSchema = z.object({
  title: z.string().min(1),
  kicker: z.string().optional(),
  accent: AccentSchema.default("violet"),
  items: z.array(CompareItemSchema).min(1),
});

export const CompareSceneSchema = z.object({
  ...base,
  type: z.literal("compare"),
  title: z.string(),
  kicker: z.string().optional(),
  subtitle: z.string().optional(),
  left: CompareColumnSchema,
  right: CompareColumnSchema,
  takeaway: z.string().optional(),
  takeawayAtSegment: z.string().optional(),
  footnote: z.string().optional(),
});

export const TestsSceneSchema = z.object({
  ...base,
  type: z.literal("tests"),
  title: z.string(),
  fileName: z.string(),
  code: z.string(),
  bullets: z.array(z.object({ text: z.string(), atSegment: z.string().optional(), accent: AccentSchema.default("cyan") })).default([]),
});

export const TerminalLineSchema = z.object({
  text: z.string(),
  tone: z.enum(["plain", "dim", "red", "green", "amber", "bold", "cyan"]).default("plain"),
  atSegment: z.string().optional(),
});

export const TerminalSceneSchema = z.object({
  ...base,
  type: z.literal("terminal"),
  title: z.string(),
  /** Optional kicker override (defaults to RED/GREEN/Терминал from the badge tone). */
  kicker: z.string().optional(),
  /** Optional terminal window chrome overrides. */
  windowTitle: z.string().optional(),
  windowRight: z.string().optional(),
  command: z.string(),
  /** When set, the timeline builder derives lines from validation.json (real Maven output). */
  auto: z.enum(["red", "green"]).optional(),
  lines: z.array(TerminalLineSchema).default([]),
  badge: z.object({ label: z.string(), tone: z.enum(["red", "green", "amber", "cyan"]), atSegment: z.string().optional() }).optional(),
});

export const SolutionBlockSchema = z.object({
  fromLine: z.number().int().positive(),
  toLine: z.number().int().positive(),
  atSegment: z.string().min(1),
});

export const SolutionSceneSchema = z.object({
  ...base,
  type: z.literal("solution"),
  title: z.string(),
  fileName: z.string(),
  code: z.string(),
  blocks: z.array(SolutionBlockSchema).min(1),
  plan: z.array(z.object({ title: z.string(), detail: z.string(), atSegment: z.string().min(1) })).default([]),
});

export const SummarySceneSchema = z.object({
  ...base,
  type: z.literal("summary"),
  title: z.string(),
  cards: z.array(z.object({ label: z.string(), value: z.string(), detail: z.string().optional(), accent: AccentSchema.default("violet") })).min(1),
  footer: z.string().optional(),
});

export const SceneSchema = z.discriminatedUnion("type", [
  TitleSceneSchema,
  StatementSceneSchema,
  ConceptSceneSchema,
  DiagramSceneSchema,
  FlowSceneSchema,
  CompareSceneSchema,
  TestsSceneSchema,
  TerminalSceneSchema,
  SolutionSceneSchema,
  SummarySceneSchema,
]);
export type Scene = z.infer<typeof SceneSchema>;

export const BrandSchema = z.object({
  /** Small uppercase label in the header (e.g. "PROJECT OVERVIEW"). */
  badge: z.string().optional(),
  /** Header title for project videos; falls back to the script title. */
  label: z.string().optional(),
  /** Static chip next to the section label in the header. */
  chip: z.string().optional(),
  /** Repository link shown on the title card and in the description. */
  repoUrl: z.string().optional(),
});
export type Brand = z.infer<typeof BrandSchema>;

export const ScriptSchema = z.object({
  slug: z.string().min(1),
  title: z.string().min(1),
  titleRu: z.string().optional(),
  /** "project" switches the UI and description generator to a non-LeetCode presentation. */
  kind: z.enum(["leetcode", "project"]).default("leetcode"),
  brand: BrandSchema.optional(),
  number: z.number().int().positive().optional(),
  difficulty: z.enum(["Easy", "Medium", "Hard"]).optional(),
  tags: z.array(z.string()).default([]),
  language: z.literal("java").default("java"),
  scenes: z.array(SceneSchema).min(1),
});
export type Script = z.infer<typeof ScriptSchema>;

// ---------- Voice / timing artifacts ----------

export const WordTimingSchema = z.object({
  text: z.string(),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
});
export type WordTiming = z.infer<typeof WordTimingSchema>;

export const SegmentAudioSchema = z.object({
  id: z.string(),
  text: z.string(),
  /** Cache hash of (voice config + text); maps to audio/align/<hash>.json. */
  hash: z.string().optional(),
  file: z.string(), // relative to public dir, e.g. public/audio/two-sum/<hash>.wav
  durationMs: z.number().positive(),
  words: z.array(WordTimingSchema).default([]),
});
export type SegmentAudio = z.infer<typeof SegmentAudioSchema>;

export const AudioManifestSchema = z.object({
  slug: z.string(),
  engine: z.string(),
  voice: z.string(),
  segments: z.record(z.string(), SegmentAudioSchema),
});
export type AudioManifest = z.infer<typeof AudioManifestSchema>;

// ---------- Problem (from LeetCode) ----------

export type ProblemParam = { name: string; type: string };
export type ProblemJson = {
  slug: string;
  questionId: string;
  title: string;
  titleSlug: string;
  difficulty: "Easy" | "Medium" | "Hard";
  contentHtml: string;
  contentText: string;
  exampleTestcases: string;
  sampleTestCase: string;
  metaData: { name?: string; params: ProblemParam[]; return?: { type: string; size?: number } };
  codeSnippets: { lang: string; langSlug: string; code: string }[];
  javaCode: string;
  topicTags: { name: string; slug: string }[];
  hints: string[];
  fetchedAt: string;
};

// ---------- Broker / task queue ----------

export const TaskRequestSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .regex(/^[A-Za-z0-9_.-]+$/, "id may contain only letters, digits, dot, underscore and hyphen")
      .optional(),
    slug: z.string().min(1),
    options: z
      .object({
        force: z.boolean().optional(),
        generate: z.boolean().optional(),
      })
      .strict()
      .optional(),
    priority: z.number().int().optional(),
    submittedAt: z.string().optional(),
    /** Broker-managed: stages still left when a paused task is resumed. */
    resumeStages: z
      .array(z.enum(["fetch", "generate", "validate", "voice", "timeline", "render"]))
      .optional(),
  })
  .strict();
export type TaskRequest = z.infer<typeof TaskRequestSchema>;

// ---------- Voice config ----------

export const VoiceConfigSchema = z
  .object({
    label: z.string().min(1),
    engine: z.enum(["qwen-clone", "qwen-custom", "silero"]),
    qwen: z
      .object({
        model: z.string(),
        speaker: z.string().optional(),
        language: z.string().optional(),
        instruct: z.string().optional(),
        refAudio: z.string().optional(),
        refTextFile: z.string().optional(),
        device: z.string().optional(),
        batchSize: z.number().int().positive().optional(),
        dtype: z.enum(["bf16", "fp16", "fp32"]).optional(),
        boundaryGuard: z.boolean().optional(),
      })
      .optional(),
    align: z.object({ device: z.string().optional() }).optional(),
    silero: z
      .object({
        speaker: z.string().min(1),
        sampleRate: z.number().int().positive().optional(),
        useManualAccents: z.boolean().optional(),
      })
      .optional(),
  })
  .passthrough()
  .superRefine((cfg, ctx) => {
    const requireField = (ok: unknown, path: (string | number)[], message: string) => {
      if (!ok) ctx.addIssue({ code: "custom", path, message });
    };
    if (cfg.engine === "qwen-clone" || cfg.engine === "qwen-custom") {
      requireField(cfg.qwen?.model, ["qwen", "model"], `${cfg.engine} requires qwen.model`);
    }
    if (cfg.engine === "qwen-clone") {
      requireField(cfg.qwen?.refAudio, ["qwen", "refAudio"], "qwen-clone requires qwen.refAudio");
      requireField(cfg.qwen?.refTextFile, ["qwen", "refTextFile"], "qwen-clone requires qwen.refTextFile");
    }
    if (cfg.engine === "qwen-custom") {
      requireField(cfg.qwen?.speaker, ["qwen", "speaker"], "qwen-custom requires qwen.speaker");
    }
    if (cfg.engine === "silero") {
      requireField(cfg.silero?.speaker, ["silero", "speaker"], "silero requires silero.speaker");
    }
  });
export type VoiceConfigInput = z.infer<typeof VoiceConfigSchema>;
