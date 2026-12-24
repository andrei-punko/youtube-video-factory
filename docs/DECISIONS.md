# Architecture and product decisions

This document records the main decisions behind the pipeline and video format and the reasoning behind them. Normative rules live in [`RULES.md`](RULES.md); this file explains *why*. It is a cleaned-up public record of the project's design discussions, without internal notes or personal files.

## Content and tests

- **Use `HashSet` for membership, `HashMap` for key → value/index.** When only uniqueness or membership matters, use `Set<Integer> seen = new HashSet<>()` and `seen.add(x)`. Use `HashMap` when values or indices must be stored and explained.
- **No fixed number of tests.** Coverage is driven by examples, edge cases, and testable guards rather than a target count; normative details are in [`RULES.md#tests`](RULES.md#tests).
- **TDD validation is real.** `validate` runs Maven/JUnit: every test must fail on the stub (RED) and `Solution.java` must pass (GREEN); `validation.json` stores the real output from which the Gradle-style RED/GREEN terminal scenes are derived (no invented durations or exceptions).

## Pipeline runtime

- **Broker-style task intake.** `cli broker` is a long-lived foreground process (no system service install) with a file-backed queue (`logs/queue/`) plus HTTP API and CLI `submit`; no Redis/RabbitMQ. `cli batch` stays as a one-shot wrapper over the same scheduler engine. Task fields are `slug` + `options: { force, generate }`; `priority` is reserved in the schema, and the broker prefers pending tasks with more cached voice progress. The dashboard starts with the broker on the same port. On SIGINT/SIGTERM or a crash, active tasks return to `pending` (orphan child processes killed, caches reused); explicit pause moves a task to `paused/` until resumed; cancel stops the task, deletes all files for the slug, and archives `cancelled` with an audit record. Details: [`PIPELINE.md#broker-run`](PIPELINE.md#broker-run).

## Visuals and timing

The detailed rules are in [`RULES.md#visuals-timing-and-tracing`](RULES.md#visuals-timing-and-tracing). Key decisions:

- **Show changes after speech for diagram state changes** (collections, arrays, pointers, trees, grids) via `stateTiming: "after"`, and split “check → change” steps into separate segments/states so the viewer never sees a result before it is spoken.
- **Instant state snaps.** `after`-mode transitions snap in one frame instead of crossfading full slides; `scripts/check_flicker.py` verifies this after every full render.
- **Red focus frame.** Highlight the concrete element being discussed.
- **Code typing and trace sync.** Typing starts slightly before narration; active code lines follow sentences, with multi-line ranges expanded into one-line intermediate frames.
- **Result pause.** The final algorithm state stays on screen long enough to read after the explanation.

## Voice and audio

- **Local Qwen3-TTS is the production engine.** The public default (`voice.json`) uses `qwen-clone` with the bundled stock Dmitry reference (`voice/stock/dmitry-edge.mp3` + `.txt`), so the repository works without a personal voice sample.
- **Personal voices are local overrides.** Put a reference under `voice/ref/`, create a gitignored `voice.local.json`, and pass `--config voice.local.json` or set `VOICE_CONFIG`. Do not commit personal voice recordings.
- **Edge-tts was removed after the bakeoff.** The unofficial cloud service is unstable (dropped connections, missing `WordBoundary`) and mis-stressed Russian words; its worker, schema support, and configs were removed. Historical record: [`VOICE_BAKEOFF.md`](VOICE_BAKEOFF.md).
- **Silero remains as an optional engine.** Native Russian and fast, but its voice configs are not part of the default library; Qwen is used for the main pipeline.
- **Voice bakeoff results.** Listening tests approved both Qwen clones (`stock-dmitry`, `andrei`), Silero `manual` voices `xenia` and `kseniya`, and Qwen CustomVoice `Dylan` with the `ru-native` instruction (slower pace, suitable for some videos only). Edge was rejected for service unreliability; Silero `auto` and other CustomVoice speakers/instructions were rejected. Reasons, fixes, and the audio-chain TODO are in [`VOICE_BAKEOFF.md`](VOICE_BAKEOFF.md).
- **Audio master as a post-render step.** Every full render applies the master and flicker check documented in [`PIPELINE.md#post-render-checks`](PIPELINE.md#post-render-checks).
- **Segments are published as WAV, without intermediate lossy MP3.** After edge-tts removal all engines produce WAV, so `voice` copies raw/clean WAV directly into `public/audio/` and the final AAC master is the only lossy step. This removes the former 128 kbps / 44.1 kHz bottleneck; details in [`VOICE_BAKEOFF.md`](VOICE_BAKEOFF.md#audio-chain-and-follow-up).
- **TTS dictionary is separate from on-screen text.** `ttsPronounce()` changes only the text sent to the synthesizer; `script.json` and screen text keep normal spelling. Details: [`VOICE.md#pronunciation-tts-dictionary`](VOICE.md#pronunciation-tts-dictionary).
- **Explicit stress where needed.** Uppercase stressed vowels mark stress for Qwen; `Easy` becomes `Изи`; oblique forms of «ноль/нуль» become `нулЕ`, `нулЮ`, etc. Avoid homographs and TTS traps in the narration itself.
- **WER does not verify stress.** Whisper checks words, not accents; `stress` (Silero Stress) is a manual checklist, and ambiguous words are rephrased.
- **Boundary guards for Qwen clone.** Disposable guard phrases keep head/tail synthesis artifacts away from real speech; trimming uses RMS silence detection and cache invalidation so stale cleaned audio is not reused. Full algorithm: [`VOICE.md#active-voice`](VOICE.md#active-voice).
- **Caching.** Audio cache keys include engine, voice config, and TTS-normalized text; device does not change the key, while `qwen.batchSize`, algorithm revisions, and non-default dtype do (batched Qwen synthesis can change prosody/stress, so batch size affects audio).
- **Single-segment synthesis for final narration.** Batched Qwen synthesis can shift prosody and vowel stress, so `voice.json` uses `batchSize: 1`; larger batches are for drafts/experiments only. Measurements: [`BENCHMARKS.md#qwen-batch-size-and-precision`](BENCHMARKS.md#qwen-batch-size-and-precision).

## Public repository

- **English for the public layer.** Code identifiers and `README.md`/`docs/` are in English. Russian remains where it is part of the product: `content/` (video examples), the Russian-language voice recording materials under `voice/ref/`, on-screen Russian strings (`remotion/`, `src/package.ts`, YouTube support text), the TTS pronunciation dictionary, the LLM author prompt, and comments in voice code that describe Russian phonetics.
- **Internal notes are not published.** Review logs, batch reports, personal voice references, and channel operation history are kept outside the public history; only cleaned design decisions belong in this file.
- **License.** MIT (`LICENSE`), with attribution information in `NOTICE`.
