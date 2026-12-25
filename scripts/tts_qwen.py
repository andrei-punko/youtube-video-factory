"""Batch TTS worker for Qwen3-TTS (CustomVoice built-in speakers or Base voice cloning).

Reads a JSON job: {"segments": [{"id": "seg-1", "text": "..."}]}
Writes <out-dir>/<id>.wav and <out-dir>/result.json.
"""
import argparse
import json
import os
import time
from pathlib import Path

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

DEFAULT_INSTRUCT = (
    "Спокойный, уверенный голос ведущего технического видео. "
    "Естественная русская речь, чёткая дикция, умеренный темп, без лишних эмоций."
)


from collections.abc import Callable

from tts_utils import RequestCancelled, boundary_guard_text, group_batches, safe_id


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["custom", "clone"], required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--job", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--device", default="cuda:0", help="Torch device, e.g. cuda:0, cuda:1 (or cpu)")
    ap.add_argument("--language", default="Russian")
    ap.add_argument("--speaker", default=None)
    ap.add_argument("--instruct", default=None)
    ap.add_argument("--ref-audio", default=None)
    ap.add_argument("--ref-text-file", default=None)
    ap.add_argument("--dtype", default="bf16", choices=["bf16", "fp16", "fp32"])
    ap.add_argument("--batch-size", type=int, default=1, help="Segments per model call (batched GPU inference)")
    ap.add_argument("--temperature", type=float, default=None, help="Sampling temperature (applies to talker and subtalker)")
    ap.add_argument("--top-k", type=int, default=None, help="Top-k sampling (talker and subtalker)")
    ap.add_argument("--top-p", type=float, default=None, help="Top-p sampling (talker and subtalker)")
    ap.add_argument("--greedy", action="store_true", help="Disable sampling for talker and subtalker (do_sample=false)")
    return ap


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    return build_parser().parse_args(argv)


def prepare_device(args: argparse.Namespace) -> tuple[bool, torch.device, str]:
    use_cuda = args.device.startswith("cuda")
    if use_cuda and not torch.cuda.is_available():
        raise SystemExit(f"--device {args.device} requires CUDA, but torch.cuda.is_available() is false")
    device_obj = torch.device(args.device)
    device_name = torch.cuda.get_device_name(device_obj) if use_cuda else str(device_obj)
    return use_cuda, device_obj, device_name


def load_model(args: argparse.Namespace, device_obj: torch.device) -> tuple[Qwen3TTSModel, float]:
    dtype = {"bf16": torch.bfloat16, "fp16": torch.float16, "fp32": torch.float32}[args.dtype]
    t0 = time.time()
    model = Qwen3TTSModel.from_pretrained(
        args.model, device_map=str(device_obj), dtype=dtype, attn_implementation="sdpa"
    )
    return model, time.time() - t0


def run_job(
    args: argparse.Namespace,
    model: Qwen3TTSModel,
    device_obj: torch.device,
    device_name: str,
    use_cuda: bool,
    load_s: float,
    cancel: Callable[[], bool] | None = None,
) -> dict:
    def check_cancel() -> None:
        if cancel is not None and cancel():
            raise RequestCancelled()

    check_cancel()
    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    segments = job["segments"]
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    batch_size = max(1, args.batch_size)
    print(f"LOADED {args.model} in {load_s:.1f}s device={args.device} ({device_name})", flush=True)

    clone_prompt = None
    if args.mode == "custom":
        if not args.speaker:
            raise SystemExit("--speaker is required for custom mode")
        speakers = model.get_supported_speakers() or []
        if args.speaker.lower() not in [s.lower() for s in speakers]:
            raise SystemExit(f"unknown speaker {args.speaker}; supported: {speakers}")
    else:
        if not args.ref_audio or not args.ref_text_file:
            raise SystemExit("--ref-audio and --ref-text-file are required for clone mode")
        ref_text = Path(args.ref_text_file).read_text(encoding="utf-8").strip()
        clone_prompt = model.create_voice_clone_prompt(
            ref_audio=args.ref_audio, ref_text=ref_text, x_vector_only_mode=False
        )
        print("CLONE PROMPT ready", flush=True)

    result = {
        "engine": "qwen3-tts-" + args.mode,
        "model": Path(args.model).name,
        "device": args.device,
        "deviceName": device_name,
        "mode": args.mode,
        "speaker": args.speaker,
        "language": args.language,
        "dtype": args.dtype,
        "batchSize": batch_size,
        "batchPlan": [len(b) for b in group_batches(segments, batch_size)],
        "decoding": {
            "greedy": bool(args.greedy),
            "temperature": args.temperature,
            "topK": args.top_k,
            "topP": args.top_p,
        },
        "loadSec": round(load_s, 2),
        "segments": {},
        "batches": [],
    }

    gen_kwargs: dict = {}
    if args.greedy:
        gen_kwargs.update(do_sample=False, subtalker_dosample=False)
    else:
        if args.temperature is not None:
            gen_kwargs.update(temperature=args.temperature, subtalker_temperature=args.temperature)
        if args.top_k is not None:
            gen_kwargs.update(top_k=args.top_k, subtalker_top_k=args.top_k)
        if args.top_p is not None:
            gen_kwargs.update(top_p=args.top_p, subtalker_top_p=args.top_p)

    # `--instruct` omitted (None) uses the production default; an explicit empty string disables the instruction.
    instruct = DEFAULT_INSTRUCT if args.instruct is None else args.instruct

    def synth(batch: list[dict]):
        """Generate a batch; on CUDA OOM split it in half and retry recursively."""
        check_cancel()
        texts = [
            boundary_guard_text(seg["text"], with_tail=bool(seg.get("guardTail", True))) if seg.get("boundaryGuard") else seg["text"].strip()
            for seg in batch
        ]
        if use_cuda:
            torch.cuda.reset_peak_memory_stats(device_obj)
        t1 = time.time()
        try:
            if args.mode == "custom":
                wavs, sr = model.generate_custom_voice(
                    text=texts,
                    language=[args.language] * len(texts),
                    speaker=[args.speaker] * len(texts),
                    instruct=[instruct] * len(texts),
                    **gen_kwargs,
                )
            else:
                wavs, sr = model.generate_voice_clone(
                    text=texts,
                    language=[args.language] * len(texts),
                    voice_clone_prompt=clone_prompt,
                    non_streaming_mode=True,
                    **gen_kwargs,
                )
        except RuntimeError as e:
            if "out of memory" not in str(e).lower():
                raise
            if use_cuda:
                torch.cuda.empty_cache()
            if len(batch) == 1:
                raise
            print(f"OOM batch n={len(batch)} — splitting", flush=True)
            mid = len(batch) // 2
            return synth(batch[:mid]) + synth(batch[mid:])
        gen_s = time.time() - t1
        peak = torch.cuda.max_memory_allocated(device_obj) / 1024**3 if use_cuda else 0.0
        return [(batch, wavs, sr, gen_s, peak)]

    total_gen_s = 0.0
    total_audio_s = 0.0
    for group in group_batches(segments, batch_size):
        check_cancel()
        for batch, wavs, sr, gen_s, peak in synth(group):
            check_cancel()
            n = len(batch)
            batch_audio_s = sum(len(wav) / sr for wav in wavs)
            batch_rtf = gen_s / max(batch_audio_s, 0.01)
            result["batches"].append(
                {
                    "size": n,
                    "ids": [seg["id"] for seg in batch],
                    "audioMs": round(batch_audio_s * 1000),
                    "genMs": round(gen_s * 1000),
                    "rtf": round(batch_rtf, 2),
                    "peakVramGb": round(peak, 2),
                }
            )
            print(
                f"BATCH n={n} dur={batch_audio_s:.2f}s gen={gen_s:.2f}s rtf={batch_rtf:.2f} vram={peak:.2f}GB",
                flush=True,
            )
            total_gen_s += gen_s
            total_audio_s += batch_audio_s
            for seg, wav in zip(batch, wavs):
                sid = safe_id(seg["id"])
                out = out_dir / f"{sid}.wav"
                tmp = out_dir / f"{sid}.tmp-{os.getpid()}.wav"
                sf.write(str(tmp), wav, sr, subtype="PCM_16")
                os.replace(tmp, out)
                dur = len(wav) / sr
                segment_gen_ms = round((gen_s / n) * 1000)
                result["segments"][seg["id"]] = {
                    "file": out.name,
                    "sampleRate": int(sr),
                    "durationMs": round(dur * 1000),
                    "genMs": segment_gen_ms,
                    "batchMs": round(gen_s * 1000),
                    "batchSize": n,
                    "boundaryGuard": bool(seg.get("boundaryGuard")),
                    "guardTail": bool(seg.get("guardTail", True)),
                    "peakVramGb": round(peak, 2),
                }
                print(
                    f"SEG {seg['id']} dur={dur:.2f}s gen={gen_s / n:.2f}s rtf={(gen_s / n) / max(dur, 0.01):.2f} batch={n}",
                    flush=True,
                )

    result["totalGenSec"] = round(total_gen_s, 2)
    result["totalAudioSec"] = round(total_audio_s, 2)
    result["overallRtf"] = round(total_gen_s / max(total_audio_s, 0.01), 2)
    result_tmp = out_dir / f"result.tmp-{os.getpid()}.json"
    result_tmp.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(result_tmp, out_dir / "result.json")
    print(
        f"DONE batches={len(result['batches'])} gen={total_gen_s:.2f}s audio={total_audio_s:.2f}s rtf={result['overallRtf']:.2f}",
        flush=True,
    )
    return result


def main() -> None:
    args = parse_args()
    use_cuda, device_obj, device_name = prepare_device(args)
    model, load_s = load_model(args, device_obj)
    run_job(args, model, device_obj, device_name, use_cuda, load_s)


if __name__ == "__main__":
    main()
