# Linux setup

Complete local setup for Linux. The same steps for Windows are in [`SETUP_WINDOWS.md`](SETUP_WINDOWS.md). **macOS is not tested** and has no setup guide.

For the pipeline overview and commands, see the root [`README.md`](../README.md) and [`PIPELINE.md`](PIPELINE.md).

## 1. Supported OS and verification status

- Linux supports the whole local pipeline (tests, validation, narration, timeline, render).
- Verified on **Ubuntu 24.04**: Node.js 24.24, Python 3.12.3, OpenJDK/Temurin 21.0.13.1, Maven 3.8.7, static ffmpeg 7.0.2, NVIDIA RTX 3060 12 GB.
- GitHub Actions runs unit tests on Ubuntu and Windows; full `validate`, `voice`, and `render` are run manually.

`node_modules/` and `.venv/` contain platform-specific binaries and are gitignored — do not copy them from a Windows checkout. On Linux the Python venv interpreter is `.venv/bin/python` (on Windows it is `.venv\Scripts\python.exe`).

## 2. Tools and where to get them

| Tool | Requirement | Where to get it on Linux |
|---|---|---|
| Git, curl | recent | `apt` |
| Node.js | 24+ | NodeSource repository, `nvm`, or the official tarball from <https://nodejs.org/> |
| Python | 3.12 with `venv` | `apt` (`python3.12`, `python3.12-venv`) or <https://www.python.org/downloads/> |
| ffmpeg / ffprobe | full recent build | `apt install ffmpeg` or a static build (must be full: Remotion’s bundled ffmpeg lacks filters) |
| JDK | **JDK 21 with `javac`** (not JRE-only) | `apt install openjdk-21-jdk` or a portable JDK tarball pointed to by `JDK_HOME` |
| Maven | 3.x | `apt install maven` |
| NVIDIA driver | only for GPU mode | Ubuntu driver packages; check with `nvidia-smi` |
| OpenCode CLI | v2.6.7 | installed locally by `npm ci`; no global install needed |

## 3. System packages (Ubuntu/Debian example)

```bash
# ffmpeg/ffprobe, JDK 21 (JDK, not JRE), Maven, Python 3.12 + venv
sudo apt update
sudo apt install -y curl git ffmpeg openjdk-21-jdk maven python3.12 python3.12-venv
```

- **Java:** install `openjdk-21-jdk`, not a JRE-only package. `validate` requires `javac`: `findJdk()` checks `JDK_HOME`, `JAVA_HOME`, `~/.jdks/*21*`, `/usr/lib/jvm/*21*` and verifies `bin/javac`. A portable JDK tarball works via `JDK_HOME=/opt/jdk-21`.
- **ffmpeg / ffprobe:** must be full builds on `PATH`. Audio mastering and `scripts/check_flicker.py` call `ffmpeg`/`ffprobe` from `PATH`; Remotion’s bundled ffmpeg is built with `--disable-filters` and lacks the `format` filter. A static build also works.

## 4. Node.js and npm dependencies

```bash
# NodeSource; nvm or the official tarball also work
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node --version      # v24+

npm ci
```

`npm ci` installs Linux native packages (`esbuild`, Remotion compositor) and the pinned OpenCode CLI. The Linux Chrome Headless Shell is downloaded separately on the first render.

## 5. Python virtualenv

Create `.venv` on the OS where the pipeline runs (never copy a Windows `.venv`):

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install torch==2.11.0+cu128 torchaudio==2.11.0+cu128 \
  --index-url https://download.pytorch.org/whl/cu128 --extra-index-url https://pypi.org/simple
.venv/bin/python -m pip install -r requirements.txt
```

The remaining pinned packages live in [`requirements.txt`](../requirements.txt) (shared by Linux and Windows).

- **CUDA/driver:** on a GPU machine `nvidia-smi` must work; the `cu128` wheel bundles CUDA/cuDNN and only the NVIDIA driver is required from the system. CPU-only machines install the CPU torch wheel instead (omit `--index-url https://download.pytorch.org/whl/cu128` and the `+cu128` suffix) and use `align.device: "cpu"`.
- **Check dependencies:** `check_flicker.py` needs `numpy` in the venv interpreter (so Python is required even for render-only runs); `stress` needs `silero-stress`; `voice` needs the full `requirements.txt`.

Environment details (`VOICE_PYTHON`, `GPU`/CPU-mode limitations, multiple GPUs): [`VOICE.md#models-and-environment`](VOICE.md#models-and-environment).

## 6. Models

Models are not stored in git; download them into `models/` (~12 GB total, sizes in [`VOICE.md`](VOICE.md#models-and-environment)). The scripts use the Hugging Face CLI from `.venv` (`huggingface_hub` is installed from `requirements.txt`) and skip models that are already present:

```bash
npm run models:check      # verify required model files
npm run models:download   # download missing models into models/ (add -- --force to re-download all)
```

- `models:download` fetches `Qwen/Qwen3-TTS-Tokenizer-12Hz`, `Qwen/Qwen3-TTS-12Hz-1.7B-Base`, `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice`, and `Systran/faster-whisper-large-v3`.
- `Qwen3-TTS-12Hz-1.7B-Base` is used by the default `qwen-clone` voice; `CustomVoice` is used by `qwen-custom`; `Tokenizer-12Hz` is required alongside Qwen3-TTS.
- `whisper-large-v3` is the CTranslate2 conversion used for word alignment; override the path with `WHISPER_MODEL` if needed ([`ENV.md`](ENV.md)).
- Silero TTS v5 downloads its model automatically on first use; see [`VOICE.md#models-and-environment`](VOICE.md#models-and-environment).

Final folder names must match `voice.json` (`models/Qwen3-TTS-12Hz-1.7B-Base`) and the default `models/whisper-large-v3`. You can also use `git lfs` or ModelScope manually, as long as the folder layout matches.

## 7. OpenCode CLI and authentication

`npm ci` installs the platform binary into `node_modules/@opencode/cli/bin/opencode.exe`; the generator prefers that local binary and needs no global install. For interactive CLI use outside this project, install the same pinned version globally if desired:

```bash
npm install -g @opencode/cli@2.6.7
```

Authenticate the CLI for OpenCode Go (or set `OPENCODE_API_KEY`) and check that `opencode models` lists the provider. Flags, billing/model details, and the tested baseline: [`PIPELINE.md`](PIPELINE.md#opencode-cli-in-generate).

## 8. Remotion and the first render

```bash
npx remotion browser ensure   # optional: pre-download Chrome Headless Shell (~102 MB) into node_modules/.remotion
```

- The first render downloads Chrome Headless Shell for Linux automatically; no system Chrome is required.
- Every full render also runs audio mastering, thumbnail, subtitles, and the flicker check, so it requires full system `ffmpeg`/`ffprobe` and the Python verifier with `numpy` (see above).
- Verified on Linux: `render two-sum` (12,490 frames, 1920×1080@30, H.264 + AAC, loudnorm master, thumbnail, subtitles, flicker check OK).

## 9. Environment configuration

```bash
cp .env.example .env    # then fill in the values
```

`.env` is gitignored — never commit secrets. YouTube OAuth setup is in [`YOUTUBE.md`](YOUTUBE.md#connection-setup-env); all variables are listed in [`ENV.md`](ENV.md). Personal voice configuration (`voice.local.json`) is described in [`VOICE.md`](VOICE.md#active-voice).

## 10. Verification

```bash
npm run typecheck
npm test
npm run check-docs
```

Also check the optional toolchain if a step fails: `java -version`, `mvn -v`, `ffmpeg -version`, `nvidia-smi`. CI runs `npm ci`, `npm run typecheck`, `npm test`, and `npm run check-docs`; full `validate`, `voice`, and `render` require the system tools above and are not covered by CI.

## 11. Platform notes and troubleshooting

- **YouTube OAuth on Linux:** binding the default OAuth port `80` requires root or `CAP_NET_BIND_SERVICE`; as a regular user set `YOUTUBE_OAUTH_PORT=8080` in `.env` (redirect URI becomes `http://localhost:8080`). On a headless machine without `xdg-open`, open the printed `AUTH_URL` manually in a browser. Details: [`YOUTUBE.md`](YOUTUBE.md#connection-setup-env).
- For other common problems (JDK not found, ffmpeg filter errors, `VOICE_PYTHON`, GPU memory, OAuth, OpenCode), see [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md).
