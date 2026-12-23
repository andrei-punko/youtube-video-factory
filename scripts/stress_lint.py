"""Text-side stress review for narration (Silero Stress accentor).

Whisper WER cannot verify stress (чи́сла vs числа́ look identical in text), so this script:
  1) accentizes every narration segment (marks the stressed vowel with "+" before it);
  2) flags Russian homographs whose stress depends on context (числа, уже, стоит, ...);
  3) flags risky "число + два/две" constructions.
Writes content/<slug>/stress/accented.md and report.json for manual review.

This is a text-side lint, not an acoustic check of the synthesized audio. The accentor itself is
not perfect (e.g. it may stress "уже" wrongly in some contexts), so treat flags as a checklist.
"""
import argparse
import json
import re
import sys
from pathlib import Path

from silero_stress import load_accentor

sys.stdout.reconfigure(encoding="utf-8")

# Common Russian homographs (normalized, without ё). Not exhaustive: covers words that appear
# in tech narration often enough to be worth a manual look.
HOMOGRAPHS = {
    "числа", "замок", "замка", "замке", "мука", "муки", "стоит", "стоят", "уже", "плачу",
    "дорога", "дороги", "потом", "белки", "атлас", "ирис", "хлопок", "орган", "пропасть",
    "село", "стрелки", "кружки", "трусы", "полки", "вина", "броня", "видение", "языковой",
    "развитой", "характерный", "окуни", "соли", "пили", "жила", "мела", "мыла", "начала",
    "отзыва", "образа", "слова", "дела",
}

RISK_PATTERNS = [
    (re.compile(r"\bчисл[оа]\s+(две|два|три|четыре)\b", re.IGNORECASE), "число + числительное: проверьте род (два/две)"),
    (re.compile(r"\bчисл[оа]\s+\d+\b", re.IGNORECASE), "число + цифра: TTS может выбрать неверный род (два/две)"),
]


def norm(word: str) -> str:
    return re.sub(r"[^а-яё]", "", word.lower()).replace("ё", "е")


def accents(text: str) -> str:
    try:
        return acc(text)
    except Exception as exc:  # noqa: BLE001
        return f"[accent error: {exc}] {text}"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--script", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--strict", action="store_true", help="exit with code 1 if any flags are found")
    args = ap.parse_args()

    script = json.loads(Path(args.script).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    global acc
    acc = load_accentor()

    flags = []
    lines = [f"# Accented narration — {script.get('title', '')}", "", "Stress is marked with `+` before the stressed vowel.", ""]
    total = 0
    for scene in script["scenes"]:
        lines.append(f"## {scene.get('id', scene['type'])}")
        lines.append("")
        for seg in scene["segments"]:
            total += 1
            marked = accents(seg["text"])
            lines.append(f"- **{seg['id']}**: {marked}")
            for m in re.finditer(r"[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*", seg["text"]):
                w = norm(m.group(0))
                if w in HOMOGRAPHS:
                    flags.append({"segment": seg["id"], "word": m.group(0), "kind": "homograph", "text": seg["text"], "accented": marked})
            for rx, kind in RISK_PATTERNS:
                if rx.search(seg["text"]):
                    flags.append({"segment": seg["id"], "word": rx.search(seg["text"]).group(0), "kind": kind, "text": seg["text"], "accented": marked})
        lines.append("")

    (out_dir / "accented.md").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    (out_dir / "report.json").write_text(
        json.dumps({"segments": total, "flags": flags}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n"
    )

    print(f"[stress] accented {total} segments → {out_dir / 'accented.md'}")
    print(f"[stress] risky words for manual review: {len(flags)}")
    for f in flags:
        print(f"  [{f['segment']}] {f['kind']}: «{f['word']}» — {f['accented']}")
    if args.strict and flags:
        sys.exit(1)


if __name__ == "__main__":
    main()
