import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { fetchRetry, parseEnvFile } from "../scripts/youtube/config.mjs";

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

test("fetchRetry retries 5xx/429 responses and returns the final response", async () => {
  let calls = 0;
  const server = http.createServer((_req, res) => {
    calls++;
    if (calls === 1) res.writeHead(500, { "content-type": "text/plain" }).end("boom");
    else if (calls === 2) res.writeHead(429, { "content-type": "text/plain" }).end("slow down");
    else res.writeHead(308, { range: "bytes=0-7" }).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = server.address().port;
    const res = await fetchRetry(`http://127.0.0.1:${port}/`, {}, { retries: 3, backoffMs: 1 });
    assert.equal(res.status, 308);
    assert.equal(res.headers.get("range"), "bytes=0-7");
    assert.equal(calls, 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
