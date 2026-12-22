import React from "react";
import { AbsoluteFill, interpolate } from "remotion";
import { COLORS, FONT_MONO, FONT_UI, accent, appear } from "../theme";
import { Kicker } from "../components";
import type { StatementSceneT } from "../types";

export const StatementScene: React.FC<{ scene: StatementSceneT; frame: number }> = ({ scene, frame }) => {
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 16 });
  let activeExample = -1;
  scene.examples.forEach((ex, i) => {
    if (ex.atFrame !== undefined && frame >= ex.atFrame) activeExample = i;
  });

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 96, top: 132, ...headIn }}>
        <Kicker text="Постановка" accent="cyan" />
        <div style={{ marginTop: 12, fontSize: 56, fontWeight: 800, letterSpacing: -1.2, color: COLORS.text }}>Условие задачи</div>
      </div>

      {/* Statement card */}
      <div
        style={{
          position: "absolute",
          left: 96,
          top: 282,
          width: 820,
          padding: "40px 42px",
          borderRadius: 26,
          background: "linear-gradient(165deg, rgba(17,25,46,0.92), rgba(10,16,32,0.92))",
          border: "1px solid rgba(148,163,184,0.2)",
          boxShadow: "0 26px 80px rgba(0,0,0,0.42)",
          ...appear(frame, scene.startFrame + 6, { dur: 16, rise: 24 }),
        }}
      >
        <div style={{ fontSize: 34, fontWeight: 600, lineHeight: 1.36, color: COLORS.text }}>{scene.statement.lead}</div>
        {scene.statement.body.map((p, i) => (
          <div key={i} style={{ marginTop: 22, fontSize: 26, lineHeight: 1.5, color: COLORS.textSoft }}>
            {p}
          </div>
        ))}
        {scene.statement.note ? (
          <div
            style={{
              marginTop: 30,
              display: "inline-flex",
              alignItems: "center",
              gap: 12,
              padding: "12px 20px",
              borderRadius: 14,
              background: "rgba(255,198,92,0.1)",
              border: "1px solid rgba(255,198,92,0.42)",
              color: "#FFE2AE",
              fontSize: 23,
              fontWeight: 600,
            }}
          >
            <span style={{ fontSize: 24 }}>→</span>
            {scene.statement.note}
          </div>
        ) : null}
      </div>

      {/* Examples */}
      <div style={{ position: "absolute", left: 964, top: 282, width: 860, display: "flex", flexDirection: "column", gap: 18 }}>
        {scene.examples.map((ex, i) => {
          const isActive = activeExample === i;
          const c = accent(i === 2 ? "amber" : "violet");
          const at = scene.startFrame + 18 + i * 9;
          const base = appear(frame, at, { dur: 14, rise: 20 });
          const dim = isActive ? 1 : activeExample === -1 ? 0.88 : 0.62;
          return (
            <div
              key={i}
              style={{
                height: 172,
                boxSizing: "border-box",
                padding: "22px 28px",
                borderRadius: 22,
                background: isActive
                  ? `linear-gradient(150deg, ${c.soft}, rgba(15,23,42,0.94))`
                  : "linear-gradient(160deg, rgba(17,25,46,0.86), rgba(10,16,32,0.86))",
                border: `1.5px solid ${isActive ? c.border : "rgba(148,163,184,0.16)"}`,
                boxShadow: isActive ? `0 18px 50px rgba(0,0,0,0.4), 0 0 0 1px ${c.border} inset` : "0 12px 34px rgba(0,0,0,0.25)",
                opacity: base.opacity * dim,
                transform: `${base.transform} scale(${isActive ? 1.018 : 1})`,
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", color: isActive ? c.text : COLORS.muted }}>
                  Пример {i + 1}
                </div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 18, color: COLORS.dim }}>LeetCode</div>
              </div>
              <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 25, color: COLORS.text, letterSpacing: -0.3 }}>{ex.input}</div>
              <div style={{ marginTop: 10, display: "flex", alignItems: "baseline", gap: 14 }}>
                <span style={{ fontSize: 24, color: COLORS.dim, fontFamily: FONT_MONO }}>→</span>
                <span style={{ fontFamily: FONT_MONO, fontSize: 31, fontWeight: 700, color: isActive ? "#B6F5DA" : "#7DD3B0" }}>{ex.output}</span>
                {ex.explanation ? <span style={{ marginLeft: 8, fontSize: 20, color: COLORS.muted }}>{ex.explanation}</span> : null}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
