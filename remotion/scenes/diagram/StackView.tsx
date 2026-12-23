import type React from "react";
import { COLORS, FONT_MONO, accent } from "../../theme";
import { FocusRed } from "./shared";

export const StackView: React.FC<{ title?: string; values: (number | string)[]; width: number; focusTop?: boolean }> = ({ title, values, width, focusTop }) => {
  const shown = [...values].reverse();
  return (
    <div
      style={{
        width,
        boxSizing: "border-box",
        padding: "22px 26px",
        borderRadius: 22,
        background: "linear-gradient(160deg, rgba(15,23,42,0.9), rgba(9,14,28,0.92))",
        border: "1px solid rgba(148,163,184,0.2)",
        boxShadow: "0 18px 50px rgba(0,0,0,0.32)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 700, color: COLORS.textSoft }}>{title ?? "stack"}</div>
        <div style={{ fontSize: 16, letterSpacing: 1.8, textTransform: "uppercase", color: COLORS.dim, fontWeight: 700 }}>вершина сверху</div>
      </div>
      <div style={{ marginTop: 14, display: "flex", flexDirection: "column", alignItems: "center", gap: 7, minHeight: 56, justifyContent: "center" }}>
        {shown.length === 0 ? (
          <div style={{ width: "100%", height: 52, borderRadius: 14, border: "1.5px dashed rgba(148,163,184,0.28)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT_MONO, fontSize: 20, color: COLORS.dim }}>
            пусто
          </div>
        ) : (
          shown.map((v, i) => {
            const top = i === 0;
            const c = accent("cyan");
            return (
              <div
                key={i}
                style={{
                  width: Math.min(width - 90, 300),
                  height: 48,
                  boxSizing: "border-box",
                  borderRadius: 12,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  position: "relative",
                  fontFamily: FONT_MONO,
                  fontSize: 26,
                  fontWeight: 700,
                  color: top ? c.text : COLORS.textSoft,
                  background: top ? c.soft : "rgba(30,41,59,0.55)",
                  border: `1.5px solid ${top ? c.main : "rgba(148,163,184,0.22)"}`,
                  outline: top && focusTop ? `3px solid ${FocusRed}` : undefined,
                  outlineOffset: top && focusTop ? 3 : undefined,
                  boxShadow: top && focusTop
                    ? "0 0 0 2px rgba(255,93,93,0.2), 0 0 24px rgba(255,93,93,0.5)"
                    : top
                      ? `0 0 22px ${c.soft}`
                      : "none",
                }}
              >
                {v}
                {top ? (
                  <span style={{ position: "absolute", right: -58, top: 10, fontFamily: FONT_MONO, fontSize: 17, color: c.text, fontWeight: 600 }}>← top</span>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
