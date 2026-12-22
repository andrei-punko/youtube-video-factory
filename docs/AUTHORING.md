# Authoring guide: `script.json`, `Solution.java`, `SolutionTest.java`

The pipeline turns one LeetCode problem into a TDD video:
**theory with diagrams → tests → RED run → solution → trace → GREEN run → summary**.

The content author (LLM agent or human) writes three files inside `content/<slug>/`:

| File | Purpose |
|---|---|
| `script.json` | Everything the video shows and says, validated by `ScriptSchema` in `src/schemas.ts`. |
| `Solution.java` | Java 21 solution, `class Solution`, no `package`. Same shape as the LeetCode snippet. |
| `SolutionTest.java` | JUnit 5 tests, `class SolutionTest`, no `package`; as many `@Test` methods as the problem needs (no fixed number). |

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

## Narration rules (text is sent to a Russian TTS)

- Russian, spoken, friendly and concise. 12–30 words per segment, 1–3 sentences. No markdown, no emoji, no code symbols read aloud.
- TTS-friendly: write `о от эн` / `о от эн в квадрате` in Cyrillic instead of `O(n)`, numbers as digits (`9`, `12`),
  `таргет` instead of `target`. Avoid reading raw code; say what it does.
- **For HashMap tasks say «хэш-мапа» and talk about keys:** «есть ли ключ 3 в хэш-мапе», «ключа 4 в хэш-мапе нет», «записываем ключ 2 со значением 1». When explaining what a stored value means, state it explicitly: «ключ 2 уже есть в хэш-мапе: значение 1 — это индекс числа 2 в исходном массиве» (not just «его значение — индекс 1»). Do not say «элемент/число в хэш-таблице» when you mean a key in a HashMap; never bare «таблица»/«в таблице» without naming what it stores. For a HashSet say «множество». (The dictionary fuses `хэш-мапа` → `хэшмАпа` with stress on А.)
- **Write standard spelling for dictionary-handled words** (`индекс`, `стек`, `совпасть`, `сортируем`, `TDD`, `хэш-таблица`): the TTS dictionary in `ttsPronounce()` automatically fixes pronunciation/stress (и́ндекс, стэк/стэка/стэком, совпАсть, сортирУем, ти ди ди — separate and equally stressed, подстрока → подстрокА, fused «хэштаблица»). Task names/difficulty in Latin (`Island Perimeter`, `islandPerimeter`, `Easy`, `Medium`, `Hard`, `LeetCode`), the generated batch titles (`Add Two Numbers`, `Longest Substring Without Repeating Characters`, `Median of Two Sorted Arrays`, `Longest Palindromic Substring`, `Zigzag Conversion`) and `UnsupportedOperationException` are transliterated automatically; write them in normal Latin spelling in the script. In `red1`, prefer the Russian phrase «исключение о неподдерживаемой операции» instead of the English exception class name (do not write `UnsupportedOperationException` in the narration text). Do not distort these words in the script text.
- **Avoid TTS stress traps.** Do not write «пройденные числа» (the synthesizer may stress «числа́») — write «числа, которые мы уже прошли», «элементы левее i». Do not write «число 2/3/4» (the synthesizer may say «число две») — write «текущий элемент — 3», «элемент 2», «равен двум». After synthesis the pipeline checks WER, but it cannot hear stress: read the narration through once for ambiguous words.
- The narration must match the code and the tests exactly (names, order of returned indices, test inputs, complexity).
- **Short closing phrase:** end the `summary` scene with «Всего хорошего, до новых встреч!» (instead of «До следующего видео!» or «До встречи в следующей задаче!»).
- The first segment of a scene should introduce what is on screen; later segments align with `atSegment` reveals.
- **Worked examples:** the `statement` scene must explain **every** example from the statement (each example gets its own segment and `atSegment`). For the `idea` and `walkthrough` scenes pick a non-trivial example where the answer does **not** consist of the first two elements (for Two Sum use Example 2: `nums = [3, 2, 4], target = 6 → [1, 2]`), so the trace actually shows misses and several `put`s before the hit.
- **Title card:** in the final state of the `idea` scene, always include `array` (numbers or string characters, e.g. `["r","a","c","e"]`) and add a variable to `vars` with `label: "ответ"` (value — the correct answer). If the task has a target/goal, add a variable with `label: "target"`. The decorative card on the title slide is built from this automatically.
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
`title` segments: only the greeting / task name / difficulty (e.g. `t1`). Do **not** put the TDD roadmap here — put it as the first segment of the `tests` scene (`ts0`: «Работаем по TDD: сначала теория и схемы, затем тесты, и только потом решение. В конце сверим результат на реальном запуске.») right before writing tests, so the statement is read earlier.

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
Translate the statement to Russian; keep `input`/`output` in LeetCode notation. Show 2–3 examples. Each example has an `atSegment`
with the segment that explains it (the card is highlighted while that segment plays). Explain every example from the statement.
The `statement` scene needs one extra segment per example (e.g. 4 segments: condition + 3 examples).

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
{ "id": "idea", "type": "diagram", "title": "Идея за один проход",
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
- **Visual focus (red frame):** put `highlights`/`pointers` on the concrete elements discussed in that segment's narration (`array.highlights`, `grid.highlights`, `linkedList.highlights`, `tree.highlights`, `set.highlights`, `map` new/`isNew` entries; stack always highlights its top). The renderer draws a red frame around these elements — do not leave them empty when the narration talks about specific cells/nodes and do not highlight everything unnecessarily.
- **Timing:** by default each state is shown during its own `atSegment` narration (never before the speech starts; it changes when the next segment starts). For step-by-step tracing where the old state should stay during narration and the result appears after the segment ends, set `"stateTiming": "after"` on the diagram scene. In `after` mode state changes snap instantly when speech ends (**no crossfade between full slides** — crossfading old/new captions caused visible ghosting/flicker); `scripts/check_flicker.py` runs automatically after every render (`render`/`build`/`variant`, or manually via `cli flicker <slug>`) and fails if a transition changes over multiple frames.
- **Say first, then show collection changes (`"stateTiming": "after"`):** for `idea`/`walkthrough` scenes that add/remove entries in `set`, `map`, `stack`, or `linkedList`, set `"stateTiming": "after"` on the diagram scene. During each narration segment the renderer keeps the previous collection values (with red focus on the element being discussed) and shows the resulting collection only after the speech ends. Never display the new set/map entry or a popped/removed element while the narration is still checking or saying «его нет / нет в множестве / совпало». If a step both checks and mutates (e.g. compare the stack top and pop it), split it into two segments/states: first «проверяем / совпало» with the old collection, then «снимаем / удаляем / добавляем / записываем» whose result appears after that segment.
- Theory (`idea`): 5–7 states walking through the non-trivial example (not the one solved by the first two elements). Use `array`, `map`, `vars`, `caption`; each state must fully describe the current array/highlights/pointers/map/vars/caption.
- Trace (`walkthrough`): same example as `idea`; include `code` with the full `Solution.java` text; one state per segment including the initial state; `activeLines` highlights line ranges (1-based, inclusive) for the current segment. Multiple entries may share an `atSegment` — list them **in execution order**: the timeline aligns each group to a sentence of the narration (`wt2`: line 6 → lines 7–9 → line 14). A multi-line range (`from`..`to`) is automatically expanded into sequential single-line intermediate frames spread over its time slot, so the debugger highlights only **one** line at a time (never several lines at once).

### `tests`
```jsonc
{ "id": "tests", "type": "tests", "title": "Пишем тесты первыми", "fileName": "SolutionTest.java",
  "code": "…exact text of SolutionTest.java…",
  "bullets": [{ "text": "Что проверяет тест", "accent": "cyan", "atSegment": "ts1" }],
  "segments": [ ... ] }
```
The code is typed out automatically during the scene; one bullet per `@Test` method (bullets count must equal the number of `@Test` methods, no fixed target number) explains what it checks and appears with its segment. If the test class has helper methods (`build`, `toArray`, `assertTreeEquals`, …), mention them in the first narration segment. **Describe test cases conceptually:** what situation/edge case it covers and what we expect (e.g. «оба списка пустые → null», «первый список короче — остаток второго прицепляется целиком»). Do not monotonously read out exact input/output number sequences in the `tests` narration or bullets — the concrete values are already visible in the test code.

### `terminal`
```jsonc
{ "id": "red", "type": "terminal", "title": "Запускаем тесты до реализации",
  "command": "gradle test --tests SolutionTest", "auto": "red", "lines": [],
  "badge": { "label": "RED · 5 из 5 тестов падают", "tone": "red", "atSegment": "red2" },
  "segments": [ ... ] }
```
With `"auto": "red"` or `"auto": "green"` the lines are generated from the real run in `validation.json` and rendered in a **Gradle-style console** (`command`: `gradle test --tests SolutionTest`; the test harness itself stays Maven/JUnit). Keep `"lines": []`. Every failed test is listed in RED as `SolutionTest > method() FAILED` followed by its real exception line (so `UnsupportedOperationException` repeats for each test that throws it); long messages are truncated to fit. Badge counts must match the real number of tests. Two segments: run, then conclusion. In the RED scene the renderer automatically shows a `Solution.java · TDD stub` panel with the generated stub (`throw new UnsupportedOperationException("not implemented yet");` highlighted in red); the first narration segment should explain that the solution file still contains only the LeetCode method signature and this exception stub (do not mention the UI panel/renderer in the narration).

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

### Project videos (`kind: "project"`)

For non-LeetCode presentations (e.g. `content/project-overview`): set top-level `"kind": "project"`, omit `number`/`difficulty`, add optional `brand` (`badge`, `label`, `chip`, `repoUrl`) and per-scene `sectionLabel`. The header/title hide LeetCode labels, the title card shows `brand.repoUrl`, and `package.ts` writes a generic description with chapters and a repo link. The pipeline commands are the same (`check`, `stress`, `voice`, `timeline`, `render`), but `fetch`/`generate`/`validate` are skipped because there is no LeetCode problem.

## Java code & tests

- `Solution.java`: `class Solution` (package-private), Java 21, no `package`, no `main`. Optimal algorithm.
- `SolutionTest.java`: JUnit 5 (`org.junit.jupiter.api.Test`, `static org.junit.jupiter.api.Assertions.*`),
  `class SolutionTest` with `private final Solution solution = new Solution();`.
  **If tests have helper methods** (`build`, `toArray`, `assertTreeEquals`, etc.) — mention them in the first narration segment of the `tests` scene (what they do).
  **The number of `@Test` methods is not fixed** — take every example from the statement (LeetCode's `exampleTestcases`
  / examples in `problem.json` and `statement.md`) and add meaningful edge cases from the constraints (duplicates,
  single/empty input, negatives, overflow, extremes). Usually this gives 3–5 tests; do not pad to 6 and do not invent
  artificial cases. For array-returning tasks use `assertArrayEquals` and return indices in the canonical order the
  solution produces.
- Tests are checked twice: against a stub (`throw new UnsupportedOperationException(...)`) they must fail (RED),
  against `Solution.java` they must all pass (GREEN). No test may pass on the stub.
- **Cover examples, meaningful edge cases and guards — no fixed test count.** There is no sacred target such as
  «exactly 6» or «not 6». Take every example from the statement (LeetCode's `exampleTestcases` / examples in
  `problem.json` and `statement.md`), meaningful edge cases from the constraints (duplicates, single/empty input when
  allowed, negatives, overflow, extremes), **and** if `Solution.java` contains a guard / `throw` branch and the
  method's cyclomatic complexity is such that the guard can be tested, add a test covering that guard (for example
  `assertThrows(IllegalArgumentException.class, ...)` for a documented validation branch). Do not invent guards or tests
  just to pad the count. One bullet per `@Test` method; authored badge/narration test counts must match reality
  (badges are also recomputed from `validation.json`; `check` verifies bullets == `@Test` count).
- **Complexity is required regardless of test count:** the `invariant` scene and summary cards must state time and
  space complexity (average and, where relevant, worst case) — tests validate behavior, not Big-O.
- If guard tests are present, the RED run against the stub can show both `ERROR!` and `FAILURE!` lines (e.g. errors
  from calls hitting `UnsupportedOperationException` plus a failed `assertThrows` expecting `IllegalArgumentException`).

## Pipeline commands

```bash
npm run cli -- check <slug>      # schema + atSegment + block coverage validation
npm run cli -- validate <slug>   # Maven/JUnit: RED stub + GREEN solution → validation.json
```
