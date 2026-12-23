import type React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, FONT_UI, accent, appear, clamp01, progress, truncateTokens } from "../theme";
import { Kicker, WindowFrame } from "../components";
import type { TestsSceneT } from "../types";

const LINE_H = 27;
const FONT_SIZE = 19;
const VISIBLE_LINES = 21;

function revealedChars(scene: TestsSceneT, frame: number): number {
  let chars = 0;
  for (const c of scene.typingChunks) {
    if (frame < c.typeStartFrame) break;
    if (frame >= c.typeEndFrame) {
      chars = c.toChar;
      continue;
    }
    const p = clamp01((frame - c.typeStartFrame) / Math.max(1, c.typeEndFrame - c.typeStartFrame));
    chars = c.fromChar + Math.floor(p * (c.toChar - c.fromChar));
    break;
  }
  return Math.min(scene.codeLength, chars);
}

export const TestsScene: React.FC<{ scene: TestsSceneT; frame: number }> = ({ scene, frame }) => {
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 14 });
  const p = progress(frame, scene.typingStartFrame, scene.typingEndFrame);
  const visibleChars = revealedChars(scene, frame);
  const done = visibleChars >= scene.codeLength;
  const lines = done ? scene.tokens : visibleChars <= 0 ? [] : truncateTokens(scene.tokens, visibleChars);
  const currentLine = Math.max(1, lines.length); // 1-based line where the caret is
  const totalLines = scene.tokens.length;
  const scroll = Math.max(0, Math.min(currentLine - VISIBLE_LINES, totalLines - VISIBLE_LINES));
  const shown = lines.slice(scroll, scroll + VISIBLE_LINES);
  const caretOn = Math.floor(frame / 14) % 2 === 0;

  let activeIdx = -1;
  scene.bullets.forEach((b, i) => {
    if (frame >= b.atFrame) activeIdx = i;
  });

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 96, top: 122, ...headIn }}>
        <Kicker text="Шаг 1 · Тесты" accent="cyan" />
        <div style={{ marginTop: 10, fontSize: 48, fontWeight: 800, letterSpacing: -1.1, color: COLORS.text }}>{scene.title}</div>
      </div>

      <WindowFrame
        title={scene.fileName}
        accentColor="cyan"
        style={{ left: 96, top: 232, width: 1120, height: 670 }}
        right={
          <div style={{ fontFamily: FONT_MONO, fontSize: 17, color: COLORS.muted }}>
            {done ? "готово" : `печатаем… ${Math.round(p * 100)}%`}
          </div>
        }
        bodyStyle={{ background: COLORS.codeBg }}
      >
        <div style={{ position: "absolute", inset: 0, paddingTop: 16 }}>
          {shown.length === 0 ? (
            <div style={{ display: "flex", alignItems: "center", height: LINE_H }}>
              <div style={{ width: 54, paddingRight: 18, boxSizing: "border-box", textAlign: "right", fontFamily: FONT_MONO, fontSize: 16, color: "#475569" }}>1</div>
              <div style={{ width: 10, height: 23, background: "#38D6F5", opacity: caretOn ? 1 : 0.3, marginLeft: 8, borderRadius: 2 }} />
            </div>
          ) : (
            shown.map((line, i) => {
              const lineNo = scroll + i + 1;
              const isCaretLine = !done && i === shown.length - 1;
              return (
                <div
                  key={lineNo}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    height: LINE_H,
                    background: isCaretLine ? "rgba(56,214,245,0.055)" : "transparent",
                  }}
                >
                  <div
                    style={{
                      width: 54,
                      paddingRight: 18,
                      boxSizing: "border-box",
                      textAlign: "right",
                      fontFamily: FONT_MONO,
                      fontSize: 16,
                      color: isCaretLine ? "#B5EEFB" : "#475569",
                      flexShrink: 0,
                      fontWeight: isCaretLine ? 700 : 500,
                    }}
                  >
                    {lineNo}
                  </div>
                  <div style={{ fontFamily: FONT_MONO, fontSize: FONT_SIZE, lineHeight: `${LINE_H}px`, whiteSpace: "pre", paddingLeft: 8, display: "flex", alignItems: "center" }}>
                    {line.map((t, j) => (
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
                      <span style={{ display: "inline-block", width: 9, height: 23, background: "#38D6F5", marginLeft: 2, borderRadius: 2, opacity: caretOn ? 1 : 0.3, boxShadow: "0 0 10px rgba(56,214,245,0.6)" }} />
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </WindowFrame>

      <WindowFrame
        title="Что проверяем"
        accentColor="violet"
        style={{ left: 1252, top: 232, width: 572, height: 670 }}
        bodyStyle={{ padding: "24px 22px", background: "linear-gradient(170deg, rgba(15,23,42,0.9), rgba(9,14,28,0.94))" }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {scene.bullets.map((b, i) => {
            const c = accent(b.accent);
            const isActive = i === activeIdx;
            const st = appear(frame, b.atFrame, { dur: 12, rise: 14 });
            return (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 12,
                  padding: "11px 14px",
                  borderRadius: 15,
                  background: isActive ? c.soft : "rgba(15,23,42,0.55)",
                  border: `1px solid ${isActive ? c.border : "rgba(148,163,184,0.12)"}`,
                  opacity: st.opacity * (isActive || activeIdx === -1 ? 1 : 0.74),
                  transform: st.transform,
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    flexShrink: 0,
                    borderRadius: 9,
                    background: c.soft,
                    border: `1px solid ${c.border}`,
                    color: c.text,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: FONT_MONO,
                    fontSize: 16,
                    fontWeight: 700,
                  }}
                >
                  {i + 1}
                </div>
                <div style={{ fontFamily: FONT_UI, fontSize: 21, lineHeight: 1.34, color: isActive ? COLORS.text : COLORS.textSoft, fontWeight: 500, paddingTop: 1 }}>
                  {b.text}
                </div>
              </div>
            );
          })}
        </div>
      </WindowFrame>
    </AbsoluteFill>
  );
};
