// @ts-check
// Shared config and YouTube Data API helpers for the scripts in this folder.
// Connection settings live in <repo>/.env (template: .env.example, ignored by git).
// See docs/YOUTUBE.md for setup, quotas and channel specifics.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const ENV_FILE = process.env.YOUTUBE_ENV_FILE || path.join(REPO_ROOT, ".env");

// Optional local channel.config.json (template: channel.config.example.json); neutral defaults when absent.
export function loadChannelConfig() {
  const file = path.join(REPO_ROOT, "channel.config.json");
  let raw = {};
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error("invalid channel.config.json: " + e.message);
    }
  }
  return {
    repoUrl: typeof raw.repoUrl === "string" ? raw.repoUrl : "",
    supportBlock: Array.isArray(raw.supportBlock) ? raw.supportBlock.map(String) : [],
    supportMarker: typeof raw.supportMarker === "string" ? raw.supportMarker : "",
    defaultTags: Array.isArray(raw.defaultTags) ? raw.defaultTags.map(String) : [],
    categoryId: typeof raw.categoryId === "string" && raw.categoryId ? raw.categoryId : "28",
    playlistId: typeof raw.playlistId === "string" ? raw.playlistId : "",
  };
}

/** Minimal KEY=VALUE .env parser: comments, blank lines, optional `export`, single/double quotes. */
export function parseEnvFile(text) {
  const out = {};
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    const q = v[0];
    if (q === '"' || q === "'") {
      let end = -1;
      for (let i = 1; i < v.length; i++) {
        if (v[i] === q && (q === "'" || v[i - 1] !== "\\")) {
          end = i;
          break;
        }
      }
      if (end > 0) {
        v = v.slice(1, end);
        if (q === '"') v = v.replace(/\\n/g, "\n").replace(/\\"/g, '"');
      }
    } else {
      // Unquoted values may end with an inline comment: KEY=value # comment
      const hash = v.search(/\s+#/);
      if (hash >= 0) v = v.slice(0, hash).trim();
    }
    out[m[1]] = v;
  }
  return out;
}

/** Settings from .env, overridden by YOUTUBE_* process env variables. Does not validate credentials. */
export function getConfig() {
  const env = fs.existsSync(ENV_FILE) ? parseEnvFile(fs.readFileSync(ENV_FILE, "utf8")) : {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k.startsWith("YOUTUBE_")) env[k] = v;
  }
  const channel = loadChannelConfig();
  const port = Number(env.YOUTUBE_OAUTH_PORT || 80);
  return {
    env,
    envFile: ENV_FILE,
    channel,
    clientId: env.YOUTUBE_CLIENT_ID || "",
    clientSecret: env.YOUTUBE_CLIENT_SECRET || "",
    refreshToken: env.YOUTUBE_REFRESH_TOKEN || "",
    tokenUri: env.YOUTUBE_TOKEN_URI || "https://oauth2.googleapis.com/token",
    playlistId: env.YOUTUBE_PLAYLIST_ID || channel.playlistId || "",
    categoryId: env.YOUTUBE_CATEGORY_ID || channel.categoryId || "28",
    language: env.YOUTUBE_LANGUAGE || "ru",
    privacy: env.YOUTUBE_PRIVACY || "private",
    captionName: env.YOUTUBE_CAPTION_NAME || "Русский",
    oauthPort: Number.isFinite(port) && port > 0 ? port : 80,
  };
}

export function assertAuth(cfg) {
  const missing = [
    ["YOUTUBE_CLIENT_ID", cfg.clientId],
    ["YOUTUBE_CLIENT_SECRET", cfg.clientSecret],
    ["YOUTUBE_REFRESH_TOKEN", cfg.refreshToken],
  ]
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (!missing.length) return;
  throw new Error(
    "Missing " + missing.join(", ") + " in " + cfg.envFile + ".\n" +
      "Copy .env.example to .env, fill in the OAuth Desktop client, then run `npm run youtube-auth` " +
      "(see docs/YOUTUBE.md)."
  );
}

/** Exchanges the refresh token for a short-lived access token. The OAuth token endpoint does not count against API quota. */
export async function getAccessToken(cfg) {
  assertAuth(cfg);
  const res = await fetchRetry(cfg.tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: cfg.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(
      "OAuth refresh failed: " + (body.error || "HTTP " + res.status) + ": " + (body.error_description || "") +
        "\nRefresh tokens of an OAuth app in Testing mode expire after 7 days: run `npm run youtube-auth` to get a new one."
    );
  }
  return body.access_token;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * fetch with a per-request timeout and exponential-backoff retries for network errors, 429 and 5xx.
 * Non-retryable statuses (including the resumable-upload 308) are returned to the caller as-is.
 */
export async function fetchRetry(url, init = {}, opts = {}) {
  const retries = opts.retries ?? 3;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const backoffMs = opts.backoffMs ?? 1000;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await sleep(backoffMs * 2 ** attempt);
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      if (attempt >= retries) break;
      await sleep(backoffMs * 2 ** attempt);
    }
  }
  throw lastErr;
}

/** Authenticated GET with query params; throws on non-2xx. */
export async function apiGet(url, params, token) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
  }
  const res = await fetchRetry(u, { headers: { authorization: "Bearer " + token } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error("HTTP " + res.status + ": " + JSON.stringify(body.error || body).slice(0, 500));
  }
  return body;
}
