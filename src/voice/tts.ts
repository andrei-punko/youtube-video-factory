import { execFile, spawnSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { loadScript } from "../content/script.js";
import { emitProgress } from "../events.js";
import { applyPronunciationRules, rulesForEngine, type TtsEngine } from "./pronunciation.js";
export type { TtsEngine } from "./pronunciation.js";
import { copyFileAtomic, sanitizeLabel, slugPaths, venvPython, writeFileAtomic } from "../paths.js";
import {
  AudioManifestSchema,
  VoiceConfigSchema,
  type AudioManifest,
  type SegmentAudio,
  type WordTiming,
} from "../schemas.js";

export type VoiceConfig = {
  /** Label stored in the audio manifest (for debugging). */
  label: string;
  engine: "qwen-clone" | "qwen-custom" | "silero";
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

type WorkerResponse = { ok: boolean; logs?: string; error?: string; elapsedSec?: number; timedOut?: boolean };

const WORKER_REQUEST_TIMEOUT_MS = (() => {
  const configured = Number(process.env.VOICE_WORKER_TIMEOUT_MS);
  // One /tts request can contain ~50 segments at batchSize 1 (RTF ~2.8–3.6 → 30–40 min),
  // so the default must exceed a full narration run.
  return Number.isFinite(configured) && configured >= 60_000 ? configured : 90 * 60 * 1000;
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
      // Report the timeout explicitly: falling back to a one-shot script would start a second model on the same GPU
      // while the persistent worker is still processing the timed-out request (CUDA OOM risk).
      finish({ ok: false, logs: "", error: "timeout", timedOut: true });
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
      results[i] = await fn(items[i]!);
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

/** Fallback word timings when forced alignment is unavailable: distribute by character weight. */
export function spreadWords(text: string, durationMs: number): WordTiming[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  const weights = parts.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, "").length + 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let t = 0;
  return parts.map((w, i) => {
    const d = (weights[i]! / total) * durationMs;
    const start = Math.round(t);
    t += d;
    return { text: w, startMs: start, endMs: Math.min(durationMs, Math.round(t)) };
  });
}

type NumForm = "nom" | "gen" | "dat" | "prep";

const UNITS: Record<NumForm, string[]> = {
  nom: ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"],
  gen: ["", "одного", "двух", "трёх", "четырёх", "пяти", "шести", "семи", "восьми", "девяти"],
  dat: ["", "одному", "двум", "трём", "четырём", "пяти", "шести", "семи", "восьми", "девяти"],
  prep: ["", "одном", "двух", "трёх", "четырёх", "пяти", "шести", "семи", "восьми", "девяти"],
};
const UNITS_FEM: Record<NumForm, string[]> = {
  nom: ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"],
  gen: ["", "одной", "двух", "трёх", "четырёх", "пяти", "шести", "семи", "восьми", "девяти"],
  dat: ["", "одной", "двум", "трём", "четырём", "пяти", "шести", "семи", "восьми", "девяти"],
  prep: ["", "одной", "двух", "трёх", "четырёх", "пяти", "шести", "семи", "восьми", "девяти"],
};
const TEENS_OBL = [
  "десяти", "одиннадцати", "двенадцати", "тринадцати", "четырнадцати", "пятнадцати",
  "шестнадцати", "семнадцати", "восемнадцати", "девятнадцати",
];
const TEENS: Record<NumForm, string[]> = {
  nom: [
    "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать",
    "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать",
  ],
  gen: TEENS_OBL,
  dat: TEENS_OBL,
  prep: TEENS_OBL,
};
const TENS_OBL = ["", "", "двадцати", "тридцати", "сорока", "пятидесяти", "шестидесяти", "семидесяти", "восьмидесяти", "девяноста"];
const TENS: Record<NumForm, string[]> = {
  nom: ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"],
  gen: TENS_OBL,
  dat: TENS_OBL,
  prep: TENS_OBL,
};
const HUNDREDS: Record<NumForm, string[]> = {
  nom: ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"],
  gen: ["", "ста", "двухсот", "трёхсот", "четырёхсот", "пятисот", "шестисот", "семисот", "восьмисот", "девятисот"],
  dat: ["", "ста", "двумстам", "трёмстам", "четырёмстам", "пятистам", "шестистам", "семистам", "восьмистам", "девятистам"],
  prep: ["", "ста", "двухстах", "трёхстах", "четырёхстах", "пятистах", "шестистах", "семистах", "восьмистах", "девятистах"],
};

function under1000(n: number, form: NumForm, feminine = false): string {
  const units = feminine ? UNITS_FEM : UNITS;
  if (n < 10) return units[form][n]!;
  if (n < 20) return TEENS[form][n - 10]!;
  if (n < 100) {
    const tens = TENS[form][Math.floor(n / 10)]!;
    return n % 10 ? `${tens} ${units[form][n % 10]!}` : tens;
  }
  const h = HUNDREDS[form][Math.floor(n / 100)]!;
  const rem = n % 100;
  if (!rem) return h;
  return `${h} ${rem < 10 ? units[form][rem]! : rem < 20 ? TEENS[form][rem - 10]! : under1000(rem, form, feminine)}`;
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
      prep: ["миллиарде", "миллиардах", "миллиардах"],
    },
  },
  {
    value: 1_000_000,
    feminine: false,
    forms: {
      nom: ["миллион", "миллиона", "миллионов"],
      gen: ["миллиона", "миллионов", "миллионов"],
      dat: ["миллиону", "миллионам", "миллионам"],
      prep: ["миллионе", "миллионах", "миллионах"],
    },
  },
  {
    value: 1000,
    feminine: true,
    forms: {
      nom: ["тысяча", "тысячи", "тысяч"],
      gen: ["тысячи", "тысяч", "тысяч"],
      dat: ["тысяче", "тысячам", "тысячам"],
      prep: ["тысяче", "тысячах", "тысячах"],
    },
  },
];

function declineRu(n: number, form: NumForm): string {
  if (n === 0) return form === "nom" ? "ноль" : form === "gen" ? "нулЯ" : form === "dat" ? "нулЮ" : "нулЕ";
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

function prepositionalRu(n: number): string {
  return declineRu(n, "prep");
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
  // Prepositional case after «на/в/при/о/об» when the following noun is in a prepositional form
  // (plural -ах/-ях or singular -е/-ии): «на 9 тестах» → «на девяти тестах».
  s = s.replace(
    /(?<![А-Яа-яЁё])(на|в|во|при|о|об|обо)\s+(\d+)\s+([А-Яа-яЁё-]+)/g,
    (m: string, prep: string, d: string, noun: string) => {
      if (!/(?:ах|ях|е|ии)$/i.test(noun)) return m;
      return `${prep} ${prepositionalRu(Number(d))} ${noun}`;
    },
  );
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
 * «связный/связных» → «свЯзный/свЯзных» (stress on Я);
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
/** Engine-agnostic text normalization sent to TTS (lexical layer + numbers). */
export function normalizeTextForTts(text: string, engine: TtsEngine = "qwen-clone"): string {
  return ttsNormalizeNumbers(applyPronunciationRules(text, rulesForEngine(engine)));
}

/**
 * Accent/orthography layer for a concrete engine: Qwen gets uppercase stressed vowels and phonetic
 * respellings; Silero gets plain text (its worker adds "+" accents).
 */
export function accentTextForEngine(text: string, engine: TtsEngine): string {
  return normalizeTextForTts(text, engine);
}

/** Back-compat wrapper: defaults to the Qwen accent dictionary. */
export function ttsPronounce(text: string, engine: TtsEngine = "qwen-clone"): string {
  return normalizeTextForTts(text, engine);
}

const SILERO_WORKER_REV = 12;
const QWEN_CLONE_GUARD_REV = 2;
const QWEN_CLEAN_REV = 4;

/** Bump when the cache key formula changes (old cached files no longer match). */
const CACHE_SCHEMA_REV = 3;

export function cacheHash(cfg: VoiceConfig, text: string, guardTail = true): string {
  // The device only selects which GPU runs the model and does not change the audio, so keep it out of the cache key
  // to avoid re-synthesizing segments after moving to another card. batchSize does affect the audio (batched Qwen
  // synthesis can shift prosody/stress), so it is part of the key (omitted and 1 are equivalent).
  // dtype is kept only when it differs from the default bf16, so existing caches stay valid. Guard revisions are part
  // of the key: otherwise a fixed synthesis/cleanup algorithm would keep serving the old glitchy audio indefinitely.
  let material: Record<string, unknown>;
  if (cfg.engine === "silero") {
    material = {
      cacheRev: CACHE_SCHEMA_REV,
      engine: cfg.engine,
      silero: cfg.silero ? { ...cfg.silero, workerRev: SILERO_WORKER_REV } : undefined,
      text,
    };
  } else {
    let qwen: Record<string, unknown> | undefined = cfg.qwen ? { ...cfg.qwen } : undefined;
    if (qwen) {
      const { device: _device, batchSize, dtype, boundaryGuard: configuredGuard, ...rest } = qwen;
      const cloneGuard = cfg.engine === "qwen-clone" ? (configuredGuard ?? true) : undefined;
      qwen = {
        ...rest,
        batchSize: batchSize ?? 1,
        ...(dtype && dtype !== "bf16" ? { dtype } : {}),
        ...(cloneGuard === undefined ? {} : { boundaryGuard: cloneGuard, guardRev: QWEN_CLONE_GUARD_REV }),
      };
    }
    material = {
      cacheRev: CACHE_SCHEMA_REV,
      engine: cfg.engine,
      qwen,
      text,
      ...(cfg.engine === "qwen-clone" && (cfg.qwen?.boundaryGuard ?? true) && !guardTail ? { guardTail: false } : {}),
    };
  }
  return createHash("sha1").update(JSON.stringify(material)).digest("hex").slice(0, 16);
}

type SegmentWithId = { id: string; text: string };

export function collectSegments(script: { scenes: { segments: SegmentWithId[] }[] }): SegmentWithId[] {
  return script.scenes.flatMap((s) => s.segments);
}

function parseVoiceConfig(raw: unknown, source: string): VoiceConfig {
  const parsed = VoiceConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("\n - ");
    throw new Error(`voice config ${source} is invalid:\n - ${issues}`);
  }
  return parsed.data as VoiceConfig;
}

export async function loadVoiceConfig(file = "voice.json", overrides: Partial<VoiceConfig> = {}): Promise<VoiceConfig> {
  let base: VoiceConfig = {
    label: "qwen-1.7b-base-clone-stock-dmitry",
    engine: "qwen-clone",
    qwen: {
      model: "models/Qwen3-TTS-12Hz-1.7B-Base",
      language: "Russian",
      refAudio: "voice/stock/dmitry-edge.mp3",
      refTextFile: "voice/stock/dmitry-edge.txt",
      batchSize: 1,
      dtype: "fp16",
    },
  };
  if (existsSync(file)) {
    const raw = JSON.parse(await readFile(file, "utf8"));
    base = parseVoiceConfig(raw, file);
  }
  const qwen = base.qwen || overrides.qwen ? { ...(base.qwen ?? { model: "" }), ...(overrides.qwen ?? {}) } : undefined;
  return parseVoiceConfig({ ...base, ...overrides, ...(qwen ? { qwen } : {}) }, file);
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
  // The final narration segment keeps only the head guard so its closing intonation falls naturally
  // (no trailing guard sentence to continue the prosody or leave residue after the last word).
  const items = segments.map((seg, index) => {
    const ttsText = ttsPronounce(seg.text, cfg.engine);
    const guardTail = index < segments.length - 1;
    return { ...seg, ttsText, hash: cacheHash(cfg, ttsText, guardTail), guardTail };
  });
  const rawPath = (hash: string) => path.join(rawDir, `${hash}.wav`);
  const cleanRawPath = (hash: string) => path.join(rawDir, `${hash}.clean.wav`);
  const alignPath = (hash: string) => path.join(alignDir, `${hash}.json`);
  const guardedAlignPath = (hash: string) => path.join(alignDir, `${hash}.guarded.json`);
  const sourceAlignPath = (hash: string) => (useBoundaryGuard ? guardedAlignPath(hash) : alignPath(hash));
  const publicWav = (hash: string) => path.join(publicAudioDir, `${hash}.wav`);

  const wordsById = new Map<string, WordTiming[]>();
  const refreshAudio = new Set<string>();

  const q = cfg.qwen ?? { model: "" };
  const sil = cfg.silero;
  const mode = cfg.engine === "qwen-clone" ? "clone" : "custom";
  const ttsDevice = q.device ?? process.env.TTS_DEVICE ?? "cuda:0";
  const alignDevice = cfg.align?.device ?? process.env.ALIGN_DEVICE ?? ttsDevice;
  const missingRaw = items.filter((it) => !existsSync(rawPath(it.hash)));
  for (const it of missingRaw) refreshAudio.add(it.hash);
  if (q.batchSize !== undefined && (!Number.isInteger(q.batchSize) || q.batchSize < 1)) {
    throw new Error(`qwen.batchSize must be a positive integer, got ${JSON.stringify(q.batchSize)}`);
  }
  const modelLabel = cfg.engine === "silero" ? `silero-v5 (${sil?.speaker ?? "?"})` : path.basename(q.model);
  const deviceLabel =
    cfg.engine === "silero" ? "" : `, device=${ttsDevice}, batch=${q.batchSize ?? 1}, dtype=${q.dtype ?? "bf16"}`;
  console.log(`[voice:${cfg.engine}] (${tag}) ${segments.length} segments, ${missingRaw.length} to synthesize (model=${modelLabel}${deviceLabel})`);
  emitProgress(opts.slug, "voice", {
    phase: "tts",
    done: items.length - missingRaw.length,
    total: items.length,
    unit: "segments",
    detail: `batch=${q.batchSize ?? 1}`,
  });
  if (missingRaw.length) {
    const jobPath = path.join(paths.audioJobsDir, `${runId}-voice-${tag}-tts-job.json`);
    await writeFileAtomic(
      jobPath,
      JSON.stringify(
        { segments: missingRaw.map((m) => ({ id: m.hash, text: m.ttsText, ...(useBoundaryGuard ? { boundaryGuard: true, guardTail: m.guardTail } : {}) })) },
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
        if (q.instruct !== undefined) args.push("--instruct", q.instruct);
      } else {
        if (!q.refAudio || !q.refTextFile) throw new Error("qwen.refAudio and qwen.refTextFile are required for qwen-clone");
        args.push("--ref-audio", q.refAudio, "--ref-text-file", q.refTextFile);
      }
    }
    let handledByWorker = false;
    const workerUrl = process.env.VOICE_WORKER_URL;
    if (cfg.engine !== "silero" && workerUrl) {
      // Live segment progress: the worker writes raw wavs as it goes, so poll the output files
      // (no log parsing) while the long HTTP request is in flight.
      const reportTts = () => {
        const remaining = missingRaw.reduce((n, m) => n + (existsSync(rawPath(m.hash)) ? 0 : 1), 0);
        emitProgress(opts.slug, "voice", {
          phase: "tts",
          done: items.length - remaining,
          total: items.length,
          unit: "segments",
          detail: `batch=${q.batchSize ?? 1}`,
        });
      };
      const timer = setInterval(reportTts, 1500);
      timer.unref?.();
      let wr: WorkerResponse | null;
      try {
        wr = await callVoiceWorker(workerUrl, "/tts", args.slice(1));
      } finally {
        clearInterval(timer);
        reportTts();
      }
      if (wr?.timedOut) {
        throw new Error(
          `GPU worker request /tts timed out after ${Math.round(WORKER_REQUEST_TIMEOUT_MS / 60000)} min; ` +
            "restart the GPU worker and re-run — refusing to start a parallel one-shot synthesis on the same GPU",
        );
      }
      if (wr) {
        const filtered = `${(wr.logs ?? "").split("\n").filter((l) => /^(LOADED|CLONE|BATCH|OOM|SEG|DONE)/.test(l)).join("\n")}\n`;
        if (wr.ok) {
          process.stdout.write(filtered);
          handledByWorker = true;
        } else {
          process.stderr.write(`${filtered + (wr.error ?? "")}\n`);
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
      process.stdout.write(`${r.stdout.split("\n").filter((l) => /^(LOADED|CLONE|BATCH|OOM|SEG|DONE)/.test(l)).join("\n")}\n`);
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
    emitProgress(opts.slug, "voice", { phase: "align", done: 0, total: needAlign.length, unit: "segments", detail: "Whisper" });
    const whisperModel = process.env.WHISPER_MODEL ?? "models/whisper-large-v3";
    const jobPath = path.join(paths.audioJobsDir, `${runId}-voice-${tag}-align-job.json`);
    await writeFileAtomic(
      jobPath,
      JSON.stringify({ segments: needAlign.map((m) => ({ id: m.hash, audio: rawPath(m.hash), text: m.text })) }, null, 2),
    );
    const outPath = path.join(paths.audioJobsDir, `${runId}-voice-${tag}-align-result.json`);
    console.log(`[voice:align] aligning ${needAlign.length} segments with ${whisperModel} (device=${alignDevice})…`);
    const alignArgs = ["--model", whisperModel, "--job", jobPath, "--out", outPath, "--device", alignDevice];
    let alignedByWorker = false;
    const workerUrl = process.env.VOICE_WORKER_URL;
    if (workerUrl) {
      const wr = await callVoiceWorker(workerUrl, "/align", alignArgs);
      if (wr?.timedOut) {
        throw new Error(
          `GPU worker request /align timed out after ${Math.round(WORKER_REQUEST_TIMEOUT_MS / 60000)} min; ` +
            "restart the GPU worker and re-run — refusing to start a parallel one-shot alignment on the same GPU",
        );
      }
      if (wr) {
        const filtered = `${(wr.logs ?? "").split("\n").filter((l) => l.startsWith("ALIGN") || l.startsWith("LOADED")).join("\n")}\n`;
        if (wr.ok) {
          process.stdout.write(filtered);
          alignedByWorker = true;
        } else {
          process.stderr.write(`${(wr.logs ?? "") + (wr.error ?? "")}\n`);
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
      process.stdout.write(`${r.stdout.split("\n").filter((l) => l.startsWith("ALIGN") || l.startsWith("LOADED")).join("\n")}\n`);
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
    emitProgress(opts.slug, "voice", { phase: "align", done: 1, total: 1, detail: `${needAlign.length} segments` });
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
            cleanRev: QWEN_CLEAN_REV,
            segments: toClean.map((m) => ({
              id: m.hash,
              audio: rawPath(m.hash),
              alignment: sourceAlignPath(m.hash),
              output: cleanRawPath(m.hash),
              outAlignment: alignPath(m.hash),
              text: m.text,
              tailGuard: m.guardTail,
            })),
          },
          null,
          2,
        ),
      );
      console.log(`[voice:guard] trimming ${toClean.length} clone segments${opts.guardRetry ? " (retry)" : ""}…`);
      emitProgress(opts.slug, "voice", { phase: "guard", done: 0, total: toClean.length, unit: "segments" });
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
              [rawPath(m.hash), cleanRawPath(m.hash), sourceAlignPath(m.hash), alignPath(m.hash), publicWav(m.hash)].map((file) =>
                rm(file, { force: true }),
              ),
            );
          }
          return runVoice({ ...opts, guardRetry: true });
        }
        throw new Error(`Qwen boundary guards failed after retry: ${details}`);
      }
      emitProgress(opts.slug, "voice", { phase: "guard", done: toClean.length, total: toClean.length, unit: "segments" });
      for (const m of toClean) refreshAudio.add(m.hash);
    }
  }

  for (const it of items) {
    const ap = alignPath(it.hash);
    const data = existsSync(ap) ? (JSON.parse(await readFile(ap, "utf8")) as { words?: WordTiming[] }) : {};
    wordsById.set(it.hash, data.words ?? []);
  }

  // Publish raw/clean WAV segments and probe durations in parallel, then build the manifest in script order.
  const finalizeConcurrency = Math.max(1, Number(process.env.VOICE_FINALIZE_CONCURRENCY ?? 6) || 6);
  emitProgress(opts.slug, "voice", { phase: "finalize", done: 0, total: items.length, unit: "segments" });
  let finalizedCount = 0;
  const finalized = await mapPool(items, finalizeConcurrency, async (it) => {
    const wav = publicWav(it.hash);
    const qwenRaw = useBoundaryGuard ? cleanRawPath(it.hash) : rawPath(it.hash);
    if (!existsSync(wav) || refreshAudio.has(it.hash)) {
      if (existsSync(qwenRaw)) await copyFileAtomic(qwenRaw, wav);
      else throw new Error(`missing raw audio for segment ${it.id}`);
    }
    const durationMs = await probeDurationMs(wav);
    finalizedCount++;
    if (finalizedCount === items.length || finalizedCount % 5 === 0) {
      emitProgress(opts.slug, "voice", { phase: "finalize", done: finalizedCount, total: items.length, unit: "segments" });
    }
    return { it, durationMs };
  });
  emitProgress(opts.slug, "voice", { phase: "finalize", done: items.length, total: items.length, unit: "segments" });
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
      file: `audio/${opts.slug}/${it.hash}.wav`,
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
  await writeFileAtomic(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  const totalMs = items.reduce((a, it) => a + manifestSegments[it.id]!.durationMs, 0);
  console.log(`[voice] manifest: ${items.length} segments, speech ${(totalMs / 1000).toFixed(1)}s → ${manifestFile}`);
  return manifest;
}
