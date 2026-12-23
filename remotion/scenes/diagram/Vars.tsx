import React from "react";
import { COLORS, FONT_MONO, accent } from "../../theme";
import type { Accent } from "../../types";

const FocusVarRed = "#FF5D5D";

export const VarValueView: React.FC<{ value: string; focused: boolean; color: string; fontSize: number }> = ({ value, focused, color, fontSize }) => {
  const parts = value.split(" → ");
  if (parts.length > 1) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: FONT_MONO, fontSize, fontWeight: 700, color }}>
        {parts.map((p, i) => (
          <React.Fragment key={i}>
            {i > 0 ? <span style={{ color: COLORS.dim, fontWeight: 400 }}>→</span> : null}
            <span
              style={
                focused && i === 0
                  ? {
                      border: `2.5px solid ${FocusVarRed}`,
                      borderRadius: 8,
                      padding: "0 6px",
                      margin: "0 -6px",
                      boxShadow: "0 0 18px rgba(255,93,93,0.4)",
                    }
                  : undefined
              }
            >
              {p}
            </span>
          </React.Fragment>
        ))}
      </span>
    );
  }
  if (focused) {
    return (
      <span
        style={{
          border: `2.5px solid ${FocusVarRed}`,
          borderRadius: 8,
          padding: "0 7px",
          margin: "0 -7px",
          boxShadow: "0 0 18px rgba(255,93,93,0.4)",
          fontFamily: FONT_MONO,
          fontSize,
          fontWeight: 700,
          color,
        }}
      >
        {value}
      </span>
    );
  }
  return <span style={{ fontFamily: FONT_MONO, fontSize, fontWeight: 700, color }}>{value}</span>;
};

export const VarsRow: React.FC<{ vars: { label: string; value: string; accent?: Accent }[]; maxWidth?: number; focusLabels?: string[] }> = ({ vars, maxWidth, focusLabels }) => {
  return (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", maxWidth }}>
      {vars.map((v, i) => {
        const c = accent(v.accent);
        const focused = focusLabels?.includes(v.label) ?? false;
        return (
          <div
            key={i}
            style={{
              display: "flex",
              alignItems: "baseline",
              gap: 12,
              padding: "10px 18px",
              borderRadius: 14,
              background: "rgba(15,23,42,0.82)",
              border: `1px solid ${v.accent ? c.border : "rgba(148,163,184,0.2)"}`,
            }}
          >
            <span style={{ fontFamily: FONT_MONO, fontSize: 18, color: COLORS.muted }}>{v.label}</span>
            <VarValueView value={v.value} focused={focused} color={v.accent ? c.text : COLORS.text} fontSize={28} />
          </div>
        );
      })}
    </div>
  );
};

export const VarsPanel: React.FC<{ vars: { label: string; value: string; accent?: Accent }[]; width: number; focusLabels?: string[] }> = ({ vars, width, focusLabels }) => {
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
        <div style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 700, color: COLORS.textSoft }}>Переменные</div>
        <div style={{ fontSize: 16, letterSpacing: 1.8, textTransform: "uppercase", color: COLORS.dim, fontWeight: 700 }}>текущее состояние</div>
      </div>
      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        {vars.length === 0 ? (
          <div style={{ height: 52, borderRadius: 14, border: "1.5px dashed rgba(148,163,184,0.28)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT_MONO, fontSize: 20, color: COLORS.dim }}>
            —
          </div>
        ) : (
          vars.map((v, i) => {
            const c = accent(v.accent);
            const focused = focusLabels?.includes(v.label) ?? false;
            return (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 16,
                  padding: "8px 16px",
                  borderRadius: 13,
                  background: v.accent ? c.soft : "rgba(30,41,59,0.5)",
                  border: `1px solid ${v.accent ? c.border : "rgba(148,163,184,0.16)"}`,
                }}
              >
                <span style={{ fontFamily: FONT_MONO, fontSize: 21, color: COLORS.muted, whiteSpace: "nowrap" }}>{v.label}</span>
                <span style={{ whiteSpace: "nowrap" }}>
                  <VarValueView value={v.value} focused={focused} color={v.accent ? c.text : COLORS.text} fontSize={30} />
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
