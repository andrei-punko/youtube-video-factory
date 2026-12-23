export type Accent = "violet" | "cyan" | "green" | "amber" | "red" | "blue";

export type Token = { content: string; color?: string; fontStyle?: number };
export type TokenLine = Token[];

export type WordFrame = { text: string; startFrame: number; endFrame: number };
export type Caption = { text: string; startFrame: number; endFrame: number; words: WordFrame[] };

export type TimelineSegment = {
  id: string;
  sceneId: string;
  text: string;
  audio: string; // relative to public dir
  /** Global frames. */
  startFrame: number;
  durationFrames: number;
  words: WordFrame[];
  captions: Caption[];
};

export type BaseTimelineScene = {
  id: string;
  startFrame: number;
  durationFrames: number;
  sectionLabel: string;
  segments: TimelineSegment[];
};

export type ExampleT = { input: string; output: string; explanation?: string; atFrame?: number };

export type TitlePreview = {
  arrayLabel: string;
  values: (number | string)[];
  highlights: { index: number; accent: Accent }[];
  badge?: string;
  note?: { label: string; value: string };
  result?: string;
  /** Additional inputs shown above the main visual (e.g. source linked lists, second array). */
  inputs?: { label: string; value: string; accent?: Accent }[];
  /** Grid input preview (Island Perimeter): cells + highlighted land cells. */
  grid?: { cells: (number | string)[][]; highlights?: { row: number; col: number; accent: Accent }[] };
};

export type TitleSceneT = BaseTimelineScene & {
  type: "title";
  subtitle?: string;
  badge?: string;
  chips: { text: string; accent: Accent }[];
  /** Decorative preview card, derived by the timeline builder from the final state of the `idea` diagram. */
  preview?: TitlePreview;
};

export type StatementSceneT = BaseTimelineScene & {
  type: "statement";
  statement: { lead: string; body: string[]; note?: string };
  examples: ExampleT[];
};

export type ConceptSceneT = BaseTimelineScene & {
  type: "concept";
  title: string;
  kicker?: string;
  formula?: string;
  footnote?: string;
  cards: { title: string; text: string; accent: Accent; tag?: string; atFrame: number }[];
};

export type DiagramStateT = {
  atFrame: number;
  array?: {
    values: (number | string)[];
    pointers?: { index: number; label: string; accent?: Accent }[];
    highlights?: { index: number; accent: Accent }[];
  };
  mapTitle?: string;
  mapType?: string;
  mapCaption?: string;
  focusKeys?: string[];
  focusVars?: string[];
  map?: { key: string; value: string; accent?: Accent; isNew?: boolean }[];
  set?: { title?: string; values: (number | string)[]; highlights?: { index: number; accent: Accent; isNew?: boolean }[] };
  stack?: { title?: string; values: (number | string)[] };
  grid?: {
    title?: string;
    cells: (number | string)[][];
    highlights?: { row: number; col: number; accent: Accent }[];
  };
  linkedList?: { title?: string; values: (number | string)[]; highlights?: { index: number; accent: Accent }[] };
  tree?: { title?: string; values: (number | string | null)[]; highlights?: { index: number; accent: Accent }[] };
  vars?: { label: string; value: string; accent?: Accent }[];
  caption?: string;
};

export type DiagramSceneT = BaseTimelineScene & {
  type: "diagram";
  title: string;
  subtitle?: string;
  arrayLabel: string;
  stateTiming?: "during" | "after";
  states: DiagramStateT[];
  code?: {
    fileName: string;
    tokens: TokenLine[];
    activeLines: { from: number; to: number; atFrame: number }[];
  };
};

export type FlowStageT = {
  label: string;
  detail: string;
  tech: string[];
  result?: string;
  accent: Accent;
  atFrame: number;
};

export type FlowSceneT = BaseTimelineScene & {
  type: "flow";
  title: string;
  kicker?: string;
  subtitle?: string;
  stages: FlowStageT[];
  note?: string;
};

export type CompareItemT = {
  title: string;
  metric?: string;
  text?: string;
  accent?: Accent;
  atFrame: number;
};

export type CompareColumnT = {
  title: string;
  kicker?: string;
  accent: Accent;
  items: CompareItemT[];
};

export type CompareSceneT = BaseTimelineScene & {
  type: "compare";
  title: string;
  kicker?: string;
  subtitle?: string;
  left: CompareColumnT;
  right: CompareColumnT;
  takeaway?: string;
  takeawayAtFrame?: number;
  footnote?: string;
};

export type TestsSceneT = BaseTimelineScene & {
  type: "tests";
  title: string;
  fileName: string;
  tokens: TokenLine[];
  codeLength: number;
  typingStartFrame: number;
  typingEndFrame: number;
  typingChunks: { fromChar: number; toChar: number; typeStartFrame: number; typeEndFrame: number }[];
  bullets: { text: string; accent: Accent; atFrame: number }[];
};

export type TerminalTone = "plain" | "dim" | "red" | "green" | "amber" | "bold" | "cyan";
export type TerminalLineT = { text: string; tone: TerminalTone; atFrame?: number };

export type TerminalSceneT = BaseTimelineScene & {
  type: "terminal";
  title: string;
  kicker?: string;
  windowTitle?: string;
  windowRight?: string;
  command: string;
  lines: TerminalLineT[];
  /** Stub Solution.java shown during RED so viewers see the UnsupportedOperationException placeholder. */
  stub?: { code: string; tokens: TokenLine[] };
  badge?: { label: string; tone: "red" | "green" | "amber" | "cyan"; atFrame: number };
  revealStartFrame: number;
  revealEndFrame: number;
};

export type SolutionSceneT = BaseTimelineScene & {
  type: "solution";
  title: string;
  fileName: string;
  tokens: TokenLine[];
  codeLength: number;
  lineStartChars: number[];
  blocks: { fromLine: number; toLine: number; atFrame: number; typeStartFrame: number; typeEndFrame: number }[];
  plan: { title: string; detail: string; atFrame: number }[];
};

export type SummarySceneT = BaseTimelineScene & {
  type: "summary";
  title: string;
  cards: { label: string; value: string; detail?: string; accent: Accent }[];
  footer?: string;
};

export type TimelineScene =
  | TitleSceneT
  | StatementSceneT
  | ConceptSceneT
  | DiagramSceneT
  | FlowSceneT
  | CompareSceneT
  | TestsSceneT
  | TerminalSceneT
  | SolutionSceneT
  | SummarySceneT;

export type VideoProps = {
  fps: number;
  width: number;
  height: number;
  totalFrames: number;
  slug: string;
  title: string;
  titleRu?: string;
  kind?: "leetcode" | "project";
  brand?: { badge?: string; label?: string; chip?: string; repoUrl?: string };
  number: number;
  difficulty: string;
  tags: string[];
  scenes: TimelineScene[];
  narration: TimelineSegment[];
  /** Burned-in captions are disabled by default; SRT can still be generated on request. */
  showSubtitles?: boolean;
};
