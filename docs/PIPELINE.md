# Pipeline and video build

Pipeline steps, script schema, project mode, and post-render checks. For the quick start and project overview, see the root [`README.md`](../README.md).

## Pipeline steps

| Step | Code | Result |
|---|---|---|
| `fetch` | `src/fetch/leetcode.ts` | LeetCode GraphQL → `content/<slug>/problem.json`, `statement.md` |
| `generate` | `src/generate/opencode.ts`, `docs/AUTHORING.md` | headless `opencode run` (model from OpenCode) → `script.json`, `Solution.java`, `SolutionTest.java`; then `check` + `validate`, with up to 3 fix iterations in the same session on errors |
| `validate` | `src/validate/java.ts` | Maven project `runner/` (JUnit 5, Java 21): stub from the LeetCode signature (`UnsupportedOperationException`) → RED, solution → GREEN; full output and summary in `validation.json` |
| `voice` | `src/voice/tts.ts`, `scripts/tts_qwen.py`, `scripts/align_whisper.py`, `scripts/tts_edge.py` | `content/<slug>/audio/manifest.json`: mp3, duration, and word timestamps for each segment; cache keyed by hash (engine + voice + text) |
| `timeline` | `src/timeline/build.ts` | scene durations from audio, `atFrame` references to segments, Shiki Java tokens, `public/props/<slug>.json`, `content/<slug>/timeline.json`, `subtitles.srt` for YouTube |
| `render` | `remotion/`, `src/cli.ts` | Remotion: 10 scene types (including `flow` and `compare`), typed code with highlighting, array/HashMap/set/stack/tree diagrams, terminal; MP4 + thumbnail + `subtitles.srt`; burned-in subtitles are off by default |
| `variant` | `src/cli.ts`, `voices/*.json` | full pipeline for one voice: separate manifest, props, `out/<slug>/variants/<label>/video.mp4` |
| `batch` | `src/batch.ts` | multiple slugs in resource lanes (`content`/`gpu`/`timeline`/`render`): overlaps rendering one slug with narration for another, writes a summary and stage logs |

Platform prerequisites (details for Linux in [`docs/LINUX.md`](LINUX.md) and [`docs/VOICE.md`](VOICE.md#python-environment-linux)):

- `generate` uses OpenCode CLI v2.6.7, pinned as the exact project dependency `@opencode/cli@2.6.7` and installed by `npm ci` into `node_modules/@opencode/cli/bin/opencode.exe` (global `opencode` on `PATH` is only a fallback on Windows); `src/generate/opencode.ts` calls `opencode run --format json --auto -m <model>` with `cwd`/`PWD` set to the project root and no `--dir`; see [`docs/LINUX.md`](LINUX.md#opencode-cli-generate).
- `validate` needs a **JDK 21 with `javac`** (`JDK_HOME`/`JAVA_HOME` or `/usr/lib/jvm/*21*`) and `mvn` on `PATH`; a JRE-only install fails.
- `voice` and `stress` need a Python 3.12 `.venv` created on the same OS with the packages from [`docs/LINUX.md`](LINUX.md#python-virtualenv), plus system `ffmpeg`/`ffprobe` on `PATH` for alignment and audio probing.

Every full render (`render`, `build`, `variant` — including voice variants) runs:

- **audio master** — two-pass loudnorm to −16 LUFS, TP ≤ −1.5 dBTP, video stream copied, AAC 192k 48k stereo, `+faststart`;
- **flicker check** (`scripts/check_flicker.py`) — state transitions in `after` mode must snap instantly (no 8-frame crossfade or flicker), otherwise the render fails. Standalone command: `npx tsx src/cli.ts flicker <slug>`.

`build`, `timeline`, `render`, and `variant` automatically write `subtitles.srt`.

`render` runs Remotion with `--concurrency=8` by default (override with `--concurrency=N`) and prints phase timings: `[timings] <slug>: remotion=… master=… thumbnail=… srt=… flicker=… post=…`. Loudness measurement in the master uses `-vn` (without decoding video). Post phases (master, thumbnail, srt, flicker) run in parallel; Remotion receives a `.render-public` staging directory containing only `audio/<slug>` instead of all of `public/`; `check_flicker.py` checks transitions with a pool of 4 threads.

On Linux, `masterForYouTube` and `check_flicker.py` call system `ffmpeg`/`ffprobe` from `PATH` (Remotion’s bundled ffmpeg is stripped down and lacks the `format` filter), and `check_flicker.py` needs `numpy` in the Python interpreter from `venvPython()`. Remotion downloads Linux Chrome Headless Shell (`chrome-headless-shell`) automatically on the first render unless one is already cached (`npx remotion browser ensure` downloads it ahead of time).

## Per-slug isolation

All artifacts for one slug live in its own directories (path registry — `src/paths.ts`), so different slugs can run in parallel without sharing files:

| Artifact | Path |
|---|---|
| content, audio, manifests | `content/<slug>/`, `content/<slug>/audio/{raw,align,jobs}/` |
| timeline | `content/<slug>/timeline.json` |
| audio for rendering | `public/audio/<slug>/` |
| props for the main variant | `public/props/<slug>.json` |
| props for a voice variant | `public/props/<slug>/<label>.json` |
| output | `out/<slug>/`, variants — `out/<slug>/variants/<label>/` |
| Maven RED/GREEN | `runner/work/<slug>/red`, `runner/work/<slug>/green` |
| generation logs | `logs/<slug>/` |

`render <slug>` and `flicker <slug>` use `public/props/<slug>.json` by default (`--props` overrides it). Mutating commands (`fetch`, `generate`, `validate`, `voice`, `timeline`, `render`, `stress`, `build`, `variant`) take a lock at `content/<slug>/.lock`: a second run for the same slug fails with a clear error, and a stale lock from a dead process is reclaimed automatically. Cache, manifest, and props writes are atomic (temp + rename).

## Batch run (`batch`)

`batch` takes a list of slugs and runs `voice → timeline → render` for each, overlapping different slugs across resource lanes:

- **content** (one slug at a time) — `fetch`/`generate` for tasks without `script.json`, only with explicit `--generate`. Concurrent `opencode run` processes hang on this machine: with 2 simultaneous runs (same or different directories) processes do not finish within 40+ s (in one run one or both get stuck after `step_finish`, in another there are no events after `init`), while a single run takes ~9–11 s. Content generation therefore runs sequentially, without a separate parallelism flag;
- **gpu** (one slot per visible NVIDIA GPU) — the entire `voice` step (Qwen + Whisper), with the device assigned through `CUDA_VISIBLE_DEVICES`; slots are set with `--gpus 0,1` or discovered from `nvidia-smi`/`CUDA_VISIBLE_DEVICES`. Each slot starts a persistent `scripts/gpu_worker.py` worker that keeps Qwen loaded between slugs (and Whisper on GPUs with ≥15 GB); if the worker is unavailable, `voice` falls back to one-shot scripts;
- **timeline** — fast CPU step;
- **render** (1 by default) — full `render`, configured with `--render N`.

```bash
npx tsx src/cli.ts batch two-sum valid-parentheses   # ready tasks: voice → timeline → render
npx tsx src/cli.ts batch --slugs-file slugs.txt --dry-run
npx tsx src/cli.ts batch new-task --generate         # allow fetch/generate for a task without script.json
npx tsx src/cli.ts batch two-sum --force --render 1  # rebuild even if video.mp4 already exists
```

Rules: if `out/<slug>/video.mp4` already exists, the slug is skipped (use `--force` to rebuild); without `--generate`, a task without `content/<slug>/script.json` is skipped with a hint. An error in one slug does not abort the others (`--fail-fast` stops scheduling new stages). Stage logs live in `logs/<slug>/batch-<stage>-<stamp>.log`; a status and timing summary is printed at the end. When running `batch` on multiple GPUs, do not pin a hard `qwen.device`/`align.device` in `voice.json` (other than `cuda:0`): each slot sees a single GPU through `CUDA_VISIBLE_DEVICES`.

### Render benchmarks

Full `render two-sum` (12,490 frames, 416.3 s video; Remotion + audio master + thumbnail + flicker), Ryzen 7 5700X (8 cores/16 threads), 64 GB RAM:

| `--concurrency` | Wall time |
|---|---|
| 4 (before optimization) | 334.6 s |
| 8 (new default) | 293.7 s (−12.2%) |
| 12 | 292.0 s |

After adding `-vn` to loudness measurement and phase timers, a full `render two-sum` with `--concurrency=8` showed:

| Phase | Time |
|---|---|
| Remotion render | 239.5 s |
| audio master (two-pass loudnorm) | 22.0 s |
| thumbnail (`remotion still`) | 4.6 s |
| flicker | 1.7 s |
| srt | 0.0 s |

The sum of phases is ≈268 s; most of the time is the Remotion render itself.

After adding parallel post-processing and `public/` staging, a repeated full `render two-sum`: `remotion=265.0 s, master=24.4 s, thumbnail=5.9 s, srt=0.0 s, flicker=1.3 s, post=24.4 s`. Post phases took 24.4 s instead of the 31.6 s sum (~7 s saved), and copying `public/` dropped from 131 MB to 10.5 MB. Remotion time varies noticeably between full runs (239.5–265.0 s), so the main gain here is `post`.

**Remotion parameter tuning** — a 1,500-frame `two-sum` fragment (50 s video), 2 runs each:

| Variant | Wall, s (mean) | Size, MB |
|---|---|---|
| c8, `medium`, full public (131 MB) | 32.4 | 3.62 |
| c8, `veryfast`, full public | 33.1 | 3.42 |
| c8, `veryfast`, staging public (13 MB) | 30.5 | 3.42 |
| c8, `superfast`, staging public | 31.5 | 4.26 |
| c8, `if-possible` hw, `medium` | ~32 | 3.62 (hardware encoding is disabled with `--crf`) |

The `fast`/`faster`/`veryfast` presets differ within noise; `superfast` is not faster and is 18% larger, so there is no need to change the preset. `--public-dir` with only the current slug's audio saves ~2 s on the fragment (copying `public/` 131 MB → 13 MB) — implemented via the `.render-public` staging directory in `outDir`.

**Hardware encoding (NVENC)** — the same 1,500-frame fragment, staging public, `--hardware-acceleration=required` without `--crf` (Remotion disables NVENC with `--crf`) and with `--video-bitrate`:

| Mode | Wall, s | Encoding phase, s | Size, MB | VMAF vs libx264 CRF18 | SSIM |
|---|---|---|---|---|---|
| libx264 CRF18 | 36.0 | 0.86 | 3.62 | reference | reference |
| NVENC 500k | 33.2 | 0.82 | 3.42 | 96.56 | 0.9972 |
| NVENC 1M | 33.8 | 0.85 | 3.79 | 96.95 | 0.9987 |
| NVENC 2M | 33.2 | 0.86 | 4.49 | 97.09 | 0.9992 |
| NVENC 4M | 32.2 | 0.85 | 4.88 | 97.15 | 0.9993 |

Almost all time (~31–35 s out of 36) is spent rendering frames; the encoding phase itself takes less than 1 s with either encoder, and total wall time varies within noise. NVENC gives no practical speedup, requires dropping `--crf` for bitrate mode, and produces a larger file (or lower quality), so **we do not enable it** and stay with libx264 CRF18. VMAF/SSIM were computed against libx264 CRF18 on the same rendered frames — a relative comparison.

**Per-scene Remotion profiling** — each `two-sum` scene was rendered separately (c8, staging public); baseline for one frame is ~4.3 s, time per frame = (wall − 4.3 s) / frames:

| Scene | Frames | Wall, s | ms/frame |
|---|---|---|---|
| title | 330 | 10.7 | 19.4 |
| statement | 1248 | 32.1 | 22.3 |
| naive | 891 | 21.8 | 19.6 |
| idea | 1815 | 41.4 | 20.4 |
| invariant | 1227 | 30.7 | 21.5 |
| tests | 2004 | 47.8 | 21.7 |
| red | 522 | 16.1 | 22.6 |
| solution | 1437 | 36.0 | 22.1 |
| walkthrough | 1712 | 44.8 | 23.7 |
| green | 572 | 16.0 | 20.5 |
| summary | 732 | 20.4 | 22.0 |

Per-frame cost is nearly the same in every scene (19–24 ms/frame, average ~21.7 ms) — there is no heavy individual scene; the bottleneck is the shared Remotion/Chromium per-frame pipeline.

**Background and audio contribution** — 1,500-frame fragment, composition copies:

| Variant | Wall, s | Difference |
|---|---|---|
| baseline | 41.9 | — |
| without `<Background />` | 40.7 | ~−1.2 s (~3%) |
| without `<Audio>` | 39.8 | ~−2.1 s (~5%) |
| empty frame (flat) | 37.1 | ~−4.8 s (~11%) |

So ~89% of the time is fixed Chromium frame-capture overhead; content (background, 41 `<Audio>` tags, React scenes) adds only ~11%. **Renderer settings** on the same fragment: `default` 33.7 s; `--gl=angle` 35.3 s; `--gl=vulkan` 36.3 s; `--gl=swangle` 390 s; `--chrome-mode=chrome-for-testing` 181 s; `--jpeg-quality=50` 33.5 s — no improvements, so defaults stay. The real headroom in the Remotion stage is parallel renders (throughput) and, to a small extent, simplifying the background / replacing 41 `<Audio>` tags with one pre-mixed track (~5–8% of frame time).

**Two renders at once** (same fragment, staging public, `veryfast`):

| Mode | Wall for two renders, s | Effective per render, s |
|---|---|---|
| sequential (c8) | 60.9 | 30.5 |
| parallel c4 + c4 | 43.2 | 21.6 |
| parallel c8 + c8 | 39.0 | 19.5 |

Two simultaneous renders give throughput ×1.4–1.56 when the CPU is not saturated.

Full `batch --force` on `binary-search` + `best-time-to-buy-and-sell-stock` with cached narration (timeline + render only):

| Mode | `binary-search` | `best-time…` | Total batch wall |
|---|---:|---:|---:|
| `--render 1` | 288.8 s | 316.6 s | **10:06** (606 s) |
| `--render 2` | 356.7 s | 385.1 s | **6:28** (388 s) |

Each render becomes ~22–24% slower when run in parallel (CPU sharing), but total throughput grows ×1.56 and wall time drops by 36%. For `batch`, this is the `--render 2` option: on one GPU, a full `voice` (~5–5.5 min after batched Whisper) is almost enough for one render lane (~4.8–5.3 min), while cached narration or multiple GPUs make the second slot a clear win. The default `batch --render 1` is unchanged.

### Full control run

`batch palindrome-number single-number` without narration cache and without existing videos (16:37:04–16:52:59 UTC): wall **15:55** (955 s), sequential sum of stages 21:36 (1,296 s), overlapping `voice`/`render` saved **5:41 (26%)**.

| Slug | voice | timeline | render | Of which Qwen / Whisper |
|---|---:|---:|---:|---|
| palindrome-number | 288.1 s | 0.5 s | 340.1 s | Qwen 257.8 s (RTF 0.68) / Whisper 23.9 s |
| single-number | 378.1 s | 0.5 s | 289.0 s | Qwen 349.8 s (RTF 0.87) / Whisper 25.2 s |

The persistent worker reused Qwen: the second slug logged `LOADED … in 0.0s`; on the 12-GB GPU, Whisper was reloaded for every align (2.6 s). For `single-number`, all 6 Qwen batches ran at RTF 0.79–0.95 while `palindrome-number` was rendering in parallel (the first slug without rendering ran at 0.57–0.74): this looks like CPU contention between render and TTS and is a separate potential optimization (prioritize or limit render CPU during `voice`).

## Script schema

`script.json` is described by the zod schema in `src/schemas.ts`; authoring rules are in `docs/AUTHORING.md`, and a complete example is in `docs/example-script.json`.

Scene types:

- `title`, `statement`, `concept`, `diagram`, `tests`, `terminal`, `solution`, `summary` — LeetCode TDD breakdowns;
- `flow` — pipeline or step-by-step diagram (project videos, up to 8 stages);
- `compare` — two columns with a takeaway (for example, GPU vs CPU, YouTube quotas).

All visual elements reference segment ids through `atSegment`; `check` catches broken references, duplicate ids, and gaps in code blocks.

RED/GREEN terminal scenes do not store invented text: with `"auto": "red" | "green"`, lines are built from the real `validation.json` (test counts, failed method names, `BUILD SUCCESS`).

## Project videos (`kind: "project"`)

For presentations and project overviews without a LeetCode task (example: `content/project-overview`):

- set `"kind": "project"` in `script.json` and omit `number`/`difficulty`;
- optionally set `brand` (`badge`, `label`, `chip`, `repoUrl`) and per-scene `sectionLabel`;
- the title and header hide LeetCode labels; the title card shows `brand.repoUrl`;
- `src/package.ts` generates a regular description with chapters and a repository link;
- the commands are the same (`check`, `stress`, `voice`, `timeline`, `render`/`build`), but `fetch`, `generate`, and `validate` are not needed.

```bash
npx tsx src/cli.ts check project-overview
npx tsx src/cli.ts stress project-overview
npx tsx src/cli.ts build project-overview
```

## Layout debugging

```bash
npx tsx src/cli.ts render two-sum --frames=0-300 --concurrency=4   # → out/two-sum/preview.mp4
npm run studio -- --props=public/props/two-sum.json                 # Remotion Studio for the selected slug
npx tsx scripts/make-mock.ts                                        # mock timeline (4 s per segment) for scene previews → content/mock, public/props/mock.json
```

For more on scene types and authoring rules, see [`docs/AUTHORING.md`](AUTHORING.md).
