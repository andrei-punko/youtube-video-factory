"""Word-level timestamps + QA transcript for synthesized segments using faster-whisper.

Job JSON: {"segments": [{"id": "...", "audio": "path.wav", "text": "expected script"}]}
Writes <out>/result.json with words [{text, startMs, endMs}], durationMs, recognized, wer.

Modes:
  auto (default) — try batched inference over all segments concatenated into one track with
                   clip_timestamps (one clip per segment) and fall back to per-segment on failure;
  batched        — require batched mode;
  per-segment    — original one-call-per-segment behavior.
"""
import argparse
import json
import os
import subprocess
import sys
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

def _prepare_cuda_libs() -> None:
    """Make CUDA/cuDNN libraries shipped with PyTorch visible to CTranslate2."""
    if os.name == "nt":
        _torch_lib = Path(sys.prefix) / "Lib" / "site-packages" / "torch" / "lib"
        if _torch_lib.exists():
            os.add_dll_directory(str(_torch_lib))
            os.environ["PATH"] = str(_torch_lib) + os.pathsep + os.environ.get("PATH", "")
        return
    if not sys.platform.startswith("linux"):
        return
    try:
        import ctypes
        import sysconfig

        purelib = Path(sysconfig.get_paths().get("purelib", ""))
        platlib = Path(sysconfig.get_paths().get("platlib", ""))
        dirs = []
        seen = set()
        for base in (purelib, platlib):
            for candidate in (
                base / "torch" / "lib",
                base / "nvidia" / "cuda_runtime" / "lib",
                base / "nvidia" / "cublas" / "lib",
                base / "nvidia" / "cudnn" / "lib",
                base / "nvidia" / "cuda_nvrtc" / "lib",
            ):
                if candidate.exists() and str(candidate) not in seen:
                    seen.add(str(candidate))
                    dirs.append(candidate)
        # Preload in dependency order; missing libraries are left to the system loader.
        for pattern in (
            "libcudart.so*",
            "libnvrtc.so*",
            "libcublasLt.so*",
            "libcublas.so*",
            "libcudnn_ops.so*",
            "libcudnn_cnn.so*",
            "libcudnn_adv.so*",
            "libcudnn_graph.so*",
            "libcudnn.so*",
        ):
            for d in dirs:
                for lib in sorted(d.glob(pattern)):
                    try:
                        ctypes.CDLL(str(lib), mode=ctypes.RTLD_GLOBAL)
                    except OSError:
                        pass
        if dirs:
            old = os.environ.get("LD_LIBRARY_PATH", "")
            os.environ["LD_LIBRARY_PATH"] = os.pathsep.join([str(d) for d in dirs] + ([old] if old else []))
    except Exception:  # noqa: BLE001 - leave system CUDA lookup if preloading is unavailable
        pass


_prepare_cuda_libs()

import numpy as np
from faster_whisper import BatchedInferencePipeline, WhisperModel

SAMPLE_RATE = 16000
INITIAL_PROMPT = "Учебное видео по алгоритмам."


def load_audio(path: str, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Decode any audio file to mono float32 16 kHz through ffmpeg (avoids PyAV version quirks)."""
    p = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    )
    return np.frombuffer(p.stdout, dtype=np.float32).copy()


from align_utils import monotonic, resolve_device, wer
from tts_utils import RequestCancelled


def make_result(args, device_spec: str, compute_type: str) -> dict:
    return {
        "engine": "faster-whisper",
        "model": Path(args.model).name,
        "device": device_spec,
        "computeType": compute_type,
        "segments": {},
    }


def write_result(result: dict, out: str) -> None:
    out_path = Path(out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f"{out_path.name}.tmp-{os.getpid()}")
    tmp_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, out_path)


def run_batched(
    args,
    model,
    segments: list[dict],
    device_spec: str,
    compute_type: str,
    cancel: Callable[[], bool] | None = None,
) -> dict:
    def check_cancel() -> None:
        if cancel is not None and cancel():
            raise RequestCancelled()

    check_cancel()
    t_decode = time.time()
    with ThreadPoolExecutor(max_workers=min(4, max(1, len(segments)))) as pool:
        waves = list(pool.map(lambda seg: load_audio(seg["audio"]), segments))
    decode_s = time.time() - t_decode

    clips = []
    pos = 0
    for wave in waves:
        start = pos / SAMPLE_RATE
        pos += len(wave)
        clips.append({"start": start, "end": pos / SAMPLE_RATE})
    track = np.concatenate(waves).astype(np.float32) if waves else np.zeros(0, dtype=np.float32)
    track_s = len(track) / SAMPLE_RATE

    batched = BatchedInferencePipeline(model)
    t_transcribe = time.time()
    gen, _info = batched.transcribe(
        track,
        language=args.language,
        word_timestamps=True,
        initial_prompt=INITIAL_PROMPT,
        beam_size=5,
        vad_filter=False,
        condition_on_previous_text=False,
        clip_timestamps=clips,
        batch_size=args.batch_size,
    )
    found = []
    for s in gen:
        found.append(
            {
                "start": s.start,
                "end": s.end,
                "text": s.text,
                "words": [
                    {"text": w.word.strip(), "startMs": round(w.start * 1000), "endMs": round(w.end * 1000)}
                    for w in (s.words or [])
                    if w.word.strip()
                ],
            }
        )
    transcribe_s = time.time() - t_transcribe
    check_cancel()
    print(
        f"ALIGN-BATCH clips={len(segments)} track={track_s:.1f}s decode={decode_s:.1f}s "
        f"transcribe={transcribe_s:.1f}s batchSize={args.batch_size}",
        flush=True,
    )

    result = make_result(args, device_spec, compute_type)
    result.update(
        {
            "mode": "batched",
            "batchSize": args.batch_size,
            "trackSec": round(track_s, 2),
            "decodeSec": round(decode_s, 2),
            "transcribeSec": round(transcribe_s, 2),
        }
    )
    used: set[int] = set()
    total_ms = transcribe_s * 1000
    for seg, clip in zip(segments, clips):
        chosen = []
        for j, f in enumerate(found):
            if j in used:
                continue
            mid = (f["start"] + f["end"]) / 2
            if clip["start"] - 0.25 <= mid <= clip["end"] + 0.25:
                chosen.append(j)
        if not chosen:
            raise RuntimeError(f"batched alignment produced no output for clip {seg['id']}")
        words = []
        pieces = []
        offset_ms = clip["start"] * 1000
        for j in chosen:
            used.add(j)
            f = found[j]
            pieces.append(f["text"])
            for w in f["words"]:
                start_ms = max(0, round(w["startMs"] - offset_ms))
                end_ms = max(0, round(w["endMs"] - offset_ms))
                words.append({"text": w["text"], "startMs": start_ms, "endMs": end_ms})
        if not words:
            raise RuntimeError(f"batched alignment produced no words for clip {seg['id']}")
        monotonic(words)
        recognized = "".join(pieces).strip()
        duration_ms = round((clip["end"] - clip["start"]) * 1000)
        align_ms = round(total_ms / max(1, len(segments)))
        result["segments"][seg["id"]] = {
            "expected": seg["text"],
            "durationMs": duration_ms,
            "words": words,
            "recognized": recognized,
            "wer": wer(seg["text"], recognized),
            "alignMs": align_ms,
        }
        print(
            f"ALIGN {seg['id']} dur={duration_ms / 1000:.2f}s words={len(words)} "
            f"wer={result['segments'][seg['id']]['wer']} t={align_ms / 1000:.2f}s",
            flush=True,
        )
    leftover = [j for j in range(len(found)) if j not in used]
    if leftover:
        raise RuntimeError(f"batched alignment left {len(leftover)} output segment(s) unmapped")
    return result


def run_per_segment(
    args,
    model,
    segments: list[dict],
    device_spec: str,
    compute_type: str,
    cancel: Callable[[], bool] | None = None,
) -> dict:
    def check_cancel() -> None:
        if cancel is not None and cancel():
            raise RequestCancelled()

    result = make_result(args, device_spec, compute_type)
    result["mode"] = "per-segment"
    for seg in segments:
        check_cancel()
        t1 = time.time()
        wave = load_audio(seg["audio"])
        segs, info = model.transcribe(
            wave,
            language=args.language,
            word_timestamps=True,
            initial_prompt=INITIAL_PROMPT,
            beam_size=5,
            vad_filter=False,
            condition_on_previous_text=False,
        )
        words = []
        pieces = []
        for s in segs:
            pieces.append(s.text)
            for w in s.words or []:
                text = w.word.strip()
                if not text:
                    continue
                words.append(
                    {"text": text, "startMs": max(0, round(w.start * 1000)), "endMs": max(0, round(w.end * 1000))}
                )
        recognized = "".join(pieces).strip()
        monotonic(words)
        result["segments"][seg["id"]] = {
            "expected": seg["text"],
            "durationMs": round(float(info.duration) * 1000),
            "words": words,
            "recognized": recognized,
            "wer": wer(seg["text"], recognized),
            "alignMs": round((time.time() - t1) * 1000),
        }
        print(
            f"ALIGN {seg['id']} dur={info.duration:.2f}s words={len(words)} "
            f"wer={result['segments'][seg['id']]['wer']} t={time.time() - t1:.2f}s",
            flush=True,
        )
    return result


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True, help="local CTranslate2 model directory")
    ap.add_argument("--job", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--language", default="ru")
    ap.add_argument("--device", default="cuda:0", help="CTranslate2 device, e.g. cuda:0, cuda:1 (or cpu)")
    ap.add_argument("--compute-type", default=None, help="CTranslate2 compute type (default: float16 on CUDA, int8 on CPU)")
    ap.add_argument(
        "--mode",
        choices=["auto", "batched", "per-segment"],
        default=os.environ.get("ALIGN_MODE", "auto"),
        help="auto = batched with per-segment fallback (default)",
    )
    ap.add_argument(
        "--batch-size",
        type=int,
        default=int(os.environ.get("ALIGN_BATCH_SIZE", "8")),
        help="clips per batched decode call (default 8)",
    )
    return ap


def execute_alignment(
    args,
    model,
    segments: list[dict],
    device_spec: str,
    compute_type: str,
    cancel: Callable[[], bool] | None = None,
) -> dict:
    if args.mode != "per-segment":
        try:
            return run_batched(args, model, segments, device_spec, compute_type, cancel)
        except RequestCancelled:
            raise
        except Exception as e:  # noqa: BLE001 - optional optimization, fall back to proven path
            if args.mode == "batched":
                raise
            print(f"ALIGN-FALLBACK batched failed: {type(e).__name__}: {e}; using per-segment", flush=True)
    return run_per_segment(args, model, segments, device_spec, compute_type, cancel)


def main() -> None:
    args = build_parser().parse_args()
    device_spec = args.device
    device, device_index, compute_type = resolve_device(device_spec, args.compute_type)
    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    segments = job["segments"]
    t0 = time.time()
    model = WhisperModel(args.model, device=device, device_index=device_index, compute_type=compute_type)
    print(
        f"LOADED whisper in {time.time() - t0:.1f}s device={device_spec} compute={compute_type}",
        flush=True,
    )
    result = execute_alignment(args, model, segments, device_spec, compute_type)
    write_result(result, args.out)
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
