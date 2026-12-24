# Pipeline and video build

Pipeline steps, OpenCode CLI integration, script schema, project mode, and post-render checks. For the quick start and project overview, see the root [`README.md`](../README.md). Setup instructions: [`SETUP_LINUX.md`](SETUP_LINUX.md), [`SETUP_WINDOWS.md`](SETUP_WINDOWS.md). Measurements: [`BENCHMARKS.md`](BENCHMARKS.md).

## Pipeline steps

| Step | Code | Result |
|---|---|---|
| `fetch` | `src/fetch/leetcode.ts` | LeetCode GraphQL → `content/<slug>/problem.json`, `statement.md` |
| `generate` | `src/generate/opencode.ts`, `docs/AUTHORING.md` | headless `opencode run` (model from OpenCode) → `script.json`, `Solution.java`, `SolutionTest.java`; then `check` + `validate`, with up to 3 fix iterations in the same session on errors |
| `validate` | `src/validate/java.ts` | Maven project `runner/` (JUnit 5, Java 21): stub from the LeetCode signature (`UnsupportedOperationException`) → RED, solution → GREEN; full output and summary in `validation.json` |
| `voice` | `src/voice/tts.ts`, `scripts/tts_qwen.py` / `scripts/tts_silero_batch.py`, `scripts/align_whisper.py` | `content/<slug>/audio/manifest.json`: published WAV file, duration, and word timestamps for each segment; cache keyed by hash (engine, active voice config including `batchSize`, normalized text) |
| `timeline` | `src/timeline/build.ts` | scene durations from audio, `atFrame` references to segments, Shiki Java tokens, `public/props/<slug>.json`, `content/<slug>/timeline.json`, `subtitles.srt` for YouTube |
| `render` | `remotion/`, `src/cli.ts` | Remotion: 10 scene types (including `flow` and `compare`), typed code with highlighting, array/HashMap/set/stack/tree diagrams, terminal; MP4 + thumbnail + `subtitles.srt`; burned-in subtitles are off by default |
| `variant` | `src/cli.ts`, `voices/*.json` | full pipeline for one voice: separate manifest, props, `out/<slug>/variants/<label>/video.mp4` |
| `batch` | `src/batch.ts` | multiple slugs in resource lanes (`content`/`gpu`/`timeline`/`render`): overlaps rendering one slug with narration for another, writes a summary and stage logs |

## Platform prerequisites

Install tools per OS: [`SETUP_LINUX.md`](SETUP_LINUX.md) or [`SETUP_WINDOWS.md`](SETUP_WINDOWS.md). Short summary:

- `generate` uses the pinned OpenCode CLI installed by `npm ci`; see [OpenCode CLI in `generate`](#opencode-cli-in-generate).
- `validate` needs a **JDK 21 with `javac`** (discovered via `JDK_HOME`, `JAVA_HOME`, `~/.jdks/*21*`, platform JDK folders; a JRE-only install fails) and `mvn` on `PATH`.
- `voice` and `stress` need a Python 3.12 `.venv` created on the same OS with the packages from that OS’s setup guide, plus system `ffmpeg`/`ffprobe` on `PATH` for alignment and audio probing. Models and environment details: [`VOICE.md`](VOICE.md#models-and-environment).
- Environment variables: [`ENV.md`](ENV.md). Common failures: [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md).

## OpenCode CLI in `generate`

`generate` uses OpenCode CLI **v2.6.7**, pinned as the exact project dependency `@opencode/cli@2.6.7` in `package.json` and `package-lock.json`. `npm ci` installs the platform binary into `node_modules/@opencode/cli/bin/opencode.exe` on both Windows and Linux; the generator prefers that local binary and falls back to a global `opencode` on `PATH` only if the local package is missing. No global install is needed for `generate`.

`src/generate/opencode.ts` invokes:

```bash
opencode run --format json --auto -m <model>
```

with both `cwd` and `PWD` set to the project root, because OpenCode v2 resolves the workspace from `$PWD` (not only from the process working directory). No `--dir` flag is passed: OpenCode v2 removed `--dir` from `run` (the official v2 docs at <https://opencode.ai/docs/cli/commands/> no longer list it; v2.6.7 fails with `Unrecognized flag: --dir in command opencode run`). With `cwd`/`PWD` set, v2 opens the project root. The generator depends on these flags and the JSON event schema (`sessionID`, `text`, `step_finish`).

**Tested baseline:** OpenCode CLI **v2.6.7** on Windows and Linux. Upgrade `@opencode/cli` deliberately by changing the exact version in `package.json`, running `npm install`, and verifying `generate`; keeping `2.6.7` in `package.json`/`package-lock.json` reproduces the tested setup.

The CLI must be authenticated for OpenCode Go (or have `OPENCODE_API_KEY` set) so the `opencode-go/...` model is available; without credentials the provider is absent from `opencode models`.

**Model and billing.** The repository root contains `opencode.json` with `"model": "opencode-go/deepseek-v4.1-flash"` — the default model for any `opencode run` in this directory, tied to the OpenCode Go subscription. The generator also passes `-m opencode-go/deepseek-v4.1-flash` explicitly (`GENERATION_MODEL` in `src/generate/opencode.ts`) and logs the model. It can only be overridden deliberately via `OPENCODE_MODEL`; if the model does not start with `opencode-go/`, the generator refuses to run (pay-as-you-go OpenCode Zen billing warning) unless `OPENCODE_ALLOW_NON_GO=1` is set. The `cost` field in events is an estimate based on the model price list, not confirmation of a charge; actual charges are in OpenCode billing.

The V2 SDK (`@opencode/sdk` 2.6.7) from Node still fails with `Model unavailable: opencode-go/deepseek-v4.1-flash` for the Go subscription model (and the free model hits the free usage limit), so generation goes through the CLI (the same OpenCode). Reproduce the SDK check with `npm run probe-sdk -- opencode-go/deepseek-v4.1-flash`.

## Post-render checks

Every full render (`render`, `build`, `variant` — including voice variants) runs:

- **audio master** — two-pass loudnorm to −16 LUFS, TP ≤ −1.5 dBTP, video stream copied, AAC 192k 48k stereo, `+faststart`;
- **flicker check** (`scripts/check_flicker.py`) — state transitions in `after` mode must snap instantly (no 8-frame crossfade or flicker), otherwise the render fails. Standalone command: `npx tsx src/cli.ts flicker <slug>`.

`build`, `timeline`, `render`, and `variant` automatically write `subtitles.srt`.

`render` runs Remotion with `--concurrency=8` by default for direct CLI runs (override with `--concurrency=N`). Broker render stages instead receive `RENDER_CONCURRENCY` from `--render-concurrency N`, the `RENDER_CONCURRENCY` env, or auto (`min(8, max(1, floor((cpus - 1) / renderSlots)))` — about 5 per render for 3 slots on 16 logical CPUs). Render prints phase timings: `[timings] <slug>: remotion=… master=… thumbnail=… srt=… flicker=… post=…`. Loudness measurement in the master uses `-vn` (without decoding video). Post phases (master, thumbnail, srt, flicker) run in parallel; Remotion receives a `.render-public` staging directory containing only `audio/<slug>` instead of all of `public/`; `check_flicker.py` checks transitions with a pool of 4 threads. On success, the `.video.partial-*.mp4` file is renamed over `video.mp4` (retrying transient Windows `EPERM`/`EBUSY` locks), and `/video/<slug>` streams byte ranges from memory so an open video tab does not hold the file locked.

Audio mastering and `check_flicker.py` call system `ffmpeg`/`ffprobe` from `PATH` (Remotion’s bundled ffmpeg is stripped down and lacks the `format` filter), and `check_flicker.py` needs `numpy` in the Python interpreter from `venvPython()`. Remotion downloads Chrome Headless Shell automatically on the first render unless one is already cached (`npx remotion browser ensure` downloads it ahead of time).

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

`render <slug>` and `flicker <slug>` use `public/props/<slug>.json` by default (`--props` overrides it). Mutating commands (`fetch`, `generate`, `validate`, `voice`, `timeline`, `render`, `stress`, `build`, `variant`) take a lock at `content/<slug>/.lock`: a second run for the same slug fails with a clear error, and a stale lock from a dead process is reclaimed automatically. Cache, manifest, and props writes are atomic (temp + rename with retry for transient Windows `EPERM`/`EBUSY` locks).

## Batch run

`batch` takes a list of slugs and runs `voice → timeline → render` for each, overlapping different slugs across resource lanes:

- **content** (one slug at a time) — `fetch`/`generate` for tasks without `script.json`, only with explicit `--generate`. Concurrent `opencode run` processes hang, so content generation runs sequentially without a separate parallelism flag (see [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md#opencode-generate));
- **gpu** (one slot per visible NVIDIA GPU) — the entire `voice` step (Qwen + Whisper), with the device assigned through `CUDA_VISIBLE_DEVICES`; slots are set with `--gpus 0,1` or discovered from `nvidia-smi`/`CUDA_VISIBLE_DEVICES`. Each slot starts a persistent `scripts/gpu_worker.py` worker that keeps Qwen loaded between slugs while active (and Whisper on GPUs with ≥15 GB); after 60 s without `/tts` or `/align` requests it unloads Qwen and Whisper (`GPU_WORKER_IDLE_TIMEOUT_SEC`, default `60`, `0` disables) and reloads them on the next request; if the worker is unavailable, `voice` falls back to one-shot scripts;
- **timeline** — fast CPU step;
- **render** (1 by default) — full `render`, configured with `--render N`.

```bash
npx tsx src/cli.ts batch two-sum valid-parentheses   # ready tasks: voice → timeline → render
npx tsx src/cli.ts batch --slugs-file slugs.txt --dry-run
npx tsx src/cli.ts batch new-task --generate         # allow fetch/generate for a task without script.json
npx tsx src/cli.ts batch two-sum --force --render 1  # rebuild even if video.mp4 already exists
```

Rules: if `out/<slug>/video.mp4` already exists, the slug is skipped (use `--force` to rebuild); without `--generate`, a task without `content/<slug>/script.json` is skipped with a hint; if `validation.json` is missing or stale (hash of `Solution.java`/`SolutionTest.java`/`problem.json` changed; legacy files without `inputsHash` use mtime), `batch` runs `validate` before voice/timeline/render. An error in one slug does not abort the others (`--fail-fast` stops scheduling new stages). Stage logs live in `logs/<slug>/batch-<stage>-<stamp>.log`; a status and timing summary is printed at the end. When running `batch` on multiple GPUs, do not pin a hard `qwen.device`/`align.device` in `voice.json` (other than `cuda:0`): each slot sees a single GPU through `CUDA_VISIBLE_DEVICES`. Benchmarks: [`BENCHMARKS.md#batch`](BENCHMARKS.md#batch).

## Broker run

`broker` is a persistent process that owns the queue, scheduler, GPU workers, and dashboard/API. New tasks arrive through the queue and are picked up without restarting the process. For everyday startup use the root launcher `npm start` (`node start.mjs`): it runs the broker on port `8787` with `--render 3` and auto render concurrency (env `RENDER_CONCURRENCY` or `--render-concurrency` overrides it; any extra arguments are forwarded).

```bash
npm start                                  # root launcher: broker --port 8787 --render 3 (auto concurrency)
npx tsx src/cli.ts broker --port 8787 --render 1
npx tsx src/cli.ts submit valid-parentheses --generate --force
npx tsx src/cli.ts submit two-sum --force
npx tsx src/cli.ts queue
npx tsx src/cli.ts pause <taskId>
npx tsx src/cli.ts resume <taskId>
npx tsx src/cli.ts cancel <taskId>
```

- **Submit a task:** `<slug>` is a **LeetCode title slug** (for example `two-sum`, `valid-parentheses`). For a new task with no `content/<slug>/script.json`, pass `--generate`: the broker runs `fetch → generate → validate → voice → timeline → render` (starting with `fetch` when `problem.json` is absent). Without `--generate`, a task missing `script.json` is archived as skipped; with `--force`, an existing `out/<slug>/video.mp4` is rebuilt. `submit` writes directly to the file queue (`logs/queue/pending/<taskId>.json`), so it works while the broker is running (picked up on the next tick) or before it starts; the HTTP equivalent is `POST /api/tasks` with `{"slug":"valid-parentheses","options":{"force":true,"generate":true}}`.
- **Dashboard/API** starts together with the broker on `127.0.0.1:8787` (`--port`, `0` picks a random port): `GET /` swimlane, `GET /api/status`, `GET /api/queue`, `POST /api/tasks`, `GET /api/tasks/<id>`, `POST /api/tasks/<id>/pause`, `POST /api/tasks/<id>/resume`, `POST /api/tasks/<id>/cancel`, `POST /api/tasks/<id>/delete` (failed/cancelled tasks only), `GET /health`. `cli dashboard` remains a read-only viewer and returns `503` for task mutations.
- **Start and stop:** start in the foreground with `npm start` (or a direct `broker` command above) and stop gracefully with `Ctrl+C` (`SIGINT`/`SIGTERM`): scheduling stops, active stage trees are killed, active tasks return to `pending/`, and the persistent GPU worker exits, freeing VRAM. For a background broker on Windows, find its PID in the startup line/dashboard (`[broker] ... pid <pid>`) and run `taskkill /PID <pid> /T /F`; on Linux send `SIGTERM`/`SIGKILL` to that PID.
- **Clear history:** dashboard rows come from `logs/events.jsonl`; task counts/archives come from `logs/queue/{done,failed,cancelled}` and stage logs from `logs/<slug>`. Stop the broker first, then either remove `logs/events.jsonl` plus the archived queue dirs (`rm -rf logs/queue/done logs/queue/failed logs/queue/cancelled`; PowerShell: `Remove-Item -Recurse -Force ...`) to keep caches/outputs, or remove all of `logs/` to also drop pending/paused tasks and stage logs. Failed and cancelled archived tasks (`failed/`, `cancelled/`) can be removed individually from the dashboard with the red `delete` button (or `POST /api/tasks/<id>/delete`), which deletes all files for the slug and its archived queue records without stopping the broker; see **Delete failed or cancelled task** below. Changing/deleting files under `content/`, `out/`, `public/` alone does **not** remove dashboard rows. For a completely clean content/cache rebuild, stop the broker and remove `logs/`, `out/`, `public/`, `runner/work/`, `content/*/audio/`, `content/*/timeline.json`, and `content/*/.lock` (keep authored `content/<slug>/{script.json,Solution*.java,problem.json,statement.md,validation.json}`); destructive `cancel` is separate and also deletes `content/<slug>/`.
- **Queue** lives in `logs/queue/` (override with `--queue-dir` or `PIPELINE_QUEUE_DIR`): `pending/`, `active/`, `paused/`, `cancel/`, `done/`, `failed/`, `cancelled/`. A pending task can also be dropped directly as `pending/<taskId>.json`.
- **Task JSON:** `{ "slug": "two-sum", "options": { "force": false, "generate": false }, "priority": 0 }` (`id`/`submittedAt` optional; `priority` is reserved in the schema — broker ordering is derived from cached voice progress). At most one pending/active/paused task per slug; finished tasks can be resubmitted.
- **Scheduling** uses the same lanes as `batch`: content 1, one GPU slot per visible GPU (persistent `gpu_worker.py` stays loaded across tasks while active and unloads Qwen/Whisper after 60 s idle — see [`ENV.md`](ENV.md#voice-and-alignment); speaker/instruction changes do not reload the model), timeline up to 2, render slots from `--render N` (each with Remotion concurrency from `--render-concurrency`/`RENDER_CONCURRENCY`/auto; see [`ENV.md`](ENV.md) and [`#post-render-checks`](#post-render-checks)). Among pending tasks the broker picks the one with more cached voice progress first (cached raw TTS segments / script segments, FIFO on ties), so resumed work finishes sooner. If a higher-progress task becomes pending while a lower-progress `voice` stage is running, the broker preempts that voice stage: the interrupted task returns to queued (cache kept, not cancelled) and the higher-progress task continues first. A skipped task (existing `video.mp4` without `force`, or missing `script.json` without `generate`) is archived in `done/` with `result.status: "skipped"`.
- **Pause and resume:** `pause` moves a pending/queued task to `paused/`; pausing a running stage aborts its process (`stage_paused`, cache and progress kept) and moves the task to `paused/`. `paused/` survives broker restarts and paused tasks do not occupy scheduler lanes or take part in priority/preemption. `resume` returns the task to `pending/` with the `resumeStages` snapshot (stages still left when paused): the broker skips stages already completed before the pause and continues from the interrupted stage. That stage reruns (reusing its cache where available, e.g. `voice` synthesizes only missing segments), so pausing during `render` resumes directly in `render` without re-running `voice`/`timeline`. There is no retry endpoint: `done`/`skipped` tasks have no task action, while failed and cancelled tasks only have the destructive delete action (rebuild via `cli submit <slug> --force`).
- **Stop and recovery:** SIGINT/SIGTERM stops scheduling, kills active stage trees, and moves `active/*.json` back to `pending/` (nothing is lost; caches and slug locks are reused). On an abrupt crash, the next broker start recovers active tasks the same way, kills orphan processes recorded in runtime/lock metadata, honors pending cancel markers, and fails malformed queue files. A single `broker.lock` prevents two brokers from sharing a queue.
- **Cancel:** stops the task, waits for its processes to exit, deletes everything for the slug (`content/<slug>/`, `out/<slug>/`, `public/audio/<slug>/`, `public/props/<slug>.json`, `public/props/<slug>/`, `runner/work/<slug>/`, `logs/<slug>/`), and only then archives it in `cancelled/` (`reason: "cancelled by user"`, `filesDeleted: true`, `deletedAt`, `deletedPaths`). The cancelled queue record and `logs/events.jsonl` history are kept for audit. Finished tasks return `409` on cancel.
- **Delete failed or cancelled task:** the dashboard shows a `delete` button on rows with `status: "failed"` or `"cancelled"` (`POST /api/tasks/<id>/delete`). It is a destructive cleanup for the slug: refuses other states or busy/newer tasks (`409`), deletes the same per-slug files as cancel, purges all archived `done`/`failed`/`cancelled` queue records for that slug, and appends a `task_deleted` tombstone event so `status`/dashboard hide the slug's history (including earlier rows) while a later `submit` for that slug starts fresh. The event journal stays append-only; there is no undo.
- **Events/status:** one long-lived `broker-<timestamp>` batch appears in `logs/events.jsonl`; jobs are added via `job_planned` as tasks arrive and keyed by `taskId`. Stage events include `stage_paused`; deleting a failed or cancelled task records `task_deleted`. The dashboard shows one row per video slug (newest state across restarted batches, so historical retries/cancellations do not duplicate rows and bar counts match the list): running jobs with more completed stages first, then queued and paused jobs, then `failed`/`skipped`/`cancelled`/`stale` under «Incomplete», and `done` at the bottom under «Completed». Its lower utilization block has one lane per step in execution order, linear time axis, and a persistent `sub-steps` toggle (compact by default): expanded mode groups sub-step lanes such as `voice · tts/whisper/finalize` and render phases, with `gpu`/`cpu` resource labels and stage-colored bars (the same colors in compact and expanded modes), and overlapping parallel intervals stacked as separate vertical tracks; it draws all batches in `logs/events.jsonl` (including earlier broker runs/restarts), so completed stages like `generate` remain visible. Each job row's side panel shows the cumulative total time (`⏱ total`) across all stages and attempts for that slug, including the live elapsed time of a running stage.

`batch` remains the one-shot adapter over the same scheduler engine (`voice → timeline → render` plus optional `validate`/`generate`), useful for scripts and one-off runs.

## Script schema

`script.json` is described by the zod schema in `src/schemas.ts`; authoring rules are in [`RULES.md`](RULES.md) and [`AUTHORING.md`](AUTHORING.md), and a complete example is in `docs/example-script.json`.

Scene types:

- `title`, `statement`, `concept`, `diagram`, `tests`, `terminal`, `solution`, `summary` — LeetCode TDD breakdowns;
- `flow` — pipeline or step-by-step diagram (project videos, up to 8 stages);
- `compare` — two columns with a takeaway (for example, GPU vs CPU, YouTube quotas).

All visual elements reference segment ids through `atSegment`; `check` catches broken references, duplicate ids, and gaps in code blocks.

RED/GREEN terminal scenes do not store invented test results: with `"auto": "red" | "green"`, lines are built from the real `validation.json` (test counts, failed method names, exception lines, `BUILD SUCCESS`/`BUILD FAILED`). Per-test results are parsed from Maven Surefire XML (`target/surefire-reports/TEST-*.xml`) into `red.tests`/`green.tests`; older `validation.json` files without that field fall back to parsing the Maven stdout. The console look is Gradle-style (`> Task :test`, `SolutionTest > method() FAILED`, `command` shown as `gradle test --tests SolutionTest`), while the test harness itself is Maven/JUnit; no build duration is shown.

## Project videos

For presentations and project overviews without a LeetCode task (example: `content/project-overview`):

- set `"kind": "project"` in `script.json` and omit `number`/`difficulty`;
- optionally set `brand` (`badge`, `label`, `chip`, `repoUrl`) and per-scene `sectionLabel`;
- the title and header hide LeetCode labels; the title card shows `brand.repoUrl`;
- `src/package.ts` generates `description.md` and structured `metadata.json` (YouTube title/description/tags) from `title`/`titleRu`/`tags` with chapters and (when `brand.repoUrl` is set) a repository link;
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

For scene types and authoring instructions, see [`AUTHORING.md`](AUTHORING.md); normative content rules are in [`RULES.md`](RULES.md).
