"""Generate the same bake-off text with several built-in Qwen3-TTS CustomVoice speakers in one model load."""
import argparse
import time
from pathlib import Path

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

INSTRUCT_RU = (
    "Спокойный, уверенный голос ведущего технического видео. "
    "Естественная русская речь, чёткая дикция, умеренный темп, без лишних эмоций."
)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--text-file", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--prefix", required=True)
    ap.add_argument("--speakers", nargs="+", required=True)
    ap.add_argument("--language", default="Russian")
    ap.add_argument("--instruct", default=INSTRUCT_RU)
    args = ap.parse_args()

    text = Path(args.text_file).read_text(encoding="utf-8").strip()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    t0 = time.time()
    model = Qwen3TTSModel.from_pretrained(
        args.model, device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa"
    )
    print(f"loaded {args.model} in {time.time() - t0:.1f}s", flush=True)

    for speaker in args.speakers:
        torch.cuda.reset_peak_memory_stats()
        t1 = time.time()
        wavs, sr = model.generate_custom_voice(
            text=text, language=args.language, speaker=speaker, instruct=args.instruct or None
        )
        gen_s = time.time() - t1
        out = out_dir / f"{args.prefix}-{speaker.lower()}.wav"
        sf.write(str(out), wavs[0], sr)
        dur = len(wavs[0]) / sr
        vram = torch.cuda.max_memory_allocated() / 1024**3
        print(
            f"ok {out.name}: dur={dur:.2f}s gen={gen_s:.2f}s rtf={gen_s / dur:.2f} peak_vram={vram:.2f}GB",
            flush=True,
        )


if __name__ == "__main__":
    main()
