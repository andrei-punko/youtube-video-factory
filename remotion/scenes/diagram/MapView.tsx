import type React from "react";
import { COLORS, FONT_MONO, accent } from "../../theme";
import type { Accent } from "../../types";

const FocusRed = "#FF5D5D";

export const MapView: React.FC<{
  title: string;
  entries: { key: string; value: string; accent?: Accent; isNew?: boolean }[];
  width: number;
  horizontal?: boolean;
  focusKeys?: string[];
  mapType?: string;
  mapCaption?: string;
}> = ({ title, entries, width, horizontal, focusKeys, mapType, mapCaption }) => {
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
          <div style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 700, color: COLORS.textSoft }}>{title}</div>
          <div style={{ fontFamily: FONT_MONO, fontSize: 17, color: COLORS.dim }}>{mapType ?? "HashMap<Integer, Integer>"}</div>
        </div>
        <div style={{ fontSize: 16, letterSpacing: 1.8, textTransform: "uppercase", color: COLORS.dim, fontWeight: 700 }}>{mapCaption ?? "число → индекс"}</div>
      </div>
      <div style={{ marginTop: 18, minHeight: 58, display: "flex", flexDirection: horizontal ? "row" : "column", flexWrap: "wrap", gap: 12 }}>
        {entries.length === 0 ? (
          <div
            style={{
              flex: 1,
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
          entries.map((e, i) => {
            const c = accent(e.accent);
            const focused = focusKeys?.includes(e.key) ?? false;
            return (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "8px 14px",
                  borderRadius: 14,
                  background: e.isNew ? c.soft : "rgba(30,41,59,0.5)",
                  border: `1.5px solid ${e.isNew ? c.border : "rgba(148,163,184,0.16)"}`,
                  outline: focused ? `3px solid ${FocusRed}` : undefined,
                  outlineOffset: focused ? 3 : undefined,
                  boxShadow: focused
                    ? "0 0 0 2px rgba(255,93,93,0.2), 0 0 26px rgba(255,93,93,0.5)"
                    : e.isNew
                      ? `0 0 24px ${c.soft}`
                      : "none",
                }}
              >
                <div
                  style={{
                    minWidth: 54,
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
                    color: c.text,
                    background: c.soft,
                    border: `1px solid ${c.border}`,
                  }}
                >
                  {e.key}
                </div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 24, color: COLORS.dim }}>→</div>
                <div
                  style={{
                    minWidth: 54,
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
                    color: COLORS.text,
                    background: "rgba(30,41,59,0.65)",
                    border: "1px solid rgba(148,163,184,0.22)",
                  }}
                >
                  {e.value}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

