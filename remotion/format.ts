/** Caption labels are equation/formula-like strings; trailing periods look noisy in the video. */
export function stripTrailingPeriod(text: string): string {
  return text.replace(/[.\s]+$/, "");
}
