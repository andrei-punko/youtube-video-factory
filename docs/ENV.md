# Environment variables

Reference for environment variables read by the pipeline and scripts. In bash set them inline (`NAME=value command`) or export them; in PowerShell use `$env:NAME = "value"`. Variables set in the process environment override values from `.env` (YouTube scripts only). For voice, `VOICE_CONFIG` selects the config file, and fields in the voice config (`qwen.device`, `align.device`) take precedence over `TTS_DEVICE`/`ALIGN_DEVICE`, which act as defaults when the field is not set.

## OpenCode and generation

| Variable | Default | Where / effect |
|---|---|---|
| `OPENCODE_MODEL` | `opencode-go/deepseek-v4.1-flash` | Model passed by `generate` (`GENERATION_MODEL` in `src/generate/opencode.ts`) and used by `npm run probe-sdk`. A model not starting with `opencode-go/` requires `OPENCODE_ALLOW_NON_GO=1`; see [`PIPELINE.md#opencode-cli-in-generate`](PIPELINE.md#opencode-cli-in-generate) |
| `OPENCODE_ALLOW_NON_GO` | unset | Set to `1` to allow a non-`opencode-go/` model (otherwise the generator throws before starting OpenCode: pay-as-you-go billing warning) |
| `OPENCODE_API_KEY` | unset | Alternative to CLI authentication for OpenCode Go; without credentials the provider is absent from `opencode models` |
| `OPENCODE_TIMEOUT_MS` | `1800000` (30 min) | Timeout for a single `opencode run` call in `generate`; on expiry the process is killed and a clear error is raised |

## Voice and alignment

| Variable | Default | Where / effect |
|---|---|---|
| `VOICE_CONFIG` | `voice.json` | Voice config used by `voice`/`build`/`variant` when `--config` is not passed (for example `voice.local.json`); see [`VOICE.md#active-voice`](VOICE.md#active-voice) |
| `VOICE_PYTHON` | `.venv` interpreter | Overrides the Python interpreter used by workers and checks. May be a real file path or a bare command name on `PATH` (for example `python3`); see [`VOICE.md#python-environment`](VOICE.md#python-environment) |
| `VOICE_FINALIZE_CONCURRENCY` | `6` | Parallel pool for publishing WAV segments and `ffprobe` per segment |
| `VOICE_WORKER_TIMEOUT_MS` | 90 minutes (`5400000`); minimum 1 minute | Timeout for requests to the persistent GPU worker (`scripts/gpu_worker.py`); on timeout the step fails instead of starting a parallel one-shot model on the same GPU |
| `VOICE_WORKER_URL` | unset (internal) | Set by `batch`/the broker scheduler for a GPU worker; normally not set manually |
| `GPU_WORKER_KEEP_WHISPER` | `auto` | `auto` — keep Whisper only on GPUs ≥15 GB; `always` / `never` override the persistent worker behavior |
| `GPU_WORKER_IDLE_TIMEOUT_SEC` | `60` | Unload Qwen and Whisper from VRAM after this many seconds without `/tts` or `/align` requests; `0` disables. The worker stays ready and reloads models on the next request |
| `GPU_WORKER_START_TIMEOUT_MS` | `90000` | How long `batch`/the broker waits for `WORKER_READY` from a GPU worker before falling back to one-shot scripts |
| `TTS_DEVICE` | `cuda:0` | Default Qwen device when `qwen.device` is not set in the voice config |
| `ALIGN_DEVICE` | Qwen device (`TTS_DEVICE` or `qwen.device`) | Default faster-whisper device when `align.device` is not set |
| `CUDA_VISIBLE_DEVICES` | all visible GPUs | Standard CUDA visibility; `batch` assigns one GPU per slot. Inside a process `cuda:0` is the assigned GPU |
| `WHISPER_MODEL` | `models/whisper-large-v3` | faster-whisper model directory used for alignment |
| `ALIGN_MODE` | `auto` | `auto` — batched alignment with per-segment fallback; `batched` or `per-segment` force a mode |
| `ALIGN_BATCH_SIZE` | `8` | Clips per batched decode call in `scripts/align_whisper.py` |
| `PIPELINE_QUEUE_DIR` | `logs/queue` | Broker queue root (`pending`, `active`, `paused`, `cancel`, `done`, `failed`, `cancelled`, `broker.lock`); also settable with `--queue-dir` |

## Rendering and broker

| Variable | Default | Where / effect |
|---|---|---|
| `RENDER_CONCURRENCY` | auto in broker: `min(8, max(1, floor((cpus - 1) / renderSlots)))`; `8` for direct `cli render` | Remotion frame workers per render. Broker precedence: `--render-concurrency` → env → auto; direct `cli render` precedence: `--concurrency` → env → 8. The broker passes the resolved value to render stages |
| `PIPELINE_BROKER_PORT` | `8787` | Default HTTP port used by `cli submit`/`queue`/`pause`/`resume`/`cancel` when `--port` is not passed |

Internal event-journal variables (`PIPELINE_BATCH_ID`, `PIPELINE_TASK_ID`, `PIPELINE_EVENTS_FILE`) are set by the orchestrator for stage subprocesses and normally should not be set manually.

## Timeline

| Variable | Default | Where / effect |
|---|---|---|
| `TYPE_LEAD_MS` | `500` | Code typing starts this many milliseconds before the narration segment (`src/timeline/build.ts`); see [`RULES.md#visuals-timing-and-tracing`](RULES.md#visuals-timing-and-tracing) |
| `TYPE_END_FRACTION` | `0.93` | Typing target finishes at this fraction of the segment duration |

## Toolchain discovery

| Variable | Default | Where / effect |
|---|---|---|
| `JDK_HOME` | unset | First candidate for `findJdk()`; must contain `bin/javac` |
| `JAVA_HOME` | unset | Second candidate for `findJdk()`; a JRE-only install fails `validate` |
| `VIRTUAL_ENV` | unset | Fallback virtualenv directory used by `venvPython()` if `.venv` is not at the repository root |
| `PATH` | system | Must contain `mvn`, `ffmpeg`, and `ffprobe`; see the OS setup guides |

## YouTube

Read by `scripts/youtube/*` from `.env` (template: `.env.example`); process `YOUTUBE_*` variables override the file. Channel branding/defaults live in `channel.config.json` (the repository ships the author's config; neutral template: `channel.config.example.json`). See [`YOUTUBE.md`](YOUTUBE.md).

| Variable | Default | Description |
|---|---|---|
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` | — | OAuth 2.0 Desktop client from Google Cloud Console (YouTube Data API v3 enabled) |
| `YOUTUBE_REFRESH_TOKEN` | — | Long-lived refresh token issued by `npm run youtube-auth` |
| `YOUTUBE_PLAYLIST_ID` | — (empty in `.env.example`) | Playlist to add videos to (for example `PL...`); empty means skip playlist insertion; override with `--playlist=` or disable with `--no-playlist` |
| `YOUTUBE_CATEGORY_ID` | `28` | YouTube category (Science & Technology) |
| `YOUTUBE_LANGUAGE` | `ru` | Video/subtitle language |
| `YOUTUBE_PRIVACY` | `private` | Privacy of a new video |
| `YOUTUBE_CAPTION_NAME` | `Русский` | Display name of the subtitle track |
| `YOUTUBE_OAUTH_PORT` | `80` | Loopback server port for `youtube-auth`; binds only `127.0.0.1` (`redirect_uri = http://127.0.0.1:<port>`). On Linux a non-root user cannot bind port 80 — set e.g. `8080` |
| `YOUTUBE_TOKEN_URI` | `https://oauth2.googleapis.com/token` | OAuth token endpoint |
| `YOUTUBE_ENV_FILE` | `.env` at the repository root | Path to another `.env` file |
