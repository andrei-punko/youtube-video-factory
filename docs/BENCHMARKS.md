# Benchmarks and tuning measurements

Measurements behind the default pipeline settings. For behavior and configuration, see [`PIPELINE.md`](PIPELINE.md) and [`VOICE.md`](VOICE.md).

**Conditions.** Render and batch benchmarks: Ryzen 7 5700X (8 cores/16 threads), 64 GB RAM, `two-sum` (12,490 frames, 416.3 s video) unless another fragment/slug is stated. Voice benchmarks: NVIDIA RTX 3060 12 GB, Qwen3-TTS 1.7B Base (`Qwen3-TTS-12Hz-1.7B-Base`), faster-whisper large-v3.

## Render

### Full render: concurrency and phases

Full `render two-sum` (Remotion + audio master + thumbnail + flicker):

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

### Remotion settings

**Parameter tuning** — a 1,500-frame `two-sum` fragment (50 s video), 2 runs each:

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

**Per-scene profiling** — each `two-sum` scene was rendered separately (c8, staging public); baseline for one frame is ~4.3 s, time per frame = (wall − 4.3 s) / frames:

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

## Batch

> **Historical batch-8 run.** The batch measurements below were taken with Qwen `batchSize: 8`. Final narration now uses `batchSize: 1` to avoid stress shifts (see [Qwen batch size and precision](#qwen-batch-size-and-precision)), so absolute `voice` times are now ~3–4× longer; render timings, the persistent worker, and the batch overlap principle are unchanged.

### `batch --force` with two slugs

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

## Voice

**RTF** (Real-Time Factor) = generation time / output audio duration: below 1 is faster than real time (0.55 — 10 s of speech in 5.5 s), above 1 is slower. **WER** is the recognition error rate relative to the source text (0 — no errors).

### Qwen batch size and precision

Measurements on an RTX 3060 12 GB (Qwen clone, `Qwen3-TTS-12Hz-1.7B-Base`): 2 segments (18.6 s audio) for `batch=1` and 8 segments from Two Sum (71–73 s audio) for `batch=2/4/8`; generation time excludes model loading (~2.8 s).

| batch | dtype | segments | audio, s | gen, s | RTF | peak VRAM, GB |
|---|---|---|---|---|---|---|
| 1 | bf16 | 2 | 18.6 | 52.76 | 2.84 | 4.64 |
| 2 | bf16 | 8 | 71.6 | 112.04 | 1.56 | 5.33 |
| 4 | bf16 | 8 | 72.6 | 72.06 | 0.99 | 6.71 |
| 8 | bf16 | 8 | 72.6 | 43.69 | 0.60 | 9.47 |
| 4 | fp16 | 8 | 71.8 | 60.30 | 0.84 | 6.72 |
| **8** | **fp16** | **8** | **71.3** | **39.46** | **0.55** | **9.47** |

WER with faster-whisper large-v3 on the same 8 segments: batch 2 bf16 — 0.100, batch 8 bf16 — 0.127, batch 8 fp16 — 0.099 (differences are within recognition noise; segment durations vary slightly due to sampling). These numbers measure speed only: WER does not catch stress or prosody errors, and later listening tests found that batched Qwen synthesis can shift vowel stress (e.g. «хэш-мапе» and «нулю» at `batchSize: 4` vs correct at `batchSize: 1`; `batchSize: 2` retests were inconsistent — one phrase was fine, another mis-stressed «хэш-мапа»). The main `voice.json` therefore uses `batchSize: 1` and `dtype: fp16` (~4.6 GB peak); larger batches are for drafts/experiments only. A real full `two-sum` run with `batchSize: 1` and the cloned voice (41 segments, 390.7 s of speech) took 31 min 49 s for the voice step: TTS ~30 min 22 s plus ~1 min 27 s for cleaning, Whisper alignment, and audio finalization; Remotion took 237.9 s and post-processing 24.2 s.

### RTF variance

The 0.55 value from a single run does not reproduce: three repeats of the same 8-segment job on `fp16`/batch 8 gave RTF **0.69 / 0.69 / 0.75** (gen 50.6 / 50.3 / 55.7 s, audio 73.1 / 72.5 / 73.8 s), matching real full runs (0.71–0.77). The reason is stochastic sampling: batch time is determined by the longest sequence in the batch, and durations and spread within the batch vary from run to run. GPU telemetry during generation: temperature 48–49 °C, SM ~1.7 GHz, 58–60 W, utilization ~46% — no throttling, but the GPU is not fully saturated either (sequential autoregressive decoding). For batch-8 drafts/experiments, plan with RTF ~0.69–0.77; final narration uses `batchSize: 1` where RTF is ~2.8–3.6 and peak VRAM is ~4.6 GB.

### Qwen `batchSize` 8 vs 10

20 segments from `binary-search` (185.8 / 180.3 s audio), `fp16`, balanced batches:

| batch | batches | gen, s | RTF | peak VRAM, GB |
|---|---|---|---|---|
| 8 | 7,7,6 | 137.19 | 0.74 | 8.79 |
| 10 | 10,10 | 120.89 | 0.67 | 10.86 |

`batchSize: 10` is about 12% faster, but on a 12-GB GPU it leaves the OS less than ~1.2 GB VRAM; `batchSize: 8` peaks at ~9.5 GB and can be tight with the desktop and other GPU processes. Batches above 1 are kept for drafts because batched synthesis can change pronunciation; `voice.json` therefore uses **1** for final narration (~4.6 GB peak, RTF ~2.8–3.6).

### Whisper `beam_size`

10 segments from `binary-search`, `large-v3`, `float16`:

| beam_size | wall, s | align sum, s | mean WER |
|---|---|---|---|
| 1 | 19.1 | 16.2 | 0.039 |
| 2 | 20.3 | 17.4 | 0.058 |
| 5 (default) | 20.3 | 17.3 | 0.067 |

The speed difference is within ~1 s per 10 segments, so there is no meaningful gain — the default `beam_size=5` is kept.

### Finalization pool

43 segments from `binary-search`, audio finalization (then MP3 conversion) + `ffprobe` only:

| `VOICE_FINALIZE_CONCURRENCY` | 1 | 2 | 4 | 6 | 8 | 12 |
|---|---|---|---|---|---|---|
| time, s | 7.17 | 3.56 | 2.01 | 1.61 | 1.38 | 1.22 |

The default 6 is close to saturation; 8–12 save only tenths of a second.

### Batched alignment

Benchmark on `binary-search` (43 segments, 372.6 s speech): per-segment sum of `ALIGN` is 78.9 s (plus ~3 s model load); batched — load 2.5 s + decode 0.9 s + transcribe 22.0 s ≈ **25.5 s**, ~3.2× faster, saving ~56 s per video. Mean WER 0.055 vs 0.057 for per-segment, 43/43 clips matched, median first-word start difference 0 ms, maximum last-word end difference 100 ms.

`ALIGN_BATCH_SIZE` sweep on the same set (peak VRAM — `nvidia-smi memory.used`, including the desktop):

| `ALIGN_BATCH_SIZE` | transcribe, s | wall, s | peak VRAM, GiB | mean WER |
|---|---|---|---|---|
| 4 | 29.3 | 33.2 | 5.2 | 0.053 |
| **8** (default) | **22.5** | **26.3** | **6.4** | **0.055** |
| 12 | 22.1 | 25.9 | 7.6 | 0.055 |
| 16 | 21.2 | 25.1 | 8.8 | 0.055 |

After 8, the gain is almost saturated (12/16 save only ~1–1.4 s) while VRAM grows; the default 8 is kept.

### Voice bake-off

Five Qwen3-TTS 1.7B samples (a clone of the stock Dmitry reference and CustomVoice Aiden/Ryan/Serena/Vivian) were compared locally for RTF, VRAM, and WER. The audio samples and raw report were local `out/bakeoff/` artifacts and are not tracked in the repository; the public default remains the stock Dmitry clone (`voice.json`), while the author's personal voice uses the local `voice.local.json`.
