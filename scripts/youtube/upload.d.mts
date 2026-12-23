import type { ChannelConfig } from "./config.mjs";

export function ensureSupport(description: string, channel?: Partial<Pick<ChannelConfig, "supportBlock" | "supportMarker">>): string;
export function parseDescription(
  md: string,
  channel?: Partial<Pick<ChannelConfig, "supportBlock" | "supportMarker">>,
): { title: string; description: string; hashtags: string[] };
export function parseCli(argv: string[]): { flags: Map<string, unknown>; positional: string[] };
export function main(): Promise<void>;
