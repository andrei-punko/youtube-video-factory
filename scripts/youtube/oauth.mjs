#!/usr/bin/env node
// @ts-check
// One-time OAuth flow for a Google Cloud Desktop client: starts a loopback server,
// opens the consent screen, exchanges the code for tokens and writes
// YOUTUBE_REFRESH_TOKEN into .env (the file stays gitignored).
//
// Usage: npm run youtube-auth
// Uses YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET from .env (or process env)
// and YOUTUBE_OAUTH_PORT (default 80 -> redirect http://localhost).
//
// Note: while the OAuth app is in Testing mode the refresh token lives ~7 days;
// if API scripts fail with invalid_grant, run this again.

import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import { exec } from "node:child_process";
import { ENV_FILE, getConfig } from "./config.mjs";

const SCOPES = [
  "https://www.googleapis.com/auth/youtube.force-ssl", // uploads, metadata, playlists, captions
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

export function upsertEnvValue(file, key, value) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text ? text.split(/\r?\n/) : [];
  let replaced = false;
  const out = lines.map((line) => {
    if (new RegExp("^\\s*(?:export\\s+)?" + key + "\\s*=").test(line)) {
      replaced = true;
      return key + "=" + value;
    }
    return line;
  });
  if (!replaced) {
    if (out.length && out[out.length - 1] === "") out.pop();
    out.push(key + "=" + value, "");
  }
  // Write atomically and keep the secret readable only by the owner on POSIX.
  const tmp = file + ".tmp-" + process.pid;
  try {
    fs.writeFileSync(tmp, out.join(eol), { encoding: "utf8", mode: 0o600 });
    if (process.platform !== "win32") fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw e;
  }
}

function page(title, text) {
  return (
    "<!doctype html><meta charset=\"utf-8\"><title>" + title + "</title>" +
    "<body style=\"font-family:system-ui;background:#111;color:#eee;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\">" +
    "<div style=\"max-width:560px;text-align:center\"><h2>" + title + "</h2><p style=\"color:#aaa\">" + text + "</p></div></body>"
  );
}

function main() {
const cfg = getConfig();
if (!cfg.clientId || !cfg.clientSecret) {
  console.error("YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET must be set in " + cfg.envFile + " (see .env.example / docs/YOUTUBE.md).");
  process.exit(1);
}
const port = cfg.oauthPort;
const REDIRECT_URI = "http://127.0.0.1:" + port;
const state = crypto.randomBytes(16).toString("hex");

const authUrl =
  "https://accounts.google.com/o/oauth2/v2/auth?" +
  new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();

async function exchange(code) {
  const res = await fetch(cfg.tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: REDIRECT_URI,
      grant_type: "authorization_code",
    }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error + ": " + (body.error_description || ""));
  return body;
}

function openBrowser(url) {
  const cmd =
    process.platform === "win32"
      ? 'start "" "' + url + '"'
      : process.platform === "darwin"
        ? 'open "' + url + '"'
        : 'xdg-open "' + url + '"';
  exec(cmd, (err) => {
    if (err) console.log("OPEN THIS URL MANUALLY:", url);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT_URI);
  if (url.pathname === "/favicon.ico") {
    res.writeHead(204).end();
    return;
  }
  if (url.pathname !== "/") {
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    return;
  }
  if (url.searchParams.get("error")) {
    const e = url.searchParams.get("error");
    console.error("DENIED:", e);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page("Доступ не выдан", "Google вернул: " + e + ". Можно закрыть вкладку."));
    server.close();
    process.exit(1);
    return;
  }
  const code = url.searchParams.get("code");
  if (!code) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page("Сервер работает", "Ожидаю возврат с экрана согласия Google."));
    return;
  }
  if (url.searchParams.get("state") !== state) {
    console.error("STATE MISMATCH");
    res.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(page("Ошибка", "Параметр state не совпал. Запустите flow заново."));
    server.close();
    process.exit(1);
    return;
  }
  try {
    const tok = await exchange(code);
    if (!tok.refresh_token) throw new Error("Google did not return a refresh_token (revoke access for the app and retry with prompt=consent).");
    upsertEnvValue(ENV_FILE, "YOUTUBE_REFRESH_TOKEN", tok.refresh_token);
    console.log("TOKEN SAVED:", ENV_FILE, "(YOUTUBE_REFRESH_TOKEN)");
    console.log("SCOPES:", tok.scope);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page("Готово", "YOUTUBE_REFRESH_TOKEN сохранён в .env. Вкладку можно закрыть."));
    setTimeout(() => process.exit(0), 300);
  } catch (e) {
    console.error("EXCHANGE FAILED:", e.message);
    res.writeHead(500, { "content-type": "text/html; charset=utf-8" }).end(page("Ошибка обмена кода", e.message));
    setTimeout(() => process.exit(1), 300);
  }
});

server.on("error", (e) => {
  const code = /** @type {NodeJS.ErrnoException} */ (e).code;
  console.error("SERVER ERROR:", code || e.message);
  process.exit(1);
});

// Loopback only: never expose the OAuth callback listener to the LAN.
server.listen(port, "127.0.0.1", () => {
  console.log("AUTH_URL:" + authUrl);
  console.log("LISTENING", REDIRECT_URI);
  openBrowser(authUrl);
});

setTimeout(() => {
  console.error("TIMEOUT: no callback in 10 minutes");
  process.exit(2);
}, 10 * 60 * 1000);

}

main();
