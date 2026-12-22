import { test } from "node:test";
import assert from "node:assert/strict";
import { batchUsage, parseBatchArgs } from "../src/batch.js";

test("parseBatchArgs defaults", () => {
  const opts = parseBatchArgs(["two-sum"]);
  assert.deepEqual(opts, {
    slugs: ["two-sum"],
    slugsFiles: [],
    dryRun: false,
    force: false,
    generate: false,
    failFast: false,
    render: 1,
    gpus: null,
  });
  assert.equal("llm" in opts, false);
});

test("parseBatchArgs parses flags and options", () => {
  const opts = parseBatchArgs([
    "two-sum",
    "--force",
    "--generate",
    "--dry-run",
    "--fail-fast",
    "--gpus=0,1",
    "--render",
    "2",
    "--slugs-file",
    "slugs.txt",
    "valid-parentheses",
  ]);
  assert.deepEqual(opts.slugs, ["two-sum", "valid-parentheses"]);
  assert.deepEqual(opts.slugsFiles, ["slugs.txt"]);
  assert.equal(opts.force, true);
  assert.equal(opts.generate, true);
  assert.equal(opts.dryRun, true);
  assert.equal(opts.failFast, true);
  assert.deepEqual(opts.gpus, ["0", "1"]);
  assert.equal(opts.render, 2);
});

test("parseBatchArgs rejects removed --llm and invalid values", () => {
  assert.throws(() => parseBatchArgs(["two-sum", "--llm", "2"]), /unknown option --llm/);
  assert.throws(() => parseBatchArgs(["two-sum", "--render", "0"]), /positive integer/);
  assert.throws(() => parseBatchArgs(["two-sum", "--gpus="]), /comma-separated/);
  assert.throws(() => parseBatchArgs(["--help"]), /__HELP__/);
});

test("batchUsage documents current options", () => {
  const usage = batchUsage();
  assert.match(usage, /--render/);
  assert.match(usage, /--gpus/);
  assert.match(usage, /--generate/);
  assert.doesNotMatch(usage, /--llm/);
});
