import type React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, FONT_UI, accent, appear, clamp01, progress, truncateTokens } from "../theme";
import { Kicker, WindowFrame } from "../components";
import type { SolutionSceneT, TokenLine } from "../types";

const LINE_H = 29;
const FONT_SIZE = 21;
const WRAP_CHARS = 100;
const WRAP_INDENT = 8;

type WrapChar = { ch: string; color?: string; fontStyle?: number };

function rowFromChars(chars: WrapChar[], indent: number): TokenLine {
  const out: TokenLine = [];
  if (indent > 0) out.push({ content: " ".repeat(indent) });
  let cur: TokenLine[number] | null = null;
  for (const c of chars) {
    if (cur && cur.color === c.color && cur.fontStyle === c.fontStyle) {
      cur.content += c.ch;
    } else {
      cur = { content: c.ch, ...(c.color !== undefined ? { color: c.color } : {}), ...(c.fontStyle !== undefined ? { fontStyle: c.fontStyle } : {}) };
      out.push(cur);
    }
  }
  return out;
}

/** Soft-wrap a long source line into visual rows (continuation rows are indented, no code changes). */
export function wrapSolutionLine(line: TokenLine): TokenLine[] {
  const chars: WrapChar[] = [];
  for (const tok of line) {
    for (const ch of tok.content) chars.push({ ch, color: tok.color, fontStyle: tok.fontStyle });
  }
  if (chars.length <= WRAP_CHARS) return [line];
  const rows: TokenLine[] = [];
  let pos = 0;
  let first = true;
  while (pos < chars.length) {
    const maxContent = first ? WRAP_CHARS : WRAP_CHARS - WRAP_INDENT;
    let end = Math.min(chars.length, pos + maxContent);
    let next = end;
    if (end < chars.length) {
      let breakAt = end;
      for (let i = end - 1; i >= pos + Math.floor(maxContent * 0.5); i--) {
        if (chars[i]!.ch === " ") {
          breakAt = i;
          break;
        }
      }
      end = breakAt;
      next = chars[end]?.ch === " " ? end + 1 : end;
    }
    rows.push(rowFromChars(chars.slice(pos, end), first ? 0 : WRAP_INDENT));
    pos = next;
    first = false;
  }
  return rows;
}

function revealedChars(scene: SolutionSceneT, frame: number): number {
  let chars = 0;
  for (const b of scene.blocks) {
    if (frame < b.typeStartFrame) break;
    const lineStart = scene.lineStartChars[b.fromLine - 1] ?? 0;
    const lineEnd = b.toLine < scene.lineStartChars.length ? scene.lineStartChars[b.toLine]! : scene.codeLength;
    const p = clamp01((frame - b.typeStartFrame) / Math.max(1, b.typeEndFrame - b.typeStartFrame));
    chars = Math.floor(lineStart + p * (lineEnd - lineStart));
    if (p < 1) break;
  }
  return Math.min(scene.codeLength, chars);
}

export const SolutionScene: React.FC<{ scene: SolutionSceneT; frame: number }> = ({ scene, frame }) => {
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 14 });
  const tokens = scene.tokens.slice(0, scene.lineStartChars.length);
  const chars = revealedChars(scene, frame);
  const done = chars >= scene.codeLength;
  const typingProgress = progress(frame, scene.blocks[0]!.typeStartFrame, scene.blocks[scene.blocks.length - 1]!.typeEndFrame);
  const lines = done ? tokens : chars <= 0 ? [] : truncateTokens(tokens, chars).slice(0, scene.lineStartChars.length);
  const visualRows: { tokens: TokenLine; sourceLine: number; showLineNo: boolean }[] = [];
  lines.forEach((line, i) => {
    const wrapped = wrapSolutionLine(line);
    wrapped.forEach((tokensRow, j) => {
      visualRows.push({ tokens: tokensRow, sourceLine: i + 1, showLineNo: j === 0 });
    });
  });
  // Fit the whole solution both vertically and horizontally inside the 1160px code window.
  const lineH = Math.max(16, Math.min(LINE_H, Math.floor(600 / Math.max(1, visualRows.length))));
  const maxLineChars = Math.max(1, ...visualRows.map((row) => row.tokens.reduce((n, t) => n + t.content.length, 0)));
  const widthFitSize = Math.floor(1080 / (maxLineChars * 0.6));
  const heightFitSize = Math.max(0, lineH - 2);
  const codeFontSize = Math.max(14, Math.min(FONT_SIZE, widthFitSize, heightFitSize));
  const lineNumberSize = Math.min(16, Math.max(10, codeFontSize - 2));
  const caretHeight = Math.min(24, Math.max(12, codeFontSize + 3));

  // Active block: last block that has started; highlighted only while it is being typed
  let activeBlock = -1;
  scene.blocks.forEach((b, i) => {
    if (frame >= b.typeStartFrame) activeBlock = i;
  });
  const active = activeBlock >= 0 ? scene.blocks[activeBlock] : null;
  const activeTyping = active ? frame < active.typeEndFrame : false;
  const caretOn = Math.floor(frame / 14) % 2 === 0;

  let activePlan = -1;
  scene.plan.forEach((p, i) => {
    if (frame >= p.atFrame) activePlan = i;
  });

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 96, top: 122, ...headIn }}>
        <Kicker text="Шаг 2 · Решение" accent="violet" />
        <div style={{ marginTop: 10, fontSize: 48, fontWeight: 800, letterSpacing: -1.1, color: COLORS.text }}>{scene.title}</div>
      </div>

      <WindowFrame
        title={scene.fileName}
        accentColor="violet"
        style={{ left: 96, top: 230, width: 1160, height: 672 }}
        right={<div style={{ fontFamily: FONT_MONO, fontSize: 17, color: COLORS.muted }}>{done ? "готово" : `печатаем… ${Math.round(typingProgress * 100)}%`}</div>}
        bodyStyle={{ background: COLORS.codeBg }}
      >
        <div style={{ position: "absolute", inset: 0, paddingTop: 16 }}>
          {visualRows.length === 0 ? (
            <div style={{ display: "flex", alignItems: "center", height: lineH }}>
              <div style={{ width: 54, paddingRight: 16, boxSizing: "border-box", textAlign: "right", fontFamily: FONT_MONO, fontSize: lineNumberSize, color: "#475569" }}>1</div>
              <div style={{ width: 10, height: caretHeight, background: "#8B7CFF", opacity: caretOn ? 1 : 0.3, marginLeft: 10, borderRadius: 2 }} />
            </div>
          ) : (
            visualRows.map((row, i) => {
              const lineNo = row.sourceLine;
              const isCaretLine = !done && i === visualRows.length - 1;
              const inActiveBlock = activeTyping && active ? lineNo >= active.fromLine && lineNo <= active.toLine : false;
              return (
                <div
                  key={`${lineNo}-${i}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    height: lineH,
                    background: inActiveBlock ? "rgba(139,124,255,0.085)" : "transparent",
                    borderLeft: `4px solid ${inActiveBlock ? "#8B7CFF" : "transparent"}`,
                  }}
                >
                  <div
                    style={{
                      width: 54,
                      paddingRight: 16,
                      boxSizing: "border-box",
                      textAlign: "right",
                      fontFamily: FONT_MONO,
                      fontSize: lineNumberSize,
                      color: inActiveBlock || isCaretLine ? "#CFC7FF" : "#475569",
                      flexShrink: 0,
                      fontWeight: inActiveBlock || isCaretLine ? 700 : 500,
                    }}
                  >
                    {row.showLineNo ? lineNo : ""}
                  </div>
                  <div style={{ fontFamily: FONT_MONO, fontSize: codeFontSize, lineHeight: `${lineH}px`, whiteSpace: "pre", paddingLeft: 8, display: "flex", alignItems: "center" }}>
                    {row.tokens.map((t, j) => (
                      <span
                        key={j}
                        style={{
                          color: t.color ?? COLORS.text,
                          fontStyle: t.fontStyle && t.fontStyle & 1 ? "italic" : "normal",
                          fontWeight: t.fontStyle && t.fontStyle & 2 ? 700 : 400,
                        }}
                      >
                        {t.content}
                      </span>
                    ))}
                    {isCaretLine ? (
                      <span style={{ display: "inline-block", width: 10, height: caretHeight, background: "#8B7CFF", marginLeft: 2, borderRadius: 2, opacity: caretOn ? 1 : 0.3, boxShadow: "0 0 10px rgba(139,124,255,0.7)" }} />
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </WindowFrame>

      <WindowFrame
        title="План"
        accentColor="cyan"
        style={{ left: 1274, top: 230, width: 574, height: 672 }}
        bodyStyle={{ padding: "24px 22px", background: "linear-gradient(170deg, rgba(15,23,42,0.9), rgba(9,14,28,0.94))" }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {scene.plan.map((p, i) => {
            const started = frame >= p.atFrame;
            const isActive = i === activePlan;
            const isDone = activeTyping ? i < activePlan : i <= activePlan && started;
            const t = clamp01((frame - p.atFrame) / 10);
            const c = accent(isActive ? "violet" : isDone ? "green" : "cyan");
            return (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 14,
                  padding: "15px 16px",
                  borderRadius: 16,
                  background: isActive ? "rgba(139,124,255,0.12)" : "rgba(15,23,42,0.55)",
                  border: isActive ? "3px solid #FF5D5D" : "1px solid rgba(148,163,184,0.13)",
                  boxShadow: isActive ? "0 0 0 1px rgba(255,93,93,0.35), 0 0 26px rgba(255,93,93,0.4)" : undefined,
                  opacity: started ? (isActive ? 1 : 0.72) : 0.34,
                  transform: `translateY(${(1 - t) * (started ? 0 : 6)}px)`,
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    flexShrink: 0,
                    borderRadius: 11,
                    background: c.soft,
                    border: `1px solid ${c.border}`,
                    color: c.text,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: FONT_MONO,
                    fontSize: 17,
                    fontWeight: 700,
                  }}
                >
                  {isDone && !isActive ? "✓" : i + 1}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontFamily: FONT_UI, fontSize: 25, fontWeight: 700, color: isActive ? COLORS.text : COLORS.textSoft, lineHeight: 1.25 }}>{p.title}</div>
                  <div style={{ marginTop: 6, fontFamily: FONT_MONO, fontSize: 17, color: isActive ? "#CFC7FF" : COLORS.muted, lineHeight: 1.35, wordBreak: "break-word" }}>{p.detail}</div>
                </div>
              </div>
            );
          })}
        </div>
      </WindowFrame>

      {/* subtle bottom progress line for typing */}
      <div style={{ position: "absolute", left: 96, top: 912, width: 1160, height: 4, borderRadius: 2, background: "rgba(148,163,184,0.1)", overflow: "hidden" }}>
        <div style={{ width: `${Math.round(typingProgress * 100)}%`, height: "100%", background: "linear-gradient(90deg, #8B7CFF, #38D6F5)" }} />
      </div>
    </AbsoluteFill>
  );
};
