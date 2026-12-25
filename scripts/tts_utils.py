"""Pure helpers for Qwen TTS batching and boundary guards (free of torch/qwen imports)."""
import re

from align_utils import norm_tokens


class RequestCancelled(Exception):
    """Raised when the client disconnects and its GPU worker request should be abandoned."""


GUARD_HEAD_WORDS = ("проверка", "звука")
GUARD_TAIL_WORDS = ("запись", "окончена")
GUARD_HEAD_PADDING_MS = 120
GUARD_TAIL_PADDING_MS = 20


def boundary_guard_text(text: str, with_tail: bool = True) -> str:
    """Put disposable speech around the requested text, absorbing Qwen's edge artifacts.

    The final narration segment can omit the trailing guard (`with_tail=False`) so the model
    finishes its sentence with natural falling intonation instead of continuing into a guard.
    """
    stripped = text.strip()
    if not stripped:
        raise ValueError("cannot add a boundary guard to empty text")
    if with_tail:
        return f"Проверка звука. … {stripped} … Запись окончена."
    return f"Проверка звука. … {stripped}"


def guarded_cut_bounds(words: list[dict], duration_ms: int, require_tail: bool = True) -> tuple[int, int, int, int]:
    """Return cut start/end plus narration slice indexes in the original word list.

    Whisper must recognize different multi-word guards at both edges when `require_tail` is
    true. The cut stays in the pauses next to the actual narration; the final guard's start is a
    safer right boundary than the last narration word's often-early Whisper timestamp. With
    `require_tail=False` (head-only guard on the final segment) the narration runs to the end of
    the generated clip.
    """
    lexical = [(i, w) for i, w in enumerate(words) if norm_tokens(w.get("text", ""))]
    head_n = len(GUARD_HEAD_WORDS)
    tail_n = len(GUARD_TAIL_WORDS) if require_tail else 0
    min_words = head_n + tail_n + 1
    if len(lexical) < min_words:
        raise ValueError("guarded alignment must contain the required guards and at least one narration word")

    actual_head = tuple(token for _, w in lexical[:head_n] for token in norm_tokens(w.get("text", "")))
    if actual_head != GUARD_HEAD_WORDS:
        got = " ".join(w.get("text", "") for _, w in lexical[:head_n])
        raise ValueError(f"missing leading guard, got {got!r}")
    if require_tail:
        actual_tail = tuple(token for _, w in lexical[-tail_n:] for token in norm_tokens(w.get("text", "")))
        if actual_tail != GUARD_TAIL_WORDS:
            got = " ".join(w.get("text", "") for _, w in lexical[-tail_n:])
            raise ValueError(f"missing trailing guard, got {got!r}")

    head = lexical[head_n - 1][1]
    main_first = lexical[head_n][1]
    start_ms = max(int(head["endMs"]), int(main_first["startMs"]) - GUARD_HEAD_PADDING_MS)
    if require_tail:
        tail = lexical[-tail_n][1]
        main_last = lexical[-tail_n - 1][1]
        end_ms = min(int(tail["startMs"]), max(int(main_last["endMs"]), int(tail["startMs"]) - GUARD_TAIL_PADDING_MS))
        narration_to = lexical[-tail_n][0]
    else:
        end_ms = duration_ms
        narration_to = len(words)
    start_ms = max(0, min(start_ms, duration_ms))
    end_ms = max(0, min(end_ms, duration_ms))
    if end_ms <= start_ms:
        raise ValueError(f"invalid guarded cut: start={start_ms}ms end={end_ms}ms")
    narration_from = lexical[head_n - 1][0] + 1
    return start_ms, end_ms, narration_from - 1, narration_to


def silence_boundary_offset(
    rms_db: list[float],
    *,
    frame_ms: int = 10,
    threshold_db: float = -45.0,
    min_silence_ms: int = 80,
    keep_ms: int = 80,
) -> int:
    """Find the first quiet run after a timing-based boundary and return a safe inward offset.

    Whisper can place a guard boundary inside the adjacent spoken word. Cutting a little inside
    a real silence removes that residual syllable (at the head) or preserves the final decay (at
    the tail) without including the following guard. Returns zero when no sufficiently quiet run
    exists; the caller keeps the original boundary.
    """
    run_start: int | None = None
    min_frames = max(1, min_silence_ms // frame_ms)
    for i in range(len(rms_db) + 1):
        quiet = i < len(rms_db) and rms_db[i] < threshold_db
        if quiet and run_start is None:
            run_start = i
        if not quiet and run_start is not None:
            run_frames = i - run_start
            if run_frames >= min_frames:
                return run_start * frame_ms + min(keep_ms, (run_frames * frame_ms) // 2)
            run_start = None
    return 0


def fix_nebukvennykh_stress(marked: str) -> str:
    """Keep the stress on «у» in «небуквенных» (Silero Stress wrongly puts it on «е»)."""
    pattern = re.compile(
        r"(?<![А-Яа-яЁё])\+?[нН]\+?[еЕ]\+?[бБ]\+?[уУ]\+?[кК]\+?[вВ]\+?[еЕ]\+?[нН]\+?[нН](?:\+?[а-яА-ЯЁё])*(?![А-Яа-яЁё])"
    )

    def repl(m: re.Match[str]) -> str:
        word = m.group(0).replace("+", "")
        return f"{word[:3]}+{word[3:]}"

    return pattern.sub(repl, marked)


def safe_id(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]", "_", s)


def group_batches(segments: list[dict], batch_size: int) -> list[list[dict]]:
    """Group segments of similar text length into evenly sized batches.

    Balanced sizes avoid a tiny tail batch underutilizing the GPU (e.g. 43 segments with
    batch_size=8 become 8,7,7,7,7,7 instead of 8,8,8,8,8,3).
    """
    if batch_size <= 1:
        return [[seg] for seg in segments]
    if not segments:
        return []
    ordered = sorted(segments, key=lambda seg: len(seg["text"].strip()), reverse=True)
    batch_count = (len(ordered) + batch_size - 1) // batch_size
    base, extra = divmod(len(ordered), batch_count)
    batches: list[list[dict]] = []
    pos = 0
    for i in range(batch_count):
        size = base + (1 if i < extra else 0)
        batches.append(ordered[pos : pos + size])
        pos += size
    return batches
