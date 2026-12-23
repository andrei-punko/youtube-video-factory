import type React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, accent, appear } from "../theme";
import type { SummarySceneT } from "../types";

/** Color "RED" red and "GREEN" green inside a summary card value (e.g. "RED → GREEN"). */
function renderCardValue(value: string, _baseColor: string): React.ReactNode {
  const parts = value.split(/(RED|GREEN)/g);
  return parts.map((part, i) => {
    if (part === "RED") return <span key={i} style={{ color: "#FF6B7A" }}>RED</span>;
    if (part === "GREEN") return <span key={i} style={{ color: "#3DDC97" }}>GREEN</span>;
    return <span key={i}>{part}</span>;
  });
}

export const SummaryScene: React.FC<{ scene: SummarySceneT; frame: number }> = ({ scene, frame }) => {
  const headIn = appear(frame, scene.startFrame + 2, { dur: 14, rise: 18 });
  const n = scene.cards.length;
  const cols = Math.min(n , 2);
  const gap = 26;
  const cardW = (1620 - gap * (cols - 1)) / cols;
  const cardH = n > 2 ? 236 : 300;

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 0, right: 0, top: 132, textAlign: "center", ...headIn }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 14 }}>
          <div style={{ width: 44, height: 3, background: "linear-gradient(90deg, transparent, #38D6F5)" }} />
          <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 3.2, textTransform: "uppercase", color: "#B5EEFB" }}>Что запомнить</div>
          <div style={{ width: 44, height: 3, background: "linear-gradient(90deg, #38D6F5, transparent)" }} />
        </div>
        <div style={{ marginTop: 12, fontSize: 66, fontWeight: 800, letterSpacing: -1.6, color: COLORS.text }}>{scene.title}</div>
      </div>

      <div
        style={{
          position: "absolute",
          left: 150,
          top: 300,
          width: 1620,
          display: "flex",
          flexWrap: "wrap",
          gap,
        }}
      >
        {scene.cards.map((card, i) => {
          const c = accent(card.accent);
          const st = appear(frame, scene.startFrame + 12 + i * 8, { dur: 16, rise: 28 });
          return (
            <div
              key={i}
              style={{
                width: cardW,
                height: cardH,
                boxSizing: "border-box",
                padding: "30px 36px",
                borderRadius: 28,
                background: `linear-gradient(155deg, ${c.soft}, rgba(12,19,38,0.95) 62%)`,
                border: `1.5px solid ${c.border}`,
                boxShadow: `0 24px 70px rgba(0,0,0,0.4), 0 0 40px ${c.soft}`,
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                position: "relative",
                overflow: "hidden",
                opacity: st.opacity,
                transform: st.transform,
              }}
            >
              <div style={{ position: "absolute", right: 30, top: 28, width: 14, height: 14, borderRadius: 7, background: c.main, boxShadow: `0 0 22px ${c.main}` }} />
              <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: 2.4, textTransform: "uppercase", color: c.text }}>{card.label}</div>
              <div
                style={{
                  marginTop: 8,
                  fontSize: 62,
                  fontWeight: 800,
                  letterSpacing: -1.8,
                  lineHeight: 1.08,
                  color: /RED|GREEN/.test(card.value) ? "#94A3B8" : c.main,
                }}
              >
                {renderCardValue(card.value, c.main)}
              </div>
              {card.detail ? <div style={{ marginTop: 12, fontSize: 23, lineHeight: 1.42, color: COLORS.textSoft }}>{card.detail}</div> : null}
            </div>
          );
        })}
      </div>

      {scene.footer ? (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 846,
            textAlign: "center",
            fontSize: 23,
            fontWeight: 600,
            letterSpacing: 1.2,
            color: COLORS.muted,
            ...appear(frame, scene.startFrame + 44, { dur: 14, rise: 8 }),
          }}
        >
          {scene.footer}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
