import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertModelBillingAllowed,
  MAX_SOLUTION_LINE_LENGTH,
  solutionLineWidthProblems,
} from "../src/generate/opencode.js";

test("solutionLineWidthProblems flags lines over the width budget", () => {
  const ok = "class Solution {\n    int x = 1;\n}";
  assert.deepEqual(solutionLineWidthProblems(ok), []);
  const long = `class Solution {\n${"x".repeat(MAX_SOLUTION_LINE_LENGTH + 1)}\n}`;
  assert.match(solutionLineWidthProblems(long).join("\n"), /Solution\.java line 2 is 81 chars/);
  assert.match(solutionLineWidthProblems(long, "SolutionTest.java").join("\n"), /SolutionTest\.java line 2 is 81 chars/);
});

test("assertModelBillingAllowed allows opencode-go models without opt-in", () => {
  assert.doesNotThrow(() => assertModelBillingAllowed("opencode-go/deepseek-v4.1-flash", {}));
});

test("assertModelBillingAllowed rejects non-opencode-go model without OPENCODE_ALLOW_NON_GO=1", () => {
  assert.throws(
    () => assertModelBillingAllowed("openai/gpt-5", {}),
    /OPENCODE_ALLOW_NON_GO=1/,
  );
});

test("assertModelBillingAllowed allows non-opencode-go model with OPENCODE_ALLOW_NON_GO=1", () => {
  assert.doesNotThrow(() => assertModelBillingAllowed("openai/gpt-5", { OPENCODE_ALLOW_NON_GO: "1" }));
});
