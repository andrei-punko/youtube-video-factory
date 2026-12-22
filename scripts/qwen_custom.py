"""Synthesize speech with a Qwen3-TTS CustomVoice model (built-in speakers).

Usage:
  python qwen_custom.py --model models/Qwen3-TTS-12Hz-0.6B-CustomVoice \
      --speaker Ryan --text "..." --out out/bakeoff/test.wav [--instruct "..."]
"""
import argparse
import time
from pathlib import Path

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--speaker", required=True)
    ap.add_argument("--language", default="Russian")
    ap.add_argument("--instruct", default=None)
    ap.add_argument("--text", default=None)
    ap.add_argument("--text-file", default=None)
    ap.add_argument("--out", required=True)
    ap.add_argument("--dtype", default="bf16", choices=["bf16", "fp32"])
    ap.add_argument("--attn", default="sdpa")
    args = ap.parse_args()

    text = args.text
    if args.text_file:
        text = Path(args.text_file).read_text(encoding="utf-8").strip()
    if not text:
        raise SystemExit("--text or --text-file is required")

    dtype = torch.bfloat16 if args.dtype == "bf16" else torch.float32

    t0 = time.time()
    model = Qwen3TTSModel.from_pretrained(
        args.model,
        device_map="cuda:0",
        dtype=dtype,
        attn_implementation=args.attn,
    )
    print(f"loaded in {time.time() - t0:.1f}s; speakers={model.get_supported_speakers()}", flush=True)

    t1 = time.time()
    wavs, sr = model.generate_custom_voice(
        text=text,
        language=args.language,
        speaker=args.speaker,
        instruct=args.instruct,
    )
    gen_s = time.time() - t1
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out), wavs[0], sr)
    dur = len(wavs[0]) / sr
    vram = torch.cuda.max_memory_allocated() / 1024**3 if torch.cuda.is_available() else 0
    print(f"ok: {out} sr={sr} duration={dur:.2f}s gen={gen_s:.2f}s rtf={gen_s / dur:.2f} peak_vram={vram:.2f}GB", flush=True)


if __name__ == "__main__":
    main()
