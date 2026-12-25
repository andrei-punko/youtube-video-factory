# TDD LeetCode breakdowns and project videos

[![CI](https://github.com/andrei-punko/youtube-video-factory/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/andrei-punko/youtube-video-factory/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Pipeline: **LeetCode problem statement → script/tests/solution generation via OpenCode → Maven/JUnit validation (RED → GREEN) → Russian narration (Qwen3-TTS locally on an RTX 3060) → timeline → Remotion render**.

The same pipeline supports **project videos** — presentations and overviews without a LeetCode problem (`kind: "project"`, `flow` and `compare` scenes).

The pilot task is [Two Sum](https://leetcode.com/problems/two-sum/) (Easy).

The repository code and documentation are in English. The sample content under `content/` and the generated narration are Russian, because the channel videos are Russian-language.

## Contents

- [What is ready](#what-is-ready)
- [How a video is built](#how-a-video-is-built)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Documentation](#documentation)
- [YouTube upload](#youtube-upload)
- [License](#license)
- [Notes and limitations](#notes-and-limitations)

## What is ready

Generated content for LeetCode tasks lives in `content/<slug>/` (`script.json`, `Solution.java`, `SolutionTest.java`, `validation.json`, `stress/`). The project video draft for `project-overview` is assembled into `out/project-overview/` by `npx tsx src/cli.ts build project-overview`.

Parameters of a finished video:

- **voice** — Qwen voice clone (published videos use the author's local reference, which is not included in the repository; the repository default `voice.json` uses the bundled stock Dmitry reference);
- **video** — 1920×1080, 30 fps, H.264 + AAC 48 kHz stereo, `+faststart`;
- **audio** — mastered to **−16 LUFS**, TP ≤ −1.5 dBTP;
- **subtitles** are not burned in; `subtitles.srt` next to the video is for YouTube (Russian, original script text with normal spelling, short cues aligned to word timings, up to 44 characters per line);
- each `out/<slug>/` directory contains `video.mp4`, `thumbnail.png`, `description.md`, and `subtitles.srt`.

## How a video is built

A LeetCode breakdown has 11 scenes in TDD style:

| # | Scene | What happens |
|---|---|---|
| 1 | Title | Task, difficulty, topic |
| 2 | Statement and examples | Walkthrough of the statement in Russian |
| 3 | Naive approach | O(n²) and its limitations |
| 4 | Idea in one pass | Array diagram and `seen` (HashMap) |
| 5 | Invariant and complexity | Invariant statement and complexity estimate |
| 6 | Writing `SolutionTest.java` | JUnit 5, code is typed in sync with narration |
| 7 | RED | Tests run against the stub (Gradle-style terminal derived from real Maven/JUnit results) |
| 8 | Writing `Solution.java` | Solution blocks typed in sync with narration |
| 9 | Trace | Code and diagram on a worked example |
| 10 | GREEN | Tests run (Gradle-style terminal derived from real Maven/JUnit results) |
| 11 | Summary | Short recap |

**Project videos** (`kind: "project"`) use the same scenes without the LeetCode badge or tests/solution flow; see [`docs/PIPELINE.md`](docs/PIPELINE.md#project-videos).

## Requirements

| Component | Requirement | Notes |
|---|---|---|
| OS | Windows, Linux | CI runs unit tests on Ubuntu and Windows; full render/validate/voice run manually. **macOS is not tested** and has no setup guide. Setup: [`docs/SETUP_LINUX.md`](docs/SETUP_LINUX.md), [`docs/SETUP_WINDOWS.md`](docs/SETUP_WINDOWS.md) |
| Node.js | 24+ | CLI, Remotion, TypeScript tooling; run `npm ci` separately per OS and do not copy `node_modules/` |
| Python | 3.12 in `.venv` | Qwen/Whisper/Silero TTS workers and the render flicker check; create `.venv` on the same OS (see setup guides) |
| Java | JDK 21 with `javac` | Maven/JUnit validation; a JRE-only install fails `validate` (see setup guides) |
| Maven | 3.x | `validate` step (`mvn` on `PATH`) |
| ffmpeg / ffprobe | recent, on `PATH` | System builds are required: audio conversion, loudness mastering, post-processing, flicker check (Remotion’s bundled ffmpeg is stripped down) |
| OpenCode CLI | v2.6.7 (`@opencode/cli`), exact pin in `package.json`; installed by `npm ci` | `generate` step; no global install needed, authenticate for OpenCode Go — see [`docs/PIPELINE.md`](docs/PIPELINE.md#opencode-cli-in-generate) |
| NVIDIA GPU | optional; **8+ GB VRAM recommended** for local Qwen TTS and GPU alignment | see [`docs/VOICE.md`](docs/VOICE.md#models-and-environment) |
| Disk | ~12 GB for models + space for renders and audio cache | models live in `models/` |
| RAM | 16 GB+ recommended for parallel renders | benchmarks were run on 64 GB |
| Network | needed for `npm ci`, model download, `fetch`, `generate`, and the first render | the first render downloads Chrome Headless Shell (~102 MB) |

Model sizes, VRAM details, and CPU-mode limitations: [`docs/VOICE.md`](docs/VOICE.md#models-and-environment). Environment variables: [`docs/ENV.md`](docs/ENV.md). Common problems: [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md).

## Quick start

```bash
npm ci
npm test                                   # all tests/*.test.ts (auto-discovered via scripts/run-tests.mjs)
npm run typecheck                          # tsc for src/remotion/tests/scripts + YouTube @ts-check
npm run lint                               # Biome lint (TS/TSX/JS/JSON)
npm run check-docs                         # markdown links, anchors, inline paths
# python -m pip install -r requirements-dev.txt && npm run lint:py   # optional: ruff for Python scripts
# once: create .venv for your OS and download models — see docs/SETUP_LINUX.md or docs/SETUP_WINDOWS.md
npm run models:check                       # verify Qwen3-TTS / faster-whisper folders in models/

npx tsx src/cli.ts fetch two-sum          # statement → content/two-sum/problem.json, statement.md
npx tsx src/cli.ts generate two-sum       # OpenCode writes script.json, Solution.java, SolutionTest.java (with auto-fixes)
npx tsx src/cli.ts check two-sum          # zod schema, atSegment references, blocks/plan, code matches Solution*.java
npx tsx src/cli.ts stress two-sum         # Silero Stress: accents in all segments + homograph flags → content/two-sum/stress/
npx tsx src/cli.ts validate two-sum       # Maven: RED against stub, GREEN solution → validation.json
npx tsx src/cli.ts voice two-sum          # narration + word timestamps (cached) → manifest.json, public/audio/two-sum/
npx tsx src/cli.ts timeline two-sum       # public/props/two-sum.json, content/two-sum/timeline.json, out/two-sum/description.md
npx tsx src/cli.ts render two-sum         # Remotion → out/two-sum/video.mp4 + thumbnail.png + subtitles.srt
```

Build a prepared script (cached steps are reused): `validate (if validation.json is missing or stale) → voice → timeline → render → post-render checks`. `build` does **not** run `fetch`, `generate`, `check` or `stress` — run those first; validation is refreshed automatically for LeetCode tasks (use `--skip-validate` to disable):

```bash
npx tsx src/cli.ts build two-sum
```

Several tasks in a batch (voice for one slug overlaps with rendering another; see [`docs/PIPELINE.md`](docs/PIPELINE.md#batch-run)):

```bash
npx tsx src/cli.ts batch two-sum valid-parentheses
```

Persistent broker + dashboard/API for new tasks without restarting (see [`docs/PIPELINE.md`](docs/PIPELINE.md#broker-run), queue in `logs/queue/`). Start the broker in one terminal, then submit new LeetCode tasks from another (`--generate` runs `fetch → generate → validate → voice → timeline → render`):

```bash
# terminal 1
npm start                                  # broker --port 8787 --render 3 (concurrency auto)

# terminal 2: <slug> is a LeetCode title slug (URL tail)
# --generate allows fetch/generate if script.json is missing; --force rebuilds an existing video
npx tsx src/cli.ts submit two-sum --generate
npx tsx src/cli.ts submit valid-parentheses --generate
npx tsx src/cli.ts submit zigzag-conversion --generate
```

Other broker commands:

```bash
npx tsx src/cli.ts broker --port 8787      # direct broker start (default render 1, concurrency auto)
npx tsx src/cli.ts queue                   # queue counts and pending/active/paused tasks
npx tsx src/cli.ts pause <taskId>          # pause a pending/active/queued task
npx tsx src/cli.ts resume <taskId>         # resume a paused task from cached progress
npx tsx src/cli.ts cancel <taskId>         # cancel and delete all files for the slug (audit kept)
# HTTP: POST http://127.0.0.1:8787/api/tasks {"slug":"two-sum"}
```

`<slug>` is a LeetCode title slug (e.g. `valid-parentheses`); pass `--generate` for a new task without `content/<slug>/script.json`, and `--force` to rebuild an existing output. `submit` writes to `logs/queue/pending/` and works with the broker running or stopped.

Stop the foreground broker with `Ctrl+C` (active tasks return to `pending`). Failed and cancelled dashboard rows can be removed with their red `delete` button (`POST /api/tasks/<id>/delete`), which deletes all files and archived records/history for that slug. Dashboard history lives in `logs/events.jsonl` and archived queue folders — to reset it completely, stop the broker, remove them, and restart; see [`docs/PIPELINE.md`](docs/PIPELINE.md#broker-run).

Voice variants, debugging commands, and details of each step are in [`docs/PIPELINE.md`](docs/PIPELINE.md) and [`docs/VOICE.md`](docs/VOICE.md).

## Documentation

| Document | Contents |
|---|---|
| [`docs/SETUP_LINUX.md`](docs/SETUP_LINUX.md) | Linux setup: tools, packages, Python `.venv`, models, OpenCode auth, verification |
| [`docs/SETUP_WINDOWS.md`](docs/SETUP_WINDOWS.md) | Windows setup: same structure and steps for Windows |
| [`docs/PIPELINE.md`](docs/PIPELINE.md) | pipeline steps, OpenCode CLI integration, `script.json` schema, project mode, post-render checks, debugging commands |
| [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md) | render, batch, and voice benchmarks and tuning measurements |
| [`docs/VOICE.md`](docs/VOICE.md) | engines and voices, voice variants, pronunciation dictionary, accent checks, models and VRAM |
| [`docs/VOICE_BAKEOFF.md`](docs/VOICE_BAKEOFF.md) | voice bakeoff: tested configurations, approved/rejected voices, fixes and audio-chain notes |
| [`docs/RULES.md`](docs/RULES.md) | normative rules for tests, visuals and timing, text, audio, and descriptions |
| [`docs/AUTHORING.md`](docs/AUTHORING.md) | script authoring guide: `script.json`, scene types, Java code and tests |
| [`docs/YOUTUBE.md`](docs/YOUTUBE.md) | YouTube upload guide: OAuth, commands, quotas, pitfalls |
| [`docs/ENV.md`](docs/ENV.md) | environment variables reference |
| [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md) | common platform, build, voice, and upload problems |
| [`docs/example-script.json`](docs/example-script.json) | complete example script (Russian narration) |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | architecture and product decisions, and public-repository conventions |

## YouTube upload

Full guide (connection settings, OAuth, commands, quotas, pitfalls) — [`docs/YOUTUBE.md`](docs/YOUTUBE.md). Scripts live in `scripts/youtube/`.

## License

MIT — see [`LICENSE`](LICENSE). Attribution information is in [`NOTICE`](NOTICE).

## Notes and limitations

- **OpenCode and the generation model (important for billing).** See [`docs/PIPELINE.md`](docs/PIPELINE.md#opencode-cli-in-generate) for the pinned CLI/model, billing constraints, and the SDK probe.
- **edge-tts (removed).** Evaluated and rejected after the voice bakeoff for service unreliability and removed from the pipeline — see [`docs/VOICE_BAKEOFF.md`](docs/VOICE_BAKEOFF.md).
- **Rights.** Only clone your own voice or a voice with explicit consent; model licenses are listed in [`docs/VOICE.md`](docs/VOICE.md#models-and-environment).
