import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { emitProgress } from "../events.js";
import { loadScript } from "../content/script.js";
import { slugPaths } from "../paths.js";
import { validateJava } from "../validate/java.js";

const DEFAULT_GENERATION_MODEL = "opencode-go/deepseek-v4.1-flash";

/** Max source line length that fits the code windows at their base monospace size. */
export const MAX_SOLUTION_LINE_LENGTH = 80;

export function solutionLineWidthProblems(text: string, fileName = "Solution.java"): string[] {
  return text
    .split(/\r?\n/)
    .map((line, i) => ({ line: i + 1, length: line.length }))
    .filter((l) => l.length > MAX_SOLUTION_LINE_LENGTH)
    .map((l) => `${fileName} line ${l.line} is ${l.length} chars (max ${MAX_SOLUTION_LINE_LENGTH}) — wrap it`);
}

/** Model used for content generation. Must stay on the opencode-go subscription to avoid pay-as-you-go charges. */
export const GENERATION_MODEL = process.env.OPENCODE_MODEL ?? DEFAULT_GENERATION_MODEL;

export function generationModel(): string {
  return process.env.OPENCODE_MODEL ?? DEFAULT_GENERATION_MODEL;
}

function opencodeTimeoutMs(): number {
  const configured = Number(process.env.OPENCODE_TIMEOUT_MS);
  return Number.isFinite(configured) && configured >= 60_000 ? configured : 30 * 60 * 1000;
}

/** Refuse non-opencode-go models unless the user explicitly opted in (OpenCode Zen is pay-as-you-go). */
export function assertModelBillingAllowed(model: string, env: NodeJS.ProcessEnv = process.env): void {
  if (!model.startsWith("opencode-go/") && env.OPENCODE_ALLOW_NON_GO !== "1") {
    throw new Error(
      `[generate] refusing to run model "${model}" outside opencode-go/ (OpenCode Zen is pay-as-you-go). ` +
        `Unset OPENCODE_MODEL or set OPENCODE_ALLOW_NON_GO=1 to allow this model intentionally.`,
    );
  }
}

export type OpenCodeRunResult = {
  sessionID: string | null;
  model: string;
  text: string;
  tokens: number;
  cost: number;
  exitCode: number;
  rawLogPath: string;
  stderr: string;
};

type OpenCodeEvent = {
  type?: string;
  sessionID?: string;
  part?: {
    type?: string;
    text?: string;
    tokens?: { total?: number; input?: number; output?: number };
    cost?: number;
    reason?: string;
  };
  error?: unknown;
};

function readRulesSections(projectRoot: string): string {
  const rulesPath = path.join(projectRoot, "docs", "RULES.md");
  const md = readFileSync(rulesPath, "utf8").replace(/\r\n/g, "\n");
  const lines = md.split("\n");
  const firstSection = lines.findIndex((l) => /^##\s+/.test(l));
  if (firstSection < 0) throw new Error(`no rule sections found in ${rulesPath}`);
  return lines.slice(firstSection).join("\n").trim();
}

export function authorPrompt(slug: string, projectRoot = process.cwd()): string {
  const rules = readRulesSections(projectRoot);
  return [
    `Ты — автор образовательного видео по LeetCode в TDD-формате. Задача: "${slug}".`,
    "",
    "Нормативные правила контента ниже взяты из docs/RULES.md (единственный источник правил — соблюдай их полностью):",
    "",
    rules,
    "",
    "Прочитай также в проекте:",
    "1. docs/AUTHORING.md — описание сцен и схемы script.json.",
    "2. src/schemas.ts — точную zod-схему script.json.",
    "3. docs/example-script.json — полный рабочий пример script.json.",
    `4. content/${slug}/problem.json и content/${slug}/statement.md — условие задачи.`,
    "",
    `Сгенерируй и перезапиши ровно три файла для задачи "${slug}":`,
    `- content/${slug}/script.json — 11 сцен в порядке: title, statement, concept (наивный подход), diagram (идея), concept (инвариант и сложность), tests, terminal (RED), solution, diagram (трассировка с кодом), terminal (GREEN), summary. Сохрани этим сценам id: title, statement, naive, idea, invariant, tests, red, solution, walkthrough, green, summary.`,
    `- content/${slug}/Solution.java — оптимальное решение на Java 21 (class Solution, без package).`,
    `- content/${slug}/SolutionTest.java — JUnit 5 тесты (class SolutionTest, без package): число @Test и набор кейсов определяются правилами из RULES.md выше. Если в тестах есть вспомогательные методы (build, toArray, assertTreeEquals и т.п.) — обязательно упомяни их в первой реплике сцены tests.`,
    "",
    "Обязательные требования:",
    "- Решение в Solution.java должно быть оптимальным по времени и памяти; порядок индексов в ответе должен совпадать с ожидаемым в тестах; сложность обязательна в invariant и summary (см. RULES.md).",
    `- Строки в Solution.java и SolutionTest.java не длиннее ${MAX_SOLUTION_LINE_LENGTH} символов (включая отступы): длинные сигнатуры, выражения и assert-ы переноси на несколько строк, чтобы код целиком помещался в окно без обрезки по ширине.`,
    "- В RED-сцене первая реплика (red1) объясняет заглушку и НЕ упоминает интерфейс/рендер («панель с кодом заглушки», «отображается автоматически» и т.п.) — панель рендерится сама.",
    "- В idea должно быть 5–7 состояний; в walkthrough — по одному состоянию на сегмент, включая начальное.",
    "",
    "Структура сцен и схемы (детали в AUTHORING.md и src/schemas.ts):",
    "- В сцене statement у каждого examples[i] должен быть atSegment — сегмент, который объясняет этот пример.",
    "- В каждом состоянии idea/walkthrough обязательно указывай highlights/указатели для конкретных элементов, о которых идёт речь в реплике: array.highlights, grid.highlights, linkedList.highlights, tree.highlights, set.highlights, map — новая запись/isNew; стек показывает вершину автоматически. Не оставляй highlights пустыми для конкретных ячеек/узлов и не подсвечивай всё без необходимости. Состояние — то, что на экране во время своей реплики (не раньше её начала).",
    "- В сцене title только приветствие «Добрый день!», название задачи и сложность (t1); фразу про TDD говори первым сегментом ts0 в начале сцены tests (см. RULES.md).",
    "- В последнем состоянии idea обязательно должны быть array.values (массив можно показывать и как массив символов: [\"r\",\"a\",\"c\",\"e\"]) и переменная vars с label «ответ» (значение — правильный ответ); из этого строится карточка на титульном слайде. Если в задаче есть target/цель — добавь переменную с label «target». Если хэш-таблицы/множества в задаче нет — не добавляй в diagram-состояния поля map и mapTitle (опусти их), вместо этого показывай нужные переменные в vars (например, minPrice, maxProfit).",
    "- Новые визуализаторы: если в алгоритме есть стек — добавляй в состояния stack: {title, values} (значения снизу вверх, последний элемент — вершина) и не используй map; если задача про двумерную сетку — используй grid: {title, cells, highlights} вместо array (пример компактный, до 5×5); строку показывай как массив символов в array.values.",
    "- Для map в состояниях можно задать mapType (например Map<Character, Integer>), mapCaption (например символ → частота), focusKeys (явные ключи для красной рамки) и focusVars (явные подписи переменных, например heads списков) — они заменяют дефолтную шапку HashMap<Integer, Integer> и эвристику по complement.",
    "- Структуры данных: если нужна только проверка вхождения или уникальности (Contains Duplicate и т.п.) — используй HashSet/Set (`if (!seen.add(x)) return true`), НЕ HashMap с неиспользуемым value; для пар ключ→значение или ключ→индекс — HashMap. Для множества в diagram-состояниях используй set: {title, values: [\"1\",\"2\",\"3\"], highlights: [{index, accent, isNew?}]} вместо map/mapTitle.",
    "- Связный список: в состояниях используй linkedList: {title, values: [1,2,4], highlights: [{index, accent}]} (в финальном состоянии idea — итоговый список и vars label «ответ»); в тестах создавай узлы напрямую: new ListNode(1, new ListNode(2)) — класс ListNode уже есть в harness (src/main/java/ListNode.java), поля val/next доступны. Дерево: tree: {title, values: [3,9,20,null,null,15,7], highlights: [{index, accent}]} в LeetCode level-order (null — отсутствующий ребёнок, highlights.index — позиция в этом массиве); в тестах используй new TreeNode(val, left, right) — класс TreeNode уже в harness. Для списков/деревьев map не используй.",
    "- id сегментов уникальны по всему script.json; каждый atSegment ссылается на сегмент своей сцены.",
    '- В terminal-сценах red/green: "auto": "red" / "auto": "green", "lines": [], command "gradle test --tests SolutionTest", бейдж с правильным числом тестов (например "RED · 5 из 5 тестов падают"). Консоль рисуется в стиле Gradle из реальных результатов validation.json: в RED каждый падающий тест выводится строкой "SolutionTest > method() FAILED" и под ней реальный текст исключения, длинные строки усекаются по ширине.',
    "- В solution блоки blocks подряд покрывают все строки кода (fromLine=1, следующий fromLine = предыдущий toLine+1, последний toLine = число строк); plan — по пункту на блок с тем же atSegment.",
    "- В diagram-сцене walkthrough поле code.code — тот же текст, что в Solution.java; activeLines ссылаются на номера строк этого кода и перечисляются в порядке выполнения; если на один atSegment задано несколько групп строк, таймлайн сам привяжет их к предложениям реплики. Диапазон from..to из нескольких строк автоматически раскладывается на промежуточные кадры по одной строке, чтобы в дебаге подсвечивалась только одна активная строка за раз (красным).",
    "- В diagram-сцене idea состояния идут по одному на сегмент и полностью описывают текущее состояние (массив, указатели, подсветка, map, vars, caption).",
    `- После написания сценария запусти \`npx tsx src/cli.ts stress ${slug}\` и перефразируй помеченные омографы.`,
    "- Меняй ТОЛЬКО эти три файла. Не трогай другие файлы проекта. Не создавай и не изменяй content/<slug>/validation.json — его формирует validate.",
    "",
    "В конце кратко напиши, какие файлы записаны и сколько тестов.",
  ].join("\n");
}

function opencodeBin(projectRoot: string): string {
  // Prefer the exact CLI version pinned in package.json (@opencode/cli) and installed by npm ci.
  const localBin = path.join(projectRoot, "node_modules", "@opencode", "cli", "bin", "opencode.exe");
  if (existsSync(localBin)) return localBin;
  if (process.platform === "win32") {
    // Do not return .cmd: Node >=18.20 refuses to spawn .cmd without a shell (EINVAL).
    const candidates = [
      path.join(homedir(), ".opencode", "bin", "opencode.exe"),
      path.join(process.env.APPDATA ?? "", "npm", "opencode.exe"),
      "opencode.exe",
    ];
    for (const c of candidates) if (existsSync(c)) return c;
    return "opencode.exe";
  }
  return "opencode";
}

export function runOpenCode(opts: {
  slug: string;
  projectRoot: string;
  prompt: string;
  sessionID?: string;
  title?: string;
  tag: string;
}): OpenCodeRunResult {
  const paths = slugPaths(opts.slug, { logsBase: path.join(opts.projectRoot, "logs") });
  mkdirSync(paths.logsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const rawLogPath = path.join(paths.logsDir, `generate-${opts.tag}-${stamp}.log`);
  // Explicitly pass the Go subscription model. The project-level opencode.json also pins it as the
  // default for this repo, so even a manual `opencode run` here uses the subscription.
  const model = generationModel();
  assertModelBillingAllowed(model);
  const args = ["run", "--format", "json", "--auto", "-m", model];
  if (opts.sessionID) args.push("--session", opts.sessionID);
  else if (opts.title) args.push("--title", opts.title);
  args.push(opts.prompt);

  const timeoutMs = opencodeTimeoutMs();
  // OpenCode may run CLI commands itself (e.g. `cli validate`); strip the batch event context
  // from its environment so nested helper runs cannot append phantom stage events to the journal.
  const childEnv: NodeJS.ProcessEnv = { ...process.env, PWD: opts.projectRoot };
  delete childEnv.PIPELINE_BATCH_ID;
  delete childEnv.PIPELINE_TASK_ID;
  delete childEnv.PIPELINE_EVENTS_FILE;
  const res = spawnSync(opencodeBin(opts.projectRoot), args, {
    cwd: opts.projectRoot,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    // OpenCode v2 resolves the workspace from PWD (not only the process cwd);
    // keep cwd and PWD aligned so it opens the right directory.
    env: childEnv,
  });
  if (res.error) {
    const code = (res.error as NodeJS.ErrnoException).code;
    if (code === "ETIMEDOUT") {
      throw new Error(
        `opencode run timed out after ${Math.round(timeoutMs / 60000)} min; set OPENCODE_TIMEOUT_MS to raise the limit ` +
          `or check docs/TROUBLESHOOTING.md (hung opencode processes)`,
      );
    }
    throw res.error;
  }
  const stdout = res.stdout ?? "";
  const stderr = res.stderr ?? "";
  writeFileSync(
    rawLogPath,
    `=== COMMAND ===\nopencode run --format json --auto -m ${model}${opts.sessionID ? ` --session ${opts.sessionID}` : ""} (cwd=${opts.projectRoot})\n\n=== PROMPT ===\n${opts.prompt}\n\n=== EVENTS ===\n${stdout}\n\n=== STDERR ===\n${stderr}\n`,
    "utf8",
  );

  let sessionID: string | null = opts.sessionID ?? null;
  let text = "";
  let tokens = 0;
  let cost = 0;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let ev: OpenCodeEvent;
    try {
      ev = JSON.parse(trimmed) as OpenCodeEvent;
    } catch {
      continue;
    }
    if (ev.sessionID) sessionID = ev.sessionID;
    if (ev.type === "text" && ev.part?.text) text += ev.part.text;
    if (ev.type === "step_finish") {
      tokens += ev.part?.tokens?.total ?? 0;
      cost += ev.part?.cost ?? 0;
    }
  }
  return { sessionID, model, text: text.trim(), tokens, cost, exitCode: res.status ?? -1, rawLogPath, stderr };
}

async function checkOutputs(slug: string, projectRoot: string, contentDir: string): Promise<{ problems: string[] }> {
  const problems: string[] = [];
  const contentBase = path.resolve(projectRoot, contentDir);
  const paths = slugPaths(slug, { contentBase });
  // validation.json is produced by validateJava below; it is not an LLM-authored input file.
  for (const f of ["script.json", "Solution.java", "SolutionTest.java", "problem.json"]) {
    if (!existsSync(path.join(paths.contentRoot, f))) problems.push(`missing file content/${slug}/${f}`);
  }
  if (problems.length) return { problems };
  try {
    JSON.parse(await readFile(paths.scriptPath, "utf8"));
  } catch (e) {
    return { problems: [`script.json is not valid JSON: ${(e as Error).message}`] };
  }
  try {
    for (const [name, file] of [
      ["Solution.java", paths.solutionPath],
      ["SolutionTest.java", paths.testPath],
    ] as const) {
      for (const p of solutionLineWidthProblems(await readFile(file, "utf8"), name)) problems.push(p);
    }
  } catch (e) {
    problems.push(`Solution source is unreadable: ${(e as Error).message}`);
  }
  try {
    await loadScript(contentBase, slug);
  } catch (e) {
    problems.push(String((e as Error).message));
  }
  try {
    const validation = await validateJava({
      slug,
      contentDir: contentBase,
      runnerDir: path.join(projectRoot, "runner"),
      progressStage: "generate",
      progressPrefix: "validate:",
    });
    if (!validation.ok) {
      for (const p of validation.problems) problems.push(`validation: ${p}`);
      if (validation.red.exitCode === 0) problems.push("RED: tests pass on the stub — tests do not check the solution");
      if (validation.green.exitCode !== 0) {
        const snippet = (validation.green.output || "")
          .split("\n")
          .filter((l) => /ERROR|FAIL|expected|SolutionTest/.test(l))
          .slice(0, 12)
          .join("\n");
        problems.push(`GREEN Maven output:\n${snippet}`);
      }
      if (validation.red.exitCode !== 0 && validation.red.summary?.run === 0) {
        const snippet = (validation.red.output || "").split("\n").filter((l) => /ERROR/.test(l)).slice(0, 10).join("\n");
        problems.push(`RED (tests did not run, likely compile error):\n${snippet}`);
      }
    }
  } catch (e) {
    problems.push(`validation crashed: ${String((e as Error).message ?? e)}`);
  }
  return { problems };
}

export async function generateWithOpenCode(opts: {
  slug: string;
  contentDir?: string;
  projectRoot: string;
  maxFixIterations?: number;
  fix?: boolean;
}): Promise<{
  ok: boolean;
  model: string;
  sessionID: string | null;
  iterations: number;
  problems: string[];
  tokens: number;
  costUsd: number;
  rawLogs: string[];
}> {
  const maxFix = opts.fix === false ? 0 : opts.maxFixIterations ?? 3;
  const rawLogs: string[] = [];
  let totalTokens = 0;
  let totalCost = 0;

  console.log(`[generate] running OpenCode author for "${opts.slug}" (model=${generationModel()})…`);
  emitProgress(opts.slug, "generate", { phase: "authoring", iteration: 1, detail: `model=${generationModel()}` });
  let run = runOpenCode({ slug: opts.slug, projectRoot: opts.projectRoot, prompt: authorPrompt(opts.slug, opts.projectRoot), title: `youtube-video-factory: ${opts.slug}`, tag: opts.slug });
  rawLogs.push(run.rawLogPath);
  totalTokens += run.tokens;
  totalCost += run.cost;
  let sessionID = run.sessionID;
  if (run.exitCode !== 0) console.warn(`[generate] opencode exited with ${run.exitCode}: ${run.stderr.slice(0, 400)}`);

  const contentDir = opts.contentDir ?? "content";
  let iterations = 1;
  emitProgress(opts.slug, "generate", { phase: "check", iteration: iterations, detail: "checking outputs" });
  let { problems } = await checkOutputs(opts.slug, opts.projectRoot, contentDir);
  emitProgress(opts.slug, "generate", {
    phase: problems.length ? "check" : "done",
    iteration: iterations,
    done: problems.length ? 0 : 1,
    total: 1,
    problems: problems.length,
    detail: problems.length ? `${problems.length} problem(s)` : "OK",
  });
  console.log(`[generate] pass ${iterations}: ${problems.length ? `${problems.length} problem(s)` : "OK"} (session ${sessionID ?? "?"})`);

  while (problems.length && iterations <= maxFix && sessionID) {
    iterations++;
    emitProgress(opts.slug, "generate", { phase: "fix", iteration: iterations, detail: `fix pass ${iterations - 1}/${maxFix}` });
    const fixPrompt = [
      `Проверка сгенерированных файлов не прошла. Исправь ошибки и перезапиши нужные файлы (только content/${opts.slug}/script.json, Solution.java, SolutionTest.java).`,
      "",
      "Ошибки:",
      ...problems.map((p) => `- ${p}`),
      "",
      "После исправления кратко напиши, что изменено.",
    ].join("\n");
    console.log(`[generate] fix pass ${iterations - 1}/${maxFix}…`);
    run = runOpenCode({ slug: opts.slug, projectRoot: opts.projectRoot, prompt: fixPrompt, sessionID, tag: `${opts.slug}-fix${iterations - 1}` });
    rawLogs.push(run.rawLogPath);
    totalTokens += run.tokens;
    totalCost += run.cost;
    if (run.sessionID) sessionID = run.sessionID;
    if (run.exitCode !== 0) console.warn(`[generate] opencode fix exited with ${run.exitCode}: ${run.stderr.slice(0, 400)}`);
    const checked = await checkOutputs(opts.slug, opts.projectRoot, contentDir);
    problems = checked.problems;
    emitProgress(opts.slug, "generate", {
      phase: problems.length ? "check" : "done",
      iteration: iterations,
      done: problems.length ? 0 : 1,
      total: 1,
      problems: problems.length,
      detail: problems.length ? `${problems.length} problem(s)` : "OK",
    });
    console.log(`[generate] pass ${iterations}: ${problems.length ? `${problems.length} problem(s)` : "OK"}`);
    if (problems.length) for (const p of problems) console.log(`  - ${p.split("\n")[0]}`);
  }

  return {
    ok: problems.length === 0,
    model: generationModel(),
    sessionID,
    iterations,
    problems,
    tokens: totalTokens,
    costUsd: Number(totalCost.toFixed(4)),
    rawLogs,
  };
}
