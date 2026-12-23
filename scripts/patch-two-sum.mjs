// Applies review feedback to content/two-sum/script.json:
// - always "хэш-таблица" (never bare "таблица" in narration)
// - work through example 2 ([3,2,4], target 6 -> [1,2]) instead of the trivial first two elements
// - explain all three examples in the statement scene
// - avoid TTS stress traps ("пройденные числа", "число 2/две")
import fs from "node:fs";

const file = "content/two-sum/script.json";
const script = JSON.parse(fs.readFileSync(file, "utf8"));
const scene = (id) => {
  const s = script.scenes.find((x) => x.id === id);
  if (!s) throw new Error(`missing scene ${id}`);
  return s;
};
const seg = (id, text) => ({ id, text });

// ---------- statement: explain examples 1, 2 and 3 ----------
{
  const s = scene("statement");
  s.examples[0].atSegment = "st2";
  s.examples[1].atSegment = "st3";
  s.examples[2].atSegment = "st4";
  s.segments = [
    seg("st1", "Итак, условие. На вход приходят массив целых чисел и число таргет. Нужно вернуть индексы двух элементов, которые в сумме дают таргет."),
    seg("st2", "В первом примере массив: 2, 7, 11, 15, а таргет равен 9. Два плюс семь дают девять, поэтому ответ — индексы 0 и 1."),
    seg("st3", "Во втором примере массив: 3, 2, 4, а таргет равен 6. Подходят элементы 2 и 4, их индексы — 1 и 2. Здесь ответ не в начале массива."),
    seg("st4", "Третий пример: массив 3, 3, таргет 6. Одинаковые значения на разных позициях допустимы, а вот один и тот же элемент использовать дважды нельзя."),
  ];
}

// ---------- naive: no "пройденные числа" ----------
{
  const s = scene("naive");
  s.segments.find((x) => x.id === "nv3").text =
    "Значит, нужно быстрее. Давайте искать решение за один проход по массиву, а всё, что уже прошли, запоминать в хэш-таблице.";
}

// ---------- idea: example 2, 3 iterations, always "хэш-таблица" ----------
{
  const s = scene("idea");
  s.subtitle = "nums = [3, 2, 4], target = 6";
  s.segments = [
    seg("idea1", "Пойдём по массиву слева направо. Для каждого элемента нам нужно найти дополнение: таргет минус текущий элемент."),
    seg("idea2", "На первом шаге индекс равен 0, текущий элемент — 3. Дополнение: 6 минус 3 равно 3. Проверяем, есть ли 3 в хэш-таблице."),
    seg("idea3", "Хэш-таблица пуста, значит кладём 3 с индексом 0. Теперь мы помним: чтобы получить 6, тройке нужна ещё одна тройка."),
    seg("idea4", "Переходим ко второму элементу — это 2. Дополнение: 6 минус 2 равно 4. В хэш-таблице только тройка, поэтому кладём 2 с индексом 1."),
    seg("idea5", "На третьем шаге берём 4. Дополнение: 6 минус 4 равно 2. Двойка уже есть в хэш-таблице, с индексом 1."),
    seg("idea6", "Возвращаем индексы 1 и 2. Мы нашли ответ, не перебирая все пары. В этом и заключается вся идея решения."),
  ];
  s.states = [
    {
      atSegment: "idea1",
      array: { values: [3, 2, 4] },
      mapTitle: "seen",
      map: [],
      vars: [{ label: "target", value: "6", accent: "violet" }],
      caption: "Идём слева направо и для каждого элемента ищем дополнение до target.",
    },
    {
      atSegment: "idea2",
      array: { values: [3, 2, 4], highlights: [{ index: 0, accent: "violet" }], pointers: [{ index: 0, label: "i", accent: "violet" }] },
      mapTitle: "seen",
      map: [],
      vars: [
        { label: "target", value: "6", accent: "violet" },
        { label: "nums[i]", value: "3", accent: "violet" },
        { label: "complement", value: "6 − 3 = 3", accent: "amber" },
      ],
      caption: "i = 0: элемент 3, дополнение 3. В seen пусто.",
    },
    {
      atSegment: "idea3",
      array: { values: [3, 2, 4], highlights: [{ index: 0, accent: "violet" }], pointers: [{ index: 0, label: "i", accent: "violet" }] },
      mapTitle: "seen",
      map: [{ key: "3", value: "0", accent: "violet", isNew: true }],
      vars: [
        { label: "target", value: "6", accent: "violet" },
        { label: "nums[i]", value: "3", accent: "violet" },
        { label: "complement", value: "3", accent: "amber" },
      ],
      caption: "Тройки ещё нет — запоминаем 3 с индексом 0.",
    },
    {
      atSegment: "idea4",
      array: { values: [3, 2, 4], highlights: [{ index: 1, accent: "cyan" }], pointers: [{ index: 1, label: "i", accent: "cyan" }] },
      mapTitle: "seen",
      map: [{ key: "3", value: "0", accent: "violet" }],
      vars: [
        { label: "target", value: "6", accent: "violet" },
        { label: "nums[i]", value: "2", accent: "cyan" },
        { label: "complement", value: "6 − 2 = 4", accent: "amber" },
      ],
      caption: "i = 1: элемент 2, дополнение 4. В seen только 3.",
    },
    {
      atSegment: "idea5",
      array: { values: [3, 2, 4], highlights: [{ index: 2, accent: "cyan" }], pointers: [{ index: 2, label: "i", accent: "cyan" }] },
      mapTitle: "seen",
      map: [
        { key: "3", value: "0", accent: "violet" },
        { key: "2", value: "1", accent: "green" },
      ],
      vars: [
        { label: "target", value: "6", accent: "violet" },
        { label: "nums[i]", value: "4", accent: "cyan" },
        { label: "complement", value: "6 − 4 = 2", accent: "green" },
      ],
      caption: "i = 2: дополнение 2 уже есть в seen с индексом 1.",
    },
    {
      atSegment: "idea6",
      array: { values: [3, 2, 4], highlights: [{ index: 1, accent: "green" }, { index: 2, accent: "green" }], pointers: [{ index: 1, label: "1", accent: "green" }, { index: 2, label: "2", accent: "green" }] },
      mapTitle: "seen",
      map: [
        { key: "3", value: "0", accent: "violet" },
        { key: "2", value: "1", accent: "green" },
      ],
      vars: [
        { label: "target", value: "6", accent: "violet" },
        { label: "ответ", value: "[1, 2]", accent: "green" },
      ],
      caption: "Ответ найден: индексы 1 и 2.",
    },
  ];
}

// ---------- invariant: "хэш-таблица" and no "пройденные числа" ----------
{
  const s = scene("invariant");
  s.cards[0].tag = "seen = элементы слева от i";
  s.cards[0].text = "Когда мы на позиции i, в seen лежат все nums[0..i−1]: значение → индекс. Ищем target − nums[i].";
  s.cards[2].text = "В худшем случае в хэш-таблицу попадут почти все n элементов — когда ответ в самом конце.";
  s.segments.find((x) => x.id === "inv1").text =
    "Сформулируем инвариант. Когда мы стоим на позиции i, в хэш-таблице уже лежат все элементы левее i вместе с их индексами. Поэтому, если дополнение там есть, мы сразу получаем пару.";
  s.segments.find((x) => x.id === "inv3").text =
    "По памяти — о от эн: в худшем случае, когда ответ в самом конце, мы положим в хэш-таблицу почти все элементы.";
}

// ---------- solution: always "хэш-таблица" ----------
{
  const s = scene("solution");
  s.segments.find((x) => x.id === "sol1").text =
    "Первым делом подключаем HashMap и Map, объявляем метод и создаём хэш-таблицу seen. Она отобразит число в его индекс.";
  s.segments.find((x) => x.id === "sol3").text =
    "Если дополнение уже встречалось, возвращаем индексы: сначала сохранённый индекс из хэш-таблицы, затем текущий i. Именно в таком порядке их ждут тесты.";
  s.segments.find((x) => x.id === "sol4").text =
    "Иначе запоминаем текущее число и его индекс в хэш-таблице, чтобы оно могло стать дополнением для будущих элементов.";
}

// ---------- walkthrough: example 2 trace (5 steps) ----------
{
  const s = scene("walkthrough");
  s.subtitle = "nums = [3, 2, 4], target = 6";
  s.segments = [
    seg("wt1", "Теперь проследим решение на втором примере. Изначально хэш-таблица seen пуста, а индекс i равен нулю."),
    seg("wt2", "Шаг первый: i равен 0, текущий элемент — 3. Дополнение: 6 минус 3 равно 3. В хэш-таблице тройки нет, поэтому запоминаем 3 с индексом 0."),
    seg("wt3", "Шаг второй: i равен 1, текущий элемент — 2. Дополнение: 6 минус 2 равно 4. Четвёрки в хэш-таблице нет, запоминаем 2 с индексом 1."),
    seg("wt4", "Шаг третий: i равен 2, текущий элемент — 4. Дополнение: 6 минус 4 равно 2. Двойка уже лежит в хэш-таблице с индексом 1 — условие выполнено."),
    seg("wt5", "Возвращаем индексы 1 и 2. Ответ найден за три шага, и нам не пришлось перебирать все пары."),
  ];
  s.code.activeLines = [
    { from: 6, to: 6, atSegment: "wt1" },
    { from: 8, to: 9, atSegment: "wt2" },
    { from: 15, to: 15, atSegment: "wt2" },
    { from: 8, to: 9, atSegment: "wt3" },
    { from: 15, to: 15, atSegment: "wt3" },
    { from: 8, to: 9, atSegment: "wt4" },
    { from: 11, to: 11, atSegment: "wt4" },
    { from: 11, to: 12, atSegment: "wt5" },
  ];
  s.states = [
    {
      atSegment: "wt1",
      array: { values: [3, 2, 4] },
      mapTitle: "seen",
      map: [],
      vars: [
        { label: "i", value: "0", accent: "cyan" },
        { label: "target", value: "6", accent: "violet" },
      ],
      caption: "Хэш-таблица seen пуста, i = 0.",
    },
    {
      atSegment: "wt2",
      array: { values: [3, 2, 4], highlights: [{ index: 0, accent: "violet" }], pointers: [{ index: 0, label: "i", accent: "violet" }] },
      mapTitle: "seen",
      map: [{ key: "3", value: "0", accent: "violet", isNew: true }],
      vars: [
        { label: "i", value: "0", accent: "cyan" },
        { label: "nums[i]", value: "3", accent: "violet" },
        { label: "complement", value: "6 − 3 = 3", accent: "amber" },
      ],
      caption: "6 − 3 = 3: в seen нет → seen.put(3, 0).",
    },
    {
      atSegment: "wt3",
      array: { values: [3, 2, 4], highlights: [{ index: 1, accent: "cyan" }], pointers: [{ index: 1, label: "i", accent: "cyan" }] },
      mapTitle: "seen",
      map: [
        { key: "3", value: "0", accent: "violet" },
        { key: "2", value: "1", accent: "violet", isNew: true },
      ],
      vars: [
        { label: "i", value: "1", accent: "cyan" },
        { label: "nums[i]", value: "2", accent: "cyan" },
        { label: "complement", value: "6 − 2 = 4", accent: "amber" },
      ],
      caption: "6 − 2 = 4: в seen нет → seen.put(2, 1).",
    },
    {
      atSegment: "wt4",
      array: { values: [3, 2, 4], highlights: [{ index: 2, accent: "cyan" }], pointers: [{ index: 2, label: "i", accent: "cyan" }] },
      mapTitle: "seen",
      map: [
        { key: "3", value: "0", accent: "violet" },
        { key: "2", value: "1", accent: "green" },
      ],
      vars: [
        { label: "i", value: "2", accent: "cyan" },
        { label: "nums[i]", value: "4", accent: "cyan" },
        { label: "complement", value: "6 − 4 = 2", accent: "green" },
      ],
      caption: "seen.containsKey(2) → true.",
    },
    {
      atSegment: "wt5",
      array: { values: [3, 2, 4], highlights: [{ index: 1, accent: "green" }, { index: 2, accent: "green" }], pointers: [{ index: 1, label: "1", accent: "green" }, { index: 2, label: "2", accent: "green" }] },
      mapTitle: "seen",
      map: [
        { key: "3", value: "0", accent: "violet" },
        { key: "2", value: "1", accent: "green" },
      ],
      vars: [
        { label: "i", value: "2", accent: "cyan" },
        { label: "ответ", value: "[1, 2]", accent: "green" },
      ],
      caption: "return new int[] { seen.get(2), 2 } → [1, 2].",
    },
  ];
}

// ---------- summary: "хэш-таблица" in the memory card ----------
{
  const s = scene("summary");
  const mem = s.cards.find((c) => c.label === "Память");
  if (mem) mem.detail = "в хэш-таблице до n элементов";
}

fs.writeFileSync(file, `${JSON.stringify(script, null, 2)}\n`, "utf8");

// sanity report for narration phrases we want to avoid
const narration = script.scenes.flatMap((s) => s.segments.map((x) => ({ scene: s.id, ...x })));
const bareTable = narration.filter((x) => /(?<!хэш-)\bтаблиц/iu.test(x.text));
const stressTraps = narration.filter((x) => /пройденные числа|число (2|3|4|два|две)\b/iu.test(x.text));
console.log("segments:", narration.length);
console.log("bare 'таблица' in narration:", bareTable.map((x) => x.id));
console.log("stress traps in narration:", stressTraps.map((x) => x.id));
