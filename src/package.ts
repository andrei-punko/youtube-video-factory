import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { VideoProps } from "../remotion/types.js";
import { loadChannelConfig, type ChannelConfig } from "./channel.js";
import { slugPaths, writeFileAtomic } from "./paths.js";
import { parseVideoProps } from "./props-schema.js";

const CHAPTER_TITLES: Record<string, string> = {
  title: "Введение",
  statement: "Условие задачи",
  naive: "Наивный подход",
  idea: "Идея решения",
  invariant: "Инвариант и сложность",
  tests: "Пишем тесты (JUnit 5)",
  red: "RED: тесты падают на заглушке",
  solution: "Пишем решение",
  walkthrough: "Трассировка на примере",
  green: "GREEN: все тесты проходят",
  summary: "Итоги",
};

function mmss(frame: number, fps: number): string {
  const total = Math.floor(frame / fps);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export type YouTubeMetadata = { title: string; description: string; tags: string[] };

/**
 * Structured YouTube metadata (written as out/<slug>/metadata.json): same title/description/tags that
 * upload.mjs previously derived by parsing description.md, but without the fragile markdown contract.
 */
function sanitizeTag(tag: string): string {
  return tag.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, "");
}

function supportLines(channel: ChannelConfig): string[] {
  return channel.supportBlock.length ? [...channel.supportBlock, ""] : [];
}

export function buildYouTubeMetadata(props: VideoProps, channel: ChannelConfig = loadChannelConfig()): YouTubeMetadata {
  const totalSec = Math.round(props.totalFrames / props.fps);
  const total = `${String(Math.floor(totalSec / 60)).padStart(2, "0")}:${String(totalSec % 60).padStart(2, "0")}`;
  const isProject = props.kind === "project";
  const chapters = props.scenes
    .map((s) => `${mmss(s.startFrame, props.fps)} — ${isProject ? s.sectionLabel : CHAPTER_TITLES[s.id] ?? s.sectionLabel}`)
    .join("\n");
  const extraTags = channel.defaultTags.map(sanitizeTag).filter(Boolean);
  const tags = isProject
    ? [...new Set([...props.tags.map(sanitizeTag).filter(Boolean), ...extraTags])]
    : [...new Set(["leetcode", "java", "tdd", "алгоритмы", props.slug.replace(/-/g, ""), ...extraTags])];
  const hashtagLine = (tags.length ? tags : ["проект"]).map((t) => `#${t}`).join(" ");
  if (isProject) {
    const repoUrl = props.brand?.repoUrl ?? channel.repoUrl;
    const projectTags = props.tags.length ? props.tags : channel.defaultTags;
    const lines = [
      `Обзор проекта ${props.title}${props.titleRu ? `: ${props.titleRu}` : ""}. Темы: ${projectTags.join(", ")}. Длительность: ${total}.`,
      "",
      ...supportLines(channel),
      ...(repoUrl ? ["## Исходный код", "", repoUrl, ""] : []),
      chapters,
      "",
      hashtagLine,
    ];
    return { title: `${props.title} — ${props.titleRu ?? "обзор проекта"}`, description: lines.join("\n"), tags: tags.length ? tags : ["проект"] };
  }
  const lines = [
    `Сложность: ${props.difficulty}. Темы: ${props.tags.join(", ")}. Длительность: ${total}.`,
    "",
    "Разбираем задачу по TDD: сначала теория и схемы, затем пишем тесты, запускаем их в красной фазе (RED), пишем решение и получаем зелёную фазу (GREEN).",
    "",
    ...supportLines(channel),
    chapters,
    "",
    hashtagLine,
  ];
  return {
    title: `${props.title} — TDD-разбор на Java | LeetCode #${props.number}`,
    description: lines.join("\n"),
    tags,
  };
}

export async function writePackageExtras(opts: { slug: string; propsPath?: string; outDir?: string }): Promise<{ descriptionPath: string; metadataPath: string }> {
  const paths = slugPaths(opts.slug, { outDir: opts.outDir });
  const propsPath = opts.propsPath ?? paths.propsPath;
  const outDir = paths.outDir;
  const props = parseVideoProps(JSON.parse(await readFile(propsPath, "utf8")), propsPath);
  await mkdir(outDir, { recursive: true });
  const channel = loadChannelConfig();
  const meta = buildYouTubeMetadata(props, channel);
  const metadataPath = path.join(outDir, "metadata.json");
  await writeFileAtomic(metadataPath, JSON.stringify(meta, null, 2) + "\n");

  const chapters = props.scenes.map((s) => `${mmss(s.startFrame, props.fps)} — ${CHAPTER_TITLES[s.id] ?? s.sectionLabel}`).join("\n");
  const projectChapters = props.scenes.map((s) => `${mmss(s.startFrame, props.fps)} — ${s.sectionLabel}`).join("\n");
  const totalSec = Math.round(props.totalFrames / props.fps);
  const total = `${String(Math.floor(totalSec / 60)).padStart(2, "0")}:${String(totalSec % 60).padStart(2, "0")}`;
  const rel = (p: string) => path.relative(outDir, p).replace(/\\/g, "/");

  if (props.kind === "project") {
    const repoUrl = props.brand?.repoUrl ?? channel.repoUrl;
    const projectTags = props.tags
      .map((t) => "#" + t.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, ""))
      .filter((t) => t.length > 1);
    const descriptionLines = [
      `# ${props.title} — ${props.titleRu ?? "обзор проекта"}`,
      "",
      `Обзор проекта ${props.title}${props.titleRu ? `: ${props.titleRu}` : ""}. Темы: ${props.tags.join(", ")}. Длительность: ${total}.`,
      "",
      ...supportLines(channel),
      ...(repoUrl ? ["## Исходный код", "", repoUrl, ""] : []),
      "## Главы",
      "",
      projectChapters,
      "",
      "## Файлы",
      "",
      "- `video.mp4` — готовое видео 1920×1080, 30 fps, H.264/AAC, −16 LUFS",
      "- `subtitles.srt` — субтитры для YouTube (русский, оригинальный текст озвучки)",
      "- `thumbnail.png` — обложка",
      `- \`${rel(path.join("content", props.slug, "script.json"))}\` — сценарий и тайминги`,
      "",
      "## Хештеги",
      "",
      projectTags.length ? projectTags.join(" ") : "#проект",
      "",
    ];
    const description = descriptionLines.join("\n");
    const descriptionPath = path.join(outDir, "description.md");
    await writeFileAtomic(descriptionPath, description);
    return { descriptionPath, metadataPath };
  }

  const description = [
    `# ${props.title} — TDD-разбор на Java | LeetCode #${props.number}`,
    "",
    `Сложность: ${props.difficulty}. Темы: ${props.tags.join(", ")}. Длительность: ${total}.`,
    "",
    "Разбираем задачу по TDD: сначала теория и схемы, затем пишем тесты, запускаем их в красной фазе (RED), пишем решение и получаем зелёную фазу (GREEN).",
    "",
    ...supportLines(channel),
    "## Главы",
    "",
    chapters,
    "",
    "## Файлы",
    "",
    "- `video.mp4` — готовое видео 1920×1080, 30 fps, H.264/AAC",
    "- `subtitles.srt` — субтитры для YouTube (русский, оригинальный текст озвучки)",
    "- `thumbnail.png` — обложка",
    `- \`${rel(path.join("content", props.slug, "Solution.java"))}\` — решение`,
    `- \`${rel(path.join("content", props.slug, "SolutionTest.java"))}\` — тесты JUnit 5`,
    `- \`${rel(path.join("content", props.slug, "statement.md"))}\` — условие`,
    `- \`${rel(path.join("content", props.slug, "validation.json"))}\` — реальный прогон Maven (RED/GREEN)`,
    "",
    "## Хештеги",
    "",
    `#leetcode #java #tdd #алгоритмы #${props.slug.replace(/-/g, "")}`,
    "",
  ].join("\n");
  const descriptionPath = path.join(outDir, "description.md");
  await writeFileAtomic(descriptionPath, description);
  return { descriptionPath, metadataPath };
}
