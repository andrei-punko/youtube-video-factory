import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { venvPython } from "../src/paths.js";

test("python helpers (group_batches, boundary guards, wer, resolve_device, monotonic)", () => {
  const res = spawnSync(venvPython(), [path.join("tests", "test_python_helpers.py")], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(res.status, 0, `${res.stdout ?? ""}\n${res.stderr ?? ""}`);
});
