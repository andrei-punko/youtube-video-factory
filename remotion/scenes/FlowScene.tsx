import React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, FONT_UI, accent, appear } from "../theme";
import { Kicker } from "../components";
import type { FlowSceneT } from "../types";

const FOCUS_RED = "#FF5D5D";

/** Presentation slide: a horizontal pipeline of stages with an active stage and a detail panel. */
export const FlowScene: React.FC<{ scene: FlowSceneT; frame: number }> = ({ scene, frame }) => {
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 16 });
  const n = scene.stages.length;

  let activeIdx = -1;
  scene.stages.forEach((st, i) => {
    if (frame >= st.atFrame) activeIdx = i;
  });
  const active = activeIdx >= 0 ? scene.stages[activeIdx] : null;
  const activeAtFrame = active ? active.atFrame : scene.startFrame + 2;
  const detailIn = appear(frame, activeAtFrame, { dur: 10, rise: 14 });

  const c = active ? accent(active.accent) : accent("cyan");
  const activeNo = activeIdx >= 0 ? String(activeIdx + 1).padStart(2, "0") : "—";

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 96, top: 122, ...headIn }}>
        {scene.kicker ? <Kicker text={scene.kicker} accent="cyan" /> : null}
        <div style={{ marginTop: 10, fontSize: 50, fontWeight: 800, letterSpacing: -1.2, color: COLORS.text }}>{scene.title}</div>
        {scene.subtitle ? (
          <div style={{ marginTop: 8, fontSize: 24, lineHeight: 1.35, color: COLORS.textSoft, maxWidth: 1600 }}>{scene.subtitle}</div>
        ) : null}
      </div>

      <div style={{ position: "absolute", left: 96, top: 292, width: 1728, height: 172, display: "flex", alignItems: "stretch" }}>
        {scene.stages.map((st, i) => {
          const a = accent(st.accent);
          const isActive = i === activeIdx;
          const isDone = activeIdx >= 0 && i < activeIdx;
          const stIn = appear(frame, scene.startFrame + 4 + i * 2, { dur: 10, rise: 14 });
          const labelSize = st.label.length > 13 ? 20 : st.label.length > 9 ? 23 : 26;
          return (
            <React.Fragment key={i}>
              {i > 0 ? (
                <div
                  style={{
                    width: 26,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 22,
                    fontWeight: 700,
                    color: isActive || isDone ? a.main : COLORS.dim,
                    opacity: stIn.opacity * (isActive || isDone ? 0.95 : 0.55),
                  }}
                >
                  →
                </div>
              ) : null}
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  boxSizing: "border-box",
                  padding: "16px 15px",
                  borderRadius: 20,
                  position: "relative",
                  overflow: "hidden",
                  background: isActive
                    ? `linear-gradient(160deg, ${a.soft}, rgba(12,19,38,0.96) 72%)`
                    : "linear-gradient(160deg, rgba(17,25,46,0.92), rgba(10,16,32,0.94))",
                  border: isActive ? `2.5px solid ${FOCUS_RED}` : `1.5px solid ${isDone ? a.border : "rgba(148,163,184,0.18)"}`,
                  boxShadow: isActive
                    ? `0 18px 46px rgba(0,0,0,0.4), 0 0 30px rgba(255,93,93,0.4)`
                    : isDone
                      ? `0 12px 32px rgba(0,0,0,0.28), 0 0 22px ${a.soft}`
                      : "0 10px 28px rgba(0,0,0,0.22)",
                  opacity: stIn.opacity * (isActive ? 1 : isDone ? 0.94 : activeIdx === -1 ? 0.86 : 0.56),
                  transform: stIn.transform,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ fontFamily: FONT_MONO, fontSize: 17, fontWeight: 700, color: isActive ? a.text : COLORS.dim, letterSpacing: 0.8 }}>
                    {String(i + 1).padStart(2, "0")}
                  </div>
                  <div
                    style={{
                      width: 11,
                      height: 11,
                      borderRadius: 6,
                      background: isActive ? a.main : isDone ? a.main : "rgba(148,163,184,0.3)",
                      boxShadow: isActive ? `0 0 16px ${a.main}` : "none",
                    }}
                  />
                </div>
                <div
                  style={{
                    marginTop: 20,
                    fontFamily: FONT_MONO,
                    fontSize: labelSize,
                    fontWeight: 700,
                    color: isActive ? COLORS.text : isDone ? COLORS.textSoft : COLORS.muted,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    letterSpacing: -0.3,
                  }}
                  title={st.label}
                >
                  {st.label}
                </div>
                <div
                  style={{
                    marginTop: 14,
                    fontFamily: FONT_MONO,
                    fontSize: 14,
                    color: isActive ? a.text : COLORS.dim,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {st.tech[0] ?? ""}
                  {st.tech.length > 1 ? ` +${st.tech.length - 1}` : ""}
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>

      <div
        key={activeIdx}
        style={{
          position: "absolute",
          left: 96,
          top: 500,
          width: 1728,
          height: 330,
          boxSizing: "border-box",
          padding: "32px 40px",
          borderRadius: 28,
          background: active
            ? `linear-gradient(150deg, ${c.soft}, rgba(12,19,38,0.96) 58%)`
            : "linear-gradient(150deg, rgba(17,25,46,0.94), rgba(10,16,32,0.96))",
          border: `1.5px solid ${active ? c.border : COLORS.border}`,
          boxShadow: active
            ? `0 26px 80px rgba(0,0,0,0.45), 0 0 44px ${c.soft}`
            : "0 22px 60px rgba(0,0,0,0.35)",
          opacity: detailIn.opacity,
          transform: detailIn.transform,
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", height: "100%", gap: 34 }}>
          <div style={{ width: 190, flexShrink: 0, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div>
              <div style={{ fontFamily: FONT_MONO, fontSize: 76, fontWeight: 800, lineHeight: 1, color: active ? c.main : COLORS.dim, letterSpacing: -3 }}>
                {activeNo}
              </div>
              <div style={{ marginTop: 12, fontSize: 18, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", color: active ? c.text : COLORS.muted }}>
                {active ? `этап ${activeIdx + 1} из ${n}` : "пайплайн"}
              </div>
            </div>
            <div style={{ height: 5, width: 120, borderRadius: 3, background: active ? c.main : "rgba(148,163,184,0.35)" }} />
          </div>

          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ fontFamily: FONT_MONO, fontSize: 42, fontWeight: 700, color: COLORS.text, letterSpacing: -0.8, lineHeight: 1.1 }}>
              {active ? active.label : "Пайплайн целиком"}
            </div>
            <div style={{ marginTop: 16, fontSize: 27, lineHeight: 1.45, color: COLORS.textSoft, maxWidth: 1380 }}>
              {active ? active.detail : scene.subtitle ?? "Этапы идут слева направо; активный этап подсвечивается по мере рассказа."}
            </div>
            <div style={{ marginTop: 20, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              {(active?.tech ?? []).map((t, i) => (
                <div
                  key={i}
                  style={{
                    padding: "7px 14px",
                    borderRadius: 10,
                    background: "rgba(2,6,23,0.45)",
                    border: `1px solid ${active ? c.border : COLORS.border}`,
                    color: active ? c.text : COLORS.textSoft,
                    fontFamily: FONT_MONO,
                    fontSize: 19,
                    fontWeight: 600,
                  }}
                >
                  {t}
                </div>
              ))}
              {active?.result ? (
                <div style={{ marginLeft: 6, display: "flex", alignItems: "center", gap: 10, fontFamily: FONT_MONO, fontSize: 19, color: COLORS.muted }}>
                  <span style={{ color: active ? c.main : COLORS.dim }}>→</span>
                  <span style={{ color: COLORS.textSoft }}>{active.result}</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {scene.note ? (
        <div
          style={{
            position: "absolute",
            left: 98,
            top: 862,
            display: "flex",
            alignItems: "center",
            gap: 12,
            fontSize: 23,
            lineHeight: 1.3,
            color: COLORS.muted,
            ...appear(frame, scene.startFrame + 16, { dur: 14, rise: 8 }),
          }}
        >
          <span style={{ color: "#FFC65C", fontWeight: 700 }}>→</span>
          <span style={{ fontFamily: FONT_UI }}>{scene.note}</span>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
