import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { authorPrompt } from "../src/generate/opencode.js";

test("authorPrompt embeds all normative sections of docs/RULES.md", () => {
  const rules = readFileSync(path.join(process.cwd(), "docs", "RULES.md"), "utf8").replace(/\r\n/g, "\n");
  const prompt = authorPrompt("two-sum");
  const firstSection = rules.indexOf("\n## ");
  assert.ok(firstSection > 0);
  assert.ok(prompt.includes(rules.slice(firstSection).trim()), "authorPrompt must include RULES sections verbatim");
  for (const line of rules.slice(firstSection).split("\n").filter((l) => l.trim().startsWith("- "))) {
    assert.ok(prompt.includes(line.trim()), `missing rule in prompt: ${line.slice(0, 80)}`);
  }
});

test("authorPrompt is built from the project's RULES.md at call time", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "yvf-prompt-"));
  try {
    mkdirSync(path.join(tmp, "docs"), { recursive: true });
    writeFileSync(
      path.join(tmp, "docs", "RULES.md"),
      "# Rules\n\nIntro\n\n## Custom section\n\n- **Marker rule.** unique-custom-rule-marker-42\n",
      "utf8",
    );
    const prompt = authorPrompt("two-sum", tmp);
    assert.match(prompt, /unique-custom-rule-marker-42/);
    assert.match(prompt, /## Custom section/);
    assert.doesNotMatch(prompt, /No fixed number of `@Test` methods/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("authorPrompt has no task-specific Two Sum instructions and keeps scene structure", () => {
  const prompt = authorPrompt("two-sum");
  assert.doesNotMatch(prompt, /для Two Sum/i);
  assert.doesNotMatch(prompt, /nums = \[3, 2, 4\]/);
  for (const marker of [
    "Обязательные требования:",
    "оптимальным по времени и памяти",
    "НЕ упоминает интерфейс/рендер",
    "5–7 состояний",
    "включая начальное",
    "title, statement, concept",
    "walkthrough",
    "examples[i]",
    "stateTiming",
    "gradle test --tests SolutionTest",
    "Не создавай и не изменяй content/<slug>/validation.json",
  ]) {
    assert.ok(prompt.includes(marker), `prompt should contain ${marker}`);
  }
});
