# Voiceover

Engines, voices, pronunciation dictionary, accent checks, and models. For the project overview and quick start, see the root [`README.md`](../README.md).

## Active voice

Configured by `voice.json`. The repository default uses the bundled stock Dmitry reference (`voice/stock/dmitry-edge.mp3`), so it works without a personal voice sample:

```json
{
  "label": "qwen-1.7b-base-clone-stock-dmitry",
  "engine": "qwen-clone",
  "qwen": {
    "model": "models/Qwen3-TTS-12Hz-1.7B-Base",
    "language": "Russian",
    "refAudio": "voice/stock/dmitry-edge.mp3",
    "refTextFile": "voice/stock/dmitry-edge.txt",
    "batchSize": 4,
    "dtype": "fp16"
  }
}
```

For a personal voice, put your own reference files under `voice/ref/`, create a local `voice.local.json` (gitignored), and pass `--config voice.local.json` to `voice`/`build` or set `VOICE_CONFIG=voice.local.json`.

**Batching and precision.** The Qwen worker synthesizes several segments in one model call (`qwen.batchSize`, default 1; segments are grouped by text length to reduce padding). Batch sizes are balanced (43 segments with `batchSize: 8` → `8,7,7,7,7,7`, not `8,8,8,8,8,3`) so a small tail batch does not waste time. `qwen.dtype`: `bf16` (default), `fp16`, or `fp32`. On VRAM shortage, a batch is automatically split in half down to a single segment. `batchSize` is not part of the audio cache hash (it only affects speed); `dtype` is included when it differs from `bf16` (it affects the audio).

**Clone boundary guard.** For `qwen-clone`, `qwen.boundaryGuard` is enabled by default: the worker synthesizes `Проверка звука. … <segment> … Запись окончена.` so likely head/tail artifacts land on disposable words. After Whisper alignment, `scripts/clean_qwen.py` finds both markers, trims them with pauses, and applies a 30 ms fade. On both edges, `clean_qwen.py` also searches for real silence by RMS: if Whisper places the marker boundary inside an adjacent word, the cut moves into that pause. The criterion is deterministic: 10 ms windows, silence = RMS below −45 dB for at least 80 ms; the cut is placed inside the first such pause at `min(80 ms, half the pause)`. If no suitable pause exists, the Whisper boundary is kept. This keeps the beginning of a segment from picking up the last syllable of the guard phrase and prevents the end from clipping the final word at an inaccurate timestamp. The cleanup revision (`boundaryGuard.cleanRev`) is checked in the cache, so changing the criterion automatically re-cleans old tracks. The source guarded WAV and alignment are preserved (`<hash>.wav`, `<hash>.guarded.json`), while MP3 and the manifest use the cleaned `<hash>.clean.wav` and `<hash>.json` with shifted timings. If a marker is not recognized, damaged segments are resynthesized once with `temperature=0.7`, `top_p=0.85`; a repeated failure stops `voice` instead of letting broken audio into a video. `boundaryGuard: false` disables processing (for A/B experiments only). The algorithm version is part of the cache hash, and updated clean WAVs are forced to re-encode to MP3.

Measurements on an RTX 3060 12 GB (Qwen clone, `Qwen3-TTS-12Hz-1.7B-Base`): 2 segments (18.6 s audio) for `batch=1` and 8 segments from Two Sum (71–73 s audio) for `batch=2/4/8`; generation time excludes model loading (~2.8 s). **RTF** (Real-Time Factor) = generation time / output audio duration: below 1 is faster than real time (0.55 — 10 s of speech in 5.5 s), above 1 is slower. **WER** is the recognition error rate relative to the source text (0 — no errors).

| batch | dtype | segments | audio, s | gen, s | RTF | peak VRAM, GB |
|---|---|---|---|---|---|---|
| 1 | bf16 | 2 | 18.6 | 52.76 | 2.84 | 4.64 |
| 2 | bf16 | 8 | 71.6 | 112.04 | 1.56 | 5.33 |
| 4 | bf16 | 8 | 72.6 | 72.06 | 0.99 | 6.71 |
| 8 | bf16 | 8 | 72.6 | 43.69 | 0.60 | 9.47 |
| 4 | fp16 | 8 | 71.8 | 60.30 | 0.84 | 6.72 |
| **8** | **fp16** | **8** | **71.3** | **39.46** | **0.55** | **9.47** |

WER with faster-whisper large-v3 on the same 8 segments: batch 2 bf16 — 0.100, batch 8 bf16 — 0.127, batch 8 fp16 — 0.099 (differences are within recognition noise; segment durations vary slightly due to sampling). The main voice uses `batchSize: 4` and `dtype: fp16` (~6.7 GB peak) to keep VRAM headroom on 12-GB cards; `batchSize: 8` peaks at ~9.5 GB and can be tight with the desktop and other GPU processes, so use 8 on GPUs with more memory. The full report with benchmark commands is in `out/bakeoff/README.md`.

**RTF variance.** The 0.55 value from a single run does not reproduce: three repeats of the same 8-segment job on `fp16`/batch 8 gave RTF **0.69 / 0.69 / 0.75** (gen 50.6 / 50.3 / 55.7 s, audio 73.1 / 72.5 / 73.8 s), matching real full runs (0.71–0.77). The reason is stochastic sampling: batch time is determined by the longest sequence in the batch, and durations and spread within the batch vary from run to run. GPU telemetry during generation: temperature 48–49 °C, SM ~1.7 GHz, 58–60 W, utilization ~46% — no throttling, but the GPU is not fully saturated either (sequential autoregressive decoding). For planning, use RTF ~0.69–0.77; batching itself provides the main gain (batch 1 — RTF ~2.8–3.4).

Voice finalization (mp3 conversion and `ffprobe` per segment) runs in a parallel pool sized by `VOICE_FINALIZE_CONCURRENCY` (default 6).

### Voice parameter tuning (RTX 3060 12 GB)

**Qwen: `batchSize` 8 vs 10** — 20 segments from `binary-search` (185.8 / 180.3 s audio), `fp16`, balanced batches:

| batch | batches | gen, s | RTF | peak VRAM, GB |
|---|---|---|---|---|
| 8 | 7,7,6 | 137.19 | 0.74 | 8.79 |
| 10 | 10,10 | 120.89 | 0.67 | 10.86 |

`batchSize: 10` is about 12% faster, but on a 12-GB GPU it leaves the OS less than ~1.2 GB VRAM; `batchSize: 8` peaks at ~9.5 GB and can be tight with the desktop and other GPU processes. `voice.json` therefore uses **4** (~6.7 GB peak, RTF ~0.84); 8 and 10 make sense on GPUs with more memory.

**Whisper: `beam_size`** — 10 segments from `binary-search`, `large-v3`, `float16`:

| beam_size | wall, s | align sum, s | mean WER |
|---|---|---|---|
| 1 | 19.1 | 16.2 | 0.039 |
| 2 | 20.3 | 17.4 | 0.058 |
| 5 (default) | 20.3 | 17.3 | 0.067 |

The speed difference is within ~1 s per 10 segments, so there is no meaningful gain — the default `beam_size=5` is kept.

**Finalization pool** — 43 segments from `binary-search`, mp3 conversion + `ffprobe` only:

| `VOICE_FINALIZE_CONCURRENCY` | 1 | 2 | 4 | 6 | 8 | 12 |
|---|---|---|---|---|---|---|
| time, s | 7.17 | 3.56 | 2.01 | 1.61 | 1.38 | 1.22 |

The default 6 is close to saturation; 8–12 save only tenths of a second.

## Engines

| Engine | What it is | Details |
|---|---|---|
| `qwen-clone` | Qwen3-TTS 1.7B Base, reference-based voice cloning | Requires 3+ seconds of audio and an exact transcript. For your own voice, put a 15–30 s recording in `voice/ref/` (wav/mp3, quiet, no music), put the exact text in a `.txt` file, change the paths in `voice.json`, and run `voice <slug>`. Old voice cache does not interfere: the key includes the voice config |
| `qwen-custom` | Qwen3-TTS 1.7B CustomVoice, built-in timbres | `speaker`: `Ryan`, `Aiden`, `Serena`, `Vivian`, …; Russian is spoken with an accent |
| `silero` | Silero TTS v5 | `speaker`: `xenia`, `baya`, `kseniya`, `aidar`, `eugene`. Native Russian, very fast (RTF ~0.03–0.12), with controllable accents. By default, `scripts/tts_silero_batch.py` places accents via Silero Stress (plus an override for «уже» → «уж+е») and calls Silero with `put_accent=False`; `useManualAccents: false` delegates accents to Silero's built-in accentuator. Numbers and Latin words are normalized to Russian words and transliteration (`6` → «шесть», `Two Sum` → «Ту Сам», `HashMap` → «хэш-мапу»), because Silero v5 skips digits and distorts Latin words |
| `edge` | edge-tts (`ru-RU-DmitryNeural`) | Free and CPU-only, but the service is unstable (often closes the connection) — fallback only; word boundaries come from edge-tts itself |

After Qwen/Silero synthesis, segments are aligned with `faster-whisper large-v3` (word timestamps + WER check). Text mismatches and skipped words are visible in `content/<slug>/audio/align/*.json`.

**Persistent GPU worker.** In `batch`, a local HTTP worker `scripts/gpu_worker.py` (127.0.0.1, random port) is started automatically for each GPU slot, and `voice` reuses the loaded Qwen between slugs: model loading is not repeated (~3 s per slug; logs show `LOADED … in 0.0s`). On a 12-GB GPU, Whisper is loaded for align and unloaded afterward (otherwise Qwen batch 8 + Whisper do not fit together with headroom), while on GPUs ≥15 GB it stays resident alongside Qwen (`GPU_WORKER_KEEP_WHISPER=auto|always|never`, default `auto`). On VRAM shortage, the worker unloads the second model and retries the request; if the worker is unavailable, `voice` falls back to one-shot scripts. Worker response timeout is 15 minutes (override with `VOICE_WORKER_TIMEOUT_MS`, minimum 1 min); connection drops are detected immediately.

**Batched alignment.** By default, `align_whisper.py` concatenates all segments into one track and passes it to `BatchedInferencePipeline` with `clip_timestamps` (one clip per segment, audio decoding in 4 threads), then distributes words back to segments. On any error or clip mismatch, it automatically falls back to per-segment processing (`ALIGN_MODE=auto`; can be set to `batched` or `per-segment`). Batch size is `ALIGN_BATCH_SIZE`, default 8.

Benchmark on `binary-search` (43 segments, 372.6 s speech): per-segment sum of `ALIGN` is 78.9 s (plus ~3 s model load); batched — load 2.5 s + decode 0.9 s + transcribe 22.0 s ≈ **25.5 s**, ~3.2× faster, saving ~56 s per video. Mean WER 0.055 vs 0.057 for per-segment, 43/43 clips matched, median first-word start difference 0 ms, maximum last-word end difference 100 ms.

`ALIGN_BATCH_SIZE` sweep on the same set (peak VRAM — `nvidia-smi memory.used`, including the desktop):

| `ALIGN_BATCH_SIZE` | transcribe, s | wall, s | peak VRAM, GiB | mean WER |
|---|---|---|---|---|
| 4 | 29.3 | 33.2 | 5.2 | 0.053 |
| **8** (default) | **22.5** | **26.3** | **6.4** | **0.055** |
| 12 | 22.1 | 25.9 | 7.6 | 0.055 |
| 16 | 21.2 | 25.1 | 8.8 | 0.055 |

After 8, the gain is almost saturated (12/16 save only ~1–1.4 s) while VRAM grows; the default 8 is kept.

Voice bake-off (5 Qwen3-TTS 1.7B samples, RTF/VRAM/WER measurements): `out/bakeoff/README.md`.

## Voice variants

A full video with another voice is built with one command. Audio is cached by hash (voice + text), so a repeat run synthesizes only what is missing:

```bash
npx tsx src/cli.ts variant two-sum --config voices/qwen-1.7b-base-clone-stock-dmitry.json
npx tsx src/cli.ts variant two-sum --config voices/qwen-1.7b-custom-ryan.json
```

Result: `out/<slug>/variants/<label>/video.mp4` (+ `description.md`), manifest — `content/<slug>/audio/manifests/<label>.json`, props — `public/props/<slug>/<label>.json` (separate per task and voice so parallel runs do not conflict).

Configs in `voices/`:

| Config | Purpose |
|---|---|
| `qwen-1.7b-base-clone-stock-dmitry.json` | **Default voice** (`voice.json`), clone from the bundled stock Dmitry reference |
| `qwen-1.7b-custom-ryan.json` | Built-in Ryan timbre (`qwen-custom`) |
| `edge-dmitry.json` | edge-tts Dmitry |
| `edge-svetlana.json` | edge-tts Svetlana |

The Silero engine remains in the code, but the `silero-xenia` and `silero-aidar` voices were removed from the library. During batch generation, edge-tts often hits service limits: the worker retries, but a full run may need a restart; finished segments are cached.

## Pronunciation (TTS dictionary)

`ttsPronounce()` in `src/voice/tts.ts` applies the dictionary **only to text sent to the synthesizer**: `script.json` and on-screen text keep normal spelling.

**Terms and stress**

| In text | In TTS | Comment |
|---|---|---|
| `тест*` | `тэст*` | hard consonant |
| `хэш-таблица` | `хэштаблица` | fused, no hyphen pause; for Silero — `хэштабл+ица` |
| `хэш-мапа/мапе/мапу/…` | `хэшмАпа/хэшмАпе/хэшмАпу/…` | fused, stress on А in «мапа» |
| `стек*` | `стэк*` | hard consonant and stress on э: стэк, на вершину стэка, воспользоваться стэком, в стэке, стэки… |
| `совпасть/совпал/совпала/совпали` | `совпАсть/совпАл/совпАла/совпАли` | stress on А; `совпадает/совпадать` → `совпадАет/совпадАть`, `совпадение` → `совпадЕние` |
| `сортируем/отсортируем` | `сортирУем/отсортирУем` | uppercase У = stress on У (chosen option v3) |
| `TDD` | `ти ди ди` | separate, three equally stressed syllables without emphasizing the final И; fused `тидиди` gives «тидидИ» |
| `подстрока` | `подстрокА` | stress on the final А; forms: `подстрокИ`, `подстрокУ`, `подстрОки`, `подстрОк` |
| `связный/связных` | unchanged | Qwen stresses Я itself; uppercase `свЯзных` breaks the stress |
| `индекс` | unchanged | Qwen stresses the first syllable itself (`индэкс`/acute variants gave «индэ́кс»/«иундекс»); for Silero — override `+индэкс` |
| `нуле / нулю / нуля / нули / нулей / нулям / нулями / нулях` | `нулЕ / нулЮ / нулЯ / нулИ / нулЕй / нулЯм / нулЯми / нулЯх` | stress on the ending in oblique forms of «ноль/нуль» (for example, «на нулЕ», not «на нУле») |

In HashMap tasks, talk about **keys in a hash map** («ключ 3 в хэш-мапе», «ключа 4 нет»), not «число в хэш-таблице».

**Latin, task titles, and difficulty**

| In text | In TTS |
|---|---|
| `Add Two Numbers` | `Эдд Ту НАмбэрс` |
| `Two Sum` / `twoSum` | `ту сам` |
| `Longest Substring Without Repeating Characters` | `ЛОнгэст САбстринг УизАут РипИтинг КЭрэктэрс` |
| `Median of Two Sorted Arrays` | `МИдиан ов Ту Сортид ЭррЭйс` |
| `Longest Palindromic Substring` | `ЛОнгэст ПалиндрОмик САбстринг` |
| `Zigzag Conversion` | `Зигзаг КонвЁршн` |
| `Island Perimeter` / `islandPerimeter` | `Айланд ПерИметер` / `айланд перИметер` |
| `Easy` | `Изи` — uppercase `И` explicitly marks stress on the first syllable; on screen it stays `Easy` |
| `Medium` | `Медиум` |
| `Hard` | `Хард` |
| `LeetCode` | `Литкод` |
| `UnsupportedOperationException` | `о неподдерживаемой операции` (duplicate phrases are removed); `IllegalArgumentException` → `о недопустимом аргументе` |

**Project video terms**

For project videos (for example, `content/project-overview`), the dictionary also translates technical terms and commands:

| In text | In TTS |
|---|---|
| `YouTube Video Factory` | `Ютуб Видео ФЭктори` |
| `с LeetCode` / `для YouTube` / `на YouTube` / `YouTube` | `с Литкода` / `для Ютуба` / `на Ютубе` / `Ютуб` |
| `.env.example` / `.env` / `.gitignore` | `точка энв пример` / `точка энв` / `гит игнор` |
| `youtube-auth` / `youtube-upload` / `dry-run` | `ютуб авторизация` / `ютуб загрузка` / `дри ран` |
| `client id` / `client secret` / `refresh-токен` / `OAuth-клиент` | `клиент айди` / `клиент сикрет` / `рефреш токен` / `клиент для авторизации` |
| `H.264` / `AAC` / `BUILD FAILURE` / `BUILD SUCCESS` | `аш двести шестьдесят четыре` / `эй эй си` / `билд фэйлур` / `билд саксес` |
| `headless` / `Studio` / `Andrei` / `atSegment` | `хэдлесс` / `Студио` / `АндрЕй` / `эт сэгмэнт` |
| `Java` / `Python` / `JetBrains Mono` / `Inter` / `TypeScript` / `React` / `Zod` / `Shiki` | `Джава` / `Пайтон` / `ДжетБрэйнс Моно` / `Интэр` / `ТайпскрИпт` / `Реакт` / `Зод` / `Шики` |
| `Stress` / `prompt` / `Crossfade` / `after` | `стресс` / `промпт` / `кроссфэйд` / `афтэр` |
| `fetch` / `generate` / `validate` / `voice` / `timeline` / `render` / `build` / `variant` | `фэтч` / `дженерэйт` / `валидейт` / `войс` / `таймлайн` / `рэндер` / `билд` / `вариант` |
| `publish` / `apply` / `git` | `паблиш` / `эпплай` / `гит` |
| `OpenCode` / `Remotion` / `Qwen3-TTS` / `Qwen` | `ОпенКод` / `Ремоушен` / `Куэн три ти ти эс` / `Куэн` |
| `faster-whisper` / `Whisper` / `Maven` / `JUnit` / `ffmpeg` | `фастэр виспер` / `ВИспер` / `Мэйвен` / `джей юнит` / `эфэфэмпэг` |
| `RED` / `GREEN` / `LUFS` | `рэд` / `грин` / `луфс` |
| `Silero` / `edge-tts` / `Node` / `API` / `OAuth` | `СилЕро` / `эдж ти ти эс` / `Нод` / `эй пи ай` / `о-авторизация` |
| `Google Cloud` / `GitHub` / `RTX` / `Full HD` | `Гугл клауд` / `ГитхАб` / `эр ти икс` / `фул эйч ди` |
| `WAV` / `MP3` / `SRT` / `JSON` / `GPU` / `CPU` | `вэйв` / `эм пэ три` / `эс эр ти` / `джейсон` / `гэ пэ у` / `цэ пэ у` |

**Numbers** are written as words with the correct gender and case: «запоминаем 2» → «запоминаем два» (not «две»), «равен 9» → «равен девяти», «равно 3» → «равно трём», «10000» → «десяти тысяч», «около 50» → «около пятидесяти», «массив 3, 2, 4» → «массив три, два, четыре».

The audio cache key is computed from normalized text, so after changing the dictionary only affected segments are resynthesized. For Silero, the worker additionally transliterates Latin words (`Two Sum` → «Ту Сам», `HashMap` → «хэш-мапу», `i` → «ай») and places accents: `т+эсты`, `+индэкс`, `уж+е`.

## Accent and pronunciation checks

- Whisper WER checks words, not stress: «чи́сла» and «числа́» look identical to it, and it may “correct” «две» to «два». Stress errors therefore do not show up in WER.
- `npx tsx src/cli.ts stress two-sum` — a text linter based on Silero Stress: places accents (`+` before the stressed vowel) in all segments → `content/<slug>/stress/accented.md` and flags homographs (`числа`, `уже`, `стоит`, `потом`, …) and “number + numeral” constructions → `report.json`. It is a checklist for manual review: the accentuator also makes mistakes (for example, it may stress «стоит» incorrectly). Known traps are therefore rephrased in the script: «отрицательные значения» instead of «отрицательные числа», «для каждого элемента» instead of «для каждого числа», «элемент 2» instead of «число 2».
- Audio verification of stress is a separate heavy task (requires an accent classifier such as TeraAnaly / meter2: 2+ GB of models, non-commercial license, possible errors). It is not included in the pipeline yet.
- Native Russian engines handle stress most reliably: edge-tts Dmitry/Svetlana and Silero TTS v5 (supports explicit stress marks and SSML). For Qwen clones and custom voices, the rule is: avoid homographs in the script and review `accented.md`.

## Models and environment

| Component | Location | Size |
|---|---|---|
| Qwen3-TTS 1.7B Base/CustomVoice + Tokenizer-12Hz (0.6B models removed) | `models/Qwen3-TTS-*` | ~9.3 GB |
| faster-whisper large-v3 (CTranslate2) | `models/whisper-large-v3` | ~2.9 GB |
| Python environment for Qwen/Whisper/Silero/edge | `.venv` (Python 3.12; created on the same OS: Linux `.venv/bin/python`, Windows `.venv\Scripts\python.exe`; torch 2.11.0+cu128, `silero==0.5.5`, `silero-stress==1.5`) | — |

The Silero TTS v5 model (`v5_ru`, ~139 MB) is downloaded automatically by the `silero` package on the first run of `scripts/tts_silero_batch.py`. Models take about 12 GB on disk.

### Python environment (Linux)

`.venv` is platform-specific and gitignored — create it on the same OS where the pipeline runs; never copy a Windows `.venv` (`Scripts/python.exe`) to Linux. Full Linux install commands and the tested package set are in [`docs/LINUX.md`](LINUX.md#python-virtualenv).

- **CUDA/driver:** `nvidia-smi` must work on a GPU machine. The `cu128` torch wheel bundles CUDA/cuDNN libraries; only the NVIDIA driver is required from the system. CPU-only machines can install the CPU torch wheel and use `align.device: "cpu"` (or `edge-tts`/Silero).
- **System ffmpeg/ffprobe:** install full `ffmpeg`/`ffprobe` on `PATH` (`apt install ffmpeg`, or a static build). `scripts/align_whisper.py`, `voice` duration probing, audio mastering, and `scripts/check_flicker.py` call the system binaries; Remotion’s bundled ffmpeg is stripped down (no `format` filter).
- **Python packages for checks:** `stress_lint.py` needs `silero-stress`; `check_flicker.py` (run by every full render) needs `numpy` in the interpreter returned by `venvPython()`. That is why a working Linux `.venv` is needed even for render-only runs.
- **`VOICE_PYTHON`:** overrides interpreter detection; use an existing executable path if the venv is not at `.venv` (for example `VOICE_PYTHON=/opt/yvf-venv/bin/python` or `VOICE_PYTHON=.venv/bin/python`). A bare command name like `python3` works for worker spawns, but `render`’s flicker check validates the path with `existsSync()` and fails unless it is a real file path.

**GPU.** Local TTS and GPU alignment require an NVIDIA CUDA GPU: **8 GB VRAM or more is recommended** (tested on an RTX 3060 12 GB; Qwen3-TTS 1.7B peaks at ~4.6 GB, plus faster-whisper large-v3). Full GPU mode will not run on 3–4 GB VRAM. Without CUDA, Remotion rendering, ffmpeg, Maven, and the timeline still work, and Silero/edge-tts remain available for narration; Whisper alignment can run on CPU (`align.device: "cpu"`, where the worker chooses `compute_type=int8`), but it is noticeably slower.

**Multiple NVIDIA GPUs.** `scripts/tts_qwen.py` and `scripts/align_whisper.py` accept `--device` (default `cuda:0`), and `voice.json` sets the device via `qwen.device` and `align.device` (or environment variables `TTS_DEVICE` / `ALIGN_DEVICE`; `align.device` defaults to the Qwen device). The GPU index is not part of the audio cache hash — moving a voice to another GPU does not resynthesize audio. Alignment can be pinned to a separate GPU:

```json
{
  "qwen": { "model": "models/Qwen3-TTS-12Hz-1.7B-Base", "language": "Russian", "device": "cuda:1" },
  "align": { "device": "cuda:0" }
}
```

Different tasks can be narrated in parallel, one per GPU: `CUDA_VISIBLE_DEVICES=0 npx tsx src/cli.ts voice <slug-a>` and `CUDA_VISIBLE_DEVICES=1 npx tsx src/cli.ts voice <slug-b>`. Inside the process, `cuda:0` means the GPU assigned through `CUDA_VISIBLE_DEVICES`, so explicitly specifying `cuda:1` is only needed when both GPUs are visible. The same slug cannot run twice at once (`content/<slug>/.lock`), while different slugs are isolated by directory.
