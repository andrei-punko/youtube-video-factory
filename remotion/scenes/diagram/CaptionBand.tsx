import React from "react";
import { stripTrailingPeriod } from "../../format";
import { COLORS, FONT_MONO, FONT_UI, accent } from "../../theme";
import type { Accent } from "../../types";

export const CaptionBand: React.FC<{ text?: string; left: number; top: number; width: number; accent?: Accent }> = ({ text, left, top, width, accent: a = "violet" }) => {
  if (!text) return null;
  const label = stripTrailingPeriod(text);
  if (!label) return null;
  const c = accent(a);
  return (
    <div
      style={{
        position: "absolute",
        left,
        top,
        width,
        boxSizing: "border-box",
        padding: "18px 26px 18px 30px",
        borderRadius: 18,
        background: "rgba(15,23,42,0.88)",
        border: "1px solid rgba(148,163,184,0.2)",
        display: "flex",
        alignItems: "center",
        gap: 16,
        boxShadow: "0 14px 40px rgba(0,0,0,0.3)",
      }}
    >
      <div style={{ width: 5, alignSelf: "stretch", borderRadius: 3, background: c.main, boxShadow: `0 0 14px ${c.main}` }} />
      <div style={{ fontFamily: FONT_MONO, fontSize: 26, lineHeight: 1.38, color: "#E2E8F0" }}>{label}</div>
    </div>
  );
};
