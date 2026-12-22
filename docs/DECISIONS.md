# Architecture and product decisions

This document records the main decisions behind the pipeline and video format. It is a cleaned-up public record of the project's design discussions, without internal notes or personal files.

## Content and tests

- **Use `HashSet` for membership, `HashMap` for key → value/index.** When only uniqueness or membership matters, use `Set<Integer> seen = new HashSet<>()` and `seen.add(x)`. Use `HashMap` when values or indices must be stored and explained.
- **No fixed number of tests.** Cover every example from the statement, meaningful edge cases from the constraints, and guard/validation branches when they are testable. Do not add artificial guards or tests just to reach a count.
- **TDD validation is real.** `validate` runs Maven/JUnit: the stub must fail (RED) and `Solution.java` must pass (GREEN); `validation.json` stores the real output used by RED/GREEN scenes.

## Visuals and timing

- **Show changes after speech for collection mutations.** In `idea`/`walkthrough`, scenes with `set`, `map`, `stack`, or `linkedList` use `stateTiming: "after"`: the previous state stays visible during narration, and the result appears when the segment ends. Split "check → change" steps into separate segments/states.
- **Instant state snaps.** `after`-mode transitions snap in one frame instead of crossfading full slides; `scripts/check_flicker.py` verifies this after every full render.
- **Red focus frame.** Highlight the concrete element being discussed: array/grid cell, map/set entry, stack top, linked-list head/new node, tree node, active card, or active plan item.
- **Code typing sync.** In `tests` and `solution`, blocks start typing ~0.5 s before their narration segment and finish before speech ends (`TYPE_LEAD_MS = 500`, `TYPE_END_FRACTION = 0.93`).
- **Trace follows sentences.** Active code lines in `walkthrough` switch sequentially within a segment; multi-line ranges are expanded into one-line intermediate frames.
- **Result pause.** The final algorithm state stays on screen for ~2.2 s after the explanation.

## Voice and audio

- **Local Qwen3-TTS is the production engine.** The public default (`voice.json`) uses `qwen-clone` with the bundled stock Dmitry reference (`voice/stock/dmitry-edge.mp3` + `.txt`), so the repository works without a personal voice sample.
- **Personal voices are local overrides.** Put a reference under `voice/ref/`, create a gitignored `voice.local.json`, and pass `--config voice.local.json` or set `VOICE_CONFIG`. Do not commit personal voice recordings.
- **Edge-tts is fallback only.** It is free and CPU-only, but the service is unofficial and unstable, so it is not the default for production.
- **Silero remains as an optional engine.** Native Russian and fast, but its voice configs are not part of the default library; Qwen is used for the main pipeline.
- **Audio master.** Every full render applies two-pass loudnorm to −16 LUFS and TP ≤ −1.5 dBTP, copies the video stream, encodes AAC 192k 48 kHz stereo, and adds `+faststart`.

## Pronunciation and TTS reliability

- **TTS dictionary is separate from on-screen text.** `ttsPronounce()` changes only the text sent to the synthesizer; `script.json` and screen text keep normal spelling.
- **Explicit stress where needed.** Uppercase stressed vowels mark stress for Qwen (`совпАсть`, `сортирУем`, `подстрОки`, `Изи`); `Easy` becomes `Изи`; oblique forms of «ноль/нуль» become `нулЕ`, `нулЮ`, `нулЯ`, etc. Avoid homographs and TTS traps in the narration itself.
- **WER does not verify stress.** Whisper checks words, not accents; `stress` (Silero Stress) is a manual checklist, and ambiguous words are rephrased.
- **Boundary guards for Qwen clone.** Each segment is synthesized with disposable `Проверка звука. … <segment> … Запись окончена.` guards. After Whisper alignment, `scripts/clean_qwen.py` trims them and shifts both cuts into real RMS silence (10 ms windows, < −45 dB for ≥80 ms, cutting `min(80 ms, half the pause)` into the first quiet run). If a guard is missing, the segment is regenerated once with conservative sampling; repeated failure stops `voice`. `boundaryGuard.cleanRev` invalidates stale cleaned caches.
- **Caching.** Audio cache keys include engine, voice config, and TTS-normalized text; device and batch size do not change the key, while algorithm revisions and non-default dtype do.

## Public repository

- **English for the public layer.** Code, README, and docs are in English; `README.ru.md` is available via the language switcher. `content/` stays Russian because the videos are Russian-language examples.
- **Internal notes are not published.** Review logs, batch reports, personal voice references, and channel operation history are kept outside the public history; only cleaned design decisions belong in this file.
- **License.** MIT (`LICENSE`), with attribution information in `NOTICE`.
