import React from "react";
import { COLORS, FONT_MONO, accent } from "../../theme";
import type { DiagramStateT } from "../../types";
import { FocusRed } from "./shared";

export const GridView: React.FC<{ grid: NonNullable<DiagramStateT["grid"]>; width: number; focusCells?: { row: number; col: number }[] }> = ({ grid, width, focusCells }) => {
  const rows = grid.cells.length;
  const cols = Math.max(1, ...grid.cells.map((r) => r.length));
  const cell = Math.max(34, Math.min(82, Math.floor((width - 52 - (cols - 1) * 8) / cols)));
  return (
    <div
      style={{
        width,
        boxSizing: "border-box",
        padding: "20px 26px",
        borderRadius: 22,
        background: "linear-gradient(160deg, rgba(15,23,42,0.9), rgba(9,14,28,0.92))",
        border: "1px solid rgba(148,163,184,0.2)",
        boxShadow: "0 18px 50px rgba(0,0,0,0.32)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 700, color: COLORS.textSoft }}>{grid.title ?? "grid"}</div>
        <div style={{ fontSize: 16, letterSpacing: 1.8, textTransform: "uppercase", color: COLORS.dim, fontWeight: 700 }}>
          {rows} × {cols}
        </div>
      </div>
      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8, alignItems: "center" }}>
        {grid.cells.map((row, ri) => (
          <div key={ri} style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            {row.map((v, ci) => {
              const hl = grid.highlights?.find((h) => h.row === ri && h.col === ci);
              const c = hl ? accent(hl.accent) : null;
              const focused = focusCells?.some((f) => f.row === ri && f.col === ci) ?? false;
              return (
                <div
                  key={ci}
                  style={{
                    width: cell,
                    height: cell,
                    boxSizing: "border-box",
                    borderRadius: 12,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: FONT_MONO,
                    fontSize: Math.round(cell * 0.42),
                    fontWeight: 700,
                    color: hl ? c!.text : COLORS.textSoft,
                    background: hl ? c!.soft : "rgba(30,41,59,0.6)",
                    border: `1.5px solid ${hl ? c!.main : "rgba(148,163,184,0.22)"}`,
                    outline: focused ? `3px solid ${FocusRed}` : undefined,
                    outlineOffset: focused ? 3 : undefined,
                    boxShadow: focused
                      ? "0 0 0 2px rgba(255,93,93,0.2), 0 0 24px rgba(255,93,93,0.5)"
                      : hl
                        ? `0 0 18px ${c!.soft}`
                        : "none",
                  }}
                >
                  {v}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};

// ===== Linked list & tree views =====
