import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { fetchRetry, parseEnvFile } from "../scripts/youtube/config.mjs";
import { ensureSupport, parseDescription } from "../scripts/youtube/description.mjs";
import { parseCli } from "../scripts/youtube/upload.mjs";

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

test("youtube upload helpers parse description metadata and tolerate stray --", () => {
  const md = [
    "# Two Sum — TDD-разбор | LeetCode #1",
    "",
    "Сложность: Easy.",
    "",
    "Поддержать канал: https://www.donationalerts.com/r/andd3dfx",
    "GitHub: https://github.com/andrei-punko",
    "",
    "00:00 — Введение",
    "",
    "## Файлы",
    "",
    "- `video.mp4`",
    "## Хештеги",
    "",
    "#leetcode #java #tdd",
  ].join("\n");
  const parsed = parseDescription(md);
  assert.equal(parsed.title, "Two Sum — TDD-разбор | LeetCode #1");
  assert.doesNotMatch(parsed.description, /## Файлы|video\.mp4|## Хештеги/);
  assert.match(parsed.description, /00:00 — Введение/);
  assert.deepEqual(parsed.hashtags, ["leetcode", "java", "tdd"]);
  assert.equal(ensureSupport("Описание"), "Описание");
  assert.match(
    ensureSupport("Описание", { supportBlock: ["Поддержать канал: example"], supportMarker: "example" }),
    /Поддержать канал: example/,
  );
  const cli = parseCli(["--", "two-sum", "--apply", "--id=abc"]);
  assert.deepEqual(cli.positional, ["two-sum"]);
  assert.equal(cli.flags.get("apply"), true);
  assert.equal(cli.flags.get("id"), "abc");
});

test("fetchRetry retries 5xx/429 responses and returns the final response", async () => {
  let calls = 0;
  const server = http.createServer((_req, res) => {
    calls++;
    if (calls === 1) res.writeHead(500, { "content-type": "text/plain" }).end("boom");
    else if (calls === 2) res.writeHead(429, { "content-type": "text/plain" }).end("slow down");
    else res.writeHead(308, { range: "bytes=0-7" }).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const port = address.port;
    const res = await fetchRetry(`http://127.0.0.1:${port}/`, {}, { retries: 3, backoffMs: 1 });
    assert.equal(res.status, 308);
    assert.equal(res.headers.get("range"), "bytes=0-7");
    assert.equal(calls, 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
