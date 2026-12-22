"""Pure helpers for Whisper alignment (kept free of faster-whisper/torch imports for unit tests)."""
import re


def norm_tokens(s: str) -> list[str]:
    s = s.lower().replace("ё", "е")
    s = re.sub(r"[^\w\s]", " ", s, flags=re.UNICODE)
    return [t for t in s.split() if t]


def wer(ref: str, hyp: str) -> float:
    r = norm_tokens(ref)
    h = norm_tokens(hyp)
    if not r:
        return 0.0
    # Levenshtein on words
    d = list(range(len(h) + 1))
    for i, rw in enumerate(r, 1):
        prev = d[0]
        d[0] = i
        for j, hw in enumerate(h, 1):
            cur = d[j]
            cost = 0 if rw == hw else 1
            d[j] = min(d[j] + 1, d[j - 1] + 1, prev + cost)
            prev = cur
    return round(d[len(h)] / len(r), 3)


def monotonic(words: list[dict]) -> None:
    for i in range(1, len(words)):
        if words[i]["startMs"] < words[i - 1]["endMs"]:
            words[i]["startMs"] = words[i - 1]["endMs"]
        if words[i]["endMs"] < words[i]["startMs"]:
            words[i]["endMs"] = words[i]["startMs"]


def resolve_device(device_spec: str, compute_type: str | None) -> tuple[str, int, str]:
    device_index = 0
    if device_spec.startswith("cuda:"):
        device, idx = device_spec.split(":", 1)
        device_index = int(idx)
    else:
        device = device_spec
    resolved_compute = compute_type or ("int8" if device == "cpu" else "float16")
    return device, device_index, resolved_compute
