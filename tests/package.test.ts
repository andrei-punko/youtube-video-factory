import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CHANNEL_CONFIG } from "../src/channel.js";
import { buildYouTubeMetadata } from "../src/package.js";

const NEUTRAL_CHANNEL = { ...DEFAULT_CHANNEL_CONFIG, supportBlock: [], defaultTags: [] };

const baseProps = {
  fps: 30,
  width: 1920,
  height: 1080,
  totalFrames: 1800,
  slug: "two-sum",
  title: "Two Sum",
  number: 1,
  difficulty: "Easy",
  tags: ["LeetCode"],
  scenes: [
    { id: "title", type: "title", startFrame: 0, durationFrames: 900, sectionLabel: "Введение", segments: [], chips: [] },
    { id: "summary", type: "summary", startFrame: 900, durationFrames: 900, sectionLabel: "Итоги", segments: [], cards: [] },
  ],
  narration: [],
};

test("buildYouTubeMetadata produces structured title, description and tags for LeetCode video", () => {
  const meta = buildYouTubeMetadata(baseProps as never, NEUTRAL_CHANNEL);
  assert.equal(meta.title, "Two Sum — TDD-разбор на Java | LeetCode #1");
  assert.deepEqual(meta.tags, ["leetcode", "java", "tdd", "алгоритмы", "twosum"]);
  assert.match(meta.description, /^Сложность: Easy\. Темы: LeetCode\. Длительность: 01:00\./);
  assert.match(meta.description, /00:00 — Введение\n00:30 — Итоги/);
  assert.match(meta.description, /#leetcode #java #tdd #алгоритмы #twosum$/);
  assert.doesNotMatch(meta.description, /## Файлы|## Главы|## Хештеги/);
});

test("buildYouTubeMetadata is project-aware", () => {
  const meta = buildYouTubeMetadata(
    {
      ...baseProps,
      kind: "project",
      title: "Demo",
      titleRu: "Обзор",
      slug: "project-overview",
      number: 0,
      tags: ["TDD", "Qwen3-TTS"],
      brand: { repoUrl: "https://example.com/repo" },
      scenes: [
        { id: "title", type: "title", startFrame: 0, durationFrames: 1800, sectionLabel: "Введение", segments: [], chips: [] },
      ],
    } as never,
    NEUTRAL_CHANNEL,
  );
  assert.equal(meta.title, "Demo — Обзор");
  assert.deepEqual(meta.tags, ["tdd", "qwen3tts"]);
  assert.match(meta.description, /Обзор проекта Demo: Обзор\. Темы: TDD, Qwen3-TTS\./);
  assert.match(meta.description, /## Исходный код\n\nhttps:\/\/example\.com\/repo/);
  assert.match(meta.description, /#tdd #qwen3tts$/);
  assert.doesNotMatch(meta.description, /## Файлы|## Главы|## Хештеги|leetcode/i);
});

test("buildYouTubeMetadata uses channel config for support, repo and extra tags", () => {
  const meta = buildYouTubeMetadata(baseProps as never, {
    repoUrl: "https://example.com/repo",
    supportBlock: ["Поддержать канал: https://example.com/donate"],
    supportMarker: "example.com/donate",
    defaultTags: ["Algorithms", "java"],
    categoryId: "28",
    playlistId: "",
  });
  assert.match(meta.description, /Поддержать канал: https:\/\/example\.com\/donate/);
  assert.ok(meta.tags.includes("algorithms"));
  assert.ok(meta.tags.includes("java"));
  assert.doesNotMatch(meta.description, /donationalerts|andrei-punko/);
});
