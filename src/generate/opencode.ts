import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { loadScript } from "../content/script.js";
import { slugPaths } from "../paths.js";
import { validateJava } from "../validate/java.js";

const DEFAULT_GENERATION_MODEL = "opencode-go/deepseek-v4.1-flash";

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

export function authorPrompt(slug: string): string {
  return [
    `Ты — автор образовательного видео по LeetCode в TDD-формате. Задача: "${slug}".`,
    "",
    "Прочитай в проекте:",
    "1. docs/RULES.md — нормативные правила контента (тесты, визуал, озвучка); docs/AUTHORING.md — описание сцен и схемы script.json.",
    "2. src/schemas.ts — точную zod-схему script.json.",
    "3. docs/example-script.json — полный рабочий пример script.json (Two Sum).",
    `4. content/${slug}/problem.json и content/${slug}/statement.md — условие задачи.`,
    "",
    `Сгенерируй и перезапиши ровно три файла для задачи "${slug}":`,
    `- content/${slug}/script.json — 11 сцен в порядке: title, statement, concept (наивный подход), diagram (идея), concept (инвариант и сложность), tests, terminal (RED), solution, diagram (трассировка с кодом), terminal (GREEN), summary. Сохрани этим сценам id: title, statement, naive, idea, invariant, tests, red, solution, walkthrough, green, summary.`,
    `- content/${slug}/Solution.java — оптимальное решение на Java 21 (class Solution, без package).`,
    `- content/${slug}/SolutionTest.java — JUnit 5 тесты (class SolutionTest, без package): количество @Test не фиксировано, сакральной цели «ровно 6» или «не 6» нет. База — ВСЕ примеры из условия (problem.json: exampleTestcases / примеры из statement) + значимые крайние случаи из ограничений (дубликаты, пустой/одиночный вход, отрицательные, переполнение и т.п.). Если в Solution.java есть guard/ветка с исключением и цикломатическая сложность метода позволяет написать на неё тест — обязательно добавь тест, покрывающий этот guard (например, assertThrows(IllegalArgumentException.class, ...)). Не придумывай guard'ы и тесты искусственно ради количества. Если в тестах есть вспомогательные методы (build, toArray, assertTreeEquals и т.п.) — обязательно упомяни их в первой реплике сцены tests.`,
    "",
    "Обязательные требования:",
    "- Решение оптимальное по времени и памяти; для Two Sum — один проход с HashMap. Порядок индексов в ответе должен совпадать с ожидаемым в тестах. Сложность обязательна независимо от числа тестов: в сцене invariant и карточках summary укажи время и память (средний и, где уместно, худший случай).",
    "- На заглушке (метод бросает UnsupportedOperationException) все тесты должны падать; с решением — все проходить.",
    "- В RED-сцене первая реплика (red1) должна объяснять заглушку: в файле решения пока только сигнатура метода из условия и выброс исключения о неподдерживаемой операции, поэтому тесты падают. НЕ упоминай в озвучке интерфейс/рендер («панель с кодом заглушки», «отображается автоматически» и т.п.) — панель рендерится сама.",
    "- Пиши слова обычной орфографией: индекс, стек, совпасть, сортируем, TDD, хэш-таблица, названия задач и сложность (Easy/Medium/Hard) латиницей, LeetCode — TTS-словарь сам применит правильное произношение и ударение; не искажай эти слова в тексте сценария. В red1 не пиши английское имя класса UnsupportedOperationException — говори «исключение о неподдерживаемой операции».",
    "- Если в решении есть guard/ветка с исключением и цикломатическая сложность метода позволяет написать на неё тест — покрой guard тестом (assertThrows и т.п.). Не добавляй guard'ы и тесты искусственно ради числа; фиксированного числа тестов нет. Сколько @Test в коде — столько же пунктов tests.bullets (по одному на тест), и реальное число тестов должно совпадать с бейджами RED/GREEN и упоминаниями в озвучке (бейджи дополнительно пересчитываются из validation.json).",
    "- В сцене title только приветствие «Добрый день!», название задачи и сложность (t1). Фразу про TDD («Работаем по TDD: сначала теория и схемы, затем тесты, и только потом решение. В конце сверим результат на реальном запуске.») говори НЕ на титуле, а первым сегментом ts0 в начале сцены tests — перед написанием тестов, чтобы не отодвигать чтение условия.",
    "- В сцене tests описывай тест-кейсы концептуально: что за ситуация или крайний случай и что ожидаем (например, «оба списка пустые → null», «первый список короче — остаток второго прицепляется целиком»). Не перечисляй монотонно последовательности входных и выходных чисел в озвучке и пунктах bullets — конкретные значения уже видны в коде тестов.",
    "- Озвучка на русском, разговорно и коротко: 12–30 слов на сегмент. TTS-friendly: \"о от эн\" кириллицей, числа цифрами, не читать символы кода. Финальную фразу в summary делай короткой и простой: «Всего хорошего, до новых встреч!» (не «До следующего видео!» и не «До встречи в следующей задаче!»).",
    "- Для HashMap-задач говори «хэш-мапа» и про ключи: «есть ли ключ 3 в хэш-мапе», «ключа 4 в хэш-мапе нет», «записываем ключ 2 со значением 1». Когда поясняешь, что означает значение в мапе, говори явно: «ключ 2 уже есть в хэш-мапе: значение 1 — это индекс числа 2 в исходном массиве» (а не просто «его значение — индекс 1»). Не говори «элемент/число в хэш-таблице», когда речь о ключе в HashMap, и никогда не пиши просто «таблица»/«в таблице»/«из таблицы» без уточнения. Для HashSet говори «множество» (например, «во множестве seen»).",
    "- Избегай TTS-ловушек с ударением и родом: не пиши «пройденные числа» (синтезатор может сказать «числа́») — пиши «числа, которые мы уже прошли» или «элементы левее i»; не пиши «число 2/3/4» (может прозвучать «число две») — пиши «текущий элемент — 3», «элемент 2», «равен двум». Избегай омографов «числа» (чи́сла/числа́), «стоит» и подобных: «отрицательные значения» вместо «отрицательные числа», «для каждого элемента» вместо «для каждого числа». После написания сценария запусти `npx tsx src/cli.ts stress " + slug + "` и перефразируй помеченные омографы.",
    "- В сцене statement разбери ВСЕ примеры из условия: у каждого examples[i] должен быть atSegment — сегмент, который объясняет этот пример (например, 4 сегмента: условие + три примера).",
    "- В каждом состоянии idea/walkthrough обязательно указывай highlights/указатели для конкретных элементов, о которых идёт речь в реплике (array.highlights, grid.highlights, linkedList.highlights, tree.highlights, set.highlights, map — новая запись/isNew; стек показывает вершину автоматически). Рендер сам обводит эти элементы красной рамкой; не оставляй highlights пустыми для конкретных ячеек/узлов и не подсвечивай всё без необходимости. Состояние — это то, что на экране во время своей реплики (не раньше её начала).",
    "- Если в diagram-сцене idea/walkthrough есть добавление/удаление в коллекции (set, map, stack, linkedList) — ставь в сцене stateTiming: \"after\": во время реплики держится предыдущее состояние коллекции (с красной рамкой на обсуждаемом элементе), итоговое изменение показывается только после окончания речи. Не показывай новый элемент множества/таблицы или снятую вершину, пока реплика ещё говорит «его нет / нет в множестве / совпало». Если шаг одновременно проверяет и меняет состояние (сверили вершину стека → pop), раздели его на два сегмента/состояния: сначала «проверяем/совпало» со старым стеком, затем отдельная короткая реплика «снимаем/удаляем/добавляем/записываем», результат которой появляется после её окончания.",
    "- Для сцен idea и walkthrough выбирай нетривиальный пример, где ответ НЕ состоит из первых двух элементов (для Two Sum — пример 2: nums = [3, 2, 4], target = 6 → [1, 2]); в idea должно быть 5–7 состояний, в walkthrough — по состоянию на сегмент, включая начальное.",
    "- В последнем состоянии idea обязательно должны быть array.values (массив можно показывать и как массив символов: [\"r\",\"a\",\"c\",\"e\"]) и переменная vars с label «ответ» (значение — правильный ответ); из этого строится карточка на титульном слайде. Если в задаче есть target/цель — добавь переменную с label «target». Если хэш-таблицы/множества в задаче нет — не добавляй в diagram-состояния поля map и mapTitle (опусти их), вместо этого показывай нужные переменные в vars (например, minPrice, maxProfit).",
    "- Новые визуализаторы: если в алгоритме есть стек — добавляй в состояния stack: {title, values} (значения снизу вверх, последний элемент — вершина) и не используй map; если задача про двумерную сетку — используй grid: {title, cells, highlights} вместо array (пример компактный, до 5×5); строку показывай как массив символов в array.values.",
    "- Структуры данных: если нужна только проверка вхождения или уникальности (Contains Duplicate и т.п.) — используй HashSet/Set (`if (!seen.add(x)) return true`), НЕ HashMap с неиспользуемым value; для пар ключ→значение или ключ→индекс — HashMap. Для множества в diagram-состояниях используй set: {title, values: [\"1\",\"2\",\"3\"], highlights: [{index, accent, isNew?}]} вместо map/mapTitle.",
    "- Связный список: в состояниях используй linkedList: {title, values: [1,2,4], highlights: [{index, accent}]} (в финальном состоянии idea — итоговый список и vars label «ответ»); в тестах создавай узлы напрямую: new ListNode(1, new ListNode(2)) — класс ListNode уже есть в harness (src/main/java/ListNode.java), поля val/next доступны. Дерево: tree: {title, values: [3,9,20,null,null,15,7], highlights: [{index, accent}]} в LeetCode level-order (null — отсутствующий ребёнок, highlights.index — позиция в этом массиве); в тестах используй new TreeNode(val, left, right) — класс TreeNode уже в harness. Для списков/деревьев map не используй.",
    "- id сегментов уникальны по всему script.json; каждый atSegment ссылается на сегмент своей сцены.",
    '- В terminal-сценах red/green: "auto": "red" / "auto": "green", "lines": [], command "gradle test --tests SolutionTest", бейдж с правильным числом тестов (например "RED · 5 из 5 тестов падают"). Консоль рисуется в стиле Gradle из реальных результатов validation.json: в RED каждый падающий тест выводится строкой "SolutionTest > method() FAILED" и под ней реальный текст исключения (UnsupportedOperationException повторяется для каждого теста), длинные строки усекаются по ширине.',
    "- В solution блоки blocks подряд покрывают все строки кода (fromLine=1, следующий fromLine = предыдущий toLine+1, последний toLine = число строк); plan — по пункту на блок с тем же atSegment.",
    "- В diagram-сцене walkthrough поле code.code — тот же текст, что в Solution.java; activeLines ссылаются на номера строк этого кода и перечисляются в порядке выполнения; если на один atSegment задано несколько групп строк, таймлайн сам привяжет их к предложениям реплики. Диапазон from..to из нескольких строк автоматически раскладывается на промежуточные кадры по одной строке, чтобы в дебаге подсвечивалась только одна активная строка за раз (красным).",
    "- В diagram-сцене idea состояния идут по одному на сегмент и полностью описывают текущее состояние (массив, указатели, подсветка, map, vars, caption).",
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
  const res = spawnSync(opencodeBin(opts.projectRoot), args, {
    cwd: opts.projectRoot,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    // OpenCode v2 resolves the workspace from PWD (not only the process cwd);
    // keep cwd and PWD aligned so it opens the right directory.
    env: { ...process.env, PWD: opts.projectRoot },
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
    `=== COMMAND ===\nopencode run --format json --auto -m ${model}${opts.sessionID ? " --session " + opts.sessionID : ""} (cwd=${opts.projectRoot})\n\n=== PROMPT ===\n${opts.prompt}\n\n=== EVENTS ===\n${stdout}\n\n=== STDERR ===\n${stderr}\n`,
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
    await loadScript(contentBase, slug);
  } catch (e) {
    problems.push(String((e as Error).message));
  }
  try {
    const validation = await validateJava({ slug, contentDir: contentBase, runnerDir: path.join(projectRoot, "runner") });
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
  let run = runOpenCode({ slug: opts.slug, projectRoot: opts.projectRoot, prompt: authorPrompt(opts.slug), title: `youtube-video-factory: ${opts.slug}`, tag: opts.slug });
  rawLogs.push(run.rawLogPath);
  totalTokens += run.tokens;
  totalCost += run.cost;
  let sessionID = run.sessionID;
  if (run.exitCode !== 0) console.warn(`[generate] opencode exited with ${run.exitCode}: ${run.stderr.slice(0, 400)}`);

  const contentDir = opts.contentDir ?? "content";
  let iterations = 1;
  let { problems } = await checkOutputs(opts.slug, opts.projectRoot, contentDir);
  console.log(`[generate] pass ${iterations}: ${problems.length ? problems.length + " problem(s)" : "OK"} (session ${sessionID ?? "?"})`);

  while (problems.length && iterations <= maxFix && sessionID) {
    iterations++;
    const fixPrompt = [
      "Проверка сгенерированных файлов не прошла. Исправь ошибки и перезапиши нужные файлы (только content/" + opts.slug + "/script.json, Solution.java, SolutionTest.java).",
      "",
      "Ошибки:",
      ...problems.map((p) => "- " + p),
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
    console.log(`[generate] pass ${iterations}: ${problems.length ? problems.length + " problem(s)" : "OK"}`);
    if (problems.length) for (const p of problems) console.log("  - " + p.split("\n")[0]);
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
