# YouTube upload

Everything needed to publish videos from `out/<slug>/` to the **Java coding interview** channel (`UCklWL_zSjeesmnx81aYUCbQ`, uploads playlist `UUklWL_zSjeesmnx81aYUCbQ`) lives in this repository: scripts are in `scripts/youtube/`, connection settings are in `.env` (local, gitignored), and the template is `.env.example`.

The hub playlist **“Algorithms by Topic”** is `PLk9a6fpk-pjvePSVkoS8R4MnWr0qaMZtZ` (formerly the `leetcode` playlist, renamed; public).

## Connection setup (`.env`)

```bash
cp .env.example .env    # then fill in the values
```

| Variable | What it is |
|---|---|
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` | OAuth 2.0 **Desktop client** from Google Cloud Console (project with YouTube Data API v3 enabled) |
| `YOUTUBE_REFRESH_TOKEN` | Long-lived refresh token; issued by `npm run youtube-auth` |
| `YOUTUBE_PLAYLIST_ID` | Playlist to add videos to (`PLk9a6fpk-pjvePSVkoS8R4MnWr0qaMZtZ`); override with `--playlist=` or disable with `--no-playlist` |
| `YOUTUBE_CATEGORY_ID` | YouTube category, default `28` (Science & Technology) |
| `YOUTUBE_LANGUAGE` | Video/subtitle language, default `ru` |
| `YOUTUBE_PRIVACY` | Privacy of a new video, default `private` |
| `YOUTUBE_CAPTION_NAME` | Display name of the subtitle track, default `Русский` |
| `YOUTUBE_OAUTH_PORT` | Loopback server port for `youtube-auth`, default `80` (`redirect_uri = http://localhost`) |
| `YOUTUBE_TOKEN_URI` | Default `https://oauth2.googleapis.com/token` |
| `YOUTUBE_ENV_FILE` | Path to another `.env` file (optional) |

`YOUTUBE_*` process environment variables take precedence over the file. `.env` is **never committed** (`.gitignore`: `.env`, `.env.*`, except `.env.example`).

### Authorization: `npm run youtube-auth`

The script `scripts/youtube/oauth.mjs` starts `http://localhost:<port>`, opens the Google consent screen, exchanges the code for tokens, and writes `YOUTUBE_REFRESH_TOKEN` to `.env`. Requested scopes:

- `https://www.googleapis.com/auth/youtube.force-ssl` — video upload, metadata, playlists, subtitles;
- `https://www.googleapis.com/auth/yt-analytics.readonly` — analytics (kept for compatibility with the old token).

If the OAuth app is in **Testing** mode, the refresh token lives for ~7 days: on `invalid_grant` / `Token has been expired or revoked`, simply run `npm run youtube-auth` again. Exchanging a refresh token for an access token does not consume YouTube Data API quota.

## Scripts

All commands are run from the root of `youtube-video-factory`. By default they are **dry-run** (nothing is sent, no quota is spent); real actions require `-- --apply`.

### `npm run youtube-upload -- <slug> [--apply]`

Reads `out/<slug>/`: `video.mp4`, `description.md`, and `thumbnail.png` / `subtitles.srt` when present.

```bash
npm run youtube-upload -- two-sum                      # dry-run: show title, description, chapters, tags, playlist
npm run youtube-upload -- two-sum -- --apply           # upload as a private draft + format everything
npm run youtube-upload -- two-sum -- --apply --privacy=unlisted
npm run youtube-upload -- two-sum -- --apply --playlist=PL...   # different playlist (or --no-playlist)
npm run youtube-upload -- two-sum -- --apply --no-captions      # skip subtitles
npm run youtube-upload -- two-sum -- --apply --no-thumbnail     # skip thumbnail
```

**Formatting a video already uploaded manually** (Studio → uploaded `video.mp4`, then everything through the API):

```bash
npm run youtube-upload -- two-sum -- --apply --id=<videoId>
```

With `--id`, the video is not re-uploaded: title, description, tags, category, language (`videos.update`), thumbnail, subtitles, and playlist membership are updated (if the video is already in the playlist, it is not added again). The privacy of an existing video is left untouched unless `--privacy=` is explicitly passed.

**What is populated from `description.md`:**

- **Title** — the first `# ...` line.
- **Description** — the rest, with:
  - the `## Файлы` (local repository paths) block dropped;
  - the `## Главы` / `## Хештеги` headings removed while keeping the timestamps and hashtags themselves;
  - the **“Support the channel / GitHub”** block inserted automatically if missing — before the first timestamp (or before hashtags when there are no chapters). The block text matches `src/package.ts`:
    ```
    Поддержать канал: https://www.donationalerts.com/r/andd3dfx
    GitHub: https://github.com/andrei-punko
    ```
- **Tags:** `leetcode, java, tdd, алгоритмы, <slug with spaces>`.
- **Category** `28`, `defaultLanguage`/`defaultAudioLanguage` = `YOUTUBE_LANGUAGE` (`ru`).
- **Thumbnail:** `thumbnail.png` via `thumbnails.set` (all sizes up to `maxres`/`fhd`).
- **Subtitles:** `subtitles.srt` via `captions.insert` (multipart, `standard`, `ru`, name `Русский`, `isDraft: false`).
- **Playlist:** `playlistItems.insert` (default `YOUTUBE_PLAYLIST_ID`).
- **Privacy:** `private` by default — nothing is published automatically.

YouTube chapter requirements: the first timestamp must be `00:00`, at least 3 chapters, each at least 10 seconds long. `description.md` is generated from the timeline, so after a re-render use the updated `description.md` and `subtitles.srt` together with the new `video.mp4` (duration and timings shift). SRT format is validated by the script during dry-run.

Applied operations are logged to `logs/youtube-uploads.csv` (`logs/` is gitignored).

### `npm run youtube-delete -- <videoId> [--apply] [--playlist=PL...]`

Deletes a video from the channel and **cleans playlists of “Deleted video” placeholders** (`videos.delete` does not remove the playlist item — an item with the same `videoId` and title `Deleted video` remains; it must be removed via `playlistItems.delete`; the script walks all channel playlists or a single `--playlist=`).

```bash
npm run youtube-delete -- 4DW_Ml9mUls              # dry-run: show video and plan
npm run youtube-delete -- 4DW_Ml9mUls -- --apply    # delete + clean playlists
```

## YouTube Data API quota

10,000 units per day per project, reset at **11:00 Minsk time (08:00 UTC)**. Failed requests also count. The API does not expose remaining quota — actual usage is visible in Google Cloud Console → YouTube Data API → Quotas.

| Operation | Units |
|---|---:|
| `videos.insert` — video upload | 1600 |
| `videos.update` — title/description/tags/status | 50 |
| `videos.delete` | 50 |
| `thumbnails.set` — thumbnail | 50 |
| `captions.insert` — subtitles | 400 |
| `captions.list` / `captions.download` | 50 / 200 |
| `playlistItems.insert` / `.delete` | 50 / 50 |
| `playlistItems.update` — change playlist position | 50 |
| `videos.list`, `playlists.list`, `playlistItems.list`, `channels.list` | 1 per request |

Strategies:

- **Full API upload** (video + thumbnail + subtitles + playlist): `1600 + 50 + 400 + 50 = 2100` units per video → **4 videos per day**, the fifth does not fit (10,500 > 10,000).
- **Manual Studio upload** (no quota) + `--id=<videoId> --apply` for the rest: `50 (update) + 50 (thumbnail) + 400 (subtitles) + 50 (playlist) = 550` → **~18 videos per day**. If subtitles are also uploaded manually in Studio (language **Русский**, `.srt`, with timestamps), 150 units remain per video.
- Quota is spent on checks (`captions.list` 50, `captions.download` 200) — do not run them unnecessarily; `videos.list`/`playlistItems.list` cost 1 unit each.

## Pitfalls and verified rules

- **App in Testing / not verified:** videos uploaded through the API of an unverified project may be held “locked” for publishing until verification. This does not affect private drafts; manual Studio upload is the normal user path.
- **`videos.insert` sometimes loses tags:** the response/video `tags` can be empty (observed on `two-sum`). `upload.mjs` checks the response and, when tags are empty, writes `snippet` again via `videos.update`. Manual updates through `videos.update` keep tags.
- **`videos.delete` leaves “Deleted video” in playlists** — delete via `youtube-delete --apply` (or `playlistItems.delete` manually), otherwise a broken item stays in the public playlist.
- **`videos.update` with `part=snippet` replaces the whole snippet** — pass all fields (title, description, tags, categoryId, defaultLanguage, defaultAudioLanguage), otherwise omitted fields are cleared. Same for `status` (privacyStatus, selfDeclaredMadeForKids).
- **Read-after-write may return stale data** (cache): after `videos.update`/`insert`, `videos.list`/`captions.list` sometimes show the previous values for a minute — re-check with another request.
- **Subtitles in the player** show text only (no timestamps) — this is normal; timestamps are visible in Studio → Subtitles and in the downloaded `.srt`/`.vtt`. To verify YouTube stored our track one-to-one, use `captions.download`.
- **Auto-subtitles:** after processing, YouTube adds an `asr` track itself (“Русский (автоматически)”, without punctuation). Our uploaded track is `standard` named `Русский` (or `YOUTUBE_CAPTION_NAME`). Subtitles are not burned into the video (`showSubtitles: false`).
- **One video = one upload:** when re-rendering an old video, updating metadata is not enough — the video file cannot be replaced via the API; upload a new video (`youtube-upload --apply`), add it to the playlist, and delete the old one (`youtube-delete --apply`). The old public video can be hidden before creating the new draft (`videos.update` `part=status`, `privacyStatus: private`) and then deleted.
- **A public link to a private video** does not open for viewers; adding a private video to a public playlist does not show it to viewers until publication.
- **Playlist order:** there is no separate “reorder” operation — only `playlistItems.update` one item at a time (50 units per item); a full reorder of 194 videos costs 9,700 units.

## Current state (as of 2026-12-22 ~22:00 Minsk)

Uploaded and fully formatted (thumbnail, `standard/ru` subtitles, “Algorithms by Topic”):

| Task | Video ID | Duration | Status | Playlist position |
|---|---|---|---|---|
| Merge Two Sorted Lists (`merge-two-sorted-lists`) | `4DW_Ml9mUls` | 07:38 | **public** (published 21.12 13:54 UTC) | 0 |
| Valid Parentheses (`valid-parentheses`) | `tEtZ4wKUIB0` | 07:49 | private, scheduled for 23.12.2026 06:00 UTC (09:00 Minsk) | 187 |
| Two Sum (`two-sum`) | `Hve5KOpYvgo` | 06:56 | private, scheduled for 28.12.2026 06:00 UTC (09:00 Minsk) | 188 |
| Add Two Numbers (`add-two-numbers`) | `2m1RCXuNoBY` | 06:52 | private (uploaded manually 21.12, metadata/thumbnail/subtitles updated via API) | 189 |
| Palindrome Number (`palindrome-number`) | `O9-V2Dcr8xA` | 07:11 | private (uploaded manually 22.12, metadata/thumbnail/subtitles updated via API) | 190 |

Deleted drafts/old versions: `wtZmWcxdDlc`, `2C8urbiZAUk`, `V2gkcJock-k`, `PAnIAmqQMW0`, `W9UCOpcVSMM`, `p7B4pkhCZ8w`, `CQtmelPlZAQ`, `2CPj3z9gLfY`, `YiP4U9vgygs`.

Video deleted: `longest-substring-without-repeating-characters` (#3) — content is ready. The other 20 tasks do not have videos yet (content is ready).

## Relation to the old `youtube-promotion`

Materials from previous sessions are in `<local-notes>\` (`RUNBOOK.md`, `upload-video.js`, `upload-log.csv`, `thumb-log.csv`, `token.json`, `client_secret_*.json`, `videos-backup.json`, backups, baseline snapshots, `thumbs/`). This repository is the primary upload tool; `token.json` there is not needed. If you reissue the refresh token (`npm run youtube-auth` here), update `.env` — the old scripts in `youtube-promotion` read their own `token.json` and may lag behind.
