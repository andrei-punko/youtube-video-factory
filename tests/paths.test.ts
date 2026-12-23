import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { acquireSlugLock, assertSlug, copyFileAtomic, sanitizeLabel, slugPaths, venvPython, writeFileAtomic } from "../src/paths.js";

test("assertSlug validates slug names", () => {
  assert.equal(assertSlug("two-sum"), "two-sum");
  for (const bad of ["", "Two-Sum", "../evil", "a/b", "-bad", "bad_slug"]) {
    assert.throws(() => assertSlug(bad), /invalid slug/);
  }
});

test("sanitizeLabel strips path escape characters", () => {
  assert.equal(sanitizeLabel("qwen-1.7b-base-clone-stock-dmitry"), "qwen-1.7b-base-clone-stock-dmitry");
  assert.equal(sanitizeLabel("../x/y"), "__x_y");
  assert.equal(sanitizeLabel(".."), "_");
  assert.equal(sanitizeLabel(""), "_");
});

test("slugPaths keeps all artifacts per slug", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "yvf-paths-"));
  try {
    const p = slugPaths("two-sum", {
      contentBase: path.join(root, "content"),
      publicBase: path.join(root, "public"),
      outDir: path.join(root, "out", "two-sum"),
    });
    assert.equal(p.contentRoot, path.join(root, "content", "two-sum"));
    assert.equal(p.propsPath, path.join(root, "public", "props", "two-sum.json"));
    assert.equal(p.variantPropsPath("voice-1"), path.join(root, "public", "props", "two-sum", "voice-1.json"));
    assert.equal(p.outDir, path.join(root, "out", "two-sum"));
    assert.equal(p.variantOutDir("voice-1"), path.join(root, "out", "two-sum", "variants", "voice-1"));
    assert.equal(p.runnerRedDir, path.join("runner", "work", "two-sum", "red"));
    assert.equal(p.lockPath, path.join(root, "content", "two-sum", ".lock"));
    assert.equal(p.variantPropsPath("../x").includes(".."), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("writeFileAtomic and copyFileAtomic overwrite files without temp leftovers", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "yvf-atomic-"));
  try {
    const file = path.join(root, "nested", "a.txt");
    const tmpPrefix = `${path.basename(file)}.tmp-`;
    await writeFileAtomic(file, "one");
    assert.equal(await readFile(file, "utf8"), "one");
    await writeFileAtomic(file, "two");
    assert.equal(await readFile(file, "utf8"), "two");
    const copy = path.join(root, "nested", "b.txt");
    await copyFileAtomic(file, copy);
    assert.equal(await readFile(copy, "utf8"), "two");
    const leftovers = (await readdir(path.dirname(file))).filter((f) => f.startsWith(tmpPrefix));
    assert.deepEqual(leftovers, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("slug lock blocks a second process and releases cleanly", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "yvf-lock-"));
  try {
    const contentBase = path.join(root, "content");
    const lock = acquireSlugLock("two-sum", { contentBase });
    assert.throws(() => acquireSlugLock("two-sum", { contentBase }), /already locked/);
    lock.release();
    const lock2 = acquireSlugLock("two-sum", { contentBase });
    lock2.release();
    // A lock left by a dead process is reclaimed.
    const lockPath = slugPaths("two-sum", { contentBase }).lockPath;
    await writeFile(lockPath, JSON.stringify({ pid: 999999, at: "2020-01-01T00:00:00.000Z" }), "utf8");
    const reclaimed = acquireSlugLock("two-sum", { contentBase });
    reclaimed.release();
    // A fresh corrupt lock is not deleted (it may be observed mid-write).
    await writeFile(lockPath, "{not json", "utf8");
    assert.throws(() => acquireSlugLock("two-sum", { contentBase }), /being created or corrupt/);
    await rm(lockPath, { force: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("slug lock release does not remove a lock replaced by another owner", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "yvf-lock-token-"));
  try {
    const contentBase = path.join(root, "content");
    const lock = acquireSlugLock("two-sum", { contentBase });
    const lockPath = slugPaths("two-sum", { contentBase }).lockPath;
    await writeFile(lockPath, JSON.stringify({ pid: process.pid, at: "replaced", token: "other-owner" }), "utf8");
    lock.release();
    assert.equal(JSON.parse(await readFile(lockPath, "utf8")).token, "other-owner");
    // Clean up manually for the test.
    await rm(lockPath, { force: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("venvPython honours VOICE_PYTHON override", () => {
  const old = process.env.VOICE_PYTHON;
  try {
    process.env.VOICE_PYTHON = "/custom/python";
    assert.equal(venvPython(), "/custom/python");
    delete process.env.VOICE_PYTHON;
    assert.match(venvPython(), /python(\.exe)?$/);
  } finally {
    if (old === undefined) delete process.env.VOICE_PYTHON;
    else process.env.VOICE_PYTHON = old;
  }
});
