import type React from "react";
import { COLORS, FONT_MONO } from "../../theme";
import type { TokenLine } from "../../types";

export const CodePanel: React.FC<{ tokens: TokenLine[]; activeLines: Set<number>; style: React.CSSProperties }> = ({ tokens, activeLines, style }) => {
  const lines = tokens.slice();
  while (lines.length > 1) {
    const last = lines[lines.length - 1]!;
    if (!last.every((t) => t.content.trim() === "")) break;
    lines.pop();
  }
  // Fit long solutions into the 658px code window (inner height ~634px) instead of clipping bottom lines.
  const lineHeight = Math.max(15, Math.min(28, Math.floor(634 / Math.max(1, lines.length))));
  const fontSize = Math.max(11, Math.min(19, Math.round(lineHeight * 0.68)));
  const lineNumberSize = Math.max(10, Math.min(16, Math.round(lineHeight * 0.58)));
  return (
    <div style={{ ...style, display: "flex", flexDirection: "column", padding: "12px 0" }}>
      {lines.map((line, i) => {
        const lineNo = i + 1;
        const active = activeLines.has(lineNo);
        return (
          <div
            key={i}
            style={{
              display: "flex",
              alignItems: "center",
              height: lineHeight,
              flexShrink: 0,
              background: active ? "rgba(255,93,93,0.14)" : "transparent",
              borderLeft: `4px solid ${active ? "#FF5D5D" : "transparent"}`,
              transition: "none",
            }}
          >
            <div
              style={{
                width: 52,
                paddingRight: 16,
                boxSizing: "border-box",
                textAlign: "right",
                fontFamily: FONT_MONO,
                fontSize: lineNumberSize,
                color: active ? "#FFB3B8" : "#475569",
                flexShrink: 0,
                fontWeight: active ? 700 : 500,
              }}
            >
              {lineNo}
            </div>
            <div style={{ fontFamily: FONT_MONO, fontSize, lineHeight: `${lineHeight}px`, whiteSpace: "pre", flex: 1, overflow: "hidden", paddingLeft: 8 }}>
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
            </div>
          </div>
        );
      })}
    </div>
  );
};
