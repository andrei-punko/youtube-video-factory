import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { authorPrompt } from "../src/generate/opencode.js";

const ROOT = process.cwd();
const RULES = readFileSync(path.join(ROOT, "docs", "RULES.md"), "utf8");
const PROMPT = authorPrompt("two-sum");

type RuleCheck = {
  name: string;
  rules: RegExp;
  prompt: RegExp;
};

// Key rules mirrored in both docs/RULES.md and the generator prompt (authorPrompt in
// src/generate/opencode.ts). If a rule changes, update both places; this test catches drift.
const CHECKS: RuleCheck[] = [
  {
    name: "authorPrompt points to docs/RULES.md",
    rules: /tests\/rules-sync\.test\.ts/,
    prompt: /docs\/RULES\.md/,
  },
  {
    name: "no fixed number of tests",
    rules: /No fixed number of `@Test` methods[\s\S]*?neither “exactly 6” nor “not 6”/,
    prompt: /количество @Test не фиксировано[\s\S]*?«ровно 6»[\s\S]*?«не 6»/,
  },
  {
    name: "cover examples, edge cases, and testable guards",
    rules: /Cover every example from the statement[\s\S]*?meaningful edge cases from the constraints[\s\S]*?guard or exception branch/,
    prompt: /ВСЕ примеры из условия[\s\S]*?значимые крайние случаи из ограничений[\s\S]*?guard\/ветка с исключением/,
  },
  {
    name: "do not invent guards or tests for count",
    rules: /Do not add artificial guards or tests just to reach a count/,
    prompt: /Не придумывай guard'ы и тесты искусственно|Не добавляй guard'ы и тесты искусственно/,
  },
  {
    name: "RED on stub, GREEN on solution",
    rules: /against a stub[\s\S]*?must fail \(RED\)[\s\S]*?must all pass \(GREEN\)/,
    prompt: /На заглушке[\s\S]*?все тесты должны падать[\s\S]*?все проходить/,
  },
  {
    name: "assertThrows for guard branches",
    rules: /assertThrows/,
    prompt: /assertThrows/,
  },
  {
    name: "complexity is required regardless of test count",
    rules: /Complexity is required regardless of test count[\s\S]*?time and space complexity/,
    prompt: /Сложность обязательна независимо от числа тестов[\s\S]*?время и память/,
  },
  {
    name: "helper methods mentioned in first tests segment",
    rules: /Helper methods[\s\S]*?first narration segment of the `tests` scene/,
    prompt: /вспомогательные методы[\s\S]*?в первой реплике сцены tests/,
  },
  {
    name: "one bullet per @Test and count matches badges",
    rules: /One bullet per `@Test` method[\s\S]*?bullets == `@Test` count/,
    prompt: /Сколько @Test в коде — столько же пунктов tests\.bullets[\s\S]*?бейджами RED\/GREEN/,
  },
  {
    name: "title keeps only greeting/task, TDD roadmap in ts0",
    rules: /On the `title` scene say only the greeting, task name, and difficulty[\s\S]*?first segment \(`ts0`\) of the `tests` scene/,
    prompt: /В сцене title только приветствие[\s\S]*?первым сегментом ts0 в начале сцены tests/,
  },
  {
    name: "tests narration is conceptual",
    rules: /Describe test cases conceptually[\s\S]*?Do not monotonously read out exact input\/output number sequences/,
    prompt: /описывай тест-кейсы концептуально[\s\S]*?Не перечисляй монотонно последовательности входных и выходных чисел/,
  },
  {
    name: "closing phrase",
    rules: /«Всего хорошего, до новых встреч!»/,
    prompt: /«Всего хорошего, до новых встреч!»/,
  },
  {
    name: "narration language, length, TTS-friendly spelling",
    rules: /Russian, spoken, friendly and concise\. 12–30 words per segment[\s\S]*?о от эн/,
    prompt: /Озвучка на русском, разговорно и коротко: 12–30 слов на сегмент[\s\S]*?о от эн/,
  },
  {
    name: "HashMap wording: hash map and keys, HashSet as set",
    rules: /«хэш-мапа»[\s\S]*?ключ 3 в хэш-мапе[\s\S]*?For a HashSet say «множество»/,
    prompt: /«хэш-мапа»[\s\S]*?ключ 3 в хэш-мапе[\s\S]*?Для HashSet говори «множество»/,
  },
  {
    name: "standard spelling for dictionary-handled words",
    rules: /индекс.*?стек.*?совпасть.*?сортируем.*?TDD.*?хэш-таблица/,
    prompt: /индекс, стек, совпасть, сортируем, TDD, хэш-таблица/,
  },
  {
    name: "red1 uses Russian exception phrase",
    rules: /In `red1`, prefer the Russian phrase «исключение о неподдерживаемой операции»/,
    prompt: /В red1 не пиши английское имя класса UnsupportedOperationException — говори «исключение о неподдерживаемой операции»/,
  },
  {
    name: "TTS stress traps",
    rules: /«пройденные числа»[\s\S]*?«число 2\/3\/4»/,
    prompt: /«пройденные числа»[\s\S]*?«число 2\/3\/4»/,
  },
  {
    name: "statement explains every example",
    rules: /The `statement` scene must explain \*\*every\*\* example from the statement \(each example gets its own segment and `atSegment`\)/,
    prompt: /В сцене statement разбери ВСЕ примеры из условия: у каждого examples\[i\] должен быть atSegment/,
  },
  {
    name: "idea/walkthrough use non-trivial example",
    rules: /non-trivial example where the answer does \*\*not\*\* consist of the first two elements \(for Two Sum use Example 2/,
    prompt: /нетривиальный пример, где ответ НЕ состоит из первых двух элементов \(для Two Sum — пример 2/,
  },
  {
    name: "stateTiming after and check→change split",
    rules: /`stateTiming: "after"` is enabled[\s\S]*?“Check → change” steps are split into separate segments and states/,
    prompt: /stateTiming: "after"[\s\S]*?раздели его на два сегмента\/состояния/,
  },
  {
    name: "red focus frame on concrete elements",
    rules: /\*\*Red focus frame\.\*\*[\s\S]*?Do not leave highlights empty/,
    prompt: /обязательно указывай highlights\/указатели для конкретных элементов[\s\S]*?не оставляй highlights пустыми/,
  },
  {
    name: "RED scene explains the stub in red1 without mentioning UI",
    rules: /Shows a `Solution\.java · TDD stub` panel[\s\S]*?the first segment \(`red1`\) explains this/,
    prompt: /первая реплика \(red1\) должна объяснять заглушку[\s\S]*?НЕ упоминай в озвучке интерфейс\/рендер/,
  },
];

for (const check of CHECKS) {
  test(`rules sync: ${check.name}`, () => {
    assert.match(RULES, check.rules, `docs/RULES.md is missing or changed the rule "${check.name}"`);
    assert.match(PROMPT, check.prompt, `authorPrompt is out of sync with docs/RULES.md for "${check.name}"`);
  });
}
