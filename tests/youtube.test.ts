import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEnvFile } from "../scripts/youtube/config.mjs";

test("parseEnvFile supports comments, quotes, export and inline comments", () => {
  const env = parseEnvFile(
    [
      "# comment",
      "YOUTUBE_CLIENT_ID=abc # inline comment",
      'YOUTUBE_CLIENT_SECRET="sec # ret" # trailing',
      "export YOUTUBE_LANGUAGE=ru",
      "YOUTUBE_CAPTION_NAME='Русский'",
      "",
    ].join("\n"),
  );
  assert.equal(env.YOUTUBE_CLIENT_ID, "abc");
  assert.equal(env.YOUTUBE_CLIENT_SECRET, "sec # ret");
  assert.equal(env.YOUTUBE_LANGUAGE, "ru");
  assert.equal(env.YOUTUBE_CAPTION_NAME, "Русский");
});
