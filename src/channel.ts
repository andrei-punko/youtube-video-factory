import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type ChannelConfig = {
  /** Default repository URL for project videos when `brand.repoUrl` is not set. */
  repoUrl: string;
  /** Lines inserted into descriptions (for example a support block); empty means no block. */
  supportBlock: string[];
  /** Substring used to detect an already present support block. */
  supportMarker: string;
  /** Extra/fallback tags for project videos. */
  defaultTags: string[];
  categoryId: string;
  playlistId: string;
};

export const DEFAULT_CHANNEL_CONFIG: ChannelConfig = {
  repoUrl: "",
  supportBlock: [],
  supportMarker: "",
  defaultTags: [],
  categoryId: "28",
  playlistId: "",
};

/** `channel.config.json` (see `channel.config.example.json`); neutral defaults when absent. */
export function loadChannelConfig(file = path.join(process.cwd(), "channel.config.json")): ChannelConfig {
  if (!existsSync(file)) return { ...DEFAULT_CHANNEL_CONFIG, supportBlock: [], defaultTags: [] };
  const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<ChannelConfig>;
  return {
    repoUrl: typeof raw.repoUrl === "string" ? raw.repoUrl : DEFAULT_CHANNEL_CONFIG.repoUrl,
    supportBlock: Array.isArray(raw.supportBlock) ? raw.supportBlock.map(String) : [],
    supportMarker: typeof raw.supportMarker === "string" ? raw.supportMarker : "",
    defaultTags: Array.isArray(raw.defaultTags) ? raw.defaultTags.map(String) : [],
    categoryId: typeof raw.categoryId === "string" && raw.categoryId ? raw.categoryId : DEFAULT_CHANNEL_CONFIG.categoryId,
    playlistId: typeof raw.playlistId === "string" ? raw.playlistId : "",
  };
}
