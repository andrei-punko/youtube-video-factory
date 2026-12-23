import { test } from "node:test";
import assert from "node:assert/strict";
import { redPhaseProblems, type PhaseResult } from "../src/validate/java.js";

function redPhase(overrides: Partial<PhaseResult> = {}, summary: PhaseResult["summary"] = { run: 5, failures: 0, errors: 5, skipped: 0 }): PhaseResult {
  return { exitCode: 1, summary, output: "", keyLines: [], ...overrides };
}

test("redPhaseProblems accepts a stub where every test fails", () => {
  assert.deepEqual(redPhaseProblems(redPhase()), []);
});

test("redPhaseProblems rejects a stub where some tests pass", () => {
  const problems = redPhaseProblems(redPhase({}, { run: 5, failures: 1, errors: 3, skipped: 0 }));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /only 4 of 5 tests failed/);
});

test("redPhaseProblems rejects skipped tests on the stub", () => {
  const problems = redPhaseProblems(redPhase({}, { run: 5, failures: 0, errors: 4, skipped: 1 }));
  assert.ok(problems.some((p) => /skipped/.test(p)));
  assert.ok(problems.some((p) => /only 4 of 5/.test(p)));
});

test("redPhaseProblems rejects RED that exited 0 or ran no tests", () => {
  assert.match(redPhaseProblems(redPhase({ exitCode: 0 }))[0], /unexpectedly passed/);
  assert.match(redPhaseProblems(redPhase({}, { run: 0, failures: 0, errors: 0, skipped: 0 }))[0], /no tests were executed/);
});
