#!/usr/bin/env node
// @ts-check
// Deletes a video from the channel and cleans up "Deleted video" placeholders
// that YouTube leaves in playlists after videos.delete.
//
// Usage:
//   npm run youtube-delete -- <videoId>                  # dry run: show video + plan
//   npm run youtube-delete -- <videoId> --apply          # delete video + clean playlists
//   npm run youtube-delete -- <videoId> --apply --playlist=PL...   # scan only this playlist
//
// Quota: videos.delete 50; cleanup scans playlists (~1 unit per request), playlistItems.delete 50 each.
// See docs/YOUTUBE.md.

import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { getConfig, getAccessToken, apiGet, fetchRetry } from "./config.mjs";

export function parseCli(argv) {
  const args = argv.filter((a) => a !== "--");
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: {
        apply: { type: "boolean" },
        playlist: { type: "string" },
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
    if (v !== undefined) flags.set(k, v);
  }
  return { flags, positional: parsed.positionals };
}

async function listAll(token, url, params) {
  let items = [];
  let pageToken = "";
  do {
    const b = await apiGet(url, { ...params, maxResults: 50, pageToken: pageToken || undefined }, token);
    items = items.concat(b.items || []);
    pageToken = b.nextPageToken || "";
  } while (pageToken);
  return items;
}

export async function main() {
  const { flags, positional } = parseCli(process.argv.slice(2));
  if (flags.has("help")) {
    console.error("Usage: npm run youtube-delete -- <videoId> [--apply] [--playlist=PL...]");
    return;
  }
  const videoId = positional[0];
  if (!videoId) {
    console.error("Usage: npm run youtube-delete -- <videoId> [--apply] [--playlist=PL...]");
    process.exit(2);
  }
  const apply = flags.has("apply");
  const cfg = getConfig();

  if (!apply) {
    console.log("VIDEO:", videoId);
    console.log("PLAN: delete video and remove its «Deleted video» placeholders from playlists.");
    console.log("DRY RUN: nothing changed (no API calls, no OAuth). Re-run with --apply.");
    return;
  }

  const token = await getAccessToken(cfg);
  const info = await apiGet("https://www.googleapis.com/youtube/v3/videos", { part: "snippet,status", id: videoId }, token);
  const v = (info.items || [])[0];
  if (v) {
    console.log("VIDEO:", v.id, "|", v.snippet.title, "| privacy:", v.status.privacyStatus, "| publishedAt:", v.snippet.publishedAt);
  } else {
    console.log("VIDEO:", videoId, "- not found on channel (already deleted?)");
  }
  console.log("PLAN: delete video" + (v ? "" : " (skip, already gone)") + " and remove its «Deleted video» placeholders from playlists.");

  if (v) {
    const res = await fetchRetry("https://www.googleapis.com/youtube/v3/videos?id=" + encodeURIComponent(videoId), {
      method: "DELETE",
      headers: { authorization: "Bearer " + token },
    });
    if (!res.ok && res.status !== 404) {
      console.log("FAILED videos.delete HTTP " + res.status + ": " + (await res.text()).slice(0, 400));
      process.exit(1);
    }
    console.log("VIDEO DELETED:", videoId, "| HTTP", res.status);
  }

  // videos.delete leaves an item titled "Deleted video" in every playlist the video was in.
  let playlists;
  if (flags.has("playlist")) {
    const pid = String(flags.get("playlist"));
    const b = await apiGet("https://www.googleapis.com/youtube/v3/playlists", { part: "snippet,status", id: pid }, token);
    playlists = b.items || [];
  } else {
    playlists = await listAll(token, "https://www.googleapis.com/youtube/v3/playlists", { part: "snippet,status", mine: "true" });
  }

  let removed = 0;
  for (const p of playlists) {
    const items = await listAll(token, "https://www.googleapis.com/youtube/v3/playlistItems", {
      part: "snippet,contentDetails",
      playlistId: p.id,
    });
    const dead = items.filter((it) => it.contentDetails.videoId === videoId);
    for (const d of dead) {
      const r = await fetchRetry("https://www.googleapis.com/youtube/v3/playlistItems?id=" + encodeURIComponent(d.id), {
        method: "DELETE",
        headers: { authorization: "Bearer " + token },
      });
      if (r.ok) {
        removed++;
        console.log("PLAYLIST ITEM REMOVED:", p.snippet.title, "(" + p.id + ")", "| pos:", d.snippet.position, "| title:", JSON.stringify(d.snippet.title));
      } else {
        console.log("PLAYLIST ITEM DELETE FAILED:", p.snippet.title, "HTTP", r.status, (await r.text()).slice(0, 200));
      }
    }
  }
  console.log("CLEANUP DONE: scanned", playlists.length, "playlists, removed", removed, "placeholder item(s) for", videoId);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error("FAILED:", e.message);
    process.exit(1);
  });
}
