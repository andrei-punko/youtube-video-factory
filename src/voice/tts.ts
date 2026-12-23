import { execFile, spawnSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { loadScript } from "../content/script.js";
import { copyFileAtomic, sanitizeLabel, slugPaths, venvPython, writeFileAtomic } from "../paths.js";
import {
  AudioManifestSchema,
  type AudioManifest,
  type SegmentAudio,
  type WordTiming,
} from "../schemas.js";

export type VoiceConfig = {
  /** Label stored in the audio manifest (for debugging). */
  label: string;
  engine: "edge" | "qwen-clone" | "qwen-custom" | "silero";
  edge?: { voice: string; rate?: string };
  qwen?: {
    model: string;
    speaker?: string;
    language?: string;
    instruct?: string;
    refAudio?: string;
    refTextFile?: string;
    /** Device for the TTS worker, e.g. "cuda:0" (default) or "cuda:1"; falls back to env TTS_DEVICE. */
    device?: string;
    /** Segments per model call (batched inference); does not affect the audio cache key. */
    batchSize?: number;
    /** Model precision; default bf16. Changing it invalidates the audio cache key. */
    dtype?: "bf16" | "fp16" | "fp32";
    /** Clone only: synthesize disposable head/tail speech and trim it with Whisper (default true). */
    boundaryGuard?: boolean;
  };
  /** Word-timestamp alignment device (faster-whisper); defaults to the Qwen device or ALIGN_DEVICE. */
  align?: { device?: string };
  /** Silero TTS v5 (native Russian, built-in stress + homograph handling; also accepts manual "+" accents). */
  silero?: {
    speaker: string; // xenia | baya | kseniya | aidar | eugene
    sampleRate?: number;
    /** false = let Silero place stress itself; default = pre-accentize with Silero Stress (+ manual override for «уже»). */
    useManualAccents?: boolean;
  };
};

const FFPROBE = "ffprobe";
const FFMPEG = "ffmpeg";

export function run(cmd: string, args: string[], opts: { cwd?: string } = {}): { status: number; stdout: string; stderr: string } {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd ?? process.cwd(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  return { status: res.status ?? -1, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function execFileAsync(cmd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`${cmd} failed: ${(stderr || "").trim() || err.message}`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

type WorkerResponse = { ok: boolean; logs?: string; error?: string; elapsedSec?: number };

const WORKER_REQUEST_TIMEOUT_MS = (() => {
  const configured = Number(process.env.VOICE_WORKER_TIMEOUT_MS);
  return Number.isFinite(configured) && configured >= 60_000 ? configured : 15 * 60 * 1000;
})();

function callVoiceWorker(baseUrl: string, endpoint: "/tts" | "/align", args: string[]): Promise<WorkerResponse | null> {
  // Use node:http instead of fetch: undici's fetch aborts after 300 s waiting for headers,
  // while a single Qwen synthesis request can legitimately run longer than 5 minutes.
  return new Promise((resolve) => {
    let target: URL;
    try {
      target = new URL(endpoint, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
    } catch {
      resolve(null);
      return;
    }
    let done = false;
    const finish = (value: WorkerResponse | null) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    const body = Buffer.from(JSON.stringify({ args }), "utf8");
    const req = httpRequest(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": body.length },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("error", () => finish(null));
        res.on("end", () => {
          if (res.statusCode !== 200) {
            finish({ ok: false, logs: "", error: `HTTP ${res.statusCode}` });
            return;
          }
          try {
            finish(JSON.parse(Buffer.concat(chunks).toString("utf8")) as WorkerResponse);
          } catch {
            finish({ ok: false, logs: "", error: "invalid JSON from GPU worker" });
          }
        });
      },
    );
    req.setTimeout(WORKER_REQUEST_TIMEOUT_MS, () => {
      console.warn(`[voice] GPU worker request ${endpoint} timed out after ${Math.round(WORKER_REQUEST_TIMEOUT_MS / 60000)} min`);
      req.destroy();
    });
    req.on("error", (err) => {
      console.warn(`[voice] GPU worker request ${endpoint} failed: ${err.message}`);
      finish(null);
    });
    req.end(body);
  });
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function probeDurationMs(file: string): Promise<number> {
  try {
    const r = await execFileAsync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
    return Math.round(Number(r.stdout.trim()) * 1000);
  } catch (e) {
    throw new Error(`ffprobe failed for ${file}: ${(e as Error).message}`);
  }
}

async function toMp3(input: string, output: string): Promise<void> {
  const tmp = `${output}.${process.pid}.${randomBytes(4).toString("hex")}.tmp.mp3`;
  try {
    try {
      await execFileAsync(FFMPEG, ["-y", "-loglevel", "error", "-i", input, "-ac", "1", "-ar", "44100", "-codec:a", "libmp3lame", "-b:a", "128k", tmp]);
    } catch (e) {
      throw new Error(`ffmpeg failed for ${input}: ${(e as Error).message}`);
    }
    if (!existsSync(tmp)) throw new Error(`ffmpeg produced no output: ${output}`);
    await rename(tmp, output);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

/** Fallback word timings when forced alignment is unavailable: distribute by character weight. */
export function spreadWords(text: string, durationMs: number): WordTiming[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  const weights = parts.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, "").length + 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let t = 0;
  return parts.map((w, i) => {
    const d = (weights[i] / total) * durationMs;
    const start = Math.round(t);
    t += d;
    return { text: w, startMs: start, endMs: Math.min(durationMs, Math.round(t)) };
  });
}

type NumForm = "nom" | "gen" | "dat";

const UNITS: Record<NumForm, string[]> = {
  nom: ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"],
  gen: ["", "одного", "двух", "трёх", "четырёх", "пяти", "шести", "семи", "восьми", "девяти"],
  dat: ["", "одному", "двум", "трём", "четырём", "пяти", "шести", "семи", "восьми", "девяти"],
};
const UNITS_FEM: Record<NumForm, string[]> = {
  nom: ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"],
  gen: ["", "одной", "двух", "трёх", "четырёх", "пяти", "шести", "семи", "восьми", "девяти"],
  dat: ["", "одной", "двум", "трём", "четырём", "пяти", "шести", "семи", "восьми", "девяти"],
};
const TEENS: Record<NumForm, string[]> = {
  nom: [
    "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать",
    "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать",
  ],
  gen: [
    "десяти", "одиннадцати", "двенадцати", "тринадцати", "четырнадцати", "пятнадцати",
    "шестнадцати", "семнадцати", "восемнадцати", "девятнадцати",
  ],
  dat: [
    "десяти", "одиннадцати", "двенадцати", "тринадцати", "четырнадцати", "пятнадцати",
    "шестнадцати", "семнадцати", "восемнадцати", "девятнадцати",
  ],
};
const TENS: Record<NumForm, string[]> = {
  nom: ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"],
  gen: ["", "", "двадцати", "тридцати", "сорока", "пятидесяти", "шестидесяти", "семидесяти", "восьмидесяти", "девяноста"],
  dat: ["", "", "двадцати", "тридцати", "сорока", "пятидесяти", "шестидесяти", "семидесяти", "восьмидесяти", "девяноста"],
};
const HUNDREDS: Record<NumForm, string[]> = {
  nom: ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"],
  gen: ["", "ста", "двухсот", "трёхсот", "четырёхсот", "пятисот", "шестисот", "семисот", "восьмисот", "девятисот"],
  dat: ["", "ста", "двумстам", "трёмстам", "четырёмстам", "пятистам", "шестистам", "семистам", "восьмистам", "девятистам"],
};

function under1000(n: number, form: NumForm, feminine = false): string {
  const units = feminine ? UNITS_FEM : UNITS;
  if (n < 10) return units[form][n];
  if (n < 20) return TEENS[form][n - 10];
  if (n < 100) {
    const tens = TENS[form][Math.floor(n / 10)];
    return n % 10 ? `${tens} ${units[form][n % 10]}` : tens;
  }
  const h = HUNDREDS[form][Math.floor(n / 100)];
  const rem = n % 100;
  if (!rem) return h;
  return `${h} ${rem < 10 ? units[form][rem] : rem < 20 ? TEENS[form][rem - 10] : under1000(rem, form, feminine)}`;
}

function pluralIndex(n: number): 0 | 1 | 2 {
  const last2 = n % 100;
  const last1 = n % 10;
  if (last1 === 1 && last2 !== 11) return 0;
  if (last1 >= 2 && last1 <= 4 && (last2 < 12 || last2 > 14)) return 1;
  return 2;
}

const SCALES: { value: number; feminine: boolean; forms: Record<NumForm, [string, string, string]> }[] = [
  {
    value: 1_000_000_000,
    feminine: false,
    forms: {
      nom: ["миллиард", "миллиарда", "миллиардов"],
      gen: ["миллиарда", "миллиардов", "миллиардов"],
      dat: ["миллиарду", "миллиардам", "миллиардам"],
    },
  },
  {
    value: 1_000_000,
    feminine: false,
    forms: {
      nom: ["миллион", "миллиона", "миллионов"],
      gen: ["миллиона", "миллионов", "миллионов"],
      dat: ["миллиону", "миллионам", "миллионам"],
    },
  },
  {
    value: 1000,
    feminine: true,
    forms: {
      nom: ["тысяча", "тысячи", "тысяч"],
      gen: ["тысячи", "тысяч", "тысяч"],
      dat: ["тысяче", "тысячам", "тысячам"],
    },
  },
];

function declineRu(n: number, form: NumForm): string {
  if (n === 0) return form === "nom" ? "ноль" : form === "gen" ? "нулЯ" : "нулЮ";
  if (n >= 1_000_000_000_000) return String(n);
  const parts: string[] = [];
  let rest = n;
  for (const scale of SCALES) {
    const k = Math.floor(rest / scale.value);
    if (!k) continue;
    rest %= scale.value;
    parts.push(`${under1000(k, form, scale.feminine)} ${scale.forms[form][pluralIndex(k)]}`);
  }
  if (rest) parts.push(under1000(rest, form));
  return parts.join(" ");
}

function cardinalRu(n: number): string {
  return declineRu(n, "nom");
}

function dativeRu(n: number): string {
  return declineRu(n, "dat");
}

function genitiveRu(n: number): string {
  return declineRu(n, "gen");
}

function genitiveAfterIz(n: number): string {
  if (n === 1000 || n === 1_000_000 || n === 1_000_000_000) {
    // «из тысячи», «из миллиона», «из миллиарда» — drop the leading «одной/одного».
    return genitiveRu(n).replace(/^(одной|одного) /, "");
  }
  return genitiveRu(n);
}

/**
 * Numbers are spelled out in Russian words before TTS, so gender/case are fixed and the synthesizer cannot
 * say «две» instead of «два» (e.g. «запоминаем 2» → «запоминаем два», «равен 9» → «равен девяти»).
 */
export function ttsNormalizeNumbers(text: string): string {
  let s = text;
  // Genitive after «из»; genitive after «около»; dative after «равен/равно».
  s = s.replace(/из (\d+) (элементов|чисел|значений)/g, (_m, d: string, noun: string) => {
    return `из ${genitiveAfterIz(Number(d))} ${noun}`;
  });
  s = s.replace(/около (\d+)/g, (_m, d: string) => `около ${genitiveRu(Number(d))}`);
  s = s.replace(/равен (\d+)/g, (_m, d: string) => `равен ${dativeRu(Number(d))}`);
  s = s.replace(/равно (\d+)/g, (_m, d: string) => `равно ${dativeRu(Number(d))}`);
  // Do not touch digits glued to Latin letters (e.g. "A1b2b1a") — those tokens are read as characters.
  s = s.replace(/(?<![A-Za-z0-9])\d+(?![A-Za-z0-9])/g, (d) => cardinalRu(Number(d)));
  return s;
}

/**
 * Pronunciation dictionary applied ONLY to the text sent to TTS (script.json and on-screen text keep normal spelling).
 * `тесты` → `тэсты`; `стек` → `стэк` with all case endings (`стэка`, `стэком`, `на вершину стэка` etc.);
 * `хэш-таблица` → fused `хэштаблица` (no hyphen pause; Silero worker restores explicit stress `хэштабл+ица`);
 * `хэш-мапа/мапе/мапу/...` → fused `хэшмАпа` (stress on А in «мапа», no hyphen pause);
 * `совпасть/совпал/совпала/совпали` → uppercase stressed А (`совпАсть`…), `совпадает/совпадать` → `совпадАет/совпадАть`,
 * `совпадение` → `совпадЕние`;
 * «сортируем/отсортируем» → «сортирУем/отсортирУем» (uppercase stressed У is read with stress on У — user-picked v3);
 * «связный/связных» → обычное написание (Qwen сам ставит ударение на Я: свЯзных; заглавная «свЯзных» ломает ударение);
 * «головы» (plural) → «гОловы» (stress on first О), but «с головы» → «с головЫ»;
 * «подстрока» → «подстрокА» (final А, как «строка́»): «подстрокИ» (gen sg), «подстрокУ», «подстрОки» (pl);
 * «TDD» → «ти ди ди» раздельно (три равноударных слога без выделения; слитное «тидиди» даёт ударение на последнюю И);
 * «Island Perimeter» / «islandPerimeter» → «Айланд ПерИметер» / «айланд перИметер» (stress on А and И);
 * task titles and difficulties in Latin → Russian transliteration with stress marks
 * (all 26 task titles: «Add Two Numbers» → «Эдд Ту НАмбэрс», «Two Sum» → «ту сам», «Valid Palindrome» → «Вэлид Палиндроум», etc.;
 * «Easy» → «Изи» (uppercase stressed И = first syllable), «Medium» → «Медиум», «Hard» → «Хард»);
 * «LeetCode» → «Литкод», «UnsupportedOperationException» → «о неподдерживаемой операции».
 * «индекс» is left in standard spelling: Qwen reads it correctly as «и́ндекс»; phonetic respellings
 * («индэкс», combining acute «и́ндэкс») caused wrong stress or «иундекс».
 */
export function ttsPronounce(text: string): string {
  return ttsNormalizeNumbers(
    text
      .replace(/\bYouTube Video Factory\b/g, "Ютуб Видео ФЭктори")
      .replace(/с LeetCode\b/g, "с Литкода")
      .replace(/для YouTube\b/g, "для Ютуба")
      .replace(/на YouTube\b/g, "на Ютубе")
      .replace(/\bTwo Sum\b/g, "ту сам")
      .replace(/\btwoSum\b/g, "ту сам")
      .replace(/Best Time to Buy and Sell Stock/g, "Бэст Тайм ту Бай энд Сэлл Сток")
      .replace(/Remove Duplicates from Sorted Array/g, "Римув Дюпликэйтс фром Сортид Эррэй")
      .replace(/String to Integer \(atoi\)/g, "Стринг ту Интэджэр, эй-тоу-ай")
      .replace(/Maximum Depth of Binary Tree/g, "Максимум Дэпс ов Байнари Три")
      .replace(/Regular Expression Matching/g, "Рэгьюлар Экспрэшн Мэтчинг")
      .replace(/Merge Two Sorted Lists/g, "Мёрдж Ту Сортид Листс")
      .replace(/Reverse Linked List/g, "Ривёрс Линкт Лист")
      .replace(/Search Insert Position/g, "Сёрч Инсёрт Позишн")
      .replace(/Invert Binary Tree/g, "Инвёрт Байнари Три")
      .replace(/Max Consecutive Ones/g, "Макс Консекьютив Уанс")
      .replace(/Majority Element/g, "Маджорити Элемент")
      .replace(/Contains Duplicate/g, "Контэйнс Дюпликэйт")
      .replace(/Longest Substring Without Repeating Characters/g, "ЛОнгэст САбстринг УизАут РипИтинг КЭрэктэрс")
      .replace(/Median of Two Sorted Arrays/g, "МИдиан ов Ту Сортид ЭррЭйс")
      .replace(/Longest Palindromic Substring/g, "ЛОнгэст ПалиндрОмик САбстринг")
      .replace(/Add Two Numbers/g, "Эдд Ту НАмбэрс")
      .replace(/Zigzag Conversion/g, "Зигзаг КонвЁршн")
      .replace(/Valid Parentheses/g, "Вэлид Пэрэнтэсис")
      .replace(/Palindrome Number/g, "Палиндроум Намбэр")
      .replace(/Reverse Integer/g, "Ривёрс Интэджэр")
      .replace(/Binary Search/g, "Байнари Сёч")
      .replace(/Move Zeroes/g, "Мув Зироуз")
      .replace(/Single Number/g, "Сингл Намбэр")
      .replace(/Valid Palindrome/g, "Вэлид Палиндроум")
      .replace(/\bIsland Perimeter\b/g, "Айланд ПерИметер")
      .replace(/\bislandPerimeter\b/g, "айланд перИметер")
      .replace(/\bEasy\b/g, "Изи")
      .replace(/\bMedium\b/g, "Медиум")
      .replace(/\bHard\b/g, "Хард")
      .replace(/\bLeetCode\b/g, "Литкод")
      // Project-overview / meta-video terms (only affect text sent to TTS; on-screen text keeps normal spelling).
      .replace(/\.env\.example\b/g, "точка энв пример")
      .replace(/\.env\b/g, "точка энв")
      .replace(/\.gitignore\b/g, "гит игнор")
      .replace(/\byoutube-auth\b/g, "ютуб авторизация")
      .replace(/\byoutube-upload\b/g, "ютуб загрузка")
      .replace(/\bdry-run\b/g, "дри ран")
      .replace(/\bclient id\b/g, "клиент айди")
      .replace(/\bclient secret\b/g, "клиент сикрет")
      .replace(/refresh-токен/g, "рефреш токен")
      .replace(/\bOAuth-клиент\b/g, "клиент для авторизации")
      .replace(/\bH\.264\b/g, "аш двести шестьдесят четыре")
      .replace(/\bAAC\b/g, "эй эй си")
      .replace(/\bBUILD FAILURE\b/g, "билд фэйлур")
      .replace(/\bBUILD SUCCESS\b/g, "билд саксес")
      .replace(/\bheadless\b/g, "хэдлесс")
      .replace(/\bStudio\b/g, "Студио")
      .replace(/\bAndrei\b/g, "АндрЕй")
      .replace(/\batSegment\b/g, "эт сэгмэнт")
      .replace(/\bJava\b/g, "Джава")
      .replace(/\bPython\b/g, "Пайтон")
      .replace(/\bJetBrains Mono\b/g, "ДжетБрэйнс Моно")
      .replace(/\bInter\b/g, "Интэр")
      .replace(/\bStress\b/g, "стресс")
      .replace(/\bprompt\b/g, "промпт")
      .replace(/\bCrossfade\b/g, "кроссфэйд")
      .replace(/\bafter\b/g, "афтэр")
      .replace(/\bfetch\b/g, "фэтч")
      .replace(/\bgenerate\b/g, "дженерэйт")
      .replace(/\bvalidate\b/g, "валидейт")
      .replace(/\bvoice\b/g, "войс")
      .replace(/\btimeline\b/g, "таймлайн")
      .replace(/\bpublish\b/g, "паблиш")
      .replace(/\brender\b/g, "рэндер")
      .replace(/\bbuild\b/g, "билд")
      .replace(/\bvariant\b/g, "вариант")
      .replace(/\bapply\b/g, "эпплай")
      .replace(/\bgit\b/g, "гит")
      .replace(/\bOpenCode\b/g, "ОпенКод")
      .replace(/\bRemotion\b/g, "Ремоушен")
      .replace(/\bQwen3-TTS\b/g, "Куэн три ти ти эс")
      .replace(/\bQwen\b/g, "Куэн")
      .replace(/\bfaster-whisper\b/g, "фастэр виспер")
      .replace(/\bWhisper\b/g, "ВИспер")
      .replace(/\bMaven\b/g, "Мэйвен")
      .replace(/\bJUnit\b/g, "джей юнит")
      .replace(/\bffmpeg\b/g, "эфэфэмпэг")
      .replace(/\bYouTube\b/g, "Ютуб")
      .replace(/\bRED\b/g, "рэд")
      .replace(/\bGREEN\b/g, "грин")
      .replace(/\bLUFS\b/g, "луфс")
      .replace(/\bTypeScript\b/g, "ТайпскрИпт")
      .replace(/\bReact\b/g, "Реакт")
      .replace(/\bZod\b/g, "Зод")
      .replace(/\bShiki\b/g, "Шики")
      .replace(/\bSilero\b/g, "СилЕро")
      .replace(/\bedge-tts\b/g, "эдж ти ти эс")
      .replace(/\bNode\b/g, "Нод")
      .replace(/\bAPI\b/g, "эй пи ай")
      .replace(/\bOAuth\b/g, "о-авторизация")
      .replace(/\bGoogle Cloud\b/g, "Гугл клауд")
      .replace(/\bGitHub\b/g, "ГитхАб")
      .replace(/\bRTX\b/g, "эр ти икс")
      .replace(/\bFull HD\b/g, "фул эйч ди")
      .replace(/\bWAV\b/g, "вэйв")
      .replace(/\bMP3\b/g, "эм пэ три")
      .replace(/\bSRT\b/g, "эс эр ти")
      .replace(/\bJSON\b/g, "джейсон")
      .replace(/\bGPU\b/g, "гэ пэ у")
      .replace(/\bCPU\b/g, "цэ пэ у")
      .replace(/(о неподдерживаемой операции)\s+UnsupportedOperationException/g, "$1")
      .replace(/\bUnsupportedOperationException\b/g, "о неподдерживаемой операции")
      .replace(/(исключение)\s+IllegalArgumentException/g, "$1 о недопустимом аргументе")
      .replace(/\bIllegalArgumentException\b/g, "исключение о недопустимом аргументе")
      .replace(/тест/g, "тэст")
      .replace(/Тест/g, "Тэст")
      .replace(/(?<![А-Яа-яЁё])([сС])тек(а|у|ом|е|и|ов|ам|ами|ах)?(?![А-Яа-яЁё])/g, "$1тэк$2")
      .replace(/([хХ])эш\s*-\s*(таблиц)/g, "$1эш$2")
      .replace(/([хХ])эш\s*-\s*(мап)([а-яё]*)/g, "$1эшмАп$3")
      .replace(/([сС])овп(а)(сть|л|ла|ло|ли|вш[а-яё]*|в)/g, "$1овпА$3")
      .replace(/([сС])овпад(а)(ет|ют|ешь|ем|ете|ть|я|л|ла|ло|ли|вш[а-яё]*|в)/g, "$1овпадА$3")
      .replace(/([сС])овпад(е)(ни[а-яё]*)/g, "$1овпадЕ$3")
      .replace(/([сС]ортир)у/g, "$1У")
      // «головы» (plural) → гОловы, but genitive singular «с головы» → головЫ.
      // «связный/связных» остаётся в обычном написании: Qwen сам ставит ударение на Я.
      // «подстрока»: ударение на последнюю А (подстрока́), как у «строка́»: подстрокИ (gen sg), подстрокУ, подстрОки (pl).
      .replace(/(?<![А-Яа-яЁё])все\s+([пП])одстроки(?![А-Яа-яЁё])/g, "все $1одстрОки")
      .replace(/([пП])одстрока(?![А-Яа-яЁё])/g, "$1одстрокА")
      .replace(/([пП])одстроку(?![А-Яа-яЁё])/g, "$1одстрокУ")
      .replace(/([пП])одстроке(?![А-Яа-яЁё])/g, "$1одстрокЕ")
      .replace(/([пП])одстрокой(?![А-Яа-яЁё])/g, "$1одстрокОй")
      .replace(/([пП])одстроки(?![А-Яа-яЁё])/g, "$1одстрокИ")
      .replace(/([пП])одстрок(?![А-Яа-яЁё])/g, "$1одстрОк")
      // Косвенные формы «ноль/нуль»: ударение на окончании — на нулЕ, к нулЮ, с нулЯ, нулИ, нулЕй, нулЯм, нулЯми, нулЯх.
      .replace(/(?<![А-Яа-яЁё])([нН])уле(?![А-Яа-яЁё])/g, "$1улЕ")
      .replace(/(?<![А-Яа-яЁё])([нН])улю(?![А-Яа-яЁё])/g, "$1улЮ")
      .replace(/(?<![А-Яа-яЁё])([нН])уля(?![А-Яа-яЁё])/g, "$1улЯ")
      .replace(/(?<![А-Яа-яЁё])([нН])ули(?![А-Яа-яЁё])/g, "$1улИ")
      .replace(/(?<![А-Яа-яЁё])([нН])улей(?![А-Яа-яЁё])/g, "$1улЕй")
      .replace(/(?<![А-Яа-яЁё])([нН])улям(?![А-Яа-яЁё])/g, "$1улЯм")
      .replace(/(?<![А-Яа-яЁё])([нН])улями(?![А-Яа-яЁё])/g, "$1улЯми")
      .replace(/(?<![А-Яа-яЁё])([нН])улях(?![А-Яа-яЁё])/g, "$1улЯх")
      .replace(/(?<![А-Яа-яЁё])([сС])\s+головы(?![А-Яа-яЁё])/g, "$1 головЫ")
      .replace(/(?<![А-Яа-яЁё])([гГ])оловы(?![А-Яа-яЁё])/g, (_m, g: string) => (g === "Г" ? "ГОловы" : "гОловы"))
      .replace(/(?<![А-Яа-яЁё])([гГ])олову(?![А-Яа-яЁё])/g, (_m, g: string) => (g === "Г" ? "ГОлову" : "гОлову"))
      .replace(/(?<![А-Яа-яЁё])([гГ])ол(о)в(?![А-Яа-яЁё])/g, "$1олОв")
      .replace(/\bTDD\b/g, "ти ди ди"),
  );
}

const SILERO_WORKER_REV = 11;
const QWEN_CLONE_GUARD_REV = 2;
const QWEN_CLEAN_REV = 3;

function cacheHash(cfg: VoiceConfig, text: string): string {
  const silero = cfg.silero ? { ...cfg.silero, workerRev: SILERO_WORKER_REV } : undefined;
  // The device only selects which GPU runs the model and batchSize only changes throughput; neither changes the
  // audio, so keep them out of the cache key to avoid re-synthesizing segments after tuning or moving to another card.
  // dtype is kept only when it differs from the default bf16, so existing caches stay valid. Guard revisions are part
  // of the key: otherwise a fixed synthesis/cleanup algorithm would keep serving the old glitchy audio indefinitely.
  let qwen: Record<string, unknown> | undefined = cfg.qwen ? { ...cfg.qwen } : undefined;
  if (qwen) {
    const { device: _device, batchSize: _batchSize, dtype, boundaryGuard: configuredGuard, ...rest } = qwen;
    const cloneGuard = cfg.engine === "qwen-clone" ? (configuredGuard ?? true) : undefined;
    qwen = {
      ...rest,
      ...(dtype && dtype !== "bf16" ? { dtype } : {}),
      ...(cloneGuard === undefined ? {} : { boundaryGuard: cloneGuard, guardRev: QWEN_CLONE_GUARD_REV }),
    };
  }
  const material = JSON.stringify({ engine: cfg.engine, edge: cfg.edge, qwen, silero, text });
  return createHash("sha1").update(material).digest("hex").slice(0, 16);
}

type SegmentWithId = { id: string; text: string };

export function collectSegments(script: { scenes: { segments: SegmentWithId[] }[] }): SegmentWithId[] {
  return script.scenes.flatMap((s) => s.segments);
}

export async function loadVoiceConfig(file = "voice.json", overrides: Partial<VoiceConfig> = {}): Promise<VoiceConfig> {
  let base: VoiceConfig = {
    label: "edge-ru-RU-DmitryNeural",
    engine: "edge",
    edge: { voice: "ru-RU-DmitryNeural", rate: "+0%" },
  };
  if (existsSync(file)) base = JSON.parse(await readFile(file, "utf8")) as VoiceConfig;
  const edge = { ...(base.edge ?? { voice: "ru-RU-DmitryNeural", rate: "+0%" }), ...(overrides.edge ?? {}) };
  const qwen = base.qwen || overrides.qwen ? { ...(base.qwen ?? { model: "" }), ...(overrides.qwen ?? {}) } : undefined;
  return { ...base, ...overrides, edge, ...(qwen ? { qwen } : {}) };
}

export async function runVoice(opts: {
  slug: string;
  contentDir?: string;
  publicDir?: string;
  config: VoiceConfig;
  onlyMissing?: boolean;
  /** Where to write the manifest (default content/<slug>/audio/manifest.json); variants keep separate manifests. */
  manifestPath?: string;
  /** Internal: second pass for clone segments whose boundary guards failed alignment. */
  guardRetry?: boolean;
}): Promise<AudioManifest> {
  const contentDir = opts.contentDir ?? "content";
  const publicDir = opts.publicDir ?? "public";
  const cfg = opts.config;
  const useBoundaryGuard = cfg.engine === "qwen-clone" && (cfg.qwen?.boundaryGuard ?? true);
  const tag = sanitizeLabel(cfg.label);
  const paths = slugPaths(opts.slug, { contentBase: contentDir, publicBase: publicDir });
  const script = await loadScript(contentDir, opts.slug);
  const segments = collectSegments(script);

  const rawDir = paths.rawDir;
  const alignDir = paths.alignDir;
  const publicAudioDir = paths.publicAudioDir;
  const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`;
  await mkdir(rawDir, { recursive: true });
  await mkdir(alignDir, { recursive: true });
  await mkdir(publicAudioDir, { recursive: true });
  await mkdir(paths.audioJobsDir, { recursive: true });

  // TTS gets the pronunciation-normalized text; alignment/QA keeps the original spelling as the expected transcript.
  const items = segments.map((seg) => {
    const ttsText = ttsPronounce(seg.text);
    return { ...seg, ttsText, hash: cacheHash(cfg, ttsText) };
  });
  const rawPath = (hash: string, ext: "wav" | "mp3") => path.join(rawDir, `${hash}.${ext}`);
  const cleanRawPath = (hash: string) => path.join(rawDir, `${hash}.clean.wav`);
  const alignPath = (hash: string) => path.join(alignDir, `${hash}.json`);
  const guardedAlignPath = (hash: string) => path.join(alignDir, `${hash}.guarded.json`);
  const sourceAlignPath = (hash: string) => (useBoundaryGuard ? guardedAlignPath(hash) : alignPath(hash));
  const publicMp3 = (hash: string) => path.join(publicAudioDir, `${hash}.mp3`);

  const wordsById = new Map<string, WordTiming[]>();
  const refreshMp3 = new Set<string>();

  if (cfg.engine === "edge") {
    const voice = cfg.edge?.voice ?? "ru-RU-DmitryNeural";
    const rate = cfg.edge?.rate ?? "+0%";
    const hasWords = (hash: string): boolean => {
      const wf = path.join(alignDir, `${hash}.words.json`);
      if (!existsSync(wf)) return false;
      try {
        const arr = JSON.parse(readFileSync(wf, "utf8")) as unknown;
        return Array.isArray(arr) && arr.length > 0;
      } catch {
        return false;
      }
    };
    // Re-synthesize when word boundaries are missing too: a cached mp3 without words would otherwise
    // stay stuck with an empty words file forever.
    const missing = items.filter((it) => !existsSync(rawPath(it.hash, "mp3")) || !hasWords(it.hash));
    console.log(`[voice:edge] ${segments.length} segments, ${missing.length} to synthesize (voice=${voice}, rate=${rate})`);
    if (missing.length) {
      const jobPath = path.join(paths.audioJobsDir, `${runId}-edge-job.json`);
      const resultPath = path.join(paths.audioJobsDir, `${runId}-edge-result.json`);
      await writeFileAtomic(jobPath, JSON.stringify({ segments: missing.map((m) => ({ id: m.hash, text: m.ttsText })) }, null, 2));
      // run per unique hash; result keyed by hash id
      const r = run(venvPython(), ["scripts/tts_edge.py", "--job", jobPath, "--out-dir", rawDir, "--out", resultPath, "--voice", voice, "--rate", rate]);
      if (r.status !== 0) {
        process.stderr.write(r.stdout + r.stderr);
        throw new Error("edge-tts worker failed");
      }
      process.stdout.write(r.stdout.split("\n").filter((l) => l.startsWith("SEG") || l.startsWith("DONE")).join("\n") + "\n");
      // persist words next to raw files: <hash>.words.json
      const result = JSON.parse(await readFile(resultPath, "utf8")) as {
        segments: Record<string, { words: { text: string; startMs: number; endMs: number }[] } | undefined>;
      };
      const noWords = missing.filter((m) => !(result.segments[m.hash]?.words?.length));
      if (noWords.length) {
        throw new Error(`edge-tts worker returned no word boundaries for segment(s): ${noWords.map((m) => m.id).join(", ")}`);
      }
      for (const m of missing) {
        const info = result.segments[m.hash]!;
        await writeFileAtomic(path.join(alignDir, `${m.hash}.words.json`), JSON.stringify(info.words, null, 2));
      }
    }
    for (const it of items) {
      const wf = path.join(alignDir, `${it.hash}.words.json`);
      const stored = existsSync(wf) ? (JSON.parse(await readFile(wf, "utf8")) as WordTiming[]) : [];
      wordsById.set(it.hash, stored);
    }
  } else {
    const q = cfg.qwen ?? { model: "" };
    const sil = cfg.silero;
    const mode = cfg.engine === "qwen-clone" ? "clone" : "custom";
    const ttsDevice = q.device ?? process.env.TTS_DEVICE ?? "cuda:0";
    const alignDevice = cfg.align?.device ?? process.env.ALIGN_DEVICE ?? ttsDevice;
    const missingRaw = items.filter((it) => !existsSync(rawPath(it.hash, "wav")));
    for (const it of missingRaw) refreshMp3.add(it.hash);
    if (q.batchSize !== undefined && (!Number.isInteger(q.batchSize) || q.batchSize < 1)) {
      throw new Error(`qwen.batchSize must be a positive integer, got ${JSON.stringify(q.batchSize)}`);
    }
    const modelLabel = cfg.engine === "silero" ? `silero-v5 (${sil?.speaker ?? "?"})` : path.basename(q.model);
    const deviceLabel =
      cfg.engine === "silero" ? "" : `, device=${ttsDevice}, batch=${q.batchSize ?? 1}, dtype=${q.dtype ?? "bf16"}`;
    console.log(`[voice:${cfg.engine}] (${tag}) ${segments.length} segments, ${missingRaw.length} to synthesize (model=${modelLabel}${deviceLabel})`);
    if (missingRaw.length) {
      const jobPath = path.join(paths.audioJobsDir, `${runId}-voice-${tag}-tts-job.json`);
      await writeFileAtomic(
        jobPath,
        JSON.stringify(
          { segments: missingRaw.map((m) => ({ id: m.hash, text: m.ttsText, ...(useBoundaryGuard ? { boundaryGuard: true } : {}) })) },
          null,
          2,
        ),
      );
      let args: string[];
      if (cfg.engine === "silero") {
        if (!sil?.speaker) throw new Error("silero.speaker is required for the silero engine");
        args = ["scripts/tts_silero_batch.py", "--job", jobPath, "--out-dir", rawDir, "--speaker", sil.speaker, "--sample-rate", String(sil.sampleRate ?? 48000)];
        if (sil.useManualAccents === false) args.push("--auto-accents");
      } else {
        args = ["scripts/tts_qwen.py", "--mode", mode, "--model", q.model, "--job", jobPath, "--out-dir", rawDir, "--device", ttsDevice];
        if (q.language) args.push("--language", q.language);
        if (q.batchSize !== undefined) args.push("--batch-size", String(q.batchSize));
        if (q.dtype) args.push("--dtype", q.dtype);
        if (opts.guardRetry) args.push("--temperature", "0.7", "--top-p", "0.85");
        if (mode === "custom") {
          if (!q.speaker) throw new Error("qwen.speaker is required for qwen-custom");
          args.push("--speaker", q.speaker);
          if (q.instruct) args.push("--instruct", q.instruct);
        } else {
          if (!q.refAudio || !q.refTextFile) throw new Error("qwen.refAudio and qwen.refTextFile are required for qwen-clone");
          args.push("--ref-audio", q.refAudio, "--ref-text-file", q.refTextFile);
        }
      }
      let handledByWorker = false;
      const workerUrl = process.env.VOICE_WORKER_URL;
      if (cfg.engine !== "silero" && workerUrl) {
        const wr = await callVoiceWorker(workerUrl, "/tts", args.slice(1));
        if (wr) {
          const filtered = (wr.logs ?? "").split("\n").filter((l) => /^(LOADED|CLONE|BATCH|OOM|SEG|DONE)/.test(l)).join("\n") + "\n";
          if (wr.ok) {
            process.stdout.write(filtered);
            handledByWorker = true;
          } else {
            process.stderr.write(filtered + (wr.error ?? "") + "\n");
            throw new Error(`${cfg.engine} worker failed: ${wr.error ?? "unknown error"}`);
          }
        } else {
          console.warn("[voice] persistent GPU worker unavailable, falling back to one-shot Qwen");
        }
      }
      if (!handledByWorker) {
        const r = run(venvPython(), args);
        if (r.status !== 0) {
          process.stderr.write(r.stdout + r.stderr);
          throw new Error(`${cfg.engine} worker failed`);
        }
        process.stdout.write(r.stdout.split("\n").filter((l) => /^(LOADED|CLONE|BATCH|OOM|SEG|DONE)/.test(l)).join("\n") + "\n");
      }
    }

    // alignment (word timestamps) for items that have raw wav but no usable aligned words yet
    const needAlign = items.filter((it) => {
      const ap = sourceAlignPath(it.hash);
      if (!existsSync(ap)) return true;
      try {
        const data = JSON.parse(readFileSync(ap, "utf8")) as { words?: unknown };
        return !Array.isArray(data.words) || data.words.length === 0;
      } catch {
        return true;
      }
    });
    if (needAlign.length) {
      const whisperModel = process.env.WHISPER_MODEL ?? "models/whisper-large-v3";
      const jobPath = path.join(paths.audioJobsDir, `${runId}-voice-${tag}-align-job.json`);
      await writeFileAtomic(
        jobPath,
        JSON.stringify({ segments: needAlign.map((m) => ({ id: m.hash, audio: rawPath(m.hash, "wav"), text: m.text })) }, null, 2),
      );
      const outPath = path.join(paths.audioJobsDir, `${runId}-voice-${tag}-align-result.json`);
      console.log(`[voice:align] aligning ${needAlign.length} segments with ${whisperModel} (device=${alignDevice})…`);
      const alignArgs = ["--model", whisperModel, "--job", jobPath, "--out", outPath, "--device", alignDevice];
      let alignedByWorker = false;
      const workerUrl = process.env.VOICE_WORKER_URL;
      if (workerUrl) {
        const wr = await callVoiceWorker(workerUrl, "/align", alignArgs);
        if (wr) {
          const filtered = (wr.logs ?? "").split("\n").filter((l) => l.startsWith("ALIGN") || l.startsWith("LOADED")).join("\n") + "\n";
          if (wr.ok) {
            process.stdout.write(filtered);
            alignedByWorker = true;
          } else {
            process.stderr.write((wr.logs ?? "") + (wr.error ?? "") + "\n");
            throw new Error(`whisper alignment worker failed: ${wr.error ?? "unknown error"}`);
          }
        } else {
          console.warn("[voice] persistent GPU worker unavailable, falling back to one-shot alignment");
        }
      }
      if (!alignedByWorker) {
        const r = run(venvPython(), ["scripts/align_whisper.py", ...alignArgs]);
        if (r.status !== 0) {
          process.stderr.write(r.stdout + r.stderr);
          throw new Error("whisper alignment worker failed");
        }
        process.stdout.write(r.stdout.split("\n").filter((l) => l.startsWith("ALIGN") || l.startsWith("LOADED")).join("\n") + "\n");
      }
      const res = JSON.parse(await readFile(outPath, "utf8")) as {
        segments: Record<string, { durationMs: number; words: WordTiming[]; recognized: string; wer: number } | undefined>;
      };
      const missingResult = needAlign.filter((m) => !res.segments[m.hash]);
      if (missingResult.length) {
        throw new Error(
          `whisper alignment returned no result for segment(s): ${missingResult.map((m) => m.id).join(", ")} ` +
            `(job ${jobPath})`,
        );
      }
      const emptyWords = needAlign.filter((m) => m.text.trim() && !(res.segments[m.hash]?.words?.length));
      if (emptyWords.length) {
        throw new Error(
          `whisper alignment returned no words for segment(s): ${emptyWords.map((m) => m.id).join(", ")} ` +
            `(job ${jobPath})`,
        );
      }
      for (const m of needAlign) {
        await writeFileAtomic(sourceAlignPath(m.hash), JSON.stringify(res.segments[m.hash], null, 2));
      }
    }

    if (useBoundaryGuard) {
      const toClean = items.filter((it) => {
        if (!existsSync(cleanRawPath(it.hash)) || !existsSync(alignPath(it.hash))) return true;
        try {
          const current = JSON.parse(readFileSync(alignPath(it.hash), "utf8")) as { boundaryGuard?: { cleanRev?: number } };
          return current.boundaryGuard?.cleanRev !== QWEN_CLEAN_REV;
        } catch {
          return true;
        }
      });
      if (toClean.length) {
        const cleanJobPath = path.join(paths.audioJobsDir, `${runId}-voice-${tag}-clean-job.json`);
        const cleanResultPath = path.join(paths.audioJobsDir, `${runId}-voice-${tag}-clean-result.json`);
        await writeFileAtomic(
          cleanJobPath,
          JSON.stringify(
            {
              segments: toClean.map((m) => ({
                id: m.hash,
                audio: rawPath(m.hash, "wav"),
                alignment: sourceAlignPath(m.hash),
                output: cleanRawPath(m.hash),
                outAlignment: alignPath(m.hash),
                text: m.text,
              })),
            },
            null,
            2,
          ),
        );
        console.log(`[voice:guard] trimming ${toClean.length} clone segments${opts.guardRetry ? " (retry)" : ""}…`);
        const r = run(venvPython(), ["scripts/clean_qwen.py", "--job", cleanJobPath, "--out", cleanResultPath]);
        process.stdout.write(r.stdout);
        if (r.status !== 0) {
          process.stderr.write(r.stderr);
          throw new Error("Qwen boundary-guard cleanup failed");
        }
        const cleanResult = JSON.parse(await readFile(cleanResultPath, "utf8")) as {
          segments: Record<string, { ok: boolean; error?: string }>;
        };
        const failed = toClean.filter((m) => !cleanResult.segments[m.hash]?.ok);
        if (failed.length) {
          const details = failed.map((m) => `${m.id}: ${cleanResult.segments[m.hash]?.error ?? "missing cleanup result"}`).join("; ");
          if (!opts.guardRetry) {
            console.warn(`[voice:guard] regenerating ${failed.length} segment(s) with conservative sampling: ${details}`);
            for (const m of failed) {
              await Promise.all(
                [rawPath(m.hash, "wav"), cleanRawPath(m.hash), sourceAlignPath(m.hash), alignPath(m.hash), publicMp3(m.hash)].map((file) =>
                  rm(file, { force: true }),
                ),
              );
            }
            return runVoice({ ...opts, guardRetry: true });
          }
          throw new Error(`Qwen boundary guards failed after retry: ${details}`);
        }
        for (const m of toClean) refreshMp3.add(m.hash);
      }
    }

    for (const it of items) {
      const ap = alignPath(it.hash);
      const data = existsSync(ap) ? (JSON.parse(await readFile(ap, "utf8")) as { words?: WordTiming[] }) : {};
      wordsById.set(it.hash, data.words ?? []);
    }
  }

  // Convert to public mp3 and probe durations in parallel, then build the manifest in script order.
  const finalizeConcurrency = Math.max(1, Number(process.env.VOICE_FINALIZE_CONCURRENCY ?? 6) || 6);
  const finalized = await mapPool(items, finalizeConcurrency, async (it) => {
    const mp3 = publicMp3(it.hash);
    const edgeRaw = rawPath(it.hash, "mp3");
    const qwenRaw = useBoundaryGuard ? cleanRawPath(it.hash) : rawPath(it.hash, "wav");
    if (!existsSync(mp3) || refreshMp3.has(it.hash)) {
      if (cfg.engine === "edge" && existsSync(edgeRaw)) await copyFileAtomic(edgeRaw, mp3);
      else if (existsSync(qwenRaw)) await toMp3(qwenRaw, mp3);
      else throw new Error(`missing raw audio for segment ${it.id}`);
    }
    return { it, durationMs: await probeDurationMs(mp3) };
  });
  const manifestSegments: Record<string, SegmentAudio> = {};
  for (const { it, durationMs } of finalized) {
    let words = wordsById.get(it.hash) ?? [];
    // clip/normalize words to the real audio duration; fall back to proportional spread
    words = words
      .filter((w) => w.endMs > 0 && w.startMs < durationMs)
      .map((w) => ({ ...w, startMs: Math.max(0, w.startMs), endMs: Math.min(durationMs, Math.max(w.endMs, w.startMs + 1)) }));
    if (words.length === 0) {
      console.warn(`[voice] no word timings for segment ${it.id} (${durationMs} ms) — using proportional spread`);
      words = spreadWords(it.text, durationMs);
    }
    manifestSegments[it.id] = {
      id: it.id,
      text: it.text,
      hash: it.hash,
      file: `audio/${opts.slug}/${it.hash}.mp3`,
      durationMs,
      words,
    };
  }

  const manifest: AudioManifest = {
    slug: opts.slug,
    engine: cfg.label,
    voice: cfg.label,
    segments: manifestSegments,
  };
  AudioManifestSchema.parse(manifest);
  const manifestFile = opts.manifestPath ?? paths.manifestPath;
  await writeFileAtomic(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
  const totalMs = items.reduce((a, it) => a + manifestSegments[it.id].durationMs, 0);
  console.log(`[voice] manifest: ${items.length} segments, speech ${(totalMs / 1000).toFixed(1)}s → ${manifestFile}`);
  return manifest;
}
