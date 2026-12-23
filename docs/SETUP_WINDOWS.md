# Windows setup

Complete local setup for Windows. The same steps for Linux are in [`SETUP_LINUX.md`](SETUP_LINUX.md). **macOS is not tested** and has no setup guide.

For the pipeline overview and commands, see the root [`README.md`](../README.md) and [`PIPELINE.md`](PIPELINE.md).

## 1. Supported OS and verification status

- Windows supports the whole local pipeline (tests, validation, narration, timeline, render).
- Verified on **Windows 11 x64** with Windows PowerShell 5.1, winget 1.30.320, Node.js 24.0.0, Python 3.12.10, OpenJDK/Corretto 21.0.13.1, Maven 3.9.16, ffmpeg 8.0 full build, NVIDIA RTX 3060 12 GB.
- GitHub Actions runs unit tests on `windows-latest` and Ubuntu; full `validate`, `voice`, and `render` are run manually.

`node_modules/` and `.venv/` contain platform-specific binaries and are gitignored — do not copy them from a Linux checkout. On Windows the Python venv interpreter is `.venv\Scripts\python.exe` (on Linux it is `.venv/bin/python`).

## 2. Tools and where to get them

| Tool | Requirement | Where to get it on Windows |
|---|---|---|
| Git | recent | [git-scm.com](https://git-scm.com/download/win) or `winget install Git.Git` (Git Bash is useful for shell commands) |
| Node.js | 24+ | `winget install OpenJS.NodeJS.LTS` (currently 26.x, satisfies 24+) or the installer from <https://nodejs.org/> |
| Python | 3.12 with `venv` | `winget install Python.Python.3.12` or <https://www.python.org/downloads/> |
| ffmpeg / ffprobe | full recent build | `winget install Gyan.FFmpeg` or `choco install ffmpeg`; must be full (Remotion’s bundled ffmpeg lacks filters) |
| JDK | **JDK 21 with `javac`** (not JRE-only) | `winget install EclipseAdoptium.Temurin.21.JDK` or a portable JDK under `~/.jdks/*21*` |
| Maven | 3.x | official binary ZIP from <https://maven.apache.org/download.cgi> added to `PATH`, or `choco install maven` |
| NVIDIA driver | only for GPU mode | driver from NVIDIA; check with `nvidia-smi` |
| OpenCode CLI | v2.6.7 | installed locally by `npm ci`; no global install needed |

Open **PowerShell** at the repository root for the commands below. If PowerShell blocks local scripts, either use Git Bash or allow scripts for the current user (`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`).

## 3. System packages

Install the tools from section 2, then open a new terminal and verify that they are on `PATH`:

```powershell
node --version      # v24+
python --version    # can be 3.14; py -3.12 selects 3.12
py -3.12 --version  # Python 3.12.x
java -version       # JDK 21
javac -version      # javac 21
mvn -v              # Maven 3.x
ffmpeg -version     # full build
ffprobe -version
```

- **Java:** a JRE-only install fails `validate`. `findJdk()` checks `JDK_HOME`, `JAVA_HOME`, `~/.jdks/*21*`, `C:/Program Files/Java/jdk-21`, and `C:/Program Files/Eclipse Adoptium/jdk-21`, then verifies `bin\javac.exe`. If the JDK is installed elsewhere, set `JDK_HOME` or `JAVA_HOME` to the JDK folder, for example:

  ```powershell
  setx JDK_HOME "C:\Users\<you>\.jdks\corretto-21.0.13.1"
  ```

  Re-open the terminal after `setx`.
- **ffmpeg / ffprobe:** must be full builds on `PATH`. Audio mastering and `scripts/check_flicker.py` call `ffmpeg`/`ffprobe` from `PATH`; Remotion’s bundled ffmpeg is built with `--disable-filters` and lacks the `format` filter.
- **Maven:** add the unpacked Maven `bin` directory to `PATH` (or install via Chocolatey) and verify `mvn -v` shows Java 21.

## 4. Node.js and npm dependencies

```powershell
npm ci
```

`npm ci` installs Windows native packages (`esbuild`, Remotion compositor) and the pinned OpenCode CLI. The Windows Chrome Headless Shell is downloaded separately on the first render.

## 5. Python virtualenv

Create `.venv` on the OS where the pipeline runs (never copy a Linux `.venv`):

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install torch==2.11.0+cu128 torchaudio==2.11.0+cu128 `
  --index-url https://download.pytorch.org/whl/cu128 --extra-index-url https://pypi.org/simple
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

In `cmd.exe` the continuation symbol is `^` instead of a backtick; in Git Bash use `.venv/bin/python` and `\` as on Linux. The pinned packages live in [`requirements.txt`](../requirements.txt) (shared by Linux and Windows).

- **CUDA/driver:** on a GPU machine `nvidia-smi` must work; the `cu128` wheel bundles CUDA/cuDNN and only the NVIDIA driver is required from the system (`scripts/align_whisper.py` adds the `torch/lib` DLL directory automatically). CPU-only machines install the CPU torch wheel instead (omit `--index-url https://download.pytorch.org/whl/cu128` and the `+cu128` suffix) and use `align.device: "cpu"`.
- **Check dependencies:** `check_flicker.py` needs `numpy` in the venv interpreter (so Python is required even for render-only runs); `stress` needs `silero-stress`; `voice` needs the full `requirements.txt`.

Environment details (`VOICE_PYTHON`, `GPU`/CPU-mode limitations, multiple GPUs): [`VOICE.md#models-and-environment`](VOICE.md#models-and-environment).

## 6. Models

Models are not stored in git; download them into `models/` (~12 GB total, sizes in [`VOICE.md`](VOICE.md#models-and-environment)). The scripts use the Hugging Face CLI from `.venv` (`huggingface_hub` is installed from `requirements.txt`) and skip models that are already present:

```powershell
npm run models:check      # verify required model files
npm run models:download   # download missing models into models/ (add -- --force to re-download all)
```

- `models:download` fetches `Qwen/Qwen3-TTS-Tokenizer-12Hz`, `Qwen/Qwen3-TTS-12Hz-1.7B-Base`, `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice`, and `Systran/faster-whisper-large-v3`.
- `Qwen3-TTS-12Hz-1.7B-Base` is used by the default `qwen-clone` voice; `CustomVoice` is used by `qwen-custom`; `Tokenizer-12Hz` is required alongside Qwen3-TTS.
- `whisper-large-v3` is the CTranslate2 conversion used for word alignment; override the path with `WHISPER_MODEL` if needed ([`ENV.md`](ENV.md)).
- Silero TTS v5 downloads its model automatically on first use; see [`VOICE.md#models-and-environment`](VOICE.md#models-and-environment).

Final folder names must match `voice.json` (`models/Qwen3-TTS-12Hz-1.7B-Base`) and the default `models/whisper-large-v3`. You can also use `git lfs` or ModelScope manually, as long as the folder layout matches.

## 7. OpenCode CLI and authentication

`npm ci` installs the platform binary into `node_modules/@opencode/cli/bin/opencode.exe`; the generator prefers that local binary and needs no global install. For interactive CLI use outside this project, install the same pinned version globally if desired (Git Bash):

```bash
curl -fsSL https://opencode.ai/v2/install | bash -s -- --version 2.6.7
```

(or `npm install -g @opencode/cli@2.6.7` from PowerShell).

Authenticate the CLI for OpenCode Go (or set `OPENCODE_API_KEY`) and check that `opencode models` lists the provider. Flags, billing/model details, and the tested baseline: [`PIPELINE.md`](PIPELINE.md#opencode-cli-in-generate).

## 8. Remotion and the first render

```powershell
npx remotion browser ensure   # optional: pre-download Chrome Headless Shell (~102 MB) into node_modules/.remotion
```

- The first render downloads Chrome Headless Shell for Windows automatically; no system Chrome is required.
- Every full render also runs audio mastering, thumbnail, subtitles, and the flicker check, so it requires full system `ffmpeg`/`ffprobe` and the Python verifier with `numpy` (see above).

## 9. Environment configuration

```powershell
Copy-Item .env.example .env    # then fill in the values
```

`.env` is gitignored — never commit secrets. YouTube OAuth setup is in [`YOUTUBE.md`](YOUTUBE.md#connection-setup-env); all variables are listed in [`ENV.md`](ENV.md). Personal voice configuration (`voice.local.json`) is described in [`VOICE.md`](VOICE.md#active-voice).

## 10. Verification

```powershell
npm run typecheck
npm test
npm run check-docs
```

Also check the optional toolchain if a step fails: `java -version`, `javac -version`, `mvn -v`, `ffmpeg -version`, `nvidia-smi`. CI runs `npm ci`, `npm run typecheck`, `npm test`, and `npm run check-docs`; full `validate`, `voice`, and `render` require the system tools above and are not covered by CI.

## 11. Platform notes and troubleshooting

- **YouTube OAuth on Windows:** the default OAuth port `80` can normally be bound by a regular user; if it is busy, set `YOUTUBE_OAUTH_PORT=8080` in `.env` (redirect URI becomes `http://localhost:8080`). Details: [`YOUTUBE.md`](YOUTUBE.md#connection-setup-env).
- **Paths and quoting:** use `.\.venv\Scripts\python.exe` (or set `VOICE_PYTHON` to an absolute path) if the venv is called from another working directory; see [`VOICE.md`](VOICE.md#models-and-environment).
- For other common problems (JDK not found, ffmpeg filter errors, `VOICE_PYTHON`, GPU memory, OAuth, OpenCode), see [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md).
