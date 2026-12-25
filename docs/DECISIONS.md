# Architecture and product decisions

This document records the main decisions behind the pipeline and video format and the reasoning behind them. Normative rules live in [`RULES.md`](RULES.md); this file explains *why*. It is a cleaned-up public record of the project's design discussions, without internal notes or personal files.

## Content and tests

- **Use `HashSet` for membership, `HashMap` for key → value/index.** When only uniqueness or membership matters, use `Set<Integer> seen = new HashSet<>()` and `seen.add(x)`. Use `HashMap` when values or indices must be stored and explained.
- **No fixed number of tests.** Coverage is driven by examples, edge cases, and testable guards rather than a target count; normative details are in [`RULES.md#tests`](RULES.md#tests).
- **TDD validation is real.** `validate` runs Maven/JUnit: every test must fail on the stub (RED) and `Solution.java` must pass (GREEN); `validation.json` stores the real output from which the Gradle-style RED/GREEN terminal scenes are derived (no invented durations or exceptions).
- **Screen code matches validated sources.** `loadScript`/`check` require `scene.code` to match `Solution.java`/`SolutionTest.java`, validate `blocks`/`plan`/`atSegment` links, and reject a `script.json` whose `slug` does not match its directory.

## Pipeline runtime

- **Broker-style task intake.** `cli broker` is a long-lived foreground process (no system service install) with a file-backed queue (`logs/queue/`) plus HTTP API and CLI `submit`; no Redis/RabbitMQ. `cli batch` stays as a one-shot wrapper over the same scheduler engine. Task fields are `slug` + `options: { force, generate }`; `priority` is reserved in the schema, and the broker prefers pending tasks with more cached voice progress. The dashboard starts with the broker on the same port. On SIGINT/SIGTERM or a crash, active tasks return to `pending` (orphan child processes killed, caches reused); explicit pause moves a task to `paused/` until resumed; cancel stops the task, deletes all files for the slug, and archives `cancelled` with an audit record. Details: [`PIPELINE.md#broker-run`](PIPELINE.md#broker-run).
- **Destructive delete for failed/cancelled tasks.** The dashboard exposes `delete` (and `POST /api/tasks/<id>/delete`) only for failed or cancelled tasks, refusing other states or busy/newer tasks. It removes the slug's files, purges archived `done`/`failed`/`cancelled` queue records for the slug, and appends a `task_deleted` tombstone event so `status`/dashboard hide the slug's history while a later `submit` starts fresh; plain `cancel` still keeps the `cancelled` audit record until an explicit delete. Details: [`PIPELINE.md#broker-run`](PIPELINE.md#broker-run).
- **Atomic render publish.** Render goes to `.video.partial-*.mp4`; the final `video.mp4`, mastered audio and `subtitles.srt` are published only after the post-render loudnorm, flicker and thumbnail checks succeed, so a failed check never leaves a fresh video behind. Final renames retry transient Windows `EPERM`/`EBUSY` locks, and `/video/<slug>` reads byte ranges into memory so an open video tab does not hold the file locked.
- **Parallel render slots with explicit concurrency.** `broker --render N` runs `N` render stages at once; `--render-concurrency` (or env `RENDER_CONCURRENCY`) controls Remotion frame workers per render, with a conservative default of one render slot and CPU-derived auto concurrency (`min(8, max(1, floor((cpus - 1) / render)))`). The root `npm start` launcher opts into `--port 8787 --render 3` while keeping concurrency auto.

## Visuals and timing

The detailed rules are in [`RULES.md#visuals-timing-and-tracing`](RULES.md#visuals-timing-and-tracing). Key decisions:

- **Show changes after speech for diagram state changes** (collections, arrays, pointers, trees, grids) via `stateTiming: "after"`, and split “check → change” steps into separate segments/states so the viewer never sees a result before it is spoken.
- **Instant state snaps.** `after`-mode transitions snap in one frame instead of crossfading full slides; `scripts/check_flicker.py` verifies this after every full render.
- **Red focus frame.** Highlight the concrete element being discussed.
- **Code typing and trace sync.** Typing starts slightly before narration; active code lines follow sentences, with multi-line ranges expanded into one-line intermediate frames.
- **Result pause.** The final algorithm state stays on screen long enough to read after the explanation.
- **Data-driven diagrams and pure frame state.** Diagram state fields (`mapType`, `mapCaption`, `focusKeys`, `focusVars`) drive rendering with schema fallbacks; frame resolution (`during`/`after` timing, focus/highlights, active code lines) lives in pure `resolveDiagramFrame` covered by unit tests, while Remotion scenes remain thin renderers.

## Voice and audio

- **Local Qwen3-TTS is the production engine.** The public default (`voice.json`) uses `qwen-clone` with the bundled stock Dmitry reference (`voice/stock/dmitry-edge.mp3` + `.txt`), so the repository works without a personal voice sample.
- **Personal voices are local overrides.** Put a reference under `voice/ref/`, create a gitignored `voice.local.json`, and pass `--config voice.local.json` or set `VOICE_CONFIG`. Do not commit personal voice recordings. The bakeoff's `andrei` reference is local only: its audio and transcript are not stored in the repository (`voice/ref/*.wav|mp3|m4a|txt` are gitignored).
- **Edge-tts was removed after the bakeoff.** The unofficial cloud service is unstable (dropped connections, missing `WordBoundary`) and mis-stressed Russian words; its worker, schema support, and configs were removed. Historical record: [`VOICE_BAKEOFF.md`](VOICE_BAKEOFF.md).
- **Silero remains as an optional engine.** Native Russian and fast, but its voice configs are not part of the default library; Qwen is used for the main pipeline.
- **Voice bakeoff results.** Listening tests approved both Qwen clones (`stock-dmitry`, `andrei`), Silero `manual` voices `xenia` and `kseniya`, and Qwen CustomVoice `Dylan` with the `ru-native` instruction (slower pace, suitable for some videos only). Edge was rejected for service unreliability; Silero `auto` and other CustomVoice speakers/instructions were rejected. Reasons, fixes, and the audio-chain TODO are in [`VOICE_BAKEOFF.md`](VOICE_BAKEOFF.md).
- **Audio master as a post-render step.** Every full render applies the master and flicker check documented in [`PIPELINE.md#post-render-checks`](PIPELINE.md#post-render-checks).
- **Segments are published as WAV, without intermediate lossy MP3.** After edge-tts removal all engines produce WAV, so `voice` copies raw/clean WAV directly into `public/audio/` and the final AAC master is the only lossy step. This removes the former 128 kbps / 44.1 kHz bottleneck; details in [`VOICE_BAKEOFF.md`](VOICE_BAKEOFF.md#audio-chain-and-follow-up).
- **TTS dictionary is separate from on-screen text.** `ttsPronounce()` changes only the text sent to the synthesizer; `script.json` and screen text keep normal spelling. Details: [`VOICE.md#pronunciation-tts-dictionary`](VOICE.md#pronunciation-tts-dictionary).
- **Explicit stress where needed.** Uppercase stressed vowels mark stress for Qwen; `Easy` becomes `Изи`; oblique forms of «ноль/нуль» become `нулЕ`, `нулЮ`, etc. Avoid homographs and TTS traps in the narration itself.
- **WER does not verify stress.** Whisper checks words, not accents; `stress` (Silero Stress) is a manual checklist, and ambiguous words are rephrased.
- **Boundary guards for Qwen clone.** Disposable guard phrases keep head/tail synthesis artifacts away from real speech; the final narration segment uses a head-only guard so the closing phrase keeps natural final intonation. Trimming uses RMS silence detection and cache invalidation so stale cleaned audio is not reused. Full algorithm: [`VOICE.md#active-voice`](VOICE.md#active-voice).
- **Idle VRAM release.** Persistent GPU workers unload Qwen and Whisper from VRAM after 60 s without `/tts` or `/align` requests (`GPU_WORKER_IDLE_TIMEOUT_SEC`, default `60`, `0` disables) while staying ready to reload on the next request (~3 s), freeing VRAM between tasks.
- **Caching.** Audio cache keys include engine, voice config, and TTS-normalized text; device does not change the key, while `qwen.batchSize`, algorithm revisions, and non-default dtype do (batched Qwen synthesis can change prosody/stress, so batch size affects audio).
- **Single-segment synthesis for final narration.** Batched Qwen synthesis can shift prosody and vowel stress, so `voice.json` uses `batchSize: 1`; larger batches are for drafts/experiments only. Measurements: [`BENCHMARKS.md#qwen-batch-size-and-precision`](BENCHMARKS.md#qwen-batch-size-and-precision).

## YouTube upload

- **Idempotent packaging and resumable upload.** `build`/`package` writes structured `metadata.json` alongside `description.md`; upload uses retrying requests, chunked resumable uploads, checks `captions.list` before `captions.update` (re-uploads update instead of duplicating captions), and supports dry-run for delete.

## Tooling and repository

- **Schemas are the single source of types.** Timeline/props types are derived from Zod schemas in `src/props-schema.ts` (no duplicated hand-written interfaces), and `VoiceConfigSchema` validates `voice.json`; `noUncheckedIndexedAccess` is enabled.
- **The author prompt is generated from `docs/RULES.md` at call time.** Normative rules live in `docs/RULES.md`; `authorPrompt()` embeds its sections verbatim, and tests assert the sync instead of duplicating rules in code.
- **CI covers the real pipeline surface.** `scripts/run-tests.mjs` discovers `tests/*.test.ts` cross-platform; CI runs `typecheck`, Biome and ruff lint, `check-docs`, `docs:voice-dict --check`, unit tests, `validate two-sum` (Maven/JUnit), and render-smoke (all scene types).

## Public repository

- **English for the public layer.** Code identifiers and `README.md`/`docs/` are in English. Russian remains where it is part of the product: `content/` (video examples), the Russian-language voice recording materials under `voice/ref/`, on-screen Russian strings (`remotion/`, `src/package.ts`, YouTube support text), the TTS pronunciation dictionary, the LLM author prompt, and comments in voice code that describe Russian phonetics.
- **Internal notes are not published.** Review logs, batch reports, personal voice references, and channel operation history are kept outside the public history; only cleaned design decisions belong in this file.
- **License.** MIT (`LICENSE`), with attribution information in `NOTICE`.
