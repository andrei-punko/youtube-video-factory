// Timeline/props types are inferred from the Zod schemas in `src/props-schema.ts` (single source of truth).
export type {
  Accent,
  Token,
  TokenLine,
  WordFrame,
  Caption,
  TimelineSegment,
  ExampleT,
  TitlePreview,
  TitleSceneT,
  StatementSceneT,
  ConceptSceneT,
  DiagramStateT,
  DiagramSceneT,
  FlowStageT,
  FlowSceneT,
  CompareItemT,
  CompareColumnT,
  CompareSceneT,
  TestsSceneT,
  TerminalTone,
  TerminalLineT,
  TerminalSceneT,
  SolutionSceneT,
  SummarySceneT,
  TimelineScene,
  VideoProps,
} from "../src/props-schema.js";

export type BaseTimelineScene = {
  id: string;
  startFrame: number;
  durationFrames: number;
  sectionLabel: string;
  segments: import("../src/props-schema.js").TimelineSegment[];
};
