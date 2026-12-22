**English** | [Русский](README.ru.md)

# TDD LeetCode breakdowns and project videos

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
- [Notes and limitations](#notes-and-limitations)

## What is ready

There are **5 finished videos**, all uploaded to YouTube:

| Task | File | Duration | YouTube |
|---|---|---|---|
| Two Sum (#1) | `out/two-sum/video.mp4` | 06:56 | uploaded |
| Valid Parentheses (#20) | `out/valid-parentheses/video.mp4` | 07:49 | uploaded |
| Merge Two Sorted Lists (#21) | `out/merge-two-sorted-lists/video.mp4` | 07:38 | uploaded |
| Add Two Numbers (#2) | `out/add-two-numbers/video.mp4` | 06:52 | uploaded |
| Palindrome Number (#9) | `out/palindrome-number/video.mp4` | 07:11 | uploaded |

**Content is ready for all 26 LeetCode tasks** (`script.json`, `Solution.java`, `SolutionTest.java`, `validation.json`, `stress/`; 26/26 `validate` RED→GREEN OK).

**Deleted video:** `longest-substring-without-repeating-characters` — content is ready, the `out/longest-substring-without-repeating-characters/` directory was removed. The other 20 tasks do not have videos yet.

**In progress:** `project-overview` — the project video “YouTube Video Factory — How a task becomes a video” (22 scenes, 14:45). A draft is assembled in `out/project-overview/`, but it needs more work and has not been uploaded to YouTube.

Parameters of the finished videos:

- **voice** — Qwen voice clone (author's local reference; not included in the repository);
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
| 7 | RED | Tests run against the stub, real Maven output |
| 8 | Writing `Solution.java` | Solution blocks typed in sync with narration |
| 9 | Trace | Code and diagram on a worked example |
| 10 | GREEN | Tests run, real Maven output |
| 11 | Summary | Short recap |

**Project videos** (`kind: "project"`) use the same scenes but have no LeetCode badge or tests/solution flow. They support `flow` (pipeline or step-by-step diagram) and `compare` (two columns with a takeaway) scenes, and `description.md` is generated as a regular description with chapters and a repository link. See `content/project-overview` for an example.

## Requirements

| Component | Requirement | Notes |
|---|---|---|
| OS | Windows, Linux, macOS | CI runs on Ubuntu and Windows |
| Node.js | 24+ | CLI, Remotion, TypeScript tooling |
| Python | 3.12 in `.venv` | Qwen/Whisper/Silero/edge TTS workers; venv is detected automatically (override with `VOICE_PYTHON`) |
| Java | JDK 21 | Maven/JUnit validation; looked up via `JDK_HOME`, `JAVA_HOME`, `~/.jdks/*21*`, and on Linux/macOS `/usr/lib/jvm/*21*` / Homebrew paths |
| Maven | 3.x | `validate` step |
| ffmpeg / ffprobe | recent | audio conversion, loudness mastering, video post-processing |
| NVIDIA GPU | optional; **8+ GB VRAM recommended** for local Qwen TTS and GPU alignment | tested on RTX 3060 12 GB; Qwen3-TTS 1.7B peaks at ~4.6 GB, plus faster-whisper large-v3. Rendering, Maven, and timeline work on CPU; Whisper alignment can run on CPU (`align.device: "cpu"`), but slower; `edge-tts` and Silero need no GPU |
| Disk | ~12 GB for models + space for renders and audio cache | models live in `models/` |
| RAM | 16 GB+ recommended for parallel renders | benchmarks were run on 64 GB |
| Network | needed for `npm install`, `fetch`, `generate`, and `edge-tts` | local Qwen/Whisper/Remotion work offline once models and dependencies are installed |

See [`docs/VOICE.md`](docs/VOICE.md#models-and-environment) for model sizes, VRAM details, and CPU-mode limitations. On Linux with NVIDIA, `align_whisper.py` loads CUDA/cuDNN libraries from `torch/lib` and `site-packages/nvidia/*/lib` automatically.

## Quick start

```bash
npm install
npm test                                   # infrastructure unit tests (node:test + Python unittest)
# once: models are already in models/, the Python environment is in .venv

npx tsx src/cli.ts fetch two-sum          # statement → content/two-sum/problem.json, statement.md
npx tsx src/cli.ts generate two-sum       # OpenCode writes script.json, Solution.java, SolutionTest.java (with auto-fixes)
npx tsx src/cli.ts check two-sum          # zod schema + atSegment references + block coverage
npx tsx src/cli.ts stress two-sum         # Silero Stress: accents in all segments + homograph flags → content/two-sum/stress/
npx tsx src/cli.ts validate two-sum       # Maven: RED against stub, GREEN 6/6 → validation.json
npx tsx src/cli.ts voice two-sum          # narration + word timestamps (cached) → manifest.json, public/audio/two-sum/
npx tsx src/cli.ts timeline two-sum       # public/props/two-sum.json, content/two-sum/timeline.json, out/two-sum/description.md
npx tsx src/cli.ts render two-sum         # Remotion → out/two-sum/video.mp4 + thumbnail.png + subtitles.srt
```

Everything at once for a LeetCode task (cached steps are reused):

```bash
npx tsx src/cli.ts build two-sum
```

Several tasks in a batch (voice for one slug overlaps with rendering another; see [`docs/PIPELINE.md`](docs/PIPELINE.md#batch-run)):

```bash
npx tsx src/cli.ts batch two-sum valid-parentheses
```

Project video — no `fetch`/`generate`/`validate`:

```bash
npx tsx src/cli.ts check project-overview
npx tsx src/cli.ts stress project-overview
npx tsx src/cli.ts build project-overview
```

Voice variants, debugging commands, and details of each step are in [`docs/PIPELINE.md`](docs/PIPELINE.md) and [`docs/VOICE.md`](docs/VOICE.md).

## Documentation

| Document | Contents |
|---|---|
| [`docs/PIPELINE.md`](docs/PIPELINE.md) | pipeline steps, `script.json` schema, project mode, post-render checks, debugging commands |
| [`docs/VOICE.md`](docs/VOICE.md) | engines and voices, voice variants, pronunciation dictionary, accent checks, models and VRAM |
| [`docs/RULES.md`](docs/RULES.md) | rules for tests, visuals and timing, text, audio, and descriptions |
| [`docs/AUTHORING.md`](docs/AUTHORING.md) | script authoring guide: `script.json`, scene types, Java code and tests |
| [`docs/YOUTUBE.md`](docs/YOUTUBE.md) | YouTube upload: OAuth, commands, quotas, channel state |
| [`docs/example-script.json`](docs/example-script.json) | complete example script (Russian narration) |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | architecture and product decisions, TTS reliability, and public-repository conventions |

## YouTube upload

Full guide (quotas, pitfalls, channel state) — [`docs/YOUTUBE.md`](docs/YOUTUBE.md). Scripts live in `scripts/youtube/`.

**Connection settings** live in `.env` at the repository root (template: `.env.example`; `.env` itself is in `.gitignore`): OAuth Desktop client (`YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`), `YOUTUBE_REFRESH_TOKEN`, playlist (`YOUTUBE_PLAYLIST_ID` — the “Algorithms by Topic” hub), and optionally `YOUTUBE_CATEGORY_ID` (28), `YOUTUBE_LANGUAGE` (ru), `YOUTUBE_PRIVACY` (private). The token is obtained with `npm run youtube-auth`: it opens a browser and writes `YOUTUBE_REFRESH_TOKEN` to `.env`.

```bash
npm run youtube-upload -- two-sum                            # dry-run: title, description, chapters, tags, playlist
npm run youtube-upload -- two-sum -- --apply                 # upload video.mp4 + thumbnail.png + subtitles.srt as a private draft
npm run youtube-upload -- two-sum -- --apply --id=<videoId>  # format a video uploaded manually via Studio
npm run youtube-delete -- <videoId> -- --apply               # delete a video and clean “Deleted video” entries from playlists
```

`youtube-upload --apply` uploads `out/<slug>/video.mp4`, sets the title and description from `description.md` (chapters, hashtags, the “Support the channel / GitHub” block; `## Files` is dropped), tags, category, language, `thumbnail.png`, `subtitles.srt` (track `standard`, `ru`, “Русский”), and adds the video to the playlist. By default the video is `private` and is not published automatically.

Quota guidance (10,000 units/day, reset at 11:00 Minsk time): full upload via API — 2,100 units (4 videos/day); manual Studio upload + `--id=<videoId>` — ~550 units (up to ~18/day); if subtitles are also uploaded manually (language “Русский”, `.srt`), ~150 units remain. Operation log — `logs/youtube-uploads.csv` (in `.gitignore`).

## License

MIT — see [`LICENSE`](LICENSE). Attribution information is in [`NOTICE`](NOTICE).

## Notes and limitations

- **OpenCode and the generation model (important for billing).** The repository root contains `opencode.json` with `"model": "opencode-go/deepseek-v4.1-flash"` — the default model for any `opencode run` in this directory, tied to the OpenCode Go subscription. The generator also passes `-m opencode-go/deepseek-v4.1-flash` explicitly (`GENERATION_MODEL` in `src/generate/opencode.ts`) and logs the model. It can only be overridden deliberately via `OPENCODE_MODEL`; if the model does not start with `opencode-go/`, the generator warns about pay-as-you-go (OpenCode Zen) and requires `OPENCODE_ALLOW_NON_GO=1`. The `cost` field in events is an estimate based on the model price list, not confirmation of a charge; actual charges are in OpenCode billing. The V2 SDK (`@opencode/sdk`) from Node hit free-model limits / unavailable paid models without credentials, so generation goes through the CLI (the same OpenCode).
- **JDK.** We do not rely on an inherited `JAVA_HOME`: `findJdk()` checks `JDK_HOME`, then an existing `JAVA_HOME`, then `~/.jdks/*21*` (for example, `~/.jdks/corretto-21.0.13.1`).
- **edge-tts.** Unofficial and unstable; not used for production narration.
- **Rights.** Only clone your own voice or a voice with explicit consent; Qwen3-TTS weights are Apache 2.0, Silero TTS is covered by the `silero` package license, and XTTS-v2 has a non-commercial license.
