"""Trim disposable Qwen boundary guards using an existing Whisper alignment.

Job JSON: {"segments": [{"id", "audio", "alignment", "output", "outAlignment", "text"}]}.
Per-segment failures are reported in the result JSON so the caller can regenerate only those items.
"""
import argparse
import json
import os
from pathlib import Path

import numpy as np
import soundfile as sf

from align_utils import norm_tokens, wer
from tts_utils import guarded_cut_bounds, silence_boundary_offset

FADE_MS = 30
CLEAN_REV = 3


def atomic_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.tmp-{os.getpid()}")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def clean_segment(seg: dict, clean_rev: int = CLEAN_REV) -> dict:
    audio_path = Path(seg["audio"])
    output_path = Path(seg["output"])
    out_alignment_path = Path(seg["outAlignment"])
    alignment = json.loads(Path(seg["alignment"]).read_text(encoding="utf-8"))
    wav, sr = sf.read(audio_path, dtype="float32")
    source_duration_ms = round(len(wav) / sr * 1000)
    words = alignment.get("words") or []
    tail_guard = bool(seg.get("tailGuard", True))
    start_ms, end_ms, first_i, last_i = guarded_cut_bounds(words, source_duration_ms, require_tail=tail_guard)

    def rms_window(from_ms: int, to_ms: int) -> list[float]:
        frame = max(1, round(sr * 0.01))
        from_sample = round(from_ms * sr / 1000)
        to_sample = round(to_ms * sr / 1000)
        levels = []
        for pos in range(from_sample, to_sample, frame):
            chunk = wav[pos : min(pos + frame, to_sample)]
            if len(chunk):
                levels.append(float(20 * np.log10(np.sqrt(np.mean(chunk**2)) + 1e-12)))
        return levels

    # Whisper can put the head guard's end inside the first narration word's onset (residual
    # syllable before the text). Move the cut forward into the first real quiet run.
    timing_start_ms = start_ms
    head_limit_ms = min(source_duration_ms, int(words[first_i]["endMs"]) + 1000)
    head_trim_ms = silence_boundary_offset(rms_window(start_ms, head_limit_ms))
    start_ms = min(head_limit_ms, start_ms + head_trim_ms)

    # Likewise, the tail guard's start can be inside the narration's final syllable. Extend the
    # cut into the first real quiet run, but never into audible guard speech. The head-only final
    # segment has no tail guard and keeps its natural ending (clip end, with fade below).
    timing_end_ms = end_ms
    if tail_guard:
        tail_limit_ms = min(source_duration_ms, int(words[last_i]["startMs"]) + 1000)
        tail_extension_ms = silence_boundary_offset(rms_window(end_ms, tail_limit_ms))
        end_ms = min(tail_limit_ms, end_ms + tail_extension_ms)
    else:
        tail_extension_ms = 0

    start = round(start_ms * sr / 1000)
    end = round(end_ms * sr / 1000)
    cleaned = wav[start:end].copy()
    if not len(cleaned):
        raise ValueError("guarded cut produced empty audio")

    fade = min(round(FADE_MS * sr / 1000), len(cleaned) // 2)
    if fade > 0:
        ramp_in = np.linspace(0.0, 1.0, fade, endpoint=True, dtype=np.float32)
        ramp_out = np.linspace(1.0, 0.0, fade, endpoint=True, dtype=np.float32)
        if cleaned.ndim == 2:
            ramp_in = ramp_in[:, None]
            ramp_out = ramp_out[:, None]
        cleaned[:fade] *= ramp_in
        cleaned[-fade:] *= ramp_out

    duration_ms = round(len(cleaned) / sr * 1000)
    clean_words = []
    for original in words[first_i + 1 : last_i]:
        if not norm_tokens(original.get("text", "")):
            continue
        start_word = int(original["startMs"]) - start_ms
        end_word = int(original["endMs"]) - start_ms
        if end_word <= 0 or start_word >= duration_ms:
            continue
        start_word = max(0, start_word)
        end_word = min(duration_ms, max(end_word, start_word + 1))
        clean_words.append({**original, "startMs": start_word, "endMs": end_word})
    if not clean_words:
        raise ValueError("guarded cut removed every narration word")

    recognized = " ".join(w["text"] for w in clean_words).strip()
    clean_alignment = {
        **alignment,
        "expected": seg["text"],
        "durationMs": duration_ms,
        "words": clean_words,
        "recognized": recognized,
        "wer": wer(seg["text"], recognized),
        "boundaryGuard": {
            "cleanRev": clean_rev,
            "guardMode": "full" if tail_guard else "head-only",
            "sourceDurationMs": source_duration_ms,
            "cutStartMs": start_ms,
            "cutEndMs": end_ms,
            "timingStartMs": timing_start_ms,
            "headSilenceTrimMs": head_trim_ms,
            "timingEndMs": timing_end_ms,
            "tailSilenceExtensionMs": tail_extension_ms,
        },
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_audio = output_path.with_name(f"{output_path.stem}.tmp-{os.getpid()}.wav")
    try:
        sf.write(tmp_audio, cleaned, sr, subtype="PCM_16")
        atomic_json(out_alignment_path, clean_alignment)
        os.replace(tmp_audio, output_path)
    finally:
        if tmp_audio.exists():
            tmp_audio.unlink()
    return {
        "ok": True,
        "durationMs": duration_ms,
        "cutStartMs": start_ms,
        "cutEndMs": end_ms,
        "wer": clean_alignment["wer"],
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    segments = job["segments"]
    clean_rev = int(job.get("cleanRev", CLEAN_REV))
    result = {"segments": {}}
    for seg in segments:
        try:
            result["segments"][seg["id"]] = clean_segment(seg, clean_rev)
            info = result["segments"][seg["id"]]
            print(
                f"CLEAN {seg['id']} cut={info['cutStartMs']}..{info['cutEndMs']}ms "
                f"dur={info['durationMs'] / 1000:.2f}s wer={info['wer']}",
                flush=True,
            )
        except Exception as e:  # noqa: BLE001 - caller regenerates only failed segments
            result["segments"][seg["id"]] = {"ok": False, "error": f"{type(e).__name__}: {e}"}
            print(f"CLEAN-FAIL {seg['id']} {result['segments'][seg['id']]['error']}", flush=True)
    atomic_json(Path(args.out), result)


if __name__ == "__main__":
    main()
