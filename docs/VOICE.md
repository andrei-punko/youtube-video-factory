# Voiceover

Engines, voices, pronunciation dictionary, accent checks, models, and environment. For the project overview and quick start, see the root [`README.md`](../README.md). Measurements behind the defaults are in [`BENCHMARKS.md`](BENCHMARKS.md#voice). Listening results and engine/voice decisions from the bakeoff are in [`VOICE_BAKEOFF.md`](VOICE_BAKEOFF.md).

## Active voice

Configured by `voice.json`. Two ready configs:

**Qwen clone, stock Dmitry — current repository default in `voice.json` (also `voices/qwen-1.7b-base-clone-stock-dmitry.json`):**

```json
{
  "label": "qwen-1.7b-base-clone-stock-dmitry",
  "engine": "qwen-clone",
  "qwen": {
    "model": "models/Qwen3-TTS-12Hz-1.7B-Base",
    "language": "Russian",
    "refAudio": "voice/stock/dmitry-edge.mp3",
    "refTextFile": "voice/stock/dmitry-edge.txt",
    "batchSize": 1,
    "dtype": "fp16"
  }
}
```

**Silero Xenia (manual accents) — optional fast Russian voice:**

```json
{
  "label": "silero-xenia__manual",
  "engine": "silero",
  "silero": {
    "speaker": "xenia",
    "sampleRate": 48000
  }
}
```

For a personal voice, put your own reference files under `voice/ref/`, create a local `voice.local.json` (gitignored), and pass `--config voice.local.json` to `voice`/`build` or set `VOICE_CONFIG=voice.local.json`. Recording tips: [`voice/ref/README.md`](../voice/ref/README.md).

**Batching and precision.** The Qwen worker can synthesize several segments in one model call (`qwen.batchSize`, default 1; segments are grouped by text length to reduce padding). Batch sizes are balanced (43 segments with `batchSize: 8` → `8,7,7,7,7,7`, not `8,8,8,8,8,3`) so a small tail batch does not waste time. `qwen.dtype`: `bf16` (default), `fp16`, or `fp32`. On VRAM shortage, a batch is automatically split in half down to a single segment. **Batching is faster but changes pronunciation:** listening tests on the cloned voice showed that batched generation can shift prosody and vowel stress (e.g. «хэш-мапе» and «нулю» were mis-stressed at `batchSize: 4` with the same text that sounds correct at `batchSize: 1`; retests at `batchSize: 2` were inconsistent — one phrase sounded fine, another mis-stressed «хэш-мапа»). Use `batchSize: 1` for narration; larger batches only make sense for drafts or non-critical experiments. Because it affects audio, `batchSize` is part of the audio cache hash (omitted and `1` are equivalent); `dtype` is included when it differs from `bf16`.

The main `voice.json` uses `batchSize: 1` and `dtype: fp16` (~4.6 GB peak, RTF ~2.8–3.6) for pronunciation quality. See [`BENCHMARKS.md`](BENCHMARKS.md#voice) for speed measurements at larger batches.

Voice finalization (publishing raw/clean WAV segments into `public/audio/<slug>/` and `ffprobe` per segment) runs in a parallel pool sized by `VOICE_FINALIZE_CONCURRENCY` (default 6). Segments are published as WAV without an intermediate lossy conversion; the only lossy step is the final AAC audio master.

**Clone boundary guard.** For `qwen-clone`, `qwen.boundaryGuard` is enabled by default: for regular segments the worker synthesizes `Проверка звука. … <segment> … Запись окончена.` so likely head/tail artifacts land on disposable words; the final narration segment uses only the leading guard `Проверка звука. … <segment>` so the closing phrase keeps natural falling intonation and no trailing guard syllable can remain after the last word. After Whisper alignment, `scripts/clean_qwen.py` finds the markers, trims them with pauses, and applies a 30 ms fade; a head-only final segment keeps its natural clip end and fade. On both edges, `clean_qwen.py` also searches for real silence by RMS: if Whisper places the marker boundary inside an adjacent word, the cut moves into that pause. The criterion is deterministic: 10 ms windows, silence = RMS below −45 dB for at least 80 ms; the cut is placed inside the first such pause at `min(80 ms, half the pause)`. If no suitable pause exists, the Whisper boundary is kept. This keeps the beginning of a segment from picking up the last syllable of the guard phrase and prevents the end from clipping the final word at an inaccurate timestamp. The cleanup revision (`boundaryGuard.cleanRev`) is checked in the cache, so changing the criterion automatically re-cleans old tracks. The source guarded WAV and alignment are preserved (`<hash>.wav`, `<hash>.guarded.json`), while the published WAV and the manifest use the cleaned `<hash>.clean.wav` and `<hash>.json` with shifted timings. If a marker is not recognized, damaged segments are resynthesized once with `temperature=0.7`, `top_p=0.85`; a repeated failure stops `voice` instead of letting broken audio into a video. `boundaryGuard: false` disables processing (for A/B experiments only). The algorithm version is part of the cache hash, and updated clean WAVs are forced to republish.

## Engines

| Engine | What it is | Details |
|---|---|---|
| `qwen-clone` | Qwen3-TTS 1.7B Base, reference-based voice cloning | Requires 3+ seconds of audio and an exact transcript. For your own voice, put a 15–30 s recording in `voice/ref/` (wav/mp3, quiet, no music), put the exact text in a `.txt` file, change the paths in `voice.json`, and run `voice <slug>`. Old voice cache does not interfere: the key includes the voice config |
| `qwen-custom` | Qwen3-TTS 1.7B CustomVoice, built-in timbres | `speaker`: `Ryan`, `Aiden`, `Serena`, `Vivian`, …; Russian is spoken with an accent |
| `silero` | Silero TTS v5 | `speaker`: `xenia`, `baya`, `kseniya`, `aidar`, `eugene`. Native Russian, very fast (RTF ~0.03–0.12), with controllable accents. By default, `scripts/tts_silero_batch.py` places accents via Silero Stress (plus an override for «уже» → «уж+е») and calls Silero with `put_accent=False`; `useManualAccents: false` delegates accents to Silero's built-in accentuator. Numbers and Latin words are normalized to Russian words and transliteration (`6` → «шесть», `Two Sum` → «Ту Сам», `HashMap` → «хэш-мапу»), because Silero v5 skips digits and distorts Latin words |

Edge-tts was evaluated in the [voice bakeoff](VOICE_BAKEOFF.md) and rejected: the unofficial cloud service dropped connections, sometimes omitted word boundaries, and mis-stressed words. Its support, worker script, and configs were removed.

After Qwen/Silero synthesis, segments are aligned with `faster-whisper large-v3` (word timestamps + WER check). Text mismatches and skipped words are visible in `content/<slug>/audio/align/*.json`.

**Persistent GPU worker.** In `batch` and the broker, a local HTTP worker `scripts/gpu_worker.py` (127.0.0.1, random port) is started automatically for each GPU slot, and `voice` reuses the loaded Qwen between slugs: model loading is not repeated (~3 s per slug; logs show `LOADED … in 0.0s`). On a 12-GB GPU, Whisper is loaded for align and unloaded afterward (otherwise Qwen with a large batch plus Whisper may not fit with headroom), while on GPUs ≥15 GB it stays resident alongside Qwen (`GPU_WORKER_KEEP_WHISPER=auto|always|never`, default `auto`). On VRAM shortage, the worker unloads the second model and retries the request; if the worker is unavailable, `voice` falls back to one-shot scripts. After 60 seconds without `/tts` or `/align` requests, the worker unloads Qwen and Whisper to free VRAM (`GPU_WORKER_IDLE_TIMEOUT_SEC`, default `60`, `0` disables); the process stays ready and reloads the model (~3 s) on the next request. Worker response timeout is 90 minutes (override with `VOICE_WORKER_TIMEOUT_MS`, minimum 1 min); connection drops are detected immediately.

**Batched alignment.** By default, `align_whisper.py` concatenates all segments into one track and passes it to `BatchedInferencePipeline` with `clip_timestamps` (one clip per segment, audio decoding in 4 threads), then distributes words back to segments. On any error or clip mismatch, it automatically falls back to per-segment processing (`ALIGN_MODE=auto`; can be set to `batched` or `per-segment`). Batch size is `ALIGN_BATCH_SIZE`, default 8. Benchmarks: [`BENCHMARKS.md#batched-alignment`](BENCHMARKS.md#batched-alignment).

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

The Silero engine remains in the code as an alternative to Qwen; the bakeoff-approved voices are listed in [`VOICE_BAKEOFF.md`](VOICE_BAKEOFF.md).

## Pronunciation (TTS dictionary)

`ttsPronounce(text, engine)` in `src/voice/tts.ts` applies the dictionary **only to text sent to the synthesizer**: `script.json` and on-screen text keep normal spelling. Numbers are normalized for common grammatical contexts before synthesis: genitive after «из»/«около», dative after «равен»/«равно», and prepositional after «на/в/при/о» when the following noun is prepositional (`на 9 тестах` → `на девяти тестах`). It has two layers in `src/voice/pronunciation.ts`:

- **Common layer** (`silero`): semantic expansions, technical terms, plain transliterations, numbers — no stress marks and no hard-consonant respellings. The Silero worker adds its own accents and does `тест*` → `тэст*`, `индекс` → `индэкс`, `стек*` → `стэк*` in Python.
- **Qwen accent layer** (`qwen-clone`, `qwen-custom`): everything in the common layer plus Qwen-tuned stress marks (uppercase stressed vowels) and phonetic respellings.

Both layers map Latin `HashMap` to Russian (`хэш-мапа` in the common layer; Qwen then fuses and stresses it as `хэшмАпа`); Cyrillic «хэш-мапа/мапе/мапу/…» stays in the same form for Silero and is stressed by Qwen.

**Terms and stress**

| In text | In TTS | Comment |
|---|---|---|
| `тест*` | `тэст*` | hard consonant |
| `хэш-таблица` | `хэштаблица` | fused, no hyphen pause; for Silero — `хэштабл+ица` |
| `HashMap` | `хэш-мапа` (Silero) / `хэшмАпа` (Qwen) | Latin input is normalized to Russian |
| `хэш-мапа/мапе/мапу/…` | `хэш-мапа/мапе/мапу/…` (Silero) / `хэшмАпа/хэшмАпе/хэшмАпу/…` (Qwen) | Qwen fuses with stress on А; Silero keeps normal spelling |
| `стек*` | `стэк*` | hard consonant and stress on э: стэк, на вершину стэка, воспользоваться стэком, в стэке, стэки… |
| `совпасть/совпал/совпала/совпали` | `совпАсть/совпАл/совпАла/совпАли` | stress on А; `совпадает/совпадать` → `совпадАет/совпадАть`, `совпадение` → `совпадЕние` |
| `сортируем/отсортируем` | `сортирУем/отсортирУем` | uppercase У = stress on У (chosen option v3) |
| `TDD` | `ти ди ди` | separate, three equally stressed syllables without emphasizing the final И; fused `тидиди` gives «тидидИ» |
| `подстрока` | `подстрокА` | stress on the final А; forms: `подстрокИ`, `подстрокУ`, `подстрОки`, `подстрОк` |
| `головы` / `с головы` | `гОловы` / `с головЫ` | plural stress on the first О; genitive singular «с головы» gets stress on Ы |
| `связный/связных` | `свЯзный/свЯзных` | stress on Я |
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

**Numbers** are written as words with the correct gender and case: «запоминаем 2» → «запоминаем два» (not «две»), «равен 9» → «равен девяти», «равен 13» → «равен тринадцати», «равно 3» → «равно трём», «из 10000 элементов» → «из десяти тысяч элементов», «около 3» → «около трёх», «около 50» → «около пятидесяти», «массив 3, 2, 4» → «массив три, два, четыре».

The audio cache key (`cacheHash`, `cacheRev` 3) is computed from normalized text and only the active engine's settings: `qwen` (model/ref fields/language, `batchSize` with omitted = 1, dtype when not default, boundary guard revision for clone; never `device`) or `silero` (speaker/sampleRate/accents + worker revision). Unrelated engine blocks do not affect the key, so changing the dictionary resynthesizes only affected segments. For Silero, the worker additionally transliterates remaining Latin words (`Two Sum` → «Ту Сам», `i` → «ай») and places accents: `т+эсты`, `+индэкс`, `уж+е`.

<!-- VOICE_DICT_TABLE_START -->
<!-- Generated by `npm run docs:voice-dict` from `src/voice/pronunciation.ts`; do not edit by hand. -->

**Common layer** (`silero`; normal orthography, no stress marks):

| Pattern | Replacement |
|---|---|
| `/\bYouTube Video Factory\b/g` | `Ютуб Видео Фэктори` |
| `/с LeetCode\b/g` | `с Литкода` |
| `/для YouTube\b/g` | `для Ютуба` |
| `/на YouTube\b/g` | `на Ютубе` |
| `/\bLeetCode\b/g` | `Литкод` |
| `/\bYouTube\b/g` | `Ютуб` |
| `/\b(?:HashMap\|hashMap)\b/g` | `хэш-мапа` |
| `/\.env\.example\b/g` | `точка энв пример` |
| `/\.env\b/g` | `точка энв` |
| `/\.gitignore\b/g` | `гит игнор` |
| `/\byoutube-auth\b/g` | `ютуб авторизация` |
| `/\byoutube-upload\b/g` | `ютуб загрузка` |
| `/\bdry-run\b/g` | `дри ран` |
| `/\bclient id\b/g` | `клиент айди` |
| `/\bclient secret\b/g` | `клиент сикрет` |
| `/refresh-токен/g` | `рефреш токен` |
| `/\bOAuth-клиент\b/g` | `клиент для авторизации` |
| `/\bH\.264\b/g` | `аш двести шестьдесят четыре` |
| `/\bAAC\b/g` | `эй эй си` |
| `/\bBUILD FAILURE\b/g` | `билд фэйлур` |
| `/\bBUILD SUCCESS\b/g` | `билд саксес` |
| `/\bheadless\b/g` | `хэдлесс` |
| `/\bStudio\b/g` | `Студио` |
| `/\bAndrei\b/g` | `Андрей` |
| `/\batSegment\b/g` | `эт сэгмэнт` |
| `/\bJava\b/g` | `Джава` |
| `/\bPython\b/g` | `Пайтон` |
| `/\bJetBrains Mono\b/g` | `ДжетБрейнс Моно` |
| `/\bInter\b/g` | `Интэр` |
| `/\bStress\b/g` | `стресс` |
| `/\bprompt\b/g` | `промпт` |
| `/\bCrossfade\b/g` | `кроссфэйд` |
| `/\bafter\b/g` | `афтэр` |
| `/\bfetch\b/g` | `фэтч` |
| `/\bgenerate\b/g` | `дженерэйт` |
| `/\bvalidate\b/g` | `валидейт` |
| `/\bvoice\b/g` | `войс` |
| `/\btimeline\b/g` | `таймлайн` |
| `/\bpublish\b/g` | `паблиш` |
| `/\brender\b/g` | `рэндер` |
| `/\bbuild\b/g` | `билд` |
| `/\bvariant\b/g` | `вариант` |
| `/\bapply\b/g` | `эпплай` |
| `/\bgit\b/g` | `гит` |
| `/\bOpenCode\b/g` | `Опенкод` |
| `/\bRemotion\b/g` | `Ремоушен` |
| `/\bQwen3-TTS\b/g` | `Куэн три ти ти эс` |
| `/\bQwen\b/g` | `Куэн` |
| `/\bfaster-whisper\b/g` | `фастэр виспер` |
| `/\bWhisper\b/g` | `Виспер` |
| `/\bMaven\b/g` | `Мэйвен` |
| `/\bJUnit\b/g` | `джей юнит` |
| `/\bffmpeg\b/g` | `эфэфэмпэг` |
| `/\bRED\b/g` | `рэд` |
| `/\bGREEN\b/g` | `грин` |
| `/\bLUFS\b/g` | `луфс` |
| `/\bTypeScript\b/g` | `Тайпскрипт` |
| `/\bReact\b/g` | `Реакт` |
| `/\bZod\b/g` | `Зод` |
| `/\bShiki\b/g` | `Шики` |
| `/\bSilero\b/g` | `Силеро` |
| `/\bedge-tts\b/g` | `эдж ти ти эс` |
| `/\bNode\b/g` | `Нод` |
| `/\bAPI\b/g` | `эй пи ай` |
| `/\bOAuth\b/g` | `о-авторизация` |
| `/\bGoogle Cloud\b/g` | `Гугл клауд` |
| `/\bGitHub\b/g` | `Гитхаб` |
| `/\bRTX\b/g` | `эр ти икс` |
| `/\bFull HD\b/g` | `фул эйч ди` |
| `/\bWAV\b/g` | `вэйв` |
| `/\bMP3\b/g` | `эм пэ три` |
| `/\bSRT\b/g` | `эс эр ти` |
| `/\bJSON\b/g` | `джейсон` |
| `/\bGPU\b/g` | `гэ пэ у` |
| `/\bCPU\b/g` | `цэ пэ у` |
| `/(о неподдерживаемой операции)\s+UnsupportedOperationException/g` | `$1` |
| `/\bUnsupportedOperationException\b/g` | `о неподдерживаемой операции` |
| `/(исключение)\s+IllegalArgumentException/g` | `$1 о недопустимом аргументе` |
| `/\bIllegalArgumentException\b/g` | `исключение о недопустимом аргументе` |
| `/\bTDD\b/g` | `ти ди ди` |

**Qwen accent layer** (`qwen-clone`, `qwen-custom`; stress marks and phonetic respellings):

| Pattern | Replacement |
|---|---|
| `/\bYouTube Video Factory\b/g` | `Ютуб Видео ФЭктори` |
| `/с LeetCode\b/g` | `с Литкода` |
| `/для YouTube\b/g` | `для Ютуба` |
| `/на YouTube\b/g` | `на Ютубе` |
| `/\bTwo Sum\b/g` | `ту сам` |
| `/\btwoSum\b/g` | `ту сам` |
| `/Best Time to Buy and Sell Stock/g` | `Бэст Тайм ту Бай энд Сэлл Сток` |
| `/Remove Duplicates from Sorted Array/g` | `Римув Дюпликэйтс фром Сортид Эррэй` |
| `/String to Integer \(atoi\)/g` | `Стринг ту Интэджэр, эй-тоу-ай` |
| `/Maximum Depth of Binary Tree/g` | `Максимум Дэпс ов Байнари Три` |
| `/Regular Expression Matching/g` | `Рэгьюлар Экспрэшн Мэтчинг` |
| `/Merge Two Sorted Lists/g` | `Мёрдж Ту Сортид Листс` |
| `/Reverse Linked List/g` | `Ривёрс Линкт Лист` |
| `/Search Insert Position/g` | `Сёрч Инсёрт Позишн` |
| `/Invert Binary Tree/g` | `Инвёрт Байнари Три` |
| `/Max Consecutive Ones/g` | `Макс Консекьютив Уанс` |
| `/Majority Element/g` | `Маджорити Элемент` |
| `/Contains Duplicate/g` | `Контэйнс Дюпликэйт` |
| `/Longest Substring Without Repeating Characters/g` | `ЛОнгэст САбстринг УизАут РипИтинг КЭрэктэрс` |
| `/Median of Two Sorted Arrays/g` | `МИдиан ов Ту Сортид ЭррЭйс` |
| `/Longest Palindromic Substring/g` | `ЛОнгэст ПалиндрОмик САбстринг` |
| `/Add Two Numbers/g` | `Эдд Ту НАмбэрс` |
| `/Zigzag Conversion/g` | `Зигзаг КонвЁршн` |
| `/Valid Parentheses/g` | `Вэлид Пэрэнтэсис` |
| `/Palindrome Number/g` | `Палиндроум Намбэр` |
| `/Reverse Integer/g` | `Ривёрс Интэджэр` |
| `/Binary Search/g` | `Байнари Сёч` |
| `/Move Zeroes/g` | `Мув зИроус` |
| `/Single Number/g` | `Сингл Намбэр` |
| `/Valid Palindrome/g` | `Вэлид Палиндроум` |
| `/\bIsland Perimeter\b/g` | `Айланд ПерИметер` |
| `/\bislandPerimeter\b/g` | `айланд перИметер` |
| `/\bEasy\b/g` | `Изи` |
| `/\bMedium\b/g` | `Медиум` |
| `/\bHard\b/g` | `Хард` |
| `/\bLeetCode\b/g` | `Литкод` |
| `/\.env\.example\b/g` | `точка энв пример` |
| `/\.env\b/g` | `точка энв` |
| `/\.gitignore\b/g` | `гит игнор` |
| `/\byoutube-auth\b/g` | `ютуб авторизация` |
| `/\byoutube-upload\b/g` | `ютуб загрузка` |
| `/\bdry-run\b/g` | `дри ран` |
| `/\bclient id\b/g` | `клиент айди` |
| `/\bclient secret\b/g` | `клиент сикрет` |
| `/refresh-токен/g` | `рефреш токен` |
| `/\bOAuth-клиент\b/g` | `клиент для авторизации` |
| `/\bH\.264\b/g` | `аш двести шестьдесят четыре` |
| `/\bAAC\b/g` | `эй эй си` |
| `/\bBUILD FAILURE\b/g` | `билд фэйлур` |
| `/\bBUILD SUCCESS\b/g` | `билд саксес` |
| `/\bheadless\b/g` | `хэдлесс` |
| `/\bStudio\b/g` | `Студио` |
| `/\bAndrei\b/g` | `АндрЕй` |
| `/\batSegment\b/g` | `эт сэгмэнт` |
| `/\bJava\b/g` | `Джава` |
| `/\bPython\b/g` | `Пайтон` |
| `/\bJetBrains Mono\b/g` | `ДжетБрэйнс Моно` |
| `/\bInter\b/g` | `Интэр` |
| `/\bStress\b/g` | `стресс` |
| `/\bprompt\b/g` | `промпт` |
| `/\bCrossfade\b/g` | `кроссфэйд` |
| `/\bafter\b/g` | `афтэр` |
| `/\bfetch\b/g` | `фэтч` |
| `/\bgenerate\b/g` | `дженерэйт` |
| `/\bvalidate\b/g` | `валидейт` |
| `/\bvoice\b/g` | `войс` |
| `/\btimeline\b/g` | `таймлайн` |
| `/\bpublish\b/g` | `паблиш` |
| `/\brender\b/g` | `рэндер` |
| `/\bbuild\b/g` | `билд` |
| `/\bvariant\b/g` | `вариант` |
| `/\bapply\b/g` | `эпплай` |
| `/\bgit\b/g` | `гит` |
| `/\bOpenCode\b/g` | `ОпенКод` |
| `/\bRemotion\b/g` | `Ремоушен` |
| `/\bQwen3-TTS\b/g` | `Куэн три ти ти эс` |
| `/\bQwen\b/g` | `Куэн` |
| `/\bfaster-whisper\b/g` | `фастэр виспер` |
| `/\bWhisper\b/g` | `ВИспер` |
| `/\bMaven\b/g` | `Мэйвен` |
| `/\bJUnit\b/g` | `джей юнит` |
| `/\bffmpeg\b/g` | `эфэфэмпэг` |
| `/\bYouTube\b/g` | `Ютуб` |
| `/\bRED\b/g` | `рэд` |
| `/\bGREEN\b/g` | `грин` |
| `/\bLUFS\b/g` | `луфс` |
| `/\bTypeScript\b/g` | `ТайпскрИпт` |
| `/\bReact\b/g` | `Реакт` |
| `/\bZod\b/g` | `Зод` |
| `/\bShiki\b/g` | `Шики` |
| `/\bSilero\b/g` | `СилЕро` |
| `/\bedge-tts\b/g` | `эдж ти ти эс` |
| `/\bNode\b/g` | `Нод` |
| `/\bAPI\b/g` | `эй пи ай` |
| `/\bOAuth\b/g` | `о-авторизация` |
| `/\bGoogle Cloud\b/g` | `Гугл клауд` |
| `/\bGitHub\b/g` | `ГитхАб` |
| `/\bRTX\b/g` | `эр ти икс` |
| `/\bFull HD\b/g` | `фул эйч ди` |
| `/\bWAV\b/g` | `вэйв` |
| `/\bMP3\b/g` | `эм пэ три` |
| `/\bSRT\b/g` | `эс эр ти` |
| `/\bJSON\b/g` | `джейсон` |
| `/\bGPU\b/g` | `гэ пэ у` |
| `/\bCPU\b/g` | `цэ пэ у` |
| `/(о неподдерживаемой операции)\s+UnsupportedOperationException/g` | `$1` |
| `/\bUnsupportedOperationException\b/g` | `о неподдерживаемой операции` |
| `/(исключение)\s+IllegalArgumentException/g` | `$1 о недопустимом аргументе` |
| `/\bIllegalArgumentException\b/g` | `исключение о недопустимом аргументе` |
| `/(?<![А-Яа-яЁё])тест/g` | `тэст` |
| `/(?<![А-Яа-яЁё])Тест/g` | `Тэст` |
| `/(?<![А-Яа-яЁё])([сС])тек(а\|у\|ом\|е\|и\|ов\|ам\|ами\|ах)?(?![А-Яа-яЁё])/g` | `$1тэк$2` |
| `/([хХ])эш\s*-\s*(таблиц)/g` | `$1эш$2` |
| `/\b(?:HashMap\|hashMap)\b/g` | `хэш-мапа` |
| `/([хХ])эш\s*-\s*(мап)([а-яё]*)/g` | `$1эшмАп$3` |
| `/([сС])овп(а)(сть\|л\|ла\|ло\|ли\|вш[а-яё]*\|в)/g` | `$1овпА$3` |
| `/([сС])овпад(а)(ет\|ют\|ешь\|ем\|ете\|ть\|я\|л\|ла\|ло\|ли\|вш[а-яё]*\|в)/g` | `$1овпадА$3` |
| `/([сС])овпад(е)(ни[а-яё]*)/g` | `$1овпадЕ$3` |
| `/(?<![А-Яа-яЁё])([сС])вязн([а-яё]*)(?![А-Яа-яЁё])/g` | `$1вЯзн$2` |
| `/([сС]ортир)у/g` | `$1У` |
| `/(?<![А-Яа-яЁё])все\s+([пП])одстроки(?![А-Яа-яЁё])/g` | `все $1одстрОки` |
| `/(?<![А-Яа-яЁё])([вВ])се\s+нули(?![А-Яа-яЁё])/g` | `$1сЕ нули` |
| `/([пП])одстрока(?![А-Яа-яЁё])/g` | `$1одстрокА` |
| `/([пП])одстроку(?![А-Яа-яЁё])/g` | `$1одстрокУ` |
| `/([пП])одстроке(?![А-Яа-яЁё])/g` | `$1одстрокЕ` |
| `/([пП])одстрокой(?![А-Яа-яЁё])/g` | `$1одстрокОй` |
| `/([пП])одстроки(?![А-Яа-яЁё])/g` | `$1одстрокИ` |
| `/([пП])одстрок(?![А-Яа-яЁё])/g` | `$1одстрОк` |
| `/(?<![А-Яа-яЁё])([нН])уле(?![А-Яа-яЁё])/g` | `$1улЕ` |
| `/(?<![А-Яа-яЁё])([нН])улю(?![А-Яа-яЁё])/g` | `$1улЮ` |
| `/(?<![А-Яа-яЁё])([нН])уля(?![А-Яа-яЁё])/g` | `$1улЯ` |
| `/(?<![А-Яа-яЁё])([нН])ули(?![А-Яа-яЁё])/g` | `$1улИ` |
| `/(?<![А-Яа-яЁё])([нН])улей(?![А-Яа-яЁё])/g` | `$1улЕй` |
| `/(?<![А-Яа-яЁё])([нН])улям(?![А-Яа-яЁё])/g` | `$1улЯм` |
| `/(?<![А-Яа-яЁё])([нН])улями(?![А-Яа-яЁё])/g` | `$1улЯми` |
| `/(?<![А-Яа-яЁё])([нН])улях(?![А-Яа-яЁё])/g` | `$1улЯх` |
| `/(?<![А-Яа-яЁё])([сС])\s+головы(?![А-Яа-яЁё])/g` | `$1 головЫ` |
| `/(?<![А-Яа-яЁё])([гГ])оловы(?![А-Яа-яЁё])/g` | function (case-preserving form) |
| `/(?<![А-Яа-яЁё])([гГ])олову(?![А-Яа-яЁё])/g` | function (case-preserving form) |
| `/(?<![А-Яа-яЁё])([гГ])ол(о)в(?![А-Яа-яЁё])/g` | `$1олОв` |
| `/\bTDD\b/g` | `ти ди ди` |
<!-- VOICE_DICT_TABLE_END -->

## Accent and pronunciation checks

- Whisper WER checks words, not stress: «чи́сла» and «числа́» look identical to it, and it may “correct” «две» to «два». Stress errors therefore do not show up in WER.
- `npx tsx src/cli.ts stress two-sum` — a text linter based on Silero Stress: places accents (`+` before the stressed vowel) in all segments → `content/<slug>/stress/accented.md` and flags homographs (`числа`, `уже`, `стоит`, `потом`, …) and “number + numeral” constructions → `report.json`. It is a checklist for manual review: the accentuator also makes mistakes (for example, it may stress «стоит» incorrectly). Known traps are therefore rephrased in the script: «отрицательные значения» instead of «отрицательные числа», «для каждого элемента» instead of «для каждого числа», «элемент 2» instead of «число 2».
- Audio verification of stress is a separate heavy task (requires an accent classifier such as TeraAnaly / meter2: 2+ GB of models, non-commercial license, possible errors). It is not included in the pipeline yet.
- Native Russian Silero TTS v5 handles stress most reliably (supports explicit stress marks and SSML). For Qwen clones and custom voices, the rule is: avoid homographs in the script and review `accented.md`.

## Models and environment

| Component | Location | Size |
|---|---|---|
| Qwen3-TTS 1.7B Base/CustomVoice + Tokenizer-12Hz (0.6B models removed) | `models/Qwen3-TTS-*` | ~9.3 GB |
| faster-whisper large-v3 (CTranslate2) | `models/whisper-large-v3` | ~2.9 GB |
| Python environment for Qwen/Whisper/Silero | `.venv` (Python 3.12; Linux `.venv/bin/python`, Windows `.venv\Scripts\python.exe`; torch 2.11.0+cu128, `silero==0.5.5`, `silero-stress==1.5`) | — |

The Silero TTS v5 model (`v5_ru`, ~139 MB) is downloaded automatically by the `silero` package on the first run of `scripts/tts_silero_batch.py`. Models take about 12 GB on disk. Download and verify them with `npm run models:download` and `npm run models:check` after creating `.venv` (see [`SETUP_LINUX.md#6-models`](SETUP_LINUX.md#6-models) and [`SETUP_WINDOWS.md#6-models`](SETUP_WINDOWS.md#6-models)).

### Python environment

`.venv` is platform-specific and gitignored — create it on the same OS where the pipeline runs; never copy a Windows `.venv` (`Scripts/python.exe`) to Linux. Full install commands and the tested package set are in the OS setup guides ([Linux](SETUP_LINUX.md#5-python-virtualenv), [Windows](SETUP_WINDOWS.md#5-python-virtualenv)).

- **`VOICE_PYTHON`:** overrides interpreter detection; use an existing executable path if the venv is not at `.venv` (for example `VOICE_PYTHON=/opt/yvf-venv/bin/python` or `VOICE_PYTHON=.venv/bin/python`), or a bare command name on `PATH` like `python3`. Paths are checked for existence; bare command names are resolved by the OS (`spawn` reports `ENOENT` if the command is missing).
- **Render-only / check dependencies:** `check_flicker.py` (run by every full render) needs `numpy` in the interpreter returned by `venvPython()`, so a Python environment is needed even for render-only runs. `stress` needs `silero-stress`; `voice` needs the full package set from the setup guide.

**GPU.** Local TTS and GPU alignment require an NVIDIA CUDA GPU: **8 GB VRAM or more is recommended** (tested on an RTX 3060 12 GB; Qwen3-TTS 1.7B peaks at ~4.6 GB, plus faster-whisper large-v3). Full GPU mode will not run on 3–4 GB VRAM. Without CUDA, Remotion rendering, ffmpeg, Maven, and the timeline still work, and Silero remains available for narration; Whisper alignment can run on CPU (`align.device: "cpu"`, where the worker chooses `compute_type=int8`), but it is noticeably slower. The `cu128` torch wheel bundles CUDA/cuDNN libraries; only the NVIDIA driver is required from the system; on Linux with NVIDIA, `align_whisper.py` loads CUDA/cuDNN libraries from `torch/lib` and `site-packages/nvidia/*/lib` automatically.

**Multiple NVIDIA GPUs.** `scripts/tts_qwen.py` and `scripts/align_whisper.py` accept `--device` (default `cuda:0`), and `voice.json` sets the device via `qwen.device` and `align.device` (or environment variables `TTS_DEVICE` / `ALIGN_DEVICE`; `align.device` defaults to the Qwen device). The GPU index is not part of the audio cache hash — moving a voice to another GPU does not resynthesize audio. Alignment can be pinned to a separate GPU:

```json
{
  "qwen": { "model": "models/Qwen3-TTS-12Hz-1.7B-Base", "language": "Russian", "device": "cuda:1" },
  "align": { "device": "cuda:0" }
}
```

Different tasks can be narrated in parallel, one per GPU: `CUDA_VISIBLE_DEVICES=0 npx tsx src/cli.ts voice <slug-a>` and `CUDA_VISIBLE_DEVICES=1 npx tsx src/cli.ts voice <slug-b>`. Inside the process, `cuda:0` means the GPU assigned through `CUDA_VISIBLE_DEVICES`, so explicitly specifying `cuda:1` is only needed when both GPUs are visible. The same slug cannot run twice at once (`content/<slug>/.lock`), while different slugs are isolated by directory.

**Rights and licenses.** Only clone your own voice or a voice with explicit consent; Qwen3-TTS weights are Apache 2.0 and Silero TTS is covered by the `silero` package license. Do not commit personal voice recordings.
