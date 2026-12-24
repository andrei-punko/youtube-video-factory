import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { slugPaths } from "../paths.js";

/**
 * Destructive cancel: remove every artifact that belongs to a video slug.
 * Keeps queue records and logs/events.jsonl so the cancellation can be audited.
 */
export async function deleteSlugFiles(slug: string): Promise<{ deletedPaths: string[]; deletedAt: string }> {
  const paths = slugPaths(slug);
  const targets = [
    paths.contentRoot,
    paths.outDir,
    paths.publicAudioDir,
    paths.propsPath,
    paths.variantPropsDir,
    paths.runnerWorkDir,
    paths.logsDir,
  ];
  const deletedPaths: string[] = [];
  for (const target of targets) {
    if (!existsSync(target)) continue;
    await rm(target, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 });
    if (existsSync(target)) {
      throw new Error(`could not remove ${target}`);
    }
    deletedPaths.push(target);
  }
  return { deletedPaths, deletedAt: new Date().toISOString() };
}
