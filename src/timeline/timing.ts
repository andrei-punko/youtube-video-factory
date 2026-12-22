/** Auto RED/GREEN terminal output cascades quickly instead of spreading lines over the whole narration. */
export const AUTO_TERMINAL_LINE_STAGGER_FRAMES = 5;

/** Frame on which each auto terminal line should appear, starting at revealStartFrame. */
export function autoTerminalLineFrames(count: number, revealStartFrame: number, revealEndFrame: number): number[] {
  const n = Math.max(0, count);
  const maxSpan = Math.max(0, revealEndFrame - revealStartFrame - 18);
  const span = Math.min(maxSpan, Math.max(0, n - 1) * AUTO_TERMINAL_LINE_STAGGER_FRAMES);
  return Array.from({ length: n }, (_, i) => revealStartFrame + Math.round((i / Math.max(1, n - 1)) * span));
}
