import React from "react";
import { COLORS, FONT_MONO, accent } from "../../theme";
import type { Accent, DiagramStateT } from "../../types";
import { FocusRed } from "./shared";

export const SetView: React.FC<{ set: NonNullable<DiagramStateT["set"]>; width: number; horizontal?: boolean; focusValues?: string[] }> = ({ set, width, horizontal, focusValues }) => {
  const highlights = set.highlights ?? [];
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
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 700, color: COLORS.textSoft }}>{set.title ?? "seen"}</div>
          <div style={{ fontFamily: FONT_MONO, fontSize: 17, color: COLORS.dim }}>HashSet&lt;Integer&gt;</div>
        </div>
        <div style={{ fontSize: 16, letterSpacing: 1.8, textTransform: "uppercase", color: COLORS.dim, fontWeight: 700 }}>множество</div>
      </div>
      <div style={{ marginTop: 18, minHeight: 58, display: "flex", flexDirection: horizontal ? "row" : "column", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 28, color: COLORS.dim }}>{"{"}</div>
        {set.values.length === 0 ? (
          <div
            style={{
              flex: 1,
              minWidth: 160,
              height: 56,
              borderRadius: 14,
              border: "1.5px dashed rgba(148,163,184,0.28)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: FONT_MONO,
              fontSize: 20,
              color: COLORS.dim,
            }}
          >
            пусто
          </div>
        ) : (
          set.values.map((v, i) => {
            const hl = highlights.find((h) => h.index === i);
            const c = accent(hl?.accent);
            const focused = focusValues?.includes(String(v)) ?? false;
            return (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "8px 14px",
                  borderRadius: 14,
                  background: hl ? c.soft : "rgba(30,41,59,0.5)",
                  border: `1.5px solid ${hl ? c.border : "rgba(148,163,184,0.16)"}`,
                  outline: focused ? `3px solid ${FocusRed}` : undefined,
                  outlineOffset: focused ? 3 : undefined,
                  boxShadow: focused
                    ? "0 0 0 2px rgba(255,93,93,0.2), 0 0 26px rgba(255,93,93,0.5)"
                    : hl?.isNew
                      ? `0 0 24px ${c.soft}`
                      : "none",
                }}
              >
                <div
                  style={{
                    minWidth: 48,
                    height: 48,
                    padding: "0 10px",
                    boxSizing: "border-box",
                    borderRadius: 11,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: FONT_MONO,
                    fontSize: 26,
                    fontWeight: 700,
                    color: hl ? c.text : COLORS.text,
                    background: hl ? c.soft : "rgba(30,41,59,0.65)",
                    border: `1px solid ${hl ? c.border : "rgba(148,163,184,0.22)"}`,
                  }}
                >
                  {String(v)}
                </div>
              </div>
            );
          })
        )}
        <div style={{ fontFamily: FONT_MONO, fontSize: 28, color: COLORS.dim }}>{"}"}</div>
      </div>
    </div>
  );
};
