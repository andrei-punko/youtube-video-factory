import { test } from "node:test";
import assert from "node:assert/strict";
import { cacheHash, collectSegments, spreadWords, ttsNormalizeNumbers, ttsPronounce } from "../src/voice/tts.js";

test("ttsPronounce keeps greetings and the closing phrase intact", () => {
  assert.equal(ttsPronounce("Добрый день!"), "Добрый день!");
  assert.equal(ttsPronounce("Всего хорошего, до новых встреч!"), "Всего хорошего, до новых встреч!");
});

test("ttsPronounce applies pronunciation dictionary", () => {
  const out = ttsPronounce("Работаем по TDD: тесты, стек, хэш-таблица, подстрока, Two Sum, Easy, LeetCode.");
  assert.match(out, /ти ди ди/);
  assert.match(out, /тэсты/);
  assert.match(out, /стэк/);
  assert.match(out, /хэштаблица/);
  assert.match(out, /подстрокА/);
  assert.match(out, /ту сам/);
  assert.match(out, /Изи/);
  assert.match(out, /Литкод/);
});

test("TTS layers differ by engine: Qwen keeps stress marks, edge gets normal orthography", () => {
  // Qwen: stress marks, phonetic respellings and Latin dictionary (including HashMap)
  assert.equal(ttsPronounce("HashMap", "qwen-clone"), "хэшмАпа");
  assert.equal(ttsPronounce("хэш-мапу", "qwen-clone"), "хэшмАпу");
  assert.equal(ttsPronounce("тесты", "qwen-clone"), "тэсты");
  assert.equal(ttsPronounce("протестировать", "qwen-clone"), "протестировать");
  assert.equal(ttsPronounce("стек", "qwen-clone"), "стэк");
  assert.equal(ttsPronounce("подстрока", "qwen-clone"), "подстрокА");
  // edge: common layer only — normal orthography, no uppercase stress marks
  assert.equal(ttsPronounce("HashMap", "edge"), "хэш-мапа");
  assert.equal(ttsPronounce("хэш-мапу", "edge"), "хэш-мапу");
  assert.equal(ttsPronounce("тесты", "edge"), "тесты");
  assert.equal(ttsPronounce("протестировать", "edge"), "протестировать");
  assert.equal(ttsPronounce("стек", "edge"), "стек");
  assert.equal(ttsPronounce("подстрока", "edge"), "подстрока");
  assert.equal(ttsPronounce("TypeScript", "edge"), "Тайпскрипт");
  assert.equal(ttsPronounce("UnsupportedOperationException", "edge"), "о неподдерживаемой операции");
  // numbers are normalized for every engine
  assert.equal(ttsPronounce("около 3", "edge"), "около трёх");
  // edge stress override: «таргет» → «та́ргет» with combining acute; Silero/Qwen keep plain spelling for their own accentors
  assert.equal(ttsPronounce("таргет и таргета", "edge"), "та\u0301ргет и та\u0301ргета");
  assert.equal(ttsPronounce("таргет и таргета", "silero"), "таргет и таргета");
  assert.equal(ttsPronounce("таргет и таргета", "qwen-clone"), "таргет и таргета");
});

test("ttsNormalizeNumbers handles grammar-sensitive numbers", () => {
  assert.equal(ttsNormalizeNumbers("из 1000 элементов"), "из тысячи элементов");
  assert.equal(ttsNormalizeNumbers("из 10000 элементов"), "из десяти тысяч элементов");
  assert.equal(ttsNormalizeNumbers("около 3"), "около трёх");
  assert.equal(ttsNormalizeNumbers("около 2"), "около двух");
  assert.equal(ttsNormalizeNumbers("около 50"), "около пятидесяти");
  assert.equal(ttsNormalizeNumbers("равен 13"), "равен тринадцати");
  assert.equal(ttsNormalizeNumbers("равен 20"), "равен двадцати");
  assert.equal(ttsNormalizeNumbers("равен 21"), "равен двадцати одному");
  assert.equal(ttsNormalizeNumbers("равно 3"), "равно трём");
  assert.equal(ttsNormalizeNumbers("равен 9"), "равен девяти");
  assert.equal(ttsNormalizeNumbers("равен 0"), "равен нулЮ");
  assert.equal(ttsNormalizeNumbers("2"), "два");
  assert.equal(ttsNormalizeNumbers("1000000"), "один миллион");
  assert.equal(ttsNormalizeNumbers("2500"), "две тысячи пятьсот");
  assert.equal(ttsNormalizeNumbers("2000000"), "два миллиона");
});

test("ttsPronounce stresses oblique forms of ноль", () => {
  const out = ttsPronounce("работает на нуле, равен нулю, с нуля, нули, нулей, нулям, нулями, нулях");
  assert.match(out, /на нулЕ/);
  assert.match(out, /равен нулЮ/);
  assert.match(out, /с нулЯ/);
  assert.match(out, /нулИ/);
  assert.match(out, /нулЕй/);
  assert.match(out, /нулЯм/);
  assert.match(out, /нулЯми/);
  assert.match(out, /нулЯх/);
});

test("spreadWords produces monotonic timings inside duration", () => {
  const words = spreadWords("один два три", 3000);
  assert.deepEqual(words.map((w) => w.text), ["один", "два", "три"]);
  assert.equal(words[0]!.startMs, 0);
  for (let i = 0; i < words.length; i++) {
    assert.ok(words[i]!.endMs >= words[i]!.startMs);
    assert.ok(words[i]!.startMs >= 0 && words[i]!.endMs <= 3000);
    if (i > 0) assert.ok(words[i]!.startMs >= words[i - 1]!.endMs);
  }
});

test("cacheHash uses only engine-relevant fields", () => {
  const qwenBase = {
    label: "q",
    engine: "qwen-clone" as const,
    qwen: {
      model: "models/Qwen",
      language: "Russian",
      refAudio: "voice/ref/andrei.wav",
      refTextFile: "voice/ref/andrei.txt",
      device: "cuda:0",
      batchSize: 4,
    },
  };
  // Irrelevant fields (edge block, device) do not change the Qwen hash; omitted batchSize equals 1.
  assert.equal(
    cacheHash(qwenBase, "привет"),
    cacheHash({ ...qwenBase, edge: { voice: "some-voice", rate: "+5%" }, qwen: { ...qwenBase.qwen, device: "cuda:1" } }, "привет"),
  );
  assert.equal(
    cacheHash({ ...qwenBase, qwen: { ...qwenBase.qwen, batchSize: undefined } }, "привет"),
    cacheHash({ ...qwenBase, qwen: { ...qwenBase.qwen, batchSize: 1 } }, "привет"),
  );
  // Relevant changes do change the hash; batchSize affects prosody even though it is not a voice setting.
  assert.notEqual(cacheHash(qwenBase, "привет"), cacheHash(qwenBase, "пока"));
  assert.notEqual(cacheHash(qwenBase, "привет"), cacheHash({ ...qwenBase, qwen: { ...qwenBase.qwen, batchSize: 8 } }, "привет"));
  assert.notEqual(cacheHash(qwenBase, "привет"), cacheHash({ ...qwenBase, qwen: { ...qwenBase.qwen, refAudio: "other.wav" } }, "привет"));
  assert.notEqual(cacheHash(qwenBase, "привет"), cacheHash({ ...qwenBase, qwen: { ...qwenBase.qwen, model: "models/Other" } }, "привет"));
  // CustomVoice instruction affects delivery; omitted and explicitly empty (no instruction) are distinct.
  const customBase = { label: "c", engine: "qwen-custom" as const, qwen: { model: "models/QwenCustom", speaker: "Ryan", language: "Russian" } };
  assert.notEqual(
    cacheHash(customBase, "привет"),
    cacheHash({ ...customBase, qwen: { ...customBase.qwen, instruct: "" } }, "привет"),
  );
  assert.notEqual(
    cacheHash({ ...customBase, qwen: { ...customBase.qwen, instruct: "" } }, "привет"),
    cacheHash({ ...customBase, qwen: { ...customBase.qwen, instruct: "Спокойно." } }, "привет"),
  );

  const sileroBase = { label: "s", engine: "silero" as const, silero: { speaker: "xenia" } };
  assert.equal(
    cacheHash(sileroBase, "привет"),
    cacheHash({ ...sileroBase, edge: { voice: "some-voice" } }, "привет"),
  );
  assert.notEqual(cacheHash(sileroBase, "привет"), cacheHash({ ...sileroBase, silero: { speaker: "baya" } }, "привет"));

  const edgeBase = { label: "e", engine: "edge" as const, edge: { voice: "ru-RU-DmitryNeural", rate: "+0%" } };
  assert.notEqual(cacheHash(edgeBase, "привет"), cacheHash({ ...edgeBase, edge: { ...edgeBase.edge, rate: "+10%" } }, "привет"));
  // Different engines never share a key.
  assert.notEqual(cacheHash(qwenBase, "привет"), cacheHash(sileroBase, "привет"));
  assert.notEqual(cacheHash(sileroBase, "привет"), cacheHash(edgeBase, "привет"));
});

test("collectSegments flattens scenes in order", () => {
  const segments = collectSegments({
    scenes: [
      { segments: [{ id: "a", text: "one" }, { id: "b", text: "two" }] },
      { segments: [{ id: "c", text: "three" }] },
    ],
  });
  assert.deepEqual(segments.map((s) => s.id), ["a", "b", "c"]);
});
