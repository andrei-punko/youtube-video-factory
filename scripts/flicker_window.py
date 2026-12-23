"""Pure event/window helpers for `check_flicker.py` (no numpy/ffmpeg imports)."""

from __future__ import annotations

from typing import Any


def collect_events(props: dict[str, Any]) -> list[dict[str, Any]]:
    """Collect after-mode state transitions with their per-event check window.

    The window starts 8 frames after `F` (the old crossfade length) and stops right before
    the next narration segment start so an intentional instant snap to the next caption/focus
    is not counted as flicker.
    """
    events: list[dict[str, Any]] = []
    for sc in props.get("scenes", []):
        if sc.get("type") != "diagram" or sc.get("stateTiming") != "after":
            continue
        segs = sc.get("segments", [])
        for i, st in enumerate(sc.get("states", [])[1:], 1):
            F = int(st["atFrame"])
            window_end = F + 8
            for sg in segs:
                s = int(sg["startFrame"])
                if F < s <= window_end:
                    window_end = max(F, s - 1)
            if window_end > F:
                events.append({
                    "scene": sc.get("id", "?"),
                    "index": i,
                    "frame": F,
                    "window_end": window_end,
                    "caption": (st.get("caption") or "")[:70],
                })
    return events


def frame_window(ev: dict[str, Any]) -> tuple[int, int]:
    """Return (start_frame, frame_count) decoded around the transition."""
    F = int(ev["frame"])
    start = max(0, F - 2)
    n = int(ev["window_end"]) - start + 1
    return start, max(n, 1)
