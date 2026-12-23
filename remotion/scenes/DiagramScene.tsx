import React from "react";
import { stripTrailingPeriod } from "../format";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, FONT_UI, accent, appear, clamp01, progress } from "../theme";
import { Kicker, WindowFrame } from "../components";
import type { Accent, DiagramSceneT, DiagramStateT, TokenLine } from "../types";

// ---------- building blocks ----------

const FocusRed = "#FF5D5D";

const ArrayView: React.FC<{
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

const MapView: React.FC<{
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

const SetView: React.FC<{ set: NonNullable<DiagramStateT["set"]>; width: number; horizontal?: boolean; focusValues?: string[] }> = ({ set, width, horizontal, focusValues }) => {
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

const FocusVarRed = "#FF5D5D";

const VarValueView: React.FC<{ value: string; focused: boolean; color: string; fontSize: number }> = ({ value, focused, color, fontSize }) => {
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

const VarsRow: React.FC<{ vars: { label: string; value: string; accent?: Accent }[]; maxWidth?: number; focusLabels?: string[] }> = ({ vars, maxWidth, focusLabels }) => {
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

const VarsPanel: React.FC<{ vars: { label: string; value: string; accent?: Accent }[]; width: number; focusLabels?: string[] }> = ({ vars, width, focusLabels }) => {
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

const StackView: React.FC<{ title?: string; values: (number | string)[]; width: number; focusTop?: boolean }> = ({ title, values, width, focusTop }) => {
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

const GridView: React.FC<{ grid: NonNullable<DiagramStateT["grid"]>; width: number; focusCells?: { row: number; col: number }[] }> = ({ grid, width, focusCells }) => {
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
const LinkFocusRed = "#FF5D5D";

const LinkedListView: React.FC<{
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

const TreeView: React.FC<{ tree: NonNullable<DiagramStateT["tree"]>; width: number; focusIndices?: number[] }> = ({ tree, width, focusIndices }) => {
  type TNode = { idx: number; val: number | string; x: number; depth: number };
  const nodes: TNode[] = [];
  let counter = 0;
  let maxDepth = 0;
  const build = (i: number, depth: number) => {
    if (i >= tree.values.length || tree.values[i] === null) return;
    const li = 2 * i + 1;
    const ri = 2 * i + 2;
    build(li, depth + 1);
    nodes.push({ idx: i, val: tree.values[i]!, x: counter++, depth });
    maxDepth = Math.max(maxDepth, depth);
    build(ri, depth + 1);
  };
  build(0, 0);
  const byIdx = new Map(nodes.map((n) => [n.idx, n]));
  const inner = width - 52;
  const slots = Math.max(1, nodes.length);
  const slotW = inner / slots;
  const r = Math.max(20, Math.min(27, slotW * 0.36));
  const levelH = 82;
  const svgH = (maxDepth + 1) * levelH + 16;
  const pos = (n: TNode) => ({ cx: 26 + (n.x + 0.5) * slotW, cy: 36 + n.depth * levelH });
  const edges: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const n of nodes) {
    for (const ci of [2 * n.idx + 1, 2 * n.idx + 2]) {
      const ch = byIdx.get(ci);
      if (ch) {
        const p = pos(n);
        const q = pos(ch);
        edges.push({ x1: p.cx, y1: p.cy, x2: q.cx, y2: q.cy });
      }
    }
  }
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
        <div style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 700, color: COLORS.textSoft }}>{tree.title ?? "tree"}</div>
        <div style={{ fontSize: 16, letterSpacing: 1.8, textTransform: "uppercase", color: COLORS.dim, fontWeight: 700 }}>level-order</div>
      </div>
      <svg width={width - 52} height={svgH} style={{ display: "block", marginTop: 10 }}>
        {edges.map((e, i) => (
          <line key={i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="rgba(148,163,184,0.4)" strokeWidth={2.5} />
        ))}
        {nodes.map((n) => {
          const p = pos(n);
          const hl = tree.highlights?.find((h) => h.index === n.idx);
          const c = hl ? accent(hl.accent) : null;
          const focused = focusIndices?.includes(n.idx) ?? false;
          return (
            <g key={n.idx}>
              {focused ? <circle cx={p.cx} cy={p.cy} r={r + 4} fill="none" stroke={FocusRed} strokeWidth={3} /> : null}
              <circle
                cx={p.cx}
                cy={p.cy}
                r={r}
                fill={hl ? c!.soft.replace(/0\.\d+\)/, "0.35)") : "rgba(30,41,59,0.85)"}
                stroke={hl ? c!.main : "rgba(148,163,184,0.4)"}
                strokeWidth={2.5}
              />
              <text
                x={p.cx}
                y={p.cy + 1}
                textAnchor="middle"
                dominantBaseline="middle"
                fill={hl ? c!.text : COLORS.text}
                style={{ fontFamily: FONT_MONO, fontSize: Math.round(r * 0.9), fontWeight: 700 }}
              >
                {String(n.val)}
              </text>
              <text x={p.cx} y={p.cy + r + 15} textAnchor="middle" fill={COLORS.dim} style={{ fontFamily: FONT_MONO, fontSize: 13 }}>
                {n.idx}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const CaptionBand: React.FC<{ text?: string; left: number; top: number; width: number; accent?: Accent }> = ({ text, left, top, width, accent: a = "violet" }) => {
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

function StateBlocks({
  st,
  layout,
  hasMap,
  hasSet,
  hasStack,
  arrayLabel,
  focusIndices,
  focusVarLabels,
  arrayFocus,
  mapFocus,
  setFocus,
  stackFocusTop,
  gridFocus,
}: {
  st: DiagramStateT;
  layout: "theory" | "walkthrough";
  hasMap: boolean;
  hasSet: boolean;
  hasStack: boolean;
  arrayLabel: string;
  focusIndices?: number[];
  focusVarLabels?: string[];
  arrayFocus?: number[];
  mapFocus?: string[];
  setFocus?: string[];
  stackFocusTop?: boolean;
  gridFocus?: { row: number; col: number }[];
}) {
  const array = st.array;
  const ll = array ? undefined : st.linkedList;
  const n = array?.values.length ?? ll?.values.length ?? 0;
  const arrLike = Boolean(array || ll);
  if (layout === "theory") {
    const gap = n > 6 ? 10 : 16;
    const base = 860 - (ll ? n * 24 : 0);
    const cellW = n ? Math.max(ll ? 44 : 58, Math.min(ll ? 112 : 136, Math.floor((base - gap * (n - 1)) / n))) : ll ? 100 : 136;
    const cellH = ll ? 92 : n > 6 ? 86 : 116;
    const fontSize = ll ? 38 : n > 6 ? 30 : 48;
    const sideVisual = hasMap || hasSet || hasStack;
    return (
      <>
        {array ? (
          <div style={{ position: "absolute", left: sideVisual ? 130 : 150, top: 326 }}>
            <ArrayView values={array.values} pointers={array.pointers} highlights={array.highlights} label={arrayLabel} cellW={cellW} cellH={cellH} gap={gap} fontSize={fontSize} focusIndices={arrayFocus} />
          </div>
        ) : ll ? (
          <div style={{ position: "absolute", left: sideVisual ? 130 : 150, top: 326 }}>
            <LinkedListView list={ll} label={arrayLabel} cellW={cellW} cellH={cellH} fontSize={fontSize} focusIndices={focusIndices} />
          </div>
        ) : st.grid ? (
          <div style={{ position: "absolute", left: 150, top: 326 }}>
            <GridView grid={st.grid} width={860} focusCells={gridFocus} />
          </div>
        ) : st.tree ? (
          <div style={{ position: "absolute", left: sideVisual ? 130 : 150, top: 326 }}>
            <TreeView tree={st.tree} width={860} focusIndices={focusIndices} />
          </div>
        ) : null}
        {sideVisual && st.vars?.length ? (
          <div style={{ position: "absolute", left: 130, top: 612 }}>
            <VarsRow vars={st.vars} focusLabels={focusVarLabels} />
          </div>
        ) : null}
        {hasStack ? (
          <div style={{ position: "absolute", left: 1084, top: 318 }}>
            <StackView title={st.stack?.title ?? "stack"} values={st.stack?.values ?? []} width={716} focusTop={stackFocusTop} />
          </div>
        ) : hasMap ? (
          <div style={{ position: "absolute", left: 1084, top: 318 }}>
            <MapView title={st.mapTitle ?? "seen"} entries={st.map ?? []} width={716} focusKeys={mapFocus} mapType={st.mapType} mapCaption={st.mapCaption} />
          </div>
        ) : hasSet ? (
          <div style={{ position: "absolute", left: 1084, top: 318 }}>
            <SetView set={st.set ?? { values: [] }} width={716} focusValues={setFocus} />
          </div>
        ) : (
          <div style={{ position: "absolute", left: 1060, top: 318 }}>
            <VarsPanel vars={st.vars ?? []} width={740} focusLabels={focusVarLabels} />
          </div>
        )}
        <CaptionBand text={st.caption} left={96} top={804} width={1728} accent="violet" />
      </>
    );
  }
  const gap = n > 6 ? 7 : 14;
  const base = 760 - (ll ? n * 22 : 0);
  const cellW = n ? Math.max(ll ? 40 : 46, Math.min(ll ? 96 : 120, Math.floor((base - gap * (n - 1)) / n))) : ll ? 90 : 120;
  const cellH = ll ? 80 : n > 6 ? 72 : 92;
  const fontSize = ll ? 34 : n > 6 ? 26 : 40;
  return (
    <>
      {array ? (
        <div style={{ position: "absolute", left: 1044, top: 238, width: 780, display: "flex", justifyContent: "center" }}>
          <ArrayView values={array.values} pointers={array.pointers} highlights={array.highlights} label={arrayLabel} cellW={cellW} cellH={cellH} gap={gap} fontSize={fontSize} focusIndices={arrayFocus} />
        </div>
      ) : ll ? (
        <div style={{ position: "absolute", left: 1044, top: 238, width: 780, display: "flex", justifyContent: "center" }}>
          <LinkedListView list={ll} label={arrayLabel} cellW={cellW} cellH={cellH} fontSize={fontSize} focusIndices={focusIndices} />
        </div>
      ) : st.grid ? (
        <div style={{ position: "absolute", left: 1044, top: 230, width: 780 }}>
          <GridView grid={st.grid} width={780} focusCells={gridFocus} />
        </div>
      ) : st.tree ? (
        <div style={{ position: "absolute", left: 1044, top: 230, width: 780 }}>
          <TreeView tree={st.tree} width={780} focusIndices={focusIndices} />
        </div>
      ) : null}
      {hasStack ? (
        <div style={{ position: "absolute", left: 1044, top: 496, width: 780 }}>
          <StackView title={st.stack?.title ?? "stack"} values={st.stack?.values ?? []} width={780} focusTop={stackFocusTop} />
        </div>
      ) : hasMap ? (
        <div style={{ position: "absolute", left: 1044, top: 490, width: 780, display: "flex", flexDirection: "column", gap: 12 }}>
          <MapView title={st.mapTitle ?? "seen"} entries={st.map ?? []} width={780} horizontal focusKeys={mapFocus} mapType={st.mapType} mapCaption={st.mapCaption} />
          {st.vars?.length ? <VarsRow vars={st.vars} maxWidth={780} focusLabels={focusVarLabels} /> : null}
        </div>
      ) : hasSet ? (
        <div style={{ position: "absolute", left: 1044, top: 490, width: 780, display: "flex", flexDirection: "column", gap: 12 }}>
          <SetView set={st.set ?? { values: [] }} width={780} horizontal focusValues={setFocus} />
          {st.vars?.length ? <VarsRow vars={st.vars} maxWidth={780} focusLabels={focusVarLabels} /> : null}
        </div>
      ) : (
        <div style={{ position: "absolute", left: 1044, top: arrLike ? 496 : 560, width: 780 }}>
          <VarsPanel vars={st.vars ?? []} width={780} focusLabels={focusVarLabels} />
        </div>
      )}
      <CaptionBand text={st.caption} left={1044} top={782} width={780} accent="cyan" />
    </>
  );
}

function CodePanel({ tokens, activeLines, style }: { tokens: TokenLine[]; activeLines: Set<number>; style: React.CSSProperties }) {
  const lines = tokens.slice();
  while (lines.length > 1 && lines[lines.length - 1].every((t) => t.content.trim() === "")) lines.pop();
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
}

// ---------- scene ----------

export const DiagramScene: React.FC<{ scene: DiagramSceneT; frame: number }> = ({ scene, frame }) => {
  const isCode = Boolean(scene.code);
  const layout: "theory" | "walkthrough" = isCode ? "walkthrough" : "theory";
  const hasMap = scene.states.some((s) => s.map !== undefined || s.mapTitle !== undefined);
  const hasSet = scene.states.some((s) => s.set !== undefined);
  const hasStack = scene.states.some((s) => s.stack !== undefined);
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 14 });

  let idx = 0;
  for (let i = 0; i < scene.states.length; i++) if (frame >= scene.states[i].atFrame) idx = i;
  const cur = scene.states[idx];
  const prev = idx > 0 ? scene.states[idx - 1] : null;
  const afterMode = scene.stateTiming === "after";
  const linkedAfterMode = afterMode && scene.states.some((s) => s.linkedList !== undefined);
  const curHighlightIdx = cur.linkedList?.highlights?.map((h) => h.index) ?? [];
  const treeHighlightIdx = cur.tree?.highlights?.map((h) => h.index) ?? [];
  const prevHighlightSet = new Set(prev?.linkedList?.highlights?.map((h) => h.index) ?? []);
  const currentSegIdx = scene.segments.findIndex(
    (seg) => frame >= seg.startFrame && frame < seg.startFrame + seg.durationFrames,
  );
  const nextState = scene.states[idx + 1] ?? null;
  const focusVarLabels: string[] = [];
  let focusIndices: number[] = [];
  let arrayFocus: number[] | undefined;
  let mapFocus: string[] | undefined;
  let setFocus: string[] | undefined;
  let stackFocusTop = false;
  let gridFocus: { row: number; col: number }[] | undefined;
  let captionOverride = cur.caption;
  let displayState: DiagramStateT = cur;
  if (afterMode) {
    const stepState = currentSegIdx >= 1 && nextState ? nextState : null;
    const focusState = stepState ?? cur;
    if (linkedAfterMode) {
      focusIndices = curHighlightIdx.filter((i) => !prevHighlightSet.has(i));
      // While the current narration describes the transition to the next state, keep the previous picture
      // (with source items highlighted red) but show the caption of the step being narrated.
      if (stepState?.caption !== undefined) captionOverride = stepState.caption;
      if (stepState) {
        const curVarLabels = new Set((cur.vars ?? []).map((v) => v.label));
        // Both compared list heads are discussed while merging: red-frame the head element of the compared
        // lists (single elements, not the whole list rows). The new result node is framed separately.
        const labels = cur.focusVars ?? stepState.focusVars ?? ["list1", "list2"];
        for (const label of labels) if (curVarLabels.has(label)) focusVarLabels.push(label);
      }
    } else {
      // "After" mode for arrays/maps/sets/stacks/grids: while the step is being narrated, keep the previous
      // collection values (the mutation has not happened yet) and only overlay the step's focus/vars/caption.
      // The resulting collection state appears when the narration segment ends.
      arrayFocus = focusState.array?.highlights?.map((h) => h.index) ?? [];
      stackFocusTop = Boolean(cur.stack && cur.stack.values.length > 0);
      gridFocus = focusState.grid?.highlights?.map((h) => ({ row: h.row, col: h.col })) ?? [];
      let mapDisplay = cur.map;
      if (cur.map !== undefined) {
        const nextByKey = new Map((focusState.map ?? []).map((e) => [e.key, e]));
        const present = new Set(cur.map.map((e) => e.key));
        mapDisplay = cur.map.map((e) => {
          const ne = nextByKey.get(e.key);
          return { ...e, isNew: false, ...(ne?.accent ? { accent: ne.accent } : {}) };
        });
        if (focusState.focusKeys?.length) {
          mapFocus = focusState.focusKeys.filter((k) => present.has(k));
        } else {
          const mapKeys = new Set<string>();
          for (const e of focusState.map ?? []) {
            if (present.has(e.key) && e.accent === "green") mapKeys.add(e.key);
          }
          for (const v of focusState.vars ?? []) {
            if (/^(complement|дополнение)$/i.test(v.label)) {
              const m = v.value.match(/(-?\d+)\s*$/);
              if (m && present.has(m[1])) mapKeys.add(m[1]);
            }
          }
          mapFocus = [...mapKeys];
        }
        if (focusState.focusVars?.length) focusVarLabels.push(...focusState.focusVars);
      }
      let setDisplay = cur.set;
      if (cur.set !== undefined) {
        const highlights = (focusState.set?.highlights ?? []).filter(
          (h) => h.index >= 0 && h.index < cur.set!.values.length,
        );
        setDisplay = { ...cur.set, highlights };
        const setVals = new Set<string>();
        for (const h of highlights) {
          if (h.accent === "green") setVals.add(String(cur.set!.values[h.index]));
        }
        setFocus = [...setVals];
      }
      const arrayDisplay = cur.array
        ? {
            ...cur.array,
            highlights: focusState.array?.highlights ?? cur.array.highlights,
            pointers: focusState.array?.pointers ?? cur.array.pointers,
          }
        : undefined;
      const gridDisplay = cur.grid
        ? { ...cur.grid, highlights: focusState.grid?.highlights ?? cur.grid.highlights }
        : undefined;
      displayState = {
        ...cur,
        ...(arrayDisplay ? { array: arrayDisplay } : {}),
        ...(mapDisplay !== undefined ? { map: mapDisplay, mapTitle: cur.mapTitle ?? focusState.mapTitle } : {}),
        ...(setDisplay ? { set: setDisplay } : {}),
        ...(gridDisplay ? { grid: gridDisplay } : {}),
        vars: focusState.vars ?? cur.vars,
        caption: focusState.caption ?? cur.caption,
      };
      captionOverride = displayState.caption ?? cur.caption;
    }
  } else {
    // Default ("during"): highlight concrete elements of the current state that the narration discusses.
    arrayFocus = cur.array?.highlights?.map((h) => h.index) ?? [];
    focusIndices = cur.linkedList ? curHighlightIdx : treeHighlightIdx;
    if (cur.focusKeys?.length) {
      mapFocus = cur.focusKeys.filter((k) => (cur.map ?? []).some((e) => e.key === k));
    } else {
      const prevMapKeys = new Set((prev?.map ?? []).map((e) => e.key));
      const mapKeys = new Set<string>();
      for (const e of cur.map ?? []) if (e.isNew || !prevMapKeys.has(e.key)) mapKeys.add(e.key);
      for (const v of cur.vars ?? []) {
        if (/^(complement|дополнение)$/i.test(v.label)) {
          const m = v.value.match(/(-?\d+)\s*$/);
          if (m && (cur.map ?? []).some((e) => e.key === m[1])) mapKeys.add(m[1]);
        }
      }
      mapFocus = [...mapKeys];
    }
    if (cur.focusVars?.length) focusVarLabels.push(...cur.focusVars);
    const prevSetVals = new Set((prev?.set?.values ?? []).map(String));
    const setVals = new Set<string>();
    for (const v of cur.set?.values ?? []) if (!prevSetVals.has(String(v))) setVals.add(String(v));
    for (const h of cur.set?.highlights ?? []) {
      if (h.isNew || h.accent === "green") {
        const v = cur.set?.values?.[h.index];
        if (v !== undefined) setVals.add(String(v));
      }
    }
    setFocus = [...setVals];
    stackFocusTop = Boolean(cur.stack && cur.stack.values.length > 0);
    gridFocus = cur.grid?.highlights?.map((h) => ({ row: h.row, col: h.col })) ?? [];
  }
  const curDisplay = captionOverride === displayState.caption ? displayState : { ...displayState, caption: captionOverride };
  // In "after" mode the state changes exactly when the narration ends; do not crossfade two full
  // slides (that briefly double-exposes the old caption and looks like a flicker). Snap to the result.
  const t = prev && !afterMode ? clamp01((frame - cur.atFrame) / 8) : 1;

  // For code layout: which lines are highlighted, based on the latest activeLines group
  let activeSet = new Set<number>();
  if (scene.code) {
    let bestFrame = -1;
    for (const a of scene.code.activeLines) {
      if (a.atFrame <= frame) bestFrame = Math.max(bestFrame, a.atFrame);
    }
    if (bestFrame >= 0) {
      for (const a of scene.code.activeLines) {
        if (a.atFrame === bestFrame) {
          for (let l = a.from; l <= Math.min(a.to, scene.code.tokens.length); l++) activeSet.add(l);
        }
      }
    }
  }

  const layerStyle = (opacity: number, y: number): React.CSSProperties => ({ position: "absolute", inset: 0, opacity, transform: `translateY(${y}px)` });

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 96, top: isCode ? 114 : 128, ...headIn }}>
        <Kicker text={isCode ? "Трассировка" : "Алгоритм"} accent={isCode ? "green" : "violet"} />
        <div style={{ marginTop: isCode ? 8 : 10, fontSize: isCode ? 46 : 56, fontWeight: 800, letterSpacing: -1.2, lineHeight: 1.1, color: COLORS.text }}>{scene.title}</div>
        {scene.subtitle ? (
          <div style={{ marginTop: isCode ? 6 : 8, fontFamily: FONT_MONO, fontSize: isCode ? 22 : 25, lineHeight: 1.2, color: COLORS.muted }}>{scene.subtitle}</div>
        ) : null}
      </div>

      {isCode && scene.code ? (
        <WindowFrame
          title={scene.code.fileName}
          accentColor="cyan"
          style={{ left: 96, top: 246, width: 900, height: 658 }}
          right={<div style={{ fontFamily: FONT_MONO, fontSize: 17, color: "#FFB3B8" }}>активная строка подсвечена</div>}
        >
          <CodePanel tokens={scene.code.tokens} activeLines={activeSet} style={{ position: "absolute", inset: 0 }} />
        </WindowFrame>
      ) : null}

      {/* state layers with a short crossfade */}
      {prev && t < 1 ? <div style={layerStyle(1 - t, 0)}><StateBlocks st={prev} layout={layout} hasMap={hasMap} hasSet={hasSet} hasStack={hasStack} arrayLabel={scene.arrayLabel} /></div> : null}
      <div style={layerStyle(prev ? t : 1, prev ? (1 - t) * 10 : 0)}>
        <StateBlocks
          st={curDisplay}
          layout={layout}
          hasMap={hasMap}
          hasSet={hasSet}
          hasStack={hasStack}
          arrayLabel={scene.arrayLabel}
          focusIndices={focusIndices}
          focusVarLabels={focusVarLabels}
          arrayFocus={arrayFocus}
          mapFocus={mapFocus}
          setFocus={setFocus}
          stackFocusTop={stackFocusTop}
          gridFocus={gridFocus}
        />
      </div>
    </AbsoluteFill>
  );
};

export { ArrayView, MapView };
export const DIAGRAM_FONT_UI = FONT_UI;
