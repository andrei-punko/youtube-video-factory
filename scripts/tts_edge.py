"""Edge TTS worker: batch synthesize segments with word boundaries.

Job JSON: {"segments": [{"id": "...", "text": "..."}]}
Writes <out-dir>/<id>.mp3 and a result JSON (`--out`, default <out-dir>/result.json).
"""
import argparse
import asyncio
import json
import os
import re
import time
from pathlib import Path

import edge_tts


def safe_id(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]", "_", s)


async def synth_one(seg: dict, voice: str, rate: str, out_dir: Path, attempts: int = 4) -> dict:
    sid = safe_id(seg["id"])
    text = seg["text"].strip()
    out = out_dir / f"{sid}.mp3"
    last_err: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            t0 = time.time()
            words = []
            audio = bytearray()
            comm = edge_tts.Communicate(text, voice, rate=rate)
            async for chunk in comm.stream():
                if chunk["type"] == "audio":
                    audio.extend(chunk["data"])
                elif chunk["type"] == "WordBoundary":
                    start_ms = round(chunk["offset"] / 10000)
                    dur_ms = round(chunk["duration"] / 10000)
                    words.append({"text": chunk["text"], "startMs": start_ms, "endMs": start_ms + dur_ms})
            if len(audio) < 500:
                raise RuntimeError("empty audio")
            tmp = out_dir / f"{sid}.tmp-{os.getpid()}.mp3"
            tmp.write_bytes(bytes(audio))
            os.replace(tmp, out)
            return {
                "file": out.name,
                "durationMs": (words[-1]["endMs"] if words else 0),
                "words": words,
                "genMs": round((time.time() - t0) * 1000),
                "attempt": attempt,
            }
        except Exception as e:  # noqa: BLE001
            last_err = e
            print(f"RETRY {seg['id']} attempt {attempt} failed: {type(e).__name__}: {e}", flush=True)
            await asyncio.sleep(2.5 * attempt)
    raise RuntimeError(f"edge-tts failed for {seg['id']}: {last_err}")


async def main_async(args: argparse.Namespace) -> None:
    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    result = {"engine": "edge-tts", "voice": args.voice, "rate": args.rate, "segments": {}}
    for seg in job["segments"]:
        info = await synth_one(seg, args.voice, args.rate, out_dir)
        result["segments"][seg["id"]] = info
        print(f"SEG {seg['id']} dur={info['durationMs'] / 1000:.2f}s words={len(info['words'])} gen={info['genMs'] / 1000:.2f}s", flush=True)
    result_path = Path(args.out) if args.out else out_dir / "result.json"
    result_path.parent.mkdir(parents=True, exist_ok=True)
    result_tmp = result_path.with_name(f"{result_path.name}.tmp-{os.getpid()}")
    result_tmp.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(result_tmp, result_path)
    print("DONE", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--out", default=None, help="result JSON path (default: <out-dir>/result.json)")
    ap.add_argument("--voice", default="ru-RU-DmitryNeural")
    ap.add_argument("--rate", default="+0%")
    args = ap.parse_args()
    asyncio.run(main_async(args))


if __name__ == "__main__":
    main()
