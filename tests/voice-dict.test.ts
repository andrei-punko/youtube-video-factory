import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { START_MARKER, END_MARKER, renderVoiceDictSection } from "../scripts/voice-dict-table.js";

test("docs/VOICE.md generated dictionary tables are up to date", () => {
  const doc = readFileSync(path.join(process.cwd(), "docs", "VOICE.md"), "utf8");
  const start = doc.indexOf(START_MARKER);
  const end = doc.indexOf(END_MARKER);
  assert.ok(start >= 0 && end > start, "VOICE.md should contain dictionary table markers");
  const current = doc.slice(start, end + END_MARKER.length);
  const normalizeEol = (s: string) => s.replace(/\r\n/g, "\n");
  assert.equal(
    normalizeEol(current),
    normalizeEol(renderVoiceDictSection()),
    "run `npm run docs:voice-dict` to regenerate the tables",
  );
});
