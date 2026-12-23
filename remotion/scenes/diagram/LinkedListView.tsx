import React from "react";
import { COLORS, FONT_MONO, accent } from "../../theme";
import type { DiagramStateT } from "../../types";

const LinkFocusRed = "#FF5D5D";

export const LinkedListView: React.FC<{
  list: NonNullable<DiagramStateT["linkedList"]>;
  label: string;
  cellW: number;
  cellH: number;
  fontSize: number;
  focusIndices?: number[];
}> = ({ list, label, cellW, cellH, fontSize, focusIndices }) => {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: FONT_MONO, fontSize: Math.round(fontSize * 0.48), color: COLORS.muted }}>
        <span style={{ width: 9, height: 9, borderRadius: 5, background: "#8B7CFF", display: "inline-block" }} />
        {list.title ?? label}
      </div>
      <div style={{ display: "flex", alignItems: "center" }}>
        {list.values.map((v, i) => {
          const hl = list.highlights?.find((h) => h.index === i);
          const c = hl ? accent(hl.accent) : null;
          const focused = focusIndices?.includes(i) ?? false;
          return (
            <React.Fragment key={i}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", position: "relative", zIndex: focused ? 2 : 1 }}>
                <div
                  style={{
                    width: cellW,
                    height: cellH,
                    boxSizing: "border-box",
                    borderRadius: Math.round(cellH * 0.22),
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: FONT_MONO,
                    fontWeight: 700,
                    fontSize,
                    color: hl ? c!.text : COLORS.textSoft,
                    background: hl ? c!.soft : "rgba(30,41,59,0.62)",
                    border: `2px solid ${hl ? c!.main : "rgba(148,163,184,0.22)"}`,
                    outline: focused ? `3px solid ${LinkFocusRed}` : undefined,
                    outlineOffset: focused ? 4 : undefined,
                    boxShadow: focused
                      ? `0 0 0 2px rgba(255,93,93,0.2), 0 0 30px rgba(255,93,93,0.6)${hl ? `, 0 0 24px ${c!.soft}` : ""}`
                      : hl
                        ? `0 0 24px ${c!.soft}`
                        : "0 8px 22px rgba(0,0,0,0.22)",
                  }}
                >
                  {v}
                </div>
                <div style={{ marginTop: 6, fontFamily: FONT_MONO, fontSize: Math.round(fontSize * 0.36), color: hl ? c!.main : COLORS.dim }}>{i}</div>
              </div>
              <div style={{ width: 24, textAlign: "center", fontFamily: FONT_MONO, fontSize: Math.round(fontSize * 0.62), color: COLORS.dim, paddingBottom: 18 }}>→</div>
            </React.Fragment>
          );
        })}
        <div style={{ fontFamily: FONT_MONO, fontSize: Math.round(fontSize * 0.72), color: COLORS.dim, paddingBottom: 18 }}>∅</div>
      </div>
    </div>
  );
};
