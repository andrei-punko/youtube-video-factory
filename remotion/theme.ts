import { interpolate, Easing } from "remotion";
import type { Accent, TokenLine } from "./types";

export const FONT_UI = '"Inter", "Segoe UI", sans-serif';
export const FONT_MONO = '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';

export const COLORS = {
  bg0: "#070B16",
  bg1: "#0C1326",
  panel: "rgba(15, 23, 42, 0.82)",
  panelSolid: "#0E162B",
  panelSoft: "rgba(30, 41, 59, 0.55)",
  border: "rgba(148, 163, 184, 0.18)",
  borderStrong: "rgba(148, 163, 184, 0.32)",
  text: "#E8EDF7",
  textSoft: "#C3CEE2",
  muted: "#94A3B8",
  dim: "#64748B",
  codeBg: "#0A1120",
  terminalBg: "#050912",
};

export const ACCENTS: Record<Accent, { main: string; soft: string; border: string; text: string }> = {
  violet: { main: "#8B7CFF", soft: "rgba(139,124,255,0.14)", border: "rgba(139,124,255,0.55)", text: "#CFC7FF" },
  cyan: { main: "#38D6F5", soft: "rgba(56,214,245,0.12)", border: "rgba(56,214,245,0.5)", text: "#B5EEFB" },
  green: { main: "#3DDC97", soft: "rgba(61,220,151,0.12)", border: "rgba(61,220,151,0.5)", text: "#B6F5DA" },
  amber: { main: "#FFC65C", soft: "rgba(255,198,92,0.12)", border: "rgba(255,198,92,0.5)", text: "#FFE2AE" },
  red: { main: "#FF6B7A", soft: "rgba(255,107,122,0.12)", border: "rgba(255,107,122,0.5)", text: "#FFC2C8" },
  blue: { main: "#5CA8FF", soft: "rgba(92,168,255,0.12)", border: "rgba(92,168,255,0.5)", text: "#BFDBFF" },
};

export function accent(a: Accent | undefined) {
  return ACCENTS[a ?? "violet"];
}

/** Clamped fade/slide helper. */
export function appear(frame: number, at: number, opts: { dur?: number; rise?: number } = {}): { opacity: number; transform: string } {
  const dur = opts.dur ?? 12;
  const rise = opts.rise ?? 22;
  const t = interpolate(frame, [at, at + dur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  return { opacity: t, transform: `translateY(${(1 - t) * rise}px)` };
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function progress(frame: number, from: number, to: number): number {
  return clamp01((frame - from) / Math.max(1, to - from));
}

export type VisibleToken = { content: string; color?: string; fontStyle?: number };

/** Take the first `visibleChars` characters from token lines, preserving syntax colors. */
export function truncateTokens(lines: TokenLine[], visibleChars: number): VisibleToken[][] {
  let remaining = Math.max(0, visibleChars);
  const out: VisibleToken[][] = [];
  for (const line of lines) {
    const outLine: VisibleToken[] = [];
    let _lineUsed = 0;
    for (const tok of line) {
      if (remaining <= 0) break;
      const take = Math.min(tok.content.length, remaining);
      outLine.push({ content: tok.content.slice(0, take), color: tok.color, fontStyle: tok.fontStyle });
      remaining -= take;
      _lineUsed += take;
      if (take < tok.content.length) break;
    }
    out.push(outLine);
    if (remaining > 0) remaining -= 1; // newline separator
    if (remaining <= 0 && outLine.length === 0 && out.length > 1) break;
  }
  return out;
}
