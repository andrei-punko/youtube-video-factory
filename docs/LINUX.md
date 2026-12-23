# Linux setup and notes

Linux is supported for the whole local pipeline (tests, validation, narration, timeline, render). GitHub Actions runs unit tests on Ubuntu and Windows; full `validate`, `voice`, and `render` are run manually.

Verified on Ubuntu 24.04: Node.js 24.24, Python 3.12.3, OpenJDK/Temurin 21.0.13.1, Maven 3.8.7, static ffmpeg 7.0.2, NVIDIA RTX 3060 12 GB.

## Install per OS

`node_modules/` and `.venv/` contain platform-specific binaries and are gitignored — do not copy them from a Windows checkout.

- Linux Python venv interpreter: `.venv/bin/python`; Windows: `.venv\Scripts\python.exe`.
- `npm ci` installs Linux native packages (`esbuild`, Remotion compositor) and the Linux Chrome Headless Shell is downloaded separately on first render.

## System packages (Ubuntu/Debian example)

```bash
# ffmpeg/ffprobe, JDK 21 (JDK, not JRE), Maven, Python 3.12 + venv
sudo apt update
sudo apt install -y curl git ffmpeg openjdk-21-jdk maven python3.12 python3.12-venv
```

- **Java:** install `openjdk-21-jdk`, not a JRE-only package. `validate` requires `javac`: `findJdk()` checks `JDK_HOME`, `JAVA_HOME`, `~/.jdks/*21*`, `/usr/lib/jvm/*21*` and verifies `bin/javac`. A portable JDK tarball works via `JDK_HOME=/opt/jdk-21`.
- **ffmpeg / ffprobe:** must be full builds on `PATH`. `masterForYouTube` and `scripts/check_flicker.py` call `ffmpeg`/`ffprobe` from `PATH`; Remotion’s bundled ffmpeg is built with `--disable-filters` and lacks the `format` filter used by `check_flicker.py`. A static build also works.

## Node.js 24+

```bash
# NodeSource; nvm or the official tarball also work
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node --version      # v24+
npm ci
npm run typecheck
npm test
```

## Python virtualenv

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install torch==2.11.0+cu128 torchaudio==2.11.0+cu128 \
  --index-url https://download.pytorch.org/whl/cu128 --extra-index-url https://pypi.org/simple
.venv/bin/python -m pip install -r requirements.txt
```

The remaining pinned packages live in [`requirements.txt`](../requirements.txt).

- **CUDA/driver:** `nvidia-smi` must work on a GPU machine. The `cu128` torch wheel bundles CUDA/cuDNN libraries; only the NVIDIA driver is required from the system. CPU-only machines can install the CPU torch wheel instead and set `align.device: "cpu"` (or use `edge-tts`/Silero).
- **`VOICE_PYTHON`:** overrides interpreter detection; use an existing executable path when the venv is not at `.venv` (for example `VOICE_PYTHON=/opt/yvf-venv/bin/python`). `render`’s flicker check validates the path with `existsSync()`, so a bare command name such as `VOICE_PYTHON=python3` works for worker spawns but fails the render flicker check — use `/usr/bin/python3` or `.venv/bin/python`.
- **Render-only / check dependencies:** `check_flicker.py` (run by every full render) needs `numpy` in the interpreter returned by `venvPython()`, so a Python environment is needed even for render-only runs. `stress` needs `silero-stress`; `voice` needs the full package set above.

## OpenCode CLI (`generate`)

`generate` uses OpenCode CLI **v2.6.7**, pinned as the exact project dependency `@opencode/cli@2.6.7` in `package.json` and `package-lock.json`. `npm ci` installs the platform binary into `node_modules/@opencode/cli/bin/opencode.exe` on both Windows and Linux; the generator prefers that local binary and falls back to a global `opencode` on `PATH` only if the local package is missing. No global install is needed for `generate`.

**Tested baseline:** OpenCode CLI **v2.6.7** on Windows and Linux. `generate` depends on the `opencode run --format json --auto` flags and JSON event schema (`sessionID`, `text`, `step_finish`). Upgrade `@opencode/cli` deliberately by changing the exact version in `package.json`, running `npm install`, and verifying `generate`; keeping `2.6.7` in `package.json`/`package-lock.json` reproduces the tested setup.

For interactive CLI use outside this project, install the same version globally if desired:

```bash
npm install -g @opencode/cli@2.6.7                                      # Linux
curl -fsSL https://opencode.ai/v2/install | bash -s -- --version 2.6.7  # Windows (Git Bash)
```

`src/generate/opencode.ts` invokes:

```bash
opencode run --format json --auto -m <model>
```

with both `cwd` and `PWD` set to the project root, because OpenCode v2 resolves the workspace from `$PWD` (not only from the process working directory). No `--dir` flag is passed: OpenCode v2 removed `--dir` from `run` (the official v2 docs at <https://opencode.ai/docs/cli/commands/> no longer list it; v2.6.7 fails with `Unrecognized flag: --dir in command opencode run`). With `cwd`/`PWD` set, v2 opens the project root.

The embedded SDK probe (`npm run probe-sdk -- opencode-go/deepseek-v4.1-flash`) still fails with `Model unavailable` on SDK 2.6.7 while the CLI works, so keep generation on the CLI.

The CLI must be authenticated for OpenCode Go (or have `OPENCODE_API_KEY` set) so the `opencode-go/...` model is available; without credentials the provider is absent from `opencode models`. Billing/model details are in the root README.

## Remotion and render

- The first render downloads Chrome Headless Shell for Linux (~102 MB) into `node_modules/.remotion`; no system Chrome is required. Pre-download with `npx remotion browser ensure`.
- Every full render runs audio mastering, thumbnail, subtitles, and the flicker check. This requires full system `ffmpeg`/`ffprobe` and a Python with `numpy` (see above).
- Verified on Linux: `render two-sum` (12,490 frames, 1920×1080@30, H.264 + AAC, loudnorm master, thumbnail, subtitles, flicker check OK).

## YouTube OAuth

See [`YOUTUBE.md`](YOUTUBE.md). On Linux, binding the default OAuth port `80` requires root; for a regular user set `YOUTUBE_OAUTH_PORT=8080` (the redirect URI becomes `http://localhost:8080`). On a headless machine open the printed `AUTH_URL` manually when `xdg-open` is unavailable.

## Verification and CI scope

```bash
npm run typecheck
npm test
```

GitHub Actions (Ubuntu and Windows) runs `npm ci`, `npm run typecheck`, and `npm test` only; full `validate`, `voice`, and `render` require the system tools above and are not covered by CI.
