import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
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

export async function writePackageExtras(opts: { slug: string; propsPath?: string; outDir?: string }): Promise<{ descriptionPath: string }> {
  const paths = slugPaths(opts.slug, { outDir: opts.outDir });
  const propsPath = opts.propsPath ?? paths.propsPath;
  const outDir = paths.outDir;
  const props = parseVideoProps(JSON.parse(await readFile(propsPath, "utf8")), propsPath);
  await mkdir(outDir, { recursive: true });

  const chapters = props.scenes.map((s) => `${mmss(s.startFrame, props.fps)} — ${CHAPTER_TITLES[s.id] ?? s.sectionLabel}`).join("\n");
  const projectChapters = props.scenes.map((s) => `${mmss(s.startFrame, props.fps)} — ${s.sectionLabel}`).join("\n");
  const totalSec = Math.round(props.totalFrames / props.fps);
  const total = `${String(Math.floor(totalSec / 60)).padStart(2, "0")}:${String(totalSec % 60).padStart(2, "0")}`;
  const rel = (p: string) => path.relative(outDir, p).replace(/\\/g, "/");

  if (props.kind === "project") {
    const repoUrl = props.brand?.repoUrl ?? "";
    const projectTags = props.tags
      .map((t) => "#" + t.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, ""))
      .filter((t) => t.length > 1);
    const descriptionLines = [
      `# ${props.title} — ${props.titleRu ?? "обзор проекта"}`,
      "",
      `Обзор проекта ${props.title}${props.titleRu ? `: ${props.titleRu}` : ""}. Темы: ${props.tags.join(", ")}. Длительность: ${total}.`,
      "",
      "Поддержать канал: https://www.donationalerts.com/r/andd3dfx",
      "GitHub: https://github.com/andrei-punko",
      "",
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
    return { descriptionPath };
  }

  const description = [
    `# ${props.title} — TDD-разбор на Java | LeetCode #${props.number}`,
    "",
    `Сложность: ${props.difficulty}. Темы: ${props.tags.join(", ")}. Длительность: ${total}.`,
    "",
    "Разбираем задачу по TDD: сначала теория и схемы, затем пишем тесты, запускаем их в красной фазе (RED), пишем решение и получаем зелёную фазу (GREEN).",
    "",
    "Поддержать канал: https://www.donationalerts.com/r/andd3dfx",
    "GitHub: https://github.com/andrei-punko",
    "",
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
  return { descriptionPath };
}
