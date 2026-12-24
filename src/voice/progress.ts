import { existsSync, readdirSync, readFileSync } from "node:fs";
import { slugPaths, type SlugPaths } from "../paths.js";

export type VoiceProgress = {
  /** Cached raw TTS segments on disk. */
  done: number;
  /** Total narration segments in content/<slug>/script.json. */
  total: number;
  /** Voice progress ratio in [0, 1]. */
  ratio: number;
};

const RAW_SEGMENT_RE = /^[0-9a-f]{16}\.wav$/;

/**
 * Cached voice progress for a slug, used both for dashboard display and broker priority:
 * the next queued task is one whose cached raw TTS segments cover more of its script.
 */
export function readVoiceProgress(
  slug: string,
  opts: { contentBase?: string; paths?: SlugPaths } = {},
): VoiceProgress | undefined {
  try {
    const paths = opts.paths ?? slugPaths(slug, opts.contentBase ? { contentBase: opts.contentBase } : {});
    if (!existsSync(paths.scriptPath)) return undefined;
    const script = JSON.parse(readFileSync(paths.scriptPath, "utf8")) as {
      scenes?: { segments?: unknown[] }[];
    };
    let total = 0;
    for (const scene of script.scenes ?? []) {
      if (Array.isArray(scene.segments)) total += scene.segments.length;
    }
    if (!total) return undefined;
    let done = 0;
    if (existsSync(paths.rawDir)) {
      for (const name of readdirSync(paths.rawDir)) {
        if (RAW_SEGMENT_RE.test(name)) done++;
      }
    }
    done = Math.min(done, total);
    return { done, total, ratio: done / total };
  } catch {
    return undefined;
  }
}
