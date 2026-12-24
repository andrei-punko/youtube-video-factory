# Troubleshooting

Common platform, build, voice, and upload problems and their fixes. Setup steps are in [`SETUP_LINUX.md`](SETUP_LINUX.md) and [`SETUP_WINDOWS.md`](SETUP_WINDOWS.md); environment variables in [`ENV.md`](ENV.md).

## Toolchain

### `JDK 21 not found` or `validate` fails on `javac`

`validate` requires a full JDK 21 with `javac`, not a JRE. `findJdk()` checks `JDK_HOME`, then `JAVA_HOME`, then `~/.jdks/*21*`, then platform JDK folders (`/usr/lib/jvm` on Linux, `C:/Program Files/Java/jdk-21` and `C:/Program Files/Eclipse Adoptium/jdk-21` on Windows) and verifies `bin/javac`. Set `JDK_HOME`/`JAVA_HOME` to the JDK directory; on Linux install `openjdk-21-jdk`, not a JRE-only package. Also check `mvn -v` uses Java 21 and `mvn` is on `PATH`.

### ffmpeg / ffprobe errors or missing `format` filter

Install full system builds and make sure they are on `PATH`: audio mastering and `scripts/check_flicker.py` call system `ffmpeg`/`ffprobe`. Remotion’s bundled ffmpeg is built with `--disable-filters` and lacks the `format` filter used by the flicker check. On Linux use the distro package or a static build; on Windows use a full Gyan build or Chocolatey package.

### Render fails in the flicker check with a bad `VOICE_PYTHON`

If `VOICE_PYTHON` is a path (contains `/` or `\`), the flicker check verifies that the file exists; bare command names such as `python3` are resolved via `PATH`. Use an existing file path like `/usr/bin/python3` or `.venv/bin/python` (Linux) / `.venv\Scripts\python.exe` (Windows) if the command is not on `PATH`. See [`VOICE.md#python-environment`](VOICE.md#python-environment).

### `ModuleNotFoundError` for `numpy`, `silero-stress`, or Qwen/Whisper packages

Every full render runs `scripts/check_flicker.py`, which needs `numpy` in the Python interpreter returned by `venvPython()` — a working `.venv` is required even for render-only runs. `stress` needs `silero-stress`; `voice` needs the full package set. Install `requirements.txt` into the venv created on the same OS (see setup guides); do not copy a `.venv` or `node_modules/` between OSes.

### `npm ci` / native module errors after switching OS or machines

`node_modules/` contains platform-specific binaries (esbuild, Remotion compositor). Delete it and run `npm ci` on the current OS instead of copying it from another checkout.

## OpenCode generate

### SDK probe fails with `Model unavailable`

`npm run probe-sdk -- opencode-go/deepseek-v4.1-flash` fails with `Model unavailable` on SDK 2.6.7 for the Go subscription model (and the free model hits the free usage limit). This is expected — generation uses the pinned OpenCode CLI, not the SDK. See [`PIPELINE.md#opencode-cli-in-generate`](PIPELINE.md#opencode-cli-in-generate).

### OpenCode Go model is missing or `generate` cannot start

The CLI must be authenticated for OpenCode Go (or have `OPENCODE_API_KEY` set); otherwise the `opencode-go/...` provider is absent from `opencode models`. Check `opencode models` and re-check credentials. A non-`opencode-go/` model requires `OPENCODE_ALLOW_NON_GO=1` and may be billed pay-as-you-go (OpenCode Zen); see [`ENV.md#opencode-and-generation`](ENV.md#opencode-and-generation).

### Concurrent `opencode run` processes hang

Concurrent `opencode run` processes hang: with 2 simultaneous runs (same or different directories) processes do not finish within 40+ s (in one run one or both get stuck after `step_finish`, in another there are no events after `init`), while a single run takes ~9–11 s. `batch` therefore generates content sequentially in the `content` lane; run `generate` one task at a time.

### OpenCode CLI flags / `Unrecognized flag: --dir`

OpenCode v2 removed `--dir` from `run`; the generator passes no `--dir` and sets both `cwd` and `PWD` to the project root instead. Keep the pinned `@opencode/cli@2.6.7` and verify `generate` after any deliberate version change. Full behavior: [`PIPELINE.md#opencode-cli-in-generate`](PIPELINE.md#opencode-cli-in-generate).

## Voice and GPU

### CUDA is not available or VRAM is insufficient

Qwen GPU synthesis needs an NVIDIA CUDA GPU; **8 GB VRAM or more is recommended** (tested on RTX 3060 12 GB). Full GPU mode will not run on 3–4 GB VRAM. Qwen batches are automatically split in half down to one segment on VRAM shortage; `qwen.batchSize` is already `1` by default for pronunciation quality, so on VRAM shortage use `align.device: "cpu"` (slower) or Silero for narration. The persistent GPU worker unloads the second model on VRAM shortage and retries. GPU/CPU behavior: [`VOICE.md#models-and-environment`](VOICE.md#models-and-environment).

### Qwen/Whisper model not found

Run `npm run models:check` to see which folders/files are missing and `npm run models:download` to fetch them into `models/` with the expected names (`models/Qwen3-TTS-12Hz-1.7B-Base`, `models/Qwen3-TTS-12Hz-1.7B-CustomVoice`, `models/Qwen3-TTS-Tokenizer-12Hz`, `models/whisper-large-v3`). The download script needs the `.venv` created on the current OS; override the Whisper path with `WHISPER_MODEL`; Qwen paths are set in `voice.json`/voice configs.

### Second run for the same slug fails

Mutating commands take a lock at `content/<slug>/.lock`: a second run for the same slug fails with a clear error, while a stale lock from a dead process is reclaimed automatically. Different slugs are isolated and can run in parallel.

## Broker

### Broker does not start

- `broker is already running (pid …)` — one broker owns `logs/queue/broker.lock`; stop the other process. A lock left by a dead process is reclaimed automatically.
- `EADDRINUSE` — the dashboard/API port is busy (default 8787, or standalone `cli dashboard` is still running). Pick another `--port`; the broker refuses to start without its dashboard/API.
- Tasks queued while the broker was stopped stay in `logs/queue/pending/` (or `--queue-dir`/`PIPELINE_QUEUE_DIR`) and are picked up on the next start. Active tasks from a stopped/crashed broker return to `pending`; orphan stage processes are killed and malformed queue JSON moves to `failed/`.

Run `npx tsx src/cli.ts queue` to inspect pending/active tasks and counts; `--queue-dir <dir>` must match the broker's queue if it is not the default.

### Clear dashboard/queue history

Deleting task files under `content/`, `out/`, or `public/` does not remove dashboard rows: the dashboard is event-sourced from `logs/events.jsonl` and archived queue files in `logs/queue/` (`done/`, `failed/`, `cancelled/`). To remove a single failed or cancelled task from the dashboard (`Incomplete` section), click its red `delete` button (or call `POST /api/tasks/<id>/delete` while the broker is running): it deletes all files for that slug, purges its archived queue records, and appends a `task_deleted` tombstone that hides the slug's earlier history; no broker restart is needed. To reset all history, stop the broker first (`Ctrl+C` in the foreground; for a background process use `taskkill /PID <pid> /T /F` on Windows or `kill <pid>` on Linux), remove `logs/events.jsonl` and `logs/queue/` (or the whole `logs/` directory for a clean queue, which also drops pending/paused tasks and stage logs), then start the broker again with `npm start`. To wipe generated media/cache as well, delete `out/`, `public/`, `runner/work/`, `content/*/audio/`, `content/*/timeline.json`, and `content/*/.lock` while the broker is stopped; authored files under `content/<slug>/` (`script.json`, `Solution*.java`, `problem.json`, `statement.md`, `validation.json`) can stay. Note that `cancel` from the API/UI is destructive and also deletes `content/<slug>/`.

## YouTube

- **Linux OAuth fails with `EACCES` / cannot bind port 80:** set `YOUTUBE_OAUTH_PORT=8080` in `.env` and re-run `npm run youtube-auth`; on headless machines open the printed `AUTH_URL` manually. See [`YOUTUBE.md#connection-setup-env`](YOUTUBE.md#connection-setup-env).
- **`invalid_grant` / `Token has been expired or revoked`:** in Testing mode the refresh token lives ~7 days — run `npm run youtube-auth` again.
- **Lost tags, “Deleted video” playlist entries, stale read-after-write, quota limits, and other upload pitfalls:** see [`YOUTUBE.md#pitfalls-and-verified-rules`](YOUTUBE.md#pitfalls-and-verified-rules) and [`YOUTUBE.md#youtube-data-api-quota`](YOUTUBE.md#youtube-data-api-quota).
