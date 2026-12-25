"""Batch TTS worker for Silero TTS v5 (Russian, native stress handling, fast).

Job JSON: {"segments": [{"id": "...", "text": "..."}]}
Writes <out-dir>/<id>.wav and <out-dir>/result.json.

Stress modes:
  default        manual accents: Silero Stress accentor marks "+" before stressed vowels, with a small override
                 for «уже» (always "уж+е" in our narration), then Silero TTS is called with put_accent=False so it
                 respects the explicit "+" marks (put_yo=True restores ё).
  --auto-accents Silero TTS places stress/ё/homographs itself (put_accent / put_stress_homo / put_yo / put_yo_homo).
"""
import argparse
import json
import os
import re
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch

from silero import silero_tts

from tts_numbers import cardinal, dative, genitive, genitive_after_iz, prepositional
from tts_utils import fix_nebukvennykh_stress

sys.stdout.reconfigure(encoding="utf-8")


def safe_id(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]", "_", s)


# «уже» is a homograph (у́же = narrower, уже́ = already). In this narration it is always the adverb уже́,
# while the accentor sometimes suggests "+уже". Normalize the marked word before synthesis.
UZHE_RE = re.compile(r"(?<![А-Яа-яЁё])\+?[уУ]\+?[жЖ]\+?[еЕ](?![А-Яа-яЁё])")
# Pronunciation-normalized roots (see ttsPronounce in src/voice/tts.ts): «тэсты» with stress on э,
# «индекс» → phonetic «индэкс» with stress on first syllable: +индэкс / +Индэкс.
TEST_ROOT_RE = re.compile(r"(?<![А-Яа-яЁё])\+?[тТ]\+?[эЭ]\+?[сС]\+?[тТ]\+?")
INDEX_ROOT_RE = re.compile(r"(?<![А-Яа-яЁё])\+?[иИ]\+?[нН]\+?[дД]\+?[эЭеЕ]\+?[кК]\+?[сС]")
# Fused «хэштаблица» (from ttsPronounce removing the hyphen): accentor wrongly stresses «а» after т;
# force stress on «и» and keep the word fused: хэштабл+ица / Хэштабл+ица.
HASH_TABLE_RE = re.compile(
    r"(?<![А-Яа-яЁё])\+?[хХ]\+?[эЭ]\+?[шШ]\+?[тТ]\+?[аА]\+?[бБ]\+?[лЛ]\+?[иИ]\+?[цЦ](?:\+?[а-яА-ЯЁё]){0,3}(?![А-Яа-яЁё])"
)
# Task title transliteration «Айланд Периметер» (stress on А and И) and difficulty «Изи» (stress on И).
ISLAND_RE = re.compile(
    r"(?<![А-Яа-яЁё])\+?[аА]\+?[йЙ]\+?[лЛ]\+?[аА]\+?[нН]\+?[дД](?![А-Яа-яЁё])"
)
PERIMETER_RE = re.compile(
    r"(?<![А-Яа-яЁё])\+?[пП]\+?[еЕ]\+?[рР]\+?[иИ]\+?[мМ]\+?[еЕ]\+?[тТ]\+?[еЕ]\+?[рР](?![А-Яа-яЁё])"
)
IZI_RE = re.compile(r"(?<![А-Яа-яЁё])\+?[иИ]\+?[зЗ]\+?[иИ](?![А-Яа-яЁё])")
# Task title «Мув зИроус» (stress on И) and «все нули» (stress on е, not «всё»).
ZIROUS_RE = re.compile(r"(?<![А-Яа-яЁё])\+?[зЗ]\+?[иИ]\+?[рР]\+?[оО]\+?[уУ]\+?[сС](?![А-Яа-яЁё])")
VSE_NULI_RE = re.compile(
    r"(?<![А-Яа-яЁё])\+?[вВ]\+?[сС]\+?[еЕ]\+?\s+[нН]\+?[уУ]\+?[лЛ]\+?[иИ](?![А-Яа-яЁё])"
)


def fix_overrides(marked: str) -> str:
    def repl(m: re.Match[str]) -> str:
        word = m.group(0).lstrip("+")
        return "Уж+е" if word[:1].isupper() else "уж+е"

    s = UZHE_RE.sub(repl, marked)
    s = TEST_ROOT_RE.sub(lambda m: "Т+эст" if m.group(0).lstrip("+")[:1].isupper() else "т+эст", s)
    s = INDEX_ROOT_RE.sub(lambda m: "+Индэкс" if m.group(0).lstrip("+")[:1].isupper() else "+индэкс", s)
    s = ISLAND_RE.sub(lambda m: "+Айланд" if m.group(0).lstrip("+")[:1].isupper() else "+айланд", s)
    s = PERIMETER_RE.sub(lambda m: "Пер+иметер" if m.group(0).lstrip("+")[:1].isupper() else "пер+иметер", s)
    s = IZI_RE.sub(lambda m: "+Изи" if m.group(0).lstrip("+")[:1].isupper() else "+изи", s)
    s = ZIROUS_RE.sub(lambda m: "З+ироус" if m.group(0).lstrip("+")[:1].isupper() else "з+ироус", s)
    s = VSE_NULI_RE.sub(lambda m: "Вс+е нул+и" if m.group(0).lstrip("+")[:1].isupper() else "вс+е нул+и", s)

    def hash_table_repl(m: re.Match[str]) -> str:
        word = m.group(0).replace("+", "")
        return ("Х" if word[:1].isupper() else "х") + "эштабл+иц" + word[9:]

    s = HASH_TABLE_RE.sub(hash_table_repl, s)
    s = fix_nebukvennykh_stress(s)
    return s


# ---------- normalization for Silero v5: it drops bare digits and mangles Latin words ----------

LATIN_MAP = [
    (r"исключение\s+IllegalArgumentException", "исключение о недопустимом аргументе"),
    (r"IllegalArgumentException", "исключение о недопустимом аргументе"),
    (r"Two Sum", "Ту Сам"),
    (r"Contains Duplicate", "Контэйнс Дюпликэйт"),
    (r"\bcontainsDuplicate\b", "контэйнс дюпликэйт"),
    (r"Majority Element", "Маджорити Элемент"),
    (r"\bMajority\b", "Маджорити"),
    (r"\bfollow up\b", "фоллоу ап"),
    (r"\bcandidate\b", "кандидат"),
    (r"\bcount\b", "каунт"),
    (r"\boccurrences\b", "окёрэнсис"),
    (r"Remove Duplicates from Sorted Array", "Римув Дюпликэйтс фром Сортид Эррэй"),
    (r"\bslow\b", "слоу"),
    (r"\bfast\b", "фаст"),
    (r"Move Zeroes", "Мув зИроус"),
    (r"\bwrite\b", "райт"),
    (r"\bMaven\b", "Мэйвен"),
    (r"Search Insert Position", "Сёрч Инсёрт Позишн"),
    (r"\bsearchInsert\b", "сёрч инсёрт"),
    (r"Single Number", "Сингл Намбэр"),
    (r"\bsingleNumber\b", "сингл намбэр"),
    (r"\bresult\b", "результат"),
    (r"\bSolution\b", "Солюшн"),
    (r"\bint\b", "инт"),
    (r"\bnum\b", "нам"),
    (r"Max Consecutive Ones", "Макс Консекьютив Уанс"),
    (r"\bcurrent\b", "каррент"),
    (r"\bbest\b", "бэст"),
    (r"\beach\b", "ич"),
    (r"Best Time to Buy and Sell Stock", "Бэст Тайм ту Бай энд Сэлл Сток"),
    (r"\bmaxProfit\b", "макс профит"),
    (r"\bminPrice\b", "мин прайс"),
    (r"Valid Palindrome", "Вэлид Палиндроум"),
    (r"\bisPalindrome\b", "из палиндроум"),
    (r"A man, a plan, a canal: Panama", "Э мэн, э плэн, э кэнал: Пэнамэ"),
    (r"\bamanaplanacanalpanama\b", "э мэн э плэн э кэнал пэнамэ"),
    (r"\brace a car\b", "рэйс э кар"),
    (r"\braceacar\b", "рэйсэкар"),
    (r"\bA1b2b1a\b", "а один би два би один а"),
    (r"Binary Search", "Байнари Сёч"),
    (r"Valid Parentheses", "Вэлид Пэрэнтэсис"),
    (r"\bisValid\b", "из валид"),
    (r"\bArrayDeque\b", "эррэй дэк"),
    (r"UnsupportedOperationException", "исключение о неподдерживаемой операции"),
    (r"Longest Substring Without Repeating Characters", "Лонгэст Сабстринг Уизаут Рипитинг Кэрэктерс"),
    (r"Median of Two Sorted Arrays", "Мидиан ов Ту Сортид Эррэйс"),
    (r"Longest Palindromic Substring", "Лонгэст Палиндромик Сабстринг"),
    (r"Add Two Numbers", "Эдд Ту Намбэрс"),
    (r"Zigzag Conversion", "Зигзаг Конвёршн"),
    (r"Island Perimeter", "Айланд Периметер"),
    (r"\bislandPerimeter\b", "айланд периметер"),
    (r"\bsearch\b", "сёрч"),
    (r"\bleft\b", "лефт"),
    (r"\bright\b", "райт"),
    (r"\bmid\b", "мид"),
    (r"\bboolean\b", "булиан"),
    (r"\bnull\b", "нал"),
    (r"LeetCode", "Литкод"),
    (r"\bEasy\b", "Изи"),
    (r"\bMedium\b", "Медиум"),
    (r"\bHard\b", "Хард"),
    (r"\bTDD\b", "ти ди ди"),
    (r"\btwoSum\b", "ту сам"),
    (r"\bnums\b", "намс"),
    (r"\bfor-each\b", "фор-ич"),
    (r"\bHashSet\b", "хэш-сэт"),
    (r"\bSet\b", "сэт"),
    (r"\badd\b", "эдд"),
    (r"\bfalse\b", "фолс"),
    (r"\btrue\b", "тру"),
    (r"\bHashMap\b", "хэш-мапу"),
    (r"\bMap\b", "мапу"),
    (r"\bseen\b", "син"),
    (r"\bfor\b", "фор"),
    (r"\bJava\b", "Джава"),
    (r"(?<![A-Za-z])i(?![A-Za-z])", "ай"),
    (r"(?<![A-Za-z])j(?![A-Za-z])", "джей"),
    (r"(?<![A-Za-z])n(?![A-Za-z])", "эн"),
    (r"(?<![A-Za-z])r(?![A-Za-z])", "эр"),
    (r"(?<![A-Za-z])e(?![A-Za-z])", "е"),
    (r"(?<![A-Za-z])a(?![A-Za-z])", "а"),
    (r"(?<![A-Za-z])c(?![A-Za-z])", "цэ"),
    (r"(?<![A-Za-z])b(?![A-Za-z])", "бэ"),
]


def normalize_for_silero(text: str) -> str:
    s = text
    for pat, rep in LATIN_MAP:
        s = re.sub(pat, rep, s)
    # Fuse «хэш-таблица» so HASH_TABLE_RE in fix_overrides forces хэштабл+ица.
    s = re.sub(r"([хХ])эш\s*-\s*(таблиц)", r"\1эш\2", s)
    # «стек» and its declensions: hard т + stress on э (стэк, стэка, стэком, ...)
    s = re.sub(r"(?<![А-Яа-яЁё])([сС])тек(а|у|ом|е|и|ов|ам|ами|ах)?(?![А-Яа-яЁё])", r"\1тэк\2", s)
    # «тест*» / «индекс» phonetic hard-consonant respellings (now Silero-specific; TS common layer keeps normal spelling)
    s = re.sub(r"(?<![А-Яа-яЁё])([тТ])ест", r"\1эст", s)
    s = re.sub(r"(?<![А-Яа-яЁё])([иИ])ндекс", r"\1ндэкс", s)
    # phrase-level grammar first
    s = re.sub(r"\bиз\s+(\d+)\s+(элементов|чисел|значений)\b", lambda m: f"из {genitive_after_iz(int(m.group(1)))} {m.group(2)}", s)
    s = re.sub(r"\bоколо\s+(\d+)", lambda m: "около " + genitive(int(m.group(1))), s)
    s = re.sub(r"\bравен\s+(\d+)", lambda m: "равен " + dative(int(m.group(1))), s)
    s = re.sub(r"\bравно\s+(\d+)", lambda m: "равно " + dative(int(m.group(1))), s)
    s = re.sub(
        r"(?<![А-Яа-яЁё])(на|в|во|при|о|об|обо)\s+(\d+)\s+([А-Яа-яЁё-]+)",
        lambda m: f"{m.group(1)} {prepositional(int(m.group(2)))} {m.group(3)}"
        if re.search(r"(?:ах|ях|е|ии)$", m.group(3), re.IGNORECASE)
        else m.group(0),
        s,
    )
    # remaining numbers: nominative cardinal (lists, indices, counts)
    s = re.sub(r"\d+", lambda m: cardinal(int(m.group(0))), s)
    return s


SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?…])\s+")
PHRASE_SPLIT_RE = re.compile(r"(?<=[,;:])\s+")
MAX_TTS_CHUNK_CHARS = 110
CHUNK_GAP_MS = 55


def split_for_tts(text: str) -> list[str]:
    """Split long narration into sentence-sized chunks.

    Silero v5 can drop the first sentence of a long reply, so each chunk is synthesized separately and
    the resulting waveforms are concatenated with a short natural pause.
    """
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return [text]
    chunks: list[str] = []
    cur = ""
    for sentence in (s for s in SENTENCE_SPLIT_RE.split(text) if s.strip()):
        pieces = [sentence]
        if len(sentence) > MAX_TTS_CHUNK_CHARS:
            pieces = []
            buf = ""
            for phrase in PHRASE_SPLIT_RE.split(sentence):
                if buf and len(buf) + 1 + len(phrase) > MAX_TTS_CHUNK_CHARS:
                    pieces.append(buf)
                    buf = phrase
                else:
                    buf = f"{buf} {phrase}".strip()
            if buf:
                pieces.append(buf)
        for piece in pieces:
            if cur and len(cur) + 1 + len(piece) > MAX_TTS_CHUNK_CHARS:
                chunks.append(cur)
                cur = piece
            else:
                cur = f"{cur} {piece}".strip()
    if cur:
        chunks.append(cur)
    return chunks or [text]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--speaker", default="xenia")
    ap.add_argument("--sample-rate", type=int, default=48000)
    ap.add_argument("--auto-accents", action="store_true", help="let Silero TTS place stress itself instead of manual '+' marks")
    args = ap.parse_args()

    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    segments = job["segments"]
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    t0 = time.time()
    model, _ = silero_tts(language="ru", speaker="v5_ru")
    load_s = time.time() - t0
    accentor = None if args.auto_accents else __import__("silero_stress").load_accentor()
    print(f"LOADED silero v5_ru in {load_s:.1f}s; speaker={args.speaker}; mode={'auto' if args.auto_accents else 'manual'}", flush=True)

    result = {
        "engine": "silero-v5",
        "speaker": args.speaker,
        "accentMode": "auto" if args.auto_accents else "manual",
        "loadSec": round(load_s, 2),
        "segments": {},
    }

    for seg in segments:
        sid = safe_id(seg["id"])
        # The common dictionary layer keeps normal spelling (no Qwen stress capitals); Silero applies
        # its own "+" accents via silero_stress/fix_overrides.
        raw = normalize_for_silero(seg["text"].strip()).replace("\u0301", "")
        chunks = split_for_tts(raw)
        t1 = time.time()
        wav_parts: list[np.ndarray] = []
        gap = np.zeros(int(args.sample_rate * CHUNK_GAP_MS / 1000), dtype=np.float32)
        tts_chunks: list[str] = []
        for ci, chunk in enumerate(chunks):
            if args.auto_accents:
                # Keep explicit overrides (e.g. «+индэксы» instead of Silero's «инд+эксы»); Silero's accentor
                # preserves existing "+" marks and adds stress to the remaining words.
                tts_text = fix_overrides(chunk)
                kw = dict(put_accent=True, put_stress_homo=True, put_yo=True, put_yo_homo=True)
            else:
                marked = fix_overrides(accentor(chunk))
                tts_text = marked
                kw = dict(put_accent=False, put_stress_homo=False, put_yo=True, put_yo_homo=False)
            tts_chunks.append(tts_text)
            with torch.inference_mode():
                audio = model.apply_tts(text=tts_text, speaker=args.speaker, sample_rate=args.sample_rate, **kw)
            part = audio.squeeze().cpu().numpy() if hasattr(audio, "cpu") else np.asarray(audio).squeeze()
            part = np.asarray(part, dtype=np.float32).reshape(-1)
            if ci > 0:
                wav_parts.append(gap)
            wav_parts.append(part)
        gen_s = time.time() - t1
        tts_text = " | ".join(tts_chunks)
        wav = np.concatenate(wav_parts).astype(np.float32)
        out = out_dir / f"{sid}.wav"
        tmp = out_dir / f"{sid}.tmp-{os.getpid()}.wav"
        sf.write(str(tmp), wav, args.sample_rate, subtype="PCM_16")
        os.replace(tmp, out)
        dur = len(wav) / args.sample_rate
        result["segments"][seg["id"]] = {
            "file": out.name,
            "sampleRate": args.sample_rate,
            "durationMs": round(dur * 1000),
            "genMs": round(gen_s * 1000),
            "ttsText": tts_text,
            "chunks": len(chunks),
        }
        print(f"SEG {seg['id']} dur={dur:.2f}s gen={gen_s:.2f}s rtf={gen_s / max(dur, 0.01):.2f} chunks={len(chunks)}", flush=True)

    result_tmp = out_dir / f"result.tmp-{os.getpid()}.json"
    result_tmp.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(result_tmp, out_dir / "result.json")
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
