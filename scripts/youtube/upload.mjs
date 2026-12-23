#!/usr/bin/env node
// @ts-check
// Uploads a rendered video from out/<slug>/ to YouTube (private draft by default),
// or fully formats a video that was uploaded manually via YouTube Studio (--id=<videoId>).
//
// Usage:
//   npm run youtube-upload -- <slug>                          # dry run: show metadata and plan
//   npm run youtube-upload -- <slug> --apply                  # upload + format everything
//   npm run youtube-upload -- <slug> --apply --id=<videoId>   # update an existing manual upload
//
// Flags:
//   --apply                    actually call the API (without it nothing is uploaded)
//   --id=<videoId>             update existing video (do not insert a new one)
//   --privacy=private|unlisted|public   default: YOUTUBE_PRIVACY (private)
//   --playlist=PL...           override YOUTUBE_PLAYLIST_ID ("none" to skip)
//   --no-playlist              do not add to a playlist
//   --no-thumbnail             skip thumbnail.png
//   --no-captions              skip subtitles.srt
//
// Quota: videos.insert 1600, videos.update 50, thumbnails.set 50,
//        captions.insert 400, playlistItems.insert 50 (10 000 units/day).
// See docs/YOUTUBE.md.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { REPO_ROOT, getConfig, getAccessToken, apiGet, fetchRetry } from "./config.mjs";

const LOG_FILE = path.join(REPO_ROOT, "logs", "youtube-uploads.csv");
const SESSION_LOG = path.join(REPO_ROOT, "logs", "youtube-upload-sessions.log");
const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;

function logUploadSession(slug, file, location, size) {
  try {
    fs.mkdirSync(path.dirname(SESSION_LOG), { recursive: true });
    fs.appendFileSync(
      SESSION_LOG,
      JSON.stringify({ time: new Date().toISOString(), slug, file, size, sessionUri: location }) + "\n"
    );
  } catch (e) {
    console.warn("WARN: could not write upload session log:", e.message);
  }
}

/**
 * Chunked resumable upload: sends 8 MiB ranges, follows 308 Resume Incomplete / Range headers, and
 * retries transient errors without re-reading the whole file into memory.
 */
async function uploadVideoResumable(token, videoFile, snippet, privacy, slug) {
  const size = fs.statSync(videoFile).size;
  const init = await fetchRetry(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({ snippet, status: { privacyStatus: privacy, selfDeclaredMadeForKids: false } }),
    }
  );
  if (!init.ok) {
    const body = await init.json().catch(() => ({}));
    throw new Error("videos.insert init HTTP " + init.status + ": " + JSON.stringify(body.error || body).slice(0, 500));
  }
  const location = init.headers.get("location");
  if (!location) throw new Error("videos.insert: no resumable upload Location header");
  logUploadSession(slug, videoFile, location, size);

  const fd = fs.openSync(videoFile, "r");
  try {
    let offset = 0;
    while (offset < size) {
      const length = Math.min(UPLOAD_CHUNK_BYTES, size - offset);
      const buf = Buffer.allocUnsafe(length);
      fs.readSync(fd, buf, 0, length, offset);
      const end = offset + length - 1;
      console.log(`uploading bytes ${offset}-${end}/${size}...`);
      try {
        const put = await fetchRetry(
          location,
          {
            method: "PUT",
            headers: {
              "content-type": "video/mp4",
              "content-length": String(length),
              "content-range": `bytes ${offset}-${end}/${size}`,
            },
            body: buf,
          },
          { timeoutMs: 300_000 }
        );
        if (put.status === 308) {
          const range = put.headers.get("range");
          const m = range ? /bytes=(\d+)-(\d+)/.exec(range) : null;
          offset = m ? Number(m[2]) + 1 : end + 1;
          continue;
        }
        const body = await put.json().catch(() => ({}));
        if (!put.ok) {
          throw new Error("videos.insert upload HTTP " + put.status + ": " + JSON.stringify(body.error || body).slice(0, 500));
        }
        return body;
      } catch (e) {
        // Keep the session URI in the log so an interrupted upload can be resumed after inspecting the log.
        console.warn("UPLOAD INTERRUPTED at offset", offset, "- session:", location, "-", e.message);
        throw e;
      }
    }
    throw new Error("videos.insert upload finished without a video resource");
  } finally {
    fs.closeSync(fd);
  }
}

// Channel convention: the configured support block (channel.config.json) goes before the chapters
// (or before the hashtags when there are no chapters). Added only if missing; empty config = no block.
export function ensureSupport(description, channel = { supportBlock: [], supportMarker: "" }) {
  const block = Array.isArray(channel.supportBlock) ? channel.supportBlock.filter(Boolean) : [];
  if (!block.length) return description;
  const marker = channel.supportMarker || block[0];
  if (marker && description.includes(marker)) return description;
  const lines = description.split("\n");
  let idx = lines.findIndex((l) => /^\d{1,2}:\d{2}(?::\d{2})?\s/.test(l));
  if (idx < 0) {
    const hashtags = lines.findIndex((l) => /^#[^\s#]+\s+#/.test(l));
    idx = hashtags >= 0 ? hashtags : -1;
  }
  if (idx >= 0) {
    lines.splice(idx, 0, ...block, "");
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  return description + "\n\n" + block.join("\n");
}

// Legacy fallback: description.md -> YouTube title + description: "# Title" is the title,
// "## Файлы" (local repo paths) is dropped, "## Главы" / "## Хештеги" headings are dropped.
// New outputs carry structured out/<slug>/metadata.json and skip this markdown parsing.
export function parseDescription(md, channel = { supportBlock: [], supportMarker: "" }) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let title = "";
  const out = [];
  let skip = false;
  for (const line of lines) {
    if (!title && line.startsWith("# ")) {
      title = line.slice(2).trim();
      continue;
    }
    const h2 = /^##\s+(.*)$/.exec(line);
    if (h2) {
      skip = /^Файлы$/i.test(h2[1].trim());
      if (skip || /^(Главы|Хештеги)$/i.test(h2[1].trim())) continue;
    }
    if (skip) continue;
    out.push(line);
  }
  const description = ensureSupport(out.join("\n").replace(/\n{3,}/g, "\n\n").trim(), channel);
  const hashtagLine = out.map((l) => l.trim()).find((l) => /^#[^\s#]+(?:\s+#[^\s#]+)+$/.test(l));
  const hashtags = hashtagLine ? hashtagLine.split(/\s+/).map((h) => h.slice(1)) : [];
  return { title, description, hashtags };
}

function multipartBody(parts) {
  const boundary = "----yt" + crypto.randomBytes(12).toString("hex");
  const chunks = [];
  for (const p of parts) {
    chunks.push(
      Buffer.from(
        "--" + boundary + "\r\n" + p.headers.map(([k, v]) => k + ": " + v).join("\r\n") + "\r\n\r\n",
        "utf8"
      )
    );
    chunks.push(p.body);
    chunks.push(Buffer.from("\r\n", "utf8"));
  }
  chunks.push(Buffer.from("--" + boundary + "--\r\n", "utf8"));
  return { body: Buffer.concat(chunks), contentType: "multipart/related; boundary=" + boundary };
}

async function insertSnippet(token, id, snippet, privacy) {
  const body = { id, snippet };
  if (privacy) body.status = { privacyStatus: privacy, selfDeclaredMadeForKids: false };
  const res = await fetchRetry(
    "https://www.googleapis.com/youtube/v3/videos?part=" + (privacy ? "snippet,status" : "snippet"),
    {
      method: "PUT",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(body),
    }
  );
  const j = await res.json();
  if (!res.ok) throw new Error("videos.update HTTP " + res.status + ": " + JSON.stringify(j.error || j).slice(0, 500));
  return j;
}

async function uploadCaptions(token, videoId, srtFile, language, name, captionId = null) {
  const metadata = captionId
    ? { id: captionId, snippet: { videoId, language, name, isDraft: false } }
    : { snippet: { videoId, language, name, isDraft: false } };
  const mp = multipartBody([
    {
      headers: [["Content-Type", "application/json; charset=UTF-8"]],
      body: Buffer.from(JSON.stringify(metadata), "utf8"),
    },
    {
      headers: [["Content-Type", "application/octet-stream"]],
      body: fs.readFileSync(srtFile),
    },
  ]);
  const res = await fetchRetry(
    "https://www.googleapis.com/upload/youtube/v3/captions?part=snippet&uploadType=multipart",
    {
      method: captionId ? "PUT" : "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": mp.contentType,
        "content-length": String(mp.body.length),
      },
      body: mp.body,
    },
    { timeoutMs: 120_000 }
  );
  const body = await res.json();
  if (!res.ok) {
    throw new Error(
      (captionId ? "captions.update" : "captions.insert") +
        " HTTP " + res.status + ": " + JSON.stringify(body.error || body).slice(0, 500)
    );
  }
  return body;
}

async function addToPlaylist(token, playlistId, videoId) {
  const res = await fetchRetry("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({
      snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } },
    }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error("playlistItems.insert HTTP " + res.status + ": " + JSON.stringify(j.error || j).slice(0, 500));
  return j;
}

function appendLog(row) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    if (!fs.existsSync(LOG_FILE)) {
      fs.writeFileSync(LOG_FILE, "time,slug,video_id,privacy,title,status,error\n");
    }
    const q = (s) => '"' + String(s || "").replace(/"/g, '""') + '"';
    fs.appendFileSync(
      LOG_FILE,
      [new Date().toISOString(), q(row.slug), q(row.videoId), q(row.privacy), q(row.title), q(row.status), q(row.error)].join(",") + "\n"
    );
  } catch (e) {
    console.warn("WARN: could not write log:", e.message);
  }
}

function resolveOutDir(arg) {
  const asPath = path.resolve(arg);
  if (fs.existsSync(asPath) && fs.statSync(asPath).isDirectory()) return asPath;
  const inRepo = path.join(REPO_ROOT, "out", arg);
  if (fs.existsSync(inRepo) && fs.statSync(inRepo).isDirectory()) return inRepo;
  throw new Error("out dir not found: " + arg + " (expected out/<slug>/)");
}

export function parseCli(argv) {
  const args = argv.filter((a) => a !== "--"); // tolerate `npm run ... -- <args> -- --apply`
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: {
        apply: { type: "boolean" },
        id: { type: "string" },
        privacy: { type: "string" },
        playlist: { type: "string" },
        "no-playlist": { type: "boolean" },
        "no-thumbnail": { type: "boolean" },
        "no-captions": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const flags = new Map();
  for (const [k, v] of Object.entries(parsed.values)) {
    if (v !== undefined) flags.set(k, Array.isArray(v) ? v[v.length - 1] : v);
  }
  return { flags, positional: parsed.positionals };
}

export async function main() {
  const { flags, positional } = parseCli(process.argv.slice(2));
  if (flags.has("help") || !positional[0]) {
    console.error("Usage: npm run youtube-upload -- <slug|outDir> [--apply] [--id=<videoId>] [--privacy=...] [--playlist=...]");
    process.exit(flags.has("help") ? 0 : 2);
  }
  const outDir = resolveOutDir(positional[0]);
  const slug = path.basename(outDir);
  const videoFile = path.join(outDir, "video.mp4");
  const thumbFile = path.join(outDir, "thumbnail.png");
  const descFile = path.join(outDir, "description.md");
  const metaFile = path.join(outDir, "metadata.json");
  const srtFile = path.join(outDir, "subtitles.srt");
  if (!fs.existsSync(videoFile)) throw new Error("not found: " + videoFile);
  if (!fs.existsSync(metaFile) && !fs.existsSync(descFile)) throw new Error("not found: " + metaFile + " (or " + descFile + ")");

  const cfg = getConfig();
  const apply = flags.has("apply");
  const targetId = flags.has("id") ? String(flags.get("id")).trim() : "";
  const privacy = String(flags.get("privacy") || cfg.privacy);
  if (!["private", "unlisted", "public"].includes(privacy)) {
    throw new Error("bad --privacy=" + privacy + " (private|unlisted|public)");
  }
  const privacyExplicit = flags.has("privacy");
  const noThumb = flags.has("no-thumbnail") || !fs.existsSync(thumbFile);
  const noCaptions = flags.has("no-captions") || !fs.existsSync(srtFile);
  const noPlaylist = flags.has("no-playlist");
  let playlistId = noPlaylist ? "" : flags.has("playlist") ? String(flags.get("playlist")) : cfg.playlistId;
  if (playlistId === "none") playlistId = "";

  let title, description, tags;
  if (fs.existsSync(metaFile)) {
    const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
    if (
      typeof meta.title !== "string" || !meta.title ||
      typeof meta.description !== "string" ||
      !Array.isArray(meta.tags)
    ) {
      throw new Error("invalid metadata.json in " + outDir + " (expected {title, description, tags[]})");
    }
    title = meta.title;
    description = meta.description;
    tags = meta.tags.map(String);
  } else {
    // Backward compatibility for out/<slug>/ created before metadata.json existed.
    const parsed = parseDescription(fs.readFileSync(descFile, "utf8"), cfg.channel);
    title = parsed.title;
    description = parsed.description;
    tags = parsed.hashtags.length
      ? parsed.hashtags
      : ["leetcode", "java", "tdd", "алгоритмы", slug.replace(/-/g, " ")];
  }
  if (!title) throw new Error('missing title in ' + (fs.existsSync(metaFile) ? metaFile : descFile));
  if (title.length > 100) throw new Error("title too long (" + title.length + " > 100)");
  if (description.length > 5000) throw new Error("description too long (" + description.length + " > 5000)");
  const snippet = {
    title,
    description,
    tags,
    categoryId: cfg.categoryId,
    defaultLanguage: cfg.language,
    defaultAudioLanguage: cfg.language,
  };

  if (!noCaptions) {
    const srt = fs.readFileSync(srtFile, "utf8").replace(/\r\n/g, "\n");
    if (!/^\d+\n\d\d:\d\d:\d\d,\d\d\d --> /.test(srt)) {
      throw new Error("subtitles.srt does not look like SRT: " + srtFile);
    }
  }

  console.log("SLUG:     ", slug);
  console.log("MODE:     ", targetId ? "update existing video " + targetId : "new upload");
  console.log("FILE:     ", videoFile, "(" + (fs.statSync(videoFile).size / 1048576).toFixed(1) + " MB)");
  console.log("THUMB:    ", noThumb ? "(skipped)" : thumbFile);
  console.log("CAPTIONS: ", noCaptions ? "(skipped)" : srtFile + " (" + fs.statSync(srtFile).size + " bytes, " + cfg.language + ", «" + cfg.captionName + "»)");
  console.log("PLAYLIST: ", playlistId || "(skipped)");
  console.log("PRIVACY:  ", targetId && !privacyExplicit ? "(unchanged)" : privacy);
  console.log("CATEGORY: ", cfg.categoryId, "| LANGUAGE:", cfg.language);
  console.log("TITLE:    ", title, "(" + title.length + "/100)");
  console.log("TAGS:     ", tags.join(", "));
  console.log("--- DESCRIPTION (" + description.length + "/5000) ---");
  console.log(description);
  console.log("--- END DESCRIPTION ---");

  if (!apply) {
    console.log("DRY RUN: nothing uploaded. Re-run with --apply (and --id=<videoId> to update an existing upload).");
    return;
  }

  const row = { slug, videoId: targetId, privacy: targetId && !privacyExplicit ? "(unchanged)" : privacy, title, status: "error", error: "" };
  try {
    const token = await getAccessToken(cfg);
    let videoId = targetId;

    if (targetId) {
      const j = await insertSnippet(token, targetId, snippet, privacyExplicit ? privacy : "");
      console.log("VIDEO UPDATED:", j.id, "| title:", j.snippet && j.snippet.title, "| tags:", ((j.snippet && j.snippet.tags) || []).join(", "));
    } else {
      const body = await uploadVideoResumable(token, videoFile, snippet, privacy, slug);
      videoId = body.id;
      row.videoId = videoId;
      console.log("VIDEO UPLOADED:", videoId, "| privacy:", body.status && body.status.privacyStatus, "| uploadStatus:", body.status && body.status.uploadStatus);

      // Known YouTube quirk: videos.insert occasionally drops snippet.tags; verify and repair via videos.update.
      let savedTags = (body.snippet && body.snippet.tags) || [];
      if (!savedTags.length) {
        const check = await apiGet("https://www.googleapis.com/youtube/v3/videos", { part: "snippet", id: videoId }, token);
        savedTags = (check.items && check.items[0] && check.items[0].snippet && check.items[0].snippet.tags) || [];
      }
      if (!savedTags.length) {
        console.log("tags missing after insert -> videos.update");
        await insertSnippet(token, videoId, snippet, "");
        console.log("TAGS FIXED via videos.update");
      }
    }

    if (!noThumb) {
      const img = fs.readFileSync(thumbFile);
      const res = await fetchRetry(
        "https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=" + encodeURIComponent(videoId) + "&uploadType=media",
        {
          method: "POST",
          headers: { authorization: "Bearer " + token, "content-type": "image/png" },
          body: img,
        },
        { timeoutMs: 120_000 }
      );
      const tb = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error("thumbnails.set HTTP " + res.status + ": " + JSON.stringify(tb.error || tb).slice(0, 500));
      const sizes = (tb.items && tb.items[0] && Object.keys(tb.items[0])) || [];
      console.log("THUMBNAIL OK | sizes:", sizes.join(","));
    }

    if (!noCaptions) {
      // YouTube creates a new track on captions.insert even if a track with the same language/name exists,
      // so for an existing video look for that track first and update it in place.
      let captionId = null;
      if (targetId) {
        const list = await apiGet("https://www.googleapis.com/youtube/v3/captions", { part: "snippet", videoId }, token);
        const existing = (list.items || []).find(
          (it) => it.snippet && it.snippet.language === cfg.language && it.snippet.name === cfg.captionName
        );
        if (existing) captionId = existing.id;
      }
      const cb = await uploadCaptions(token, videoId, srtFile, cfg.language, cfg.captionName, captionId);
      const s = cb.snippet || {};
      console.log(
        (captionId ? "CAPTIONS UPDATED:" : "CAPTIONS OK:"),
        cb.id, "| kind:", s.trackKind, "| lang:", s.language, "| name:", s.name, "| cc:", s.isCC
      );
    }

    if (playlistId) {
      let already = false;
      if (targetId) {
        const chk = await apiGet(
          "https://www.googleapis.com/youtube/v3/playlistItems",
          { part: "snippet", playlistId, videoId, maxResults: 5 },
          token
        );
        if ((chk.items || []).length) {
          already = true;
          console.log("PLAYLIST: already in", playlistId, "| pos:", chk.items[0].snippet.position, "- skipped");
        }
      }
      if (!already) {
        const pb = await addToPlaylist(token, playlistId, videoId);
        console.log("PLAYLIST ADDED:", playlistId, "| position:", pb.snippet && pb.snippet.position);
      }
    }

    console.log("Studio: https://studio.youtube.com/video/" + videoId + "/edit");
    row.status = "ok";
  } catch (e) {
    row.error = e.message;
    console.log("FAILED:", e.message);
    process.exitCode = 1;
  }
  appendLog(row);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error("FAILED:", e.message);
    process.exit(1);
  });
}
