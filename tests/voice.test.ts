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

test("ttsPronounce stresses Move Zeroes and все нули", () => {
  assert.equal(ttsPronounce("задачу Move Zeroes и все нули", "qwen-clone"), "задачу Мув зИроус и всЕ нулИ");
});

test("TTS layers differ by engine: Qwen keeps stress marks, Silero gets normal orthography", () => {
  // Qwen: stress marks, phonetic respellings and Latin dictionary (including HashMap)
  assert.equal(ttsPronounce("HashMap", "qwen-clone"), "хэшмАпа");
  assert.equal(ttsPronounce("хэш-мапу", "qwen-clone"), "хэшмАпу");
  assert.equal(ttsPronounce("тесты", "qwen-clone"), "тэсты");
  assert.equal(ttsPronounce("протестировать", "qwen-clone"), "протестировать");
  assert.equal(ttsPronounce("стек", "qwen-clone"), "стэк");
  assert.equal(ttsPronounce("подстрока", "qwen-clone"), "подстрокА");
  // Silero: common layer only — normal orthography, no uppercase stress marks
  assert.equal(ttsPronounce("HashMap", "silero"), "хэш-мапа");
  assert.equal(ttsPronounce("хэш-мапу", "silero"), "хэш-мапу");
  assert.equal(ttsPronounce("тесты", "silero"), "тесты");
  assert.equal(ttsPronounce("протестировать", "silero"), "протестировать");
  assert.equal(ttsPronounce("стек", "silero"), "стек");
  assert.equal(ttsPronounce("подстрока", "silero"), "подстрока");
  assert.equal(ttsPronounce("TypeScript", "silero"), "Тайпскрипт");
  assert.equal(ttsPronounce("UnsupportedOperationException", "silero"), "о неподдерживаемой операции");
  // numbers are normalized for every engine
  assert.equal(ttsPronounce("около 3", "silero"), "около трёх");
  // Silero and Qwen keep «таргет» spelling for their own stress handling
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
  assert.equal(ttsNormalizeNumbers("на 9 тестах"), "на девяти тестах");
  assert.equal(ttsNormalizeNumbers("на 21 тесте"), "на двадцати одном тесте");
  assert.equal(ttsNormalizeNumbers("в 2 примерах"), "в двух примерах");
  assert.equal(ttsNormalizeNumbers("в 200 строках"), "в двухстах строках");
  assert.equal(ttsNormalizeNumbers("на 2 строки"), "на два строки");
  assert.equal(ttsPronounce("зелёная фаза на 9 тестах", "qwen-clone"), "зелёная фаза на девяти тэстах");
  assert.equal(ttsPronounce("зелёная фаза на 9 тестах", "silero"), "зелёная фаза на девяти тестах");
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
  // Irrelevant fields (align block, device) do not change the Qwen hash; omitted batchSize equals 1.
  assert.equal(
    cacheHash(qwenBase, "привет"),
    cacheHash({ ...qwenBase, align: { device: "cpu" }, qwen: { ...qwenBase.qwen, device: "cuda:1" } }, "привет"),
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
  // The final segment uses a head-only boundary guard, so its cache key differs from a full-guard segment.
  assert.notEqual(cacheHash(qwenBase, "привет"), cacheHash(qwenBase, "привет", false));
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
    cacheHash({ ...sileroBase, align: { device: "cpu" } }, "привет"),
  );
  assert.notEqual(cacheHash(sileroBase, "привет"), cacheHash({ ...sileroBase, silero: { speaker: "baya" } }, "привет"));

  // Different engines never share a key.
  assert.notEqual(cacheHash(qwenBase, "привет"), cacheHash(sileroBase, "привет"));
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
