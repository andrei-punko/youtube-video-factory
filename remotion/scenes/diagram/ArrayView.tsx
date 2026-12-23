import React from "react";
import { COLORS, FONT_MONO, accent } from "../../theme";
import type { Accent } from "../../types";
import { FocusRed } from "./shared";

export const ArrayView: React.FC<{
  values: (number | string)[];
  pointers?: { index: number; label: string; accent?: Accent }[];
  highlights?: { index: number; accent: Accent }[];
  label: string;
  cellW: number;
  cellH: number;
  gap: number;
  fontSize: number;
  focusIndices?: number[];
}> = ({ values, pointers, highlights, label, cellW, cellH, gap, fontSize, focusIndices }) => {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: FONT_MONO, fontSize: Math.round(fontSize * 0.46), color: COLORS.muted, letterSpacing: 0.5 }}>
        <span style={{ width: 9, height: 9, borderRadius: 5, background: "#8B7CFF", display: "inline-block" }} />
        {label}
      </div>
      <div style={{ display: "flex", gap }}>
        {values.map((v, i) => {
          const hl = highlights?.find((h) => h.index === i);
          const c = hl ? accent(hl.accent) : null;
          const ptr = pointers?.find((p) => p.index === i);
          const pc = ptr ? accent(ptr.accent) : null;
          const focused = focusIndices?.includes(i) ?? false;
          return (
            <div key={i} style={{ width: cellW, display: "flex", flexDirection: "column", alignItems: "center" }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: Math.round(fontSize * 0.38), color: hl ? c!.main : COLORS.dim, marginBottom: 8, fontWeight: 600 }}>
                {i}
              </div>
              <div
                style={{
                  width: "100%",
                  height: cellH,
                  boxSizing: "border-box",
                  borderRadius: Math.round(cellH * 0.18),
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: FONT_MONO,
                  fontWeight: 700,
                  fontSize,
                  color: hl ? c!.text : COLORS.textSoft,
                  background: hl ? c!.soft : "rgba(30,41,59,0.62)",
                  border: `2px solid ${hl ? c!.main : "rgba(148,163,184,0.22)"}`,
                  outline: focused ? `3px solid ${FocusRed}` : undefined,
                  outlineOffset: focused ? 4 : undefined,
                  boxShadow: focused
                    ? `0 0 0 2px rgba(255,93,93,0.2), 0 0 30px rgba(255,93,93,0.55)${hl ? `, 0 0 30px ${c!.soft}` : ""}`
                    : hl
                      ? `0 0 30px ${c!.soft}, 0 10px 30px rgba(0,0,0,0.3)`
                      : "0 8px 22px rgba(0,0,0,0.22)",
                  position: "relative",
                  zIndex: focused ? 2 : 1,
                }}
              >
                {v}
              </div>
              <div style={{ height: 42, marginTop: 8, display: "flex", flexDirection: "column", alignItems: "center" }}>
                {ptr && pc ? (
                  <>
                    <div style={{ width: 2, height: 10, background: pc.main }} />
                    <div
                      style={{
                        padding: "3px 13px",
                        borderRadius: 9,
                        background: pc.soft,
                        border: `1.5px solid ${pc.border}`,
                        color: pc.text,
                        fontFamily: FONT_MONO,
                        fontWeight: 700,
                        fontSize: Math.round(fontSize * 0.42),
                        lineHeight: 1.3,
                      }}
                    >
                      {ptr.label}
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
