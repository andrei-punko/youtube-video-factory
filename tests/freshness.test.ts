import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { computeValidationInputsHash, isValidationFresh, type ValidationPaths } from "../src/validate/freshness.js";

test("computeValidationInputsHash changes when any validation input changes", () => {
  const a = computeValidationInputsHash("class Solution {}", "class SolutionTest {}", "public int x");
  const b = computeValidationInputsHash("class Solution { }", "class SolutionTest {}", "public int x");
  const c = computeValidationInputsHash("class Solution {}", "class SolutionTest { }", "public int x");
  const d = computeValidationInputsHash("class Solution {}", "class SolutionTest {}", "public int y");
  assert.notEqual(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.match(a, /^[0-9a-f]{64}$/);
});

test("isValidationFresh compares inputsHash and falls back to mtime for legacy files", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "yvf-fresh-"));
  try {
    const paths: ValidationPaths = {
      validationPath: path.join(tmp, "validation.json"),
      solutionPath: path.join(tmp, "Solution.java"),
      testPath: path.join(tmp, "SolutionTest.java"),
      problemPath: path.join(tmp, "problem.json"),
    };
    const problem = JSON.stringify({ javaCode: "public int x() { return 0; }" });
    writeFileSync(paths.problemPath, problem);
    writeFileSync(paths.solutionPath, "class Solution {}");
    writeFileSync(paths.testPath, "class SolutionTest {}");
    const hash = computeValidationInputsHash("class Solution {}", "class SolutionTest {}", "public int x() { return 0; }");

    writeFileSync(paths.validationPath, JSON.stringify({ ok: true, inputsHash: hash }));
    assert.equal(isValidationFresh(paths), true);

    writeFileSync(paths.solutionPath, "class Solution { /* edited */ }");
    assert.equal(isValidationFresh(paths), false);

    // Legacy validation.json without inputsHash: mtime comparison.
    writeFileSync(paths.validationPath, JSON.stringify({ ok: true }));
    const now = Date.now() / 1000;
    utimesSync(paths.validationPath, now + 10, now + 10);
    utimesSync(paths.solutionPath, now, now);
    assert.equal(isValidationFresh(paths), true);
    utimesSync(paths.testPath, now + 20, now + 20);
    assert.equal(isValidationFresh(paths), false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
