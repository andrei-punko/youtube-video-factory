import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ScriptSchema } from "../src/schemas.js";
import { assertScript, checkSceneCodeAgainstSources, checkScript, loadScript } from "../src/content/script.js";

const EXAMPLE_PATH = path.join(process.cwd(), "docs", "example-script.json");
function exampleRaw() {
  return JSON.parse(readFileSync(EXAMPLE_PATH, "utf8"));
}
function sourceCode(raw: ReturnType<typeof exampleRaw>, file: string): string {
  if (file === "Solution.java") return raw.scenes.find((s: { type: string }) => s.type === "solution").code;
  return raw.scenes.find((s: { type: string }) => s.type === "tests").code;
}

test("docs/example-script.json matches ScriptSchema and checkScript", () => {
  const parsed = ScriptSchema.parse(exampleRaw());
  assert.doesNotThrow(() => assertScript(parsed));
  assert.deepEqual(checkScript(parsed), []);
});

test("scene code must match Solution.java/SolutionTest.java", () => {
  const raw = exampleRaw();
  const solution = sourceCode(raw, "Solution.java");
  const tests = sourceCode(raw, "SolutionTest.java");
  assert.deepEqual(checkSceneCodeAgainstSources(raw, { solution, tests }), []);

  // CRLF differences are normalized.
  assert.deepEqual(
    checkSceneCodeAgainstSources(raw, { solution: solution.replace(/\n/g, "\r\n"), tests }),
    [],
  );

  const badSolution = JSON.parse(JSON.stringify(raw));
  badSolution.scenes.find((s: { type: string }) => s.type === "solution").code += "\n// stale";
  assert.match(
    checkSceneCodeAgainstSources(badSolution, { solution, tests }).join("\n"),
    /code does not match Solution\.java/,
  );

  const badTests = JSON.parse(JSON.stringify(raw));
  badTests.scenes.find((s: { type: string }) => s.type === "tests").code += "\n// stale";
  assert.match(
    checkSceneCodeAgainstSources(badTests, { solution, tests }).join("\n"),
    /code does not match SolutionTest\.java/,
  );

  assert.match(checkSceneCodeAgainstSources(raw, { solution: null, tests }).join("\n"), /missing Solution\.java/);
});

test("checkScript validates plan vs blocks, duplicate atSegment and diagram state order", () => {
  const raw = exampleRaw();
  const sol = raw.scenes.find((s: { type: string }) => s.type === "solution");
  sol.plan.pop();
  assert.match(checkScript(ScriptSchema.parse(raw)).join("\n"), /plan has \d+ items, blocks has \d+/);

  const rawMismatch = exampleRaw();
  const sol2 = rawMismatch.scenes.find((s: { type: string }) => s.type === "solution");
  sol2.blocks[0].atSegment = sol2.blocks[1].atSegment;
  assert.match(checkScript(ScriptSchema.parse(rawMismatch)).join("\n"), /does not match plan\[0\] atSegment/);

  const rawDiagram = exampleRaw();
  const diagram = rawDiagram.scenes.find((s: { type: string; id?: string }) => s.type === "diagram" && s.id === "idea");
  diagram.states[1].atSegment = diagram.states[0].atSegment;
  assert.match(checkScript(ScriptSchema.parse(rawDiagram)).join("\n"), /state\[1\] reuses atSegment/);

  const rawOrder = exampleRaw();
  const d2 = rawOrder.scenes.find((s: { type: string; id?: string }) => s.type === "diagram" && s.id === "idea");
  const first = d2.states[0].atSegment;
  d2.states[0].atSegment = d2.states[1].atSegment;
  d2.states[1].atSegment = first;
  assert.match(checkScript(ScriptSchema.parse(rawOrder)).join("\n"), /goes back in segment order/);
});

test("loadScript rejects script.slug that does not match its directory", async () => {
  const raw = exampleRaw();
  const slug = raw.slug;
  const tmp = mkdtempSync(path.join(os.tmpdir(), "yvf-script-"));
  try {
    const dir = path.join(tmp, slug);
    mkdirSync(dir, { recursive: true });
    raw.slug = "wrong-slug";
    writeFileSync(path.join(dir, "script.json"), JSON.stringify(raw), "utf8");
    writeFileSync(path.join(dir, "Solution.java"), sourceCode(raw, "Solution.java"), "utf8");
    writeFileSync(path.join(dir, "SolutionTest.java"), sourceCode(raw, "SolutionTest.java"), "utf8");
    await assert.rejects(loadScript(tmp, slug), /does not match directory/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
