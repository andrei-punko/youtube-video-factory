# Voice bakeoff

Listening comparison of the supported TTS engines and voices, run on the first five segments of `two-sum` (`t1`, `st1`–`st4`, about 50–60 s of speech per voice). Synthesis used production settings (`batchSize: 1`, `fp16` for the clone, `bf16` for CustomVoice, Silero `manual` plus `auto`, 48 kHz), and every track was loudness-normalized to −16 LUFS before listening. The generated tracks and per-track reports are local, gitignored artifacts under `out/voice-bakeoff/`; this document records the method, results, fixes, and follow-ups.

## Matrix

59 configurations were prepared:

- `qwen-clone`: 2 references (`stock-dmitry`, local `andrei` — local reference only, its audio and transcript are not stored in this repository; `voice/ref/*` is gitignored);
- `qwen-custom`: 9 speakers × 5 instructions (`default`, `none`, `ru-native`, `en-default`, `energetic`);
- `silero`: 5 speakers (`xenia`, `baya`, `kseniya`, `aidar`, `eugene`) × 2 accent modes (`manual`, `auto`);
- `edge`: 2 Russian voices (`ru-RU-DmitryNeural`, `ru-RU-SvetlanaNeural`).

Rejected variants were not synthesized for later speakers. `qwen-custom` was narrowed to `ru-native` only, then only selected speakers were generated.

## Results

### Approved

| Engine | Voice / config | Notes |
|---|---|---|
| `qwen-clone` | `stock-dmitry` | Sounds good; production default |
| `qwen-clone` | `andrei` | Sounds good; personal reference (audio/transcript not stored in repo) |
| `silero` (`manual`) | `xenia` | Native Russian, acceptable; sounds slightly older than Kseniya |
| `silero` (`manual`) | `kseniya` | Native Russian, acceptable; sounds slightly younger than Xenia |
| `qwen-custom` (`ru-native`) | `Dylan` | Acceptable, but slow pace — suitable for slower-paced videos only |

Silero `manual` was chosen over `auto`. On the full `two-sum` script the two accentors agree on the excerpt but differ in 15 chunks: `auto` mis-stresses homographs such as `все/всё`, `равно`, `времени`, `пары`, while `manual` (Silero Stress plus overrides) gets them right.

### Rejected

| Engine | Voices / configs | Reason |
|---|---|---|
| `edge` | `Dmitry`, `Svetlana` | Service unreliability: missing `WordBoundary`, repeated `ConnectionClosedBeforeAudio` (close code 1006), segments had to be fetched manually; not suitable as a production dependency |
| `silero` | `aidar` | Generally disliked |
| `silero` | `baya` | Audible breathiness |
| `silero` | `eugene` | Fluent but dull |
| `silero` | all `auto` modes | Replaced by `manual` (see homograph errors above) |
| `qwen-custom` | all speakers except Dylan | `Vivian`/`Serena`/`Ono_Anna` too childish/playful, `Uncle_Fu` and `energetic` too emotional, `Eric` too cheeky, `Ryan` breathy/not Russian enough, `Aiden` non-native and too soft, `Sohee` feminine (declined) |
| `qwen-custom` | `default`, `none`, `en-default` instructions | Only `ru-native` was selected for CustomVoice |

## Fixes made during the bakeoff

- **Silero «индЕксы» → «Индексы»:** the built-in accentor put stress on `э` in `auto` mode. `fix_overrides()` is now applied in both modes before synthesis; Silero's accentor preserves explicit `+` marks and accents the rest. `SILERO_WORKER_REV` was bumped to 12 so cached audio is regenerated.
- **Qwen CustomVoice without instruction:** `qwen.instruct: ""` now explicitly disables the style prompt instead of falling back to `DEFAULT_INSTRUCT` (`--instruct` is passed when the field is defined; `tts_qwen.py` distinguishes omitted `None` from an explicit empty string). The audio cache hash distinguishes omitted, empty, and non-empty `instruct`.
- **Edge «таргЕт» → «тАргет»:** during the bakeoff an edge-only `EDGE_STRESS_RULES` layer was added using a combining acute for all case forms of `таргет`; Silero and Qwen kept their own stress handling. After the bakeoff edge support and this rule were removed together with the engine.
- **Edge support removed:** after the bakeoff the edge worker script, edge configs, schema support, dependency, and tests were deleted. Only this historical record and the decision notes in [`DECISIONS.md`](DECISIONS.md) and [`VOICE.md`](VOICE.md) remain.

## Audio chain and follow-up

Measured formats along the pipeline at bakeoff time:

| Stage | Format | Quality |
|---|---|---|
| Qwen raw output | WAV PCM16, 24 kHz, mono | 384 kbps, lossless |
| Silero raw output | WAV PCM16, 48 kHz, mono | 768 kbps, lossless |
| edge-tts output (rejected) | MP3, 24 kHz, mono | 48 kbps, lossy |
| `toMp3()` intermediate for Qwen/Silero (removed) | MP3, 44.1 kHz, mono | 128 kbps, lossy + resampling — was the bottleneck |
| Published segments now | WAV PCM16, 24 or 48 kHz, mono | lossless (copied from raw/clean WAV) |
| Bakeoff track | AAC, 48 kHz, mono | 192 kbps |
| Final YouTube master | AAC, 48 kHz, stereo | 192 kbps target, −16 LUFS, TP ≤ −1.5 dBTP |

**Follow-up completed:** the intermediate low-bitrate conversion was removed. `toMp3()` was deleted from `src/voice/tts.ts`; `voice` now publishes the raw/clean WAV directly into `public/audio/<slug>/<hash>.wav` and rewrites the manifest to `.wav`. Old MP3 caches are obsolete; the final AAC master remains the only lossy encoding step.
