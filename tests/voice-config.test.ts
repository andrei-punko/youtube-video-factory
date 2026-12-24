import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { VoiceConfigSchema } from "../src/schemas.js";

test("all repository voice configs pass VoiceConfigSchema", () => {
  const files = ["voice.json", ...readdirSync(path.join(process.cwd(), "voices")).filter((f) => f.endsWith(".json")).map((f) => path.join("voices", f))];
  for (const file of files) {
    const parsed = VoiceConfigSchema.safeParse(JSON.parse(readFileSync(path.join(process.cwd(), file), "utf8")));
    assert.equal(parsed.success, true, `${file}: ${parsed.success ? "" : parsed.error.issues.map((i) => i.message).join("; ")}`);
  }
});

test("VoiceConfigSchema reports clear engine-specific errors", () => {
  const badEngine = VoiceConfigSchema.safeParse({ label: "x", engine: "qwen_clone" });
  assert.equal(badEngine.success, false);
  assert.ok(badEngine.error?.issues.some((i) => i.path.includes("engine")));

  const removedEdge = VoiceConfigSchema.safeParse({ label: "x", engine: "edge", edge: { voice: "ru-RU-DmitryNeural" } });
  assert.equal(removedEdge.success, false);
  assert.ok(removedEdge.error?.issues.some((i) => i.path.includes("engine")));

  const clone = VoiceConfigSchema.safeParse({ label: "x", engine: "qwen-clone", qwen: { model: "m" } });
  assert.equal(clone.success, false);
  assert.match(clone.error?.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n") ?? "", /qwen\.refAudio/);

  const custom = VoiceConfigSchema.safeParse({ label: "x", engine: "qwen-custom", qwen: { model: "m" } });
  assert.equal(custom.success, false);
  assert.match(custom.error?.issues.map((i) => i.message).join("\n") ?? "", /qwen\.speaker/);

  const silero = VoiceConfigSchema.safeParse({ label: "x", engine: "silero" });
  assert.equal(silero.success, false);
  assert.match(silero.error?.issues.map((i) => i.message).join("\n") ?? "", /silero\.speaker/);
});
