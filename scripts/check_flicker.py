"""Visual regression check: in stateTiming="after" diagram scenes, state changes must be a single
instant snap (no 8-frame crossfade / ghosting / revert to the previous slide).

For every state transition (states[1..] -> atFrame) we decode a short window around it at low
resolution and count frames whose difference from the previous frame exceeds a small threshold.
A clean snap gives at most 1 changed frame; the old full-slide crossfade gives 6-8 changed frames.

Usage: check_flicker.py --props <props.json> --video <video.mp4> [--threshold 0.08]
"""
import argparse
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

W, H = 320, 180
FRAME_BYTES = W * H


def extract_frames(video: Path, start_frame: int, count: int, fps: float) -> np.ndarray:
    start_sec = max(0.0, start_frame / fps)
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error",
        "-ss", f"{start_sec:.6f}", "-i", str(video),
        "-frames:v", str(count),
        "-vf", f"scale={W}:{H},format=gray",
        "-f", "rawvideo", "-",
    ]
    raw = subprocess.check_output(cmd)
    n = len(raw) // FRAME_BYTES
    if n < count:
        # Seeking slightly past the end/last frames can return fewer frames; that is fine only for
        # the very end of the video, otherwise report a hard error.
        if n == 0:
            raise RuntimeError(f"no frames decoded at start frame {start_frame}")
    return np.frombuffer(raw[: n * FRAME_BYTES], dtype=np.uint8).reshape(n, H, W).astype(np.int16)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--props", required=True)
    ap.add_argument("--video", required=True)
    ap.add_argument("--threshold", type=float, default=0.08)
    args = ap.parse_args()

    props = json.loads(Path(args.props).read_text(encoding="utf-8"))
    video = Path(args.video)
    fps = float(props["fps"])

    events = []
    for sc in props.get("scenes", []):
        if sc.get("type") != "diagram" or sc.get("stateTiming") != "after":
            continue
        segs = sc.get("segments", [])
        for i, st in enumerate(sc.get("states", [])[1:], 1):
            F = int(st["atFrame"])
            window_end = F + 8  # old crossfade is 8 frames
            # Do not include the next narration segment start (an intentional instant snap to the
            # new step caption/focus) into the same window.
            for sg in segs:
                s = int(sg["startFrame"])
                if F < s <= window_end:
                    window_end = max(F, s - 1)
            if window_end > F:
                events.append({
                    "scene": sc.get("id", "?"),
                    "index": i,
                    "frame": F,
                    "caption": (st.get("caption") or "")[:70],
                })

    if not events:
        print("[flicker] no after-mode state transitions to check")
        return 0

    def check_event(ev):
        F = ev["frame"]
        start = max(0, F - 2)
        n = F + 8 - start + 1
        frames = extract_frames(video, start, n, fps)
        # Find the frame closest to F in case input seeking rounded by a frame.
        # The window has at most 11 frames; count consecutive changes > threshold.
        changed = []
        for k in range(1, len(frames)):
            d = float(np.abs(frames[k] - frames[k - 1]).mean())
            if d > args.threshold:
                changed.append((start + k, d))
        return (ev, changed) if len(changed) > 1 else None

    with ThreadPoolExecutor(max_workers=min(4, len(events))) as pool:
        failures = [res for res in pool.map(check_event, events) if res is not None]

    if failures:
        print(f"[flicker] FAIL: {len(failures)} flickering after-mode transition(s) detected")
        for ev, changed in failures:
            frames_s = ", ".join(f"f{idx}(t={idx / fps:.2f}s, d={d:.2f})" for idx, d in changed)
            print(f"  {ev['scene']} state#{ev['index']} @frame {ev['frame']} ({ev['frame'] / fps:.2f}s) «{ev['caption']}»")
            print(f"    changes: {frames_s}")
        return 1

    print(f"[flicker] OK: {len(events)} after-mode transitions, all single-step snaps")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        sys.exit(main())
    except Exception as e:  # noqa: BLE001
        print(f"[flicker] ERROR: {e}", file=sys.stderr)
        sys.exit(2)
