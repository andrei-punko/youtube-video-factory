import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from align_utils import monotonic, norm_tokens, resolve_device, wer  # noqa: E402
from flicker_window import collect_events, frame_window  # noqa: E402
from tts_numbers import cardinal, dative, genitive, genitive_after_iz, prepositional  # noqa: E402
from tts_utils import boundary_guard_text, fix_nebukvennykh_stress, group_batches, guarded_cut_bounds, safe_id, silence_boundary_offset  # noqa: E402


class HelperTests(unittest.TestCase):
    def test_group_batches_balanced(self):
        segs = [{"id": str(i), "text": "x" * (i + 1)} for i in range(43)]
        batches = group_batches(segs, 8)
        self.assertEqual([len(b) for b in batches], [8, 7, 7, 7, 7, 7])
        self.assertEqual(sorted(s["id"] for b in batches for s in b), sorted(s["id"] for s in segs))
        segs44 = [{"id": str(i), "text": "x" * (i + 1)} for i in range(44)]
        self.assertEqual([len(b) for b in group_batches(segs44, 8)], [8, 8, 7, 7, 7, 7])
        self.assertEqual(len(group_batches(segs44, 1)), 44)
        self.assertEqual(group_batches([], 8), [])

    def test_safe_id(self):
        self.assertEqual(safe_id("a/b c"), "a_b_c")

    def test_silero_stress_override_nebukvennykh(self):
        self.assertEqual(fix_nebukvennykh_stress("небукв+енных"), "неб+уквенных")
        self.assertEqual(fix_nebukvennykh_stress("Небукв+енных символов"), "Неб+уквенных символов")
        self.assertEqual(fix_nebukvennykh_stress("небуквенных"), "неб+уквенных")

    def test_boundary_guard_text(self):
        self.assertEqual(boundary_guard_text(" Здравствуйте. "), "Проверка звука. … Здравствуйте. … Запись окончена.")
        self.assertEqual(boundary_guard_text(" Здравствуйте! ", with_tail=False), "Проверка звука. … Здравствуйте!")
        with self.assertRaises(ValueError):
            boundary_guard_text("  ")

    def test_guarded_cut_bounds_preserves_narration_tail(self):
        words = [
            {"text": "Проверка", "startMs": 0, "endMs": 200},
            {"text": "звука.", "startMs": 200, "endMs": 400},
            {"text": "Первое", "startMs": 600, "endMs": 900},
            {"text": "слово", "startMs": 900, "endMs": 1200},
            {"text": "Запись", "startMs": 1800, "endMs": 2000},
            {"text": "окончена.", "startMs": 2000, "endMs": 2200},
        ]
        self.assertEqual(guarded_cut_bounds(words, 2400), (480, 1780, 1, 4))

    def test_guarded_cut_bounds_head_only_keeps_natural_ending(self):
        words = [
            {"text": "Проверка", "startMs": 0, "endMs": 200},
            {"text": "звука.", "startMs": 200, "endMs": 400},
            {"text": "Последняя", "startMs": 600, "endMs": 900},
            {"text": "фраза!", "startMs": 900, "endMs": 1500},
        ]
        self.assertEqual(guarded_cut_bounds(words, 1800, require_tail=False), (480, 1800, 1, 4))

    def test_guarded_cut_bounds_requires_both_outer_guards(self):
        words = [
            {"text": "Проверка", "startMs": 0, "endMs": 200},
            {"text": "звука.", "startMs": 200, "endMs": 400},
            {"text": "текст", "startMs": 600, "endMs": 900},
            {"text": "без", "startMs": 1000, "endMs": 1200},
            {"text": "маркера", "startMs": 1200, "endMs": 1400},
        ]
        with self.assertRaisesRegex(ValueError, "trailing guard"):
            guarded_cut_bounds(words, 1600)
        with self.assertRaisesRegex(ValueError, "leading guard"):
            guarded_cut_bounds(list(reversed(words)), 1600)

    def test_silence_boundary_offset_preserves_edge_decay(self):
        rms_db = [-20.0] * 8 + [-55.0] * 25 + [-18.0] * 10
        # 80 ms of remaining speech, then 250 ms of silence: move 80 ms into that silence.
        self.assertEqual(silence_boundary_offset(rms_db), 160)

    def test_silence_boundary_offset_rejects_short_or_loud_pauses(self):
        self.assertEqual(silence_boundary_offset([-20.0] * 5 + [-55.0] * 5 + [-20.0] * 5), 0)
        self.assertEqual(silence_boundary_offset([-35.0] * 30), 0)

    def test_resolve_device(self):
        self.assertEqual(resolve_device("cuda:1", "float16"), ("cuda", 1, "float16"))
        self.assertEqual(resolve_device("cuda:0", None), ("cuda", 0, "float16"))
        self.assertEqual(resolve_device("cpu", None), ("cpu", 0, "int8"))

    def test_wer_and_tokens(self):
        self.assertEqual(norm_tokens("Ёлка, Test!"), ["елка", "test"])
        self.assertEqual(wer("a b", "a b"), 0.0)
        self.assertEqual(wer("a b c", "a x c"), 0.333)

    def test_tts_numbers(self):
        for n in range(0, 121):
            self.assertTrue(cardinal(n), n)
        self.assertEqual(cardinal(65), "шестьдесят пять")
        self.assertEqual(cardinal(100), "сто")
        self.assertEqual(cardinal(1234), "одна тысяча двести тридцать четыре")
        self.assertEqual(cardinal(1000000), "один миллион")
        self.assertEqual(cardinal(2500), "две тысячи пятьсот")
        self.assertEqual(cardinal(2000000), "два миллиона")
        self.assertEqual(dative(13), "тринадцати")
        self.assertEqual(dative(20), "двадцати")
        self.assertEqual(dative(21), "двадцати одному")
        self.assertEqual(dative(0), "нулЮ")
        self.assertEqual(genitive(3), "трёх")
        self.assertEqual(genitive(2), "двух")
        self.assertEqual(genitive(50), "пятидесяти")
        self.assertEqual(genitive(0), "нулЯ")
        self.assertEqual(prepositional(9), "девяти")
        self.assertEqual(prepositional(2), "двух")
        self.assertEqual(prepositional(200), "двухстах")
        self.assertEqual(prepositional(21), "двадцати одном")
        self.assertEqual(genitive_after_iz(1000), "тысячи")
        self.assertEqual(genitive_after_iz(10000), "десяти тысяч")

    def test_flicker_window_bounds(self):
        def props(next_segment_start):
            return {"scenes": [{
                "id": "idea",
                "type": "diagram",
                "stateTiming": "after",
                "segments": [{"startFrame": 0}, {"startFrame": next_segment_start}],
                "states": [{"atFrame": 0}, {"atFrame": 100, "caption": "x"}],
            }]}

        # Next segment starts after the 8-frame crossfade window: full window F..F+8.
        events = collect_events(props(200))
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["window_end"], 108)
        self.assertEqual(frame_window(events[0]), (98, 11))

        # Next segment starts 2 frames after F: window stops before its intentional snap.
        events = collect_events(props(102))
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["window_end"], 101)
        self.assertEqual(frame_window(events[0]), (98, 4))

        # Next segment starts on the very next frame: nothing to check.
        self.assertEqual(collect_events(props(101)), [])

    def test_monotonic(self):
        words = [
            {"text": "a", "startMs": 0, "endMs": 100},
            {"text": "b", "startMs": 50, "endMs": 120},
            {"text": "c", "startMs": 110, "endMs": 90},
        ]
        monotonic(words)
        self.assertEqual(words[1]["startMs"], 100)
        self.assertGreaterEqual(words[2]["startMs"], words[1]["endMs"])
        self.assertGreaterEqual(words[2]["endMs"], words[2]["startMs"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
