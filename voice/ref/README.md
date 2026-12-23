# Voice reference

The public default (`voice.json`) uses the bundled stock Dmitry reference in `voice/stock/`. Personal voice recordings are not included in the repository.

To use your own voice:

1. Record 15–30 seconds of clean speech using the script in [`reference-script.md`](reference-script.md); recording tips are in [`voice-prep.md`](voice-prep.md). These two files are intentionally in Russian: they are read aloud by a Russian-speaking author.
2. Put the recording and its exact transcript under `voice/ref/`, for example `voice/ref/my-voice.wav` and `voice/ref/my-voice.txt`. Audio and transcript files in `voice/ref/` are gitignored.
3. Create a local `voice.local.json` (also gitignored) based on `voices/qwen-1.7b-base-clone-stock-dmitry.json`, pointing `refAudio` and `refTextFile` to your files.
4. Run `voice`/`build` with `--config voice.local.json` or set `VOICE_CONFIG=voice.local.json`.

Only clone your own voice or a voice for which you have explicit permission.
