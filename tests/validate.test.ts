import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSurefireXml, redPhaseProblems, type PhaseResult } from "../src/validate/java.js";
import { autoTerminalLines } from "../src/timeline/build.js";

function redPhase(overrides: Partial<PhaseResult> = {}, summary: PhaseResult["summary"] = { run: 5, failures: 0, errors: 5, skipped: 0 }): PhaseResult {
  return { exitCode: 1, summary, output: "", keyLines: [], ...overrides };
}

test("redPhaseProblems accepts a stub where every test fails", () => {
  assert.deepEqual(redPhaseProblems(redPhase()), []);
});

test("redPhaseProblems rejects a stub where some tests pass", () => {
  const problems = redPhaseProblems(redPhase({}, { run: 5, failures: 1, errors: 3, skipped: 0 }));
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /only 4 of 5 tests failed/);
});

test("redPhaseProblems rejects skipped tests on the stub", () => {
  const problems = redPhaseProblems(redPhase({}, { run: 5, failures: 0, errors: 4, skipped: 1 }));
  assert.ok(problems.some((p) => /skipped/.test(p)));
  assert.ok(problems.some((p) => /only 4 of 5/.test(p)));
});

test("redPhaseProblems rejects RED that exited 0 or ran no tests", () => {
  assert.match(redPhaseProblems(redPhase({ exitCode: 0 }))[0]!, /unexpectedly passed/);
  assert.match(redPhaseProblems(redPhase({}, { run: 0, failures: 0, errors: 0, skipped: 0 }))[0]!, /no tests were executed/);
});

const SUREFIRE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="SolutionTest" tests="3" errors="1" failures="1" skipped="0" time="0.123">
  <testcase name="example1" classname="SolutionTest" time="0.01">
    <failure message="expected: &lt;[0, 1]&gt; but was: &lt;[1, 0]&gt;" type="org.opentest4j.AssertionFailedError">stack</failure>
  </testcase>
  <testcase name="negativeNumbers" classname="SolutionTest" time="0.02">
    <error message="java.lang.UnsupportedOperationException: not implemented yet" type="java.lang.UnsupportedOperationException">stack</error>
  </testcase>
  <testcase name="example2(int)[1]" classname="SolutionTest" time="0.00"/>
</testsuite>`;

test("parseSurefireXml extracts per-test status, messages and parameterized names", () => {
  const tests = parseSurefireXml(SUREFIRE_XML);
  assert.equal(tests.length, 3);
  assert.deepEqual(
    tests.map((t) => [t.name, t.className, t.status]),
    [
      ["example1", "SolutionTest", "failed"],
      ["negativeNumbers", "SolutionTest", "error"],
      ["example2(int)[1]", "SolutionTest", "passed"],
    ],
  );
  assert.match(tests[0]!.message ?? "", /expected: <\[0, 1\]> but was/);
  assert.match(tests[1]!.message ?? "", /^java\.lang\.UnsupportedOperationException: not implemented yet/);
  assert.equal(tests[2]!.message, undefined);
});

test("autoTerminalLines uses per-test XML results for RED and GREEN", () => {
  const validation = {
    slug: "x",
    jdkHome: "~",
    ranAt: "",
    testClass: "SolutionTest",
    red: {
      exitCode: 1,
      summary: { run: 3, failures: 1, errors: 1, skipped: 0 },
      output: "",
      keyLines: [],
      tests: parseSurefireXml(SUREFIRE_XML),
    },
    green: {
      exitCode: 0,
      summary: { run: 3, failures: 0, errors: 0, skipped: 0 },
      output: "",
      keyLines: [],
      tests: parseSurefireXml(SUREFIRE_XML).map((t) => ({ ...t, status: "passed" as const, message: undefined })),
    },
    ok: true,
    problems: [],
  };
  const red = autoTerminalLines("red", validation).map((l) => l.text);
  assert.ok(red.includes("SolutionTest > example1() FAILED"));
  assert.ok(red.some((l) => /expected: <\[0, 1\]>/.test(l)));
  assert.ok(red.includes("SolutionTest > negativeNumbers() FAILED"));
  assert.ok(red.includes("SolutionTest > example2(int)[1] PASSED") === false);
  const green = autoTerminalLines("green", validation).map((l) => l.text);
  assert.ok(green.includes("SolutionTest > example1() PASSED"));
  assert.ok(green.includes("SolutionTest > negativeNumbers() PASSED"));
  assert.ok(green.includes("SolutionTest > example2(int)[1] PASSED"));
  assert.ok(green.includes("BUILD SUCCESSFUL"));
});

test("autoTerminalLines falls back to stdout parsing for legacy validation.json", () => {
  const legacyOutput = [
    "[ERROR] SolutionTest.example1 -- Time elapsed: 0.01 s <<< ERROR!",
    "java.lang.UnsupportedOperationException: not implemented yet",
    "[ERROR] Tests run: 1, Failures: 0, Errors: 1, Skipped: 0",
  ].join("\n");
  const validation = {
    slug: "x",
    jdkHome: "~",
    ranAt: "",
    testClass: "SolutionTest",
    red: { exitCode: 1, summary: { run: 1, failures: 0, errors: 1, skipped: 0 }, output: legacyOutput, keyLines: [] },
    green: { exitCode: 0, summary: { run: 1, failures: 0, errors: 0, skipped: 0 }, output: "", keyLines: [] },
    ok: true,
    problems: [],
  };
  const red = autoTerminalLines("red", validation).map((l) => l.text);
  assert.ok(red.includes("SolutionTest > example1() FAILED"));
  assert.ok(red.some((l) => /UnsupportedOperationException/.test(l)));
  const green = autoTerminalLines("green", validation).map((l) => l.text);
  assert.ok(green.includes("SolutionTest > example1() PASSED"));
});
