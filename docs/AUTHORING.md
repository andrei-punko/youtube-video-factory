# Authoring guide: `script.json`, `Solution.java`, `SolutionTest.java`

The pipeline turns one LeetCode problem into a TDD video:
**theory with diagrams → tests → RED run → solution → trace → GREEN run → summary**.

Normative content rules (tests, narration, visuals, timing) live in [`RULES.md`](RULES.md); this guide covers the file layout, `script.json` schema, and scene-specific data.

The content author (LLM agent or human) writes three files inside `content/<slug>/`:

| File | Purpose |
|---|---|
| `script.json` | Everything the video shows and says, validated by `ScriptSchema` in `src/schemas.ts`. |
| `Solution.java` | Java 21 solution, `class Solution`, no `package`. Same shape as the LeetCode snippet. |
| `SolutionTest.java` | JUnit 5 tests, `class SolutionTest`, no `package`; as many `@Test` methods as the problem needs (see [`RULES.md#tests`](RULES.md#tests)). |

A complete, working example for Two Sum lives in `docs/example-script.json`. Read `src/schemas.ts` for exact field names and enums before writing.

The narration examples in this guide are in Russian because the generated videos are Russian-language. The schema field names and scene types are language-neutral.

## Top-level `script.json`

```jsonc
{
  "slug": "two-sum",              // same as the folder name
  "title": "Two Sum",
  "titleRu": "Сумма двух чисел",
  "number": 1,                    // LeetCode questionId as a number
  "difficulty": "Easy",           // Easy | Medium | Hard
  "tags": ["Array", "Hash Table"],
  "language": "java",
  "scenes": [ /* 11 scenes, in this order */ ]
}
```

Scene `type`s in order (scene `id`s are free-form but keep these for consistent header labels):
`title`, `statement`, `concept` (naive approach), `diagram` (idea), `concept` (invariant & complexity),
`tests`, `terminal` (RED), `solution`, `diagram` (trace with code), `terminal` (GREEN), `summary`.

Every scene has `segments: [{ "id": "...", "text": "..." }]` — the narration, in order. Segment ids must be
unique across the **whole** script. Visual elements reference segment ids with `atSegment`; the element
appears when that segment starts. `atSegment` must exist in the **same scene**.

## Diagram data rules

Narration wording, pronunciation, and example rules are in [`RULES.md#narration-and-text`](RULES.md#narration-and-text). The following rules are specific to diagram scene fields:

- **Title card:** in the final state of the `idea` scene, always include `array` (numbers or string characters, e.g. `["r","a","c","e"]`) and add a variable to `vars` with `label: "ответ"` (value — the correct answer). If the task has a target/goal, add a variable with `label: "target"`. The decorative card on the title slide is built from this automatically.
- **Map labels and focus:** optional `mapType` (for example `Map<Character, Integer>`), `mapCaption` (for example `символ → частота`), `focusKeys` (explicit map keys to highlight) and `focusVars` (explicit variable labels to highlight, e.g. list heads) on a diagram state override the default `HashMap<Integer, Integer>` / «число → индекс» header and the `complement` heuristic.
- **Tasks without a hash table:** if the algorithm has no table/set, omit `map`, `mapTitle`, and `set` from `diagram` states — the right panel becomes a variables panel. Show the needed values (`minPrice`, `maxProfit`, `left`, `right`, `mid`, etc.) in `vars`.
- **Set (`HashSet`):** if only membership/uniqueness is needed (for example, Contains Duplicate), use `Set<Integer> seen = new HashSet<>()` and `!seen.add(x)` in Java, not a `HashMap` with an unused value. On the diagram, show the set via `set: { "title": "seen", "values": ["1", "2", "3"], "highlights": [{ "index": 1, "accent": "cyan", "isNew": true }] }` (without `map`/`mapTitle`). If key→value or key→index pairs are needed, use `HashMap` and `map`.
- **Stack:** if the algorithm uses a stack, add `stack: { "title": "stack", "values": ["(", "["] }` to states — values are listed bottom to top (the last element is the top); it is drawn in a separate right panel (higher priority than `map`). Show the character/number array in `array` (for example, `["(", "[", "]", "(", ")"]`) and pointers `i` in `array.pointers`.
- **Grid:** for 2D array tasks, use `grid: { "title": "grid", "cells": [[0,1,0],[1,1,0]], "highlights": [{ "row": 0, "col": 1, "accent": "cyan" }] }` instead of `array` (if `array` is absent, the grid is drawn in the array area). Keep the example compact (up to 5×5) and put mutable values in `vars`.
- **Strings:** a string can be shown as a character array: `array.values: ["r","a","c","e"]`.
- **Linked list:** `linkedList: { "title": "list", "values": [1, 2, 4], "highlights": [{ "index": 1, "accent": "cyan" }] }`. In the final state of `idea`, include the resulting list and `vars` with label «ответ» (the title card is built from `linkedList.values` and «ответ»). In tests, create nodes directly: `new ListNode(1, new ListNode(2))` — `ListNode` (`val`, `next`) is already in the `src/main/java` harness. Do not use `map` for lists.
- **Tree:** `tree: { "title": "tree", "values": [3, 9, 20, null, null, 15, 7], "highlights": [{ "index": 2, "accent": "cyan" }] }` — LeetCode level-order, `null` for missing children, `highlights.index` is the index in this array. In tests: `new TreeNode(val, left, right)` — `TreeNode` (`val`, `left`, `right`) is already in the harness. Keep the tree example compact (up to 9–11 nodes).

## Scene types

### `title`
```jsonc
{ "id": "title", "type": "title", "subtitle": "TDD-разбор: теория → тесты → решение",
  "chips": [{ "text": "LeetCode #1", "accent": "violet" }, { "text": "Easy", "accent": "green" }],
  "segments": [ ... ] }
```
`accent`: `violet | cyan | green | amber | red | blue`.
`title` segments: see [`RULES.md#narration-and-text`](RULES.md#narration-and-text) (only the greeting / task name / difficulty; the TDD roadmap goes to `ts0` at the start of `tests`).

### `statement`
```jsonc
{ "id": "statement", "type": "statement",
  "statement": { "lead": "Одно-два предложения — суть задачи.", "body": ["Детали и ограничения."], "note": "Follow-up или важное замечание." },
  "examples": [
    { "input": "nums = [2, 7, 11, 15], target = 9", "output": "[0, 1]", "explanation": "2 + 7 = 9", "atSegment": "st2" },
    { "input": "nums = [3, 2, 4], target = 6", "output": "[1, 2]", "explanation": "2 + 4 = 6", "atSegment": "st3" },
    { "input": "nums = [3, 3], target = 6", "output": "[0, 1]", "explanation": "3 + 3 = 6", "atSegment": "st4" }
  ],
  "segments": [ ... ] }
```
Each example has an `atSegment` with the segment that explains it (the card is highlighted while that segment plays). Translation, example count, and segment rules: [`RULES.md#narration-and-text`](RULES.md#narration-and-text).

### `concept`
Used twice: naive approach (3 cards) and invariant/complexity (4 cards).
```jsonc
{ "id": "naive", "type": "concept", "title": "Наивный подход", "kicker": "Как решать «в лоб»",
  "formula": "nums[i] + nums[j] = target", "footnote": "Вывод или follow-up.",
  "cards": [{ "title": "...", "text": "До 140 символов.", "accent": "amber", "tag": "O(n²)", "atSegment": "nv1" }],
  "segments": [ ... ] }
```
Cards appear one by one as their `atSegment` starts. `formula` and `footnote` are optional.

### `diagram`
Theory diagram (no `code`) or trace (with `code`):
```jsonc
{ "id": "idea", "type": "diagram", "stateTiming": "after", "title": "Идея за один проход",
  "subtitle": "nums = [2, 7, 11, 15], target = 9", "arrayLabel": "nums",
  "states": [{
    "atSegment": "idea1",
    "array": { "values": [2, 7, 11, 15],
               "highlights": [{ "index": 0, "accent": "violet" }],
               "pointers": [{ "index": 0, "label": "i", "accent": "violet" }] },
    "mapTitle": "seen",
    "map": [{ "key": "2", "value": "0", "accent": "violet", "isNew": true }],
    "vars": [{ "label": "complement", "value": "9 − 2 = 7", "accent": "amber" }],
    "caption": "Короткая подпись-вывод под схемой."
  }],
  "code": { "fileName": "Solution.java", "code": "…same text as Solution.java…",
            "activeLines": [{ "from": 8, "to": 9, "atSegment": "wt3" }] },
  "segments": [ ... ] }
```
- The active state is the last one whose `atSegment` has started. Each state replaces the previous one; make each state self-contained (include all map entries/vars/highlights that are still valid).
- Focus frame, timing (`stateTiming: "after"`, check→change splitting, instant snaps), and tracing rules: [`RULES.md#visuals-timing-and-tracing`](RULES.md#visuals-timing-and-tracing). Every `idea`/`walkthrough` diagram scene must set `"stateTiming": "after"`: the previous state stays visible during its narration segment and the result appears when that segment ends.
- Theory (`idea`): 5–7 states walking through the non-trivial example. Use `array`, `map`, `vars`, `caption`; each state must fully describe the current array/highlights/pointers/map/vars/caption.
- Trace (`walkthrough`): same example as `idea`; include `code` with the full `Solution.java` text; one state per segment including the initial state; `activeLines` highlights line ranges (1-based, inclusive) for the current segment. Multiple entries may share an `atSegment` — list them **in execution order**: the timeline aligns each group to a sentence of the narration (`wt2`: line 6 → lines 7–9 → line 14). A multi-line range (`from`..`to`) is automatically expanded into sequential single-line intermediate frames spread over its time slot.

### `tests`
```jsonc
{ "id": "tests", "type": "tests", "title": "Пишем тесты первыми", "fileName": "SolutionTest.java",
  "code": "…exact text of SolutionTest.java…",
  "bullets": [{ "text": "Что проверяет тест", "accent": "cyan", "atSegment": "ts1" }],
  "segments": [ ... ] }
```
The code is typed out automatically during the scene. One bullet per `@Test` method explains what it checks and appears with its segment; test coverage, narration, helper-method, and bullet rules are in [`RULES.md#tests`](RULES.md#tests) and [`RULES.md#narration-and-text`](RULES.md#narration-and-text).

### `terminal`
```jsonc
{ "id": "red", "type": "terminal", "title": "Запускаем тесты до реализации",
  "command": "gradle test --tests SolutionTest", "auto": "red", "lines": [],
  "badge": { "label": "RED · 5 из 5 тестов падают", "tone": "red", "atSegment": "red2" },
  "segments": [ ... ] }
```
With `"auto": "red"` or `"auto": "green"` the lines are generated from the real run in `validation.json` and rendered in a **Gradle-style console** (`command`: `gradle test --tests SolutionTest`; the test harness itself stays Maven/JUnit). Keep `"lines": []`. Every failed test is listed in RED as `SolutionTest > method() FAILED` followed by its real exception line (so `UnsupportedOperationException` repeats for each test that throws it); long messages are truncated to fit. Badge counts must match the real number of tests. Two segments: run, then conclusion. RED scene stub-panel behavior is described in [`RULES.md#visuals-timing-and-tracing`](RULES.md#visuals-timing-and-tracing); the first narration segment should explain that the solution file still contains only the LeetCode method signature and this exception stub (do not mention the UI panel/renderer in the narration).

### `solution`
```jsonc
{ "id": "solution", "type": "solution", "title": "Пишем решение", "fileName": "Solution.java",
  "code": "…exact text of Solution.java…",
  "blocks": [{ "fromLine": 1, "toLine": 7, "atSegment": "sol1" }],
  "plan": [{ "title": "Короткий шаг", "detail": "код или мысль", "atSegment": "sol1" }],
  "segments": [ ... ] }
```
- `blocks` must partition the code lines in order: first `fromLine = 1`, each next `fromLine = previous.toLine + 1`, last `toLine` = number of code lines. Each block is typed while its segment is spoken, so give each block its own segment.
- `plan`: one item per block with the same `atSegment`.

### `summary`
```jsonc
{ "id": "summary", "type": "summary", "title": "Итоги", "footer": "Two Sum · LeetCode #1 · Easy",
  "cards": [{ "label": "Время", "value": "O(n)", "detail": "один проход, HashMap за O(1)", "accent": "cyan" }],
  "segments": [ ... ] }
```
4 cards (2×2): time, memory, key idea, TDD/tests.

### `flow` — pipeline or step-by-step diagram (project videos)

```jsonc
{ "id": "architecture", "type": "flow", "title": "Архитектура пайплайна", "kicker": "Семь этапов",
  "subtitle": "От условия LeetCode до приватного черновика на YouTube",
  "note": "Секреты — в локальном .env, в git только шаблон .env.example",
  "stages": [{ "label": "fetch", "detail": "Что делает этап.", "tech": ["LeetCode GraphQL"],
               "result": "problem.json", "accent": "blue", "atSegment": "arch2" }],
  "segments": [ ... ] }
```
Stages are laid out left to right; the stage whose `atSegment` has started is highlighted with a red frame and shown in the detail panel. `atSegment` is optional (defaults to scene start). Up to 8 stages.

### `compare` — two columns with a takeaway (GPU vs CPU, YouTube quotas)

```jsonc
{ "id": "compute", "type": "compare", "title": "GPU vs CPU: кто что делает",
  "left": { "title": "GPU · CUDA", "accent": "green", "items": [
    { "title": "Qwen3-TTS 1.7B Base", "metric": "RTF ~3.0–3.5", "text": "Клон голоса", "atSegment": "cmp2" } ] },
  "right": { "title": "CPU", "accent": "cyan", "items": [ ... ] },
  "takeaway": "Вывод под колонками.", "takeawayAtSegment": "cmp7", "footnote": "Оговорка к цифрам.",
  "segments": [ ... ] }
```
Items sharing one `atSegment` are highlighted together; passed items stay dimmed. `takeawayAtSegment` controls when the bottom conclusion appears.

### Project videos

For non-LeetCode presentations (e.g. `content/project-overview`): set top-level `"kind": "project"`, omit `number`/`difficulty`, add optional `brand` (`badge`, `label`, `chip`, `repoUrl`) and per-scene `sectionLabel`. The header/title hide LeetCode labels, the title card shows `brand.repoUrl`, and `package.ts` writes a generic description with chapters and a repo link. Commands and pipeline details: [`PIPELINE.md#project-videos`](PIPELINE.md#project-videos).

## Java code & tests

- `Solution.java`: `class Solution` (package-private), Java 21, no `package`, no `main`. Optimal algorithm.
- `SolutionTest.java`: JUnit 5 (`org.junit.jupiter.api.Test`, `static org.junit.jupiter.api.Assertions.*`), `class SolutionTest` with `private final Solution solution = new Solution();`. `ListNode` (`val`, `next`) and `TreeNode` (`val`, `left`, `right`) are already in the `src/main/java` harness.
- Test coverage, number of `@Test` methods, edge cases, guards, helper-method narration, RED/GREEN behavior, assertions, and complexity requirements are in [`RULES.md#tests`](RULES.md#tests).

## Pipeline commands

```bash
npm run cli -- check <slug>      # schema + atSegment + block coverage validation
npm run cli -- validate <slug>   # Maven/JUnit: RED stub + GREEN solution → validation.json
```

Full command list and step descriptions: [`PIPELINE.md#pipeline-steps`](PIPELINE.md#pipeline-steps).
