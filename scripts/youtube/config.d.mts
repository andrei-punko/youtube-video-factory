export const REPO_ROOT: string;
export const ENV_FILE: string;
export type ChannelConfig = {
  repoUrl: string;
  supportBlock: string[];
  supportMarker: string;
  defaultTags: string[];
  categoryId: string;
  playlistId: string;
};
export function loadChannelConfig(): ChannelConfig;
export function parseEnvFile(text: string): Record<string, string>;
export function getConfig(): {
  env: Record<string, string>;
  envFile: string;
  channel: ChannelConfig;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  tokenUri: string;
  playlistId: string;
  categoryId: string;
  language: string;
  privacy: string;
  captionName: string;
  oauthPort: number;
};
export function assertAuth(cfg: { clientId: string; clientSecret: string; refreshToken: string; envFile: string }): void;
export function getAccessToken(cfg: ReturnType<typeof getConfig>): Promise<string>;
export function fetchRetry(
  url: string | URL,
  init?: RequestInit,
  opts?: { retries?: number; timeoutMs?: number; backoffMs?: number },
): Promise<Response>;
export function apiGet(url: string, params: Record<string, unknown> | undefined, token: string): Promise<any>;
