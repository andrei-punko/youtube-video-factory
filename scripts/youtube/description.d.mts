import type { ChannelConfig } from "./config.mjs";

export function ensureSupport(description: string, channel?: Partial<Pick<ChannelConfig, "supportBlock" | "supportMarker">>): string;
export function parseDescription(
  md: string,
  channel?: Partial<Pick<ChannelConfig, "supportBlock" | "supportMarker">>,
): { title: string; description: string; hashtags: string[] };
