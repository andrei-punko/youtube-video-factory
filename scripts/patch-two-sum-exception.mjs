// Adds the defensive exception test (6th test) to the Two Sum scenario and refreshes narration/badges.
import fs from "node:fs";

const file = "content/two-sum/script.json";
const script = JSON.parse(fs.readFileSync(file, "utf8"));
const testCode = fs.readFileSync("content/two-sum/SolutionTest.java", "utf8");
const scene = (id) => {
  const s = script.scenes.find((x) => x.id === id);
  if (!s) throw new Error("missing scene " + id);
  return s;
};

// tests scene
{
  const s = scene("tests");
  s.code = testCode;
  const ts5 = s.segments.find((x) => x.id === "ts5");
  if (!ts5) throw new Error("ts5 missing");
  if (!s.segments.some((x) => x.id === "ts6")) {
    s.segments.push({
      id: "ts6",
      text: "Шестой тест проверяет защитную ветку: если пары нет, метод должен бросить исключение IllegalArgumentException. По условию такой вход не встретится, но надёжный код проверяют и на этом.",
    });
  }
  if (!s.bullets.some((b) => b.atSegment === "ts6")) {
    s.bullets.push({ text: "Нет решения → IllegalArgumentException", accent: "red", atSegment: "ts6" });
  }
}

// red terminal
{
  const s = scene("red");
  const red2 = s.segments.find((x) => x.id === "red2");
  red2.text = "Все 6 тестов падают. Это и есть красная фаза TDD: тесты действительно проверяют будущее решение, а не проходят просто так.";
  s.badge.label = "RED · 6 из 6 тестов падают";
}

// green terminal
{
  const s = scene("green");
  const gr2 = s.segments.find((x) => x.id === "gr2");
  gr2.text =
    "Все 6 тестов зелёные. Решение работает на примерах из условия, на одинаковых значениях, отрицательных числах, на ответе в конце массива и на защитной ветке с исключением.";
  s.badge.label = "GREEN · 6 из 6 тестов прошли";
}

// summary
{
  const s = scene("summary");
  const tdd = s.cards.find((c) => c.label === "TDD");
  if (tdd) tdd.detail = "6 тестов: примеры, крайние случаи и исключение";
}

fs.writeFileSync(file, JSON.stringify(script, null, 2) + "\n", "utf8");
fs.writeFileSync("docs/example-script.json", JSON.stringify(script, null, 2) + "\n", "utf8");
fs.writeFileSync("content/_generated/two-sum/script.json", JSON.stringify(script, null, 2) + "\n", "utf8");
const narration = script.scenes.flatMap((sc) => sc.segments.map((x) => ({ id: x.id, text: x.text })));
console.log("segments:", narration.length);
const stale = narration.filter((x) => /(^|[^0-9])5 (тест|из 5)|пять тестов/i.test(x.text));
console.log("stale '5 tests' mentions:", stale.map((x) => x.id + ": " + x.text));
console.log("tests scene segments:", scene("tests").segments.map((x) => x.id).join(", "));
console.log("tests scene bullets:", scene("tests").bullets.map((b) => b.atSegment).join(", "));
