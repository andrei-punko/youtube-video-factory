import type React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, accent, appear } from "../theme";
import { Kicker } from "../components";
import type { ConceptSceneT } from "../types";

export const ConceptScene: React.FC<{ scene: ConceptSceneT; frame: number }> = ({ scene, frame }) => {
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 16 });
  let activeIdx = -1;
  scene.cards.forEach((c, i) => {
    if (frame >= c.atFrame) activeIdx = i;
  });
  const n = scene.cards.length;
  const gap = 26;
  const cardWidth = (1728 - gap * (n - 1)) / n;
  const cardsTop = scene.formula ? 358 : 292;

  const FOCUS_RED = "#FF5D5D";
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 96, top: 128, ...headIn }}>
        {scene.kicker ? <Kicker text={scene.kicker} accent="cyan" /> : null}
        <div style={{ marginTop: 12, fontSize: 58, fontWeight: 800, letterSpacing: -1.3, color: COLORS.text }}>{scene.title}</div>
      </div>

      {scene.formula ? (
        <div
          style={{
            position: "absolute",
            left: 96,
            top: 262,
            display: "inline-flex",
            alignItems: "center",
            gap: 14,
            padding: "12px 24px",
            borderRadius: 16,
            background: "rgba(139,124,255,0.1)",
            border: "1px solid rgba(139,124,255,0.4)",
            fontFamily: FONT_MONO,
            fontSize: 28,
            fontWeight: 600,
            color: "#D7D3FF",
            ...appear(frame, scene.startFrame + 10, { dur: 14, rise: 14 }),
          }}
        >
          <span style={{ color: "#8B7CFF", fontSize: 24 }}>ƒ</span>
          {scene.formula}
        </div>
      ) : null}

      <div style={{ position: "absolute", left: 96, top: cardsTop, display: "flex", gap }}>
        {scene.cards.map((card, i) => {
          const c = accent(card.accent);
          const isActive = i === activeIdx;
          const style = appear(frame, card.atFrame, { dur: 14, rise: 26 });
          const dim = activeIdx === -1 ? 1 : isActive ? 1 : 0.72;
          return (
            <div
              key={i}
              style={{
                width: cardWidth,
                height: 420,
                boxSizing: "border-box",
                padding: "30px 30px",
                borderRadius: 26,
                position: "relative",
                overflow: "hidden",
                background: isActive
                  ? `linear-gradient(160deg, ${c.soft}, rgba(12,19,38,0.95) 70%)`
                  : "linear-gradient(160deg, rgba(17,25,46,0.92), rgba(10,16,32,0.94))",
                border: isActive ? `3px solid ${FOCUS_RED}` : "1.5px solid rgba(148,163,184,0.18)",
                boxShadow: isActive
                  ? `0 24px 70px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,93,93,0.35), 0 0 34px rgba(255,93,93,0.45)`
                  : "0 16px 44px rgba(0,0,0,0.3)",
                opacity: style.opacity * dim,
                transform: `${style.transform} scale(${isActive ? 1.02 : 1})`,
              }}
            >
              <div style={{ position: "absolute", right: 18, bottom: -18, fontSize: 150, fontWeight: 800, color: "rgba(148,163,184,0.07)", fontFamily: FONT_MONO, lineHeight: 1 }}>
                {i + 1}
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 34 }}>
                {card.tag ? (
                  <div
                    style={{
                      padding: "6px 15px",
                      borderRadius: 10,
                      background: c.soft,
                      border: `1px solid ${c.border}`,
                      color: c.text,
                      fontSize: 19,
                      fontWeight: 700,
                      fontFamily: FONT_MONO,
                    }}
                  >
                    {card.tag}
                  </div>
                ) : (
                  <div style={{ width: 34, height: 34, borderRadius: 12, background: c.soft, border: `1px solid ${c.border}` }} />
                )}
                <div style={{ width: 12, height: 12, borderRadius: 6, background: c.main, boxShadow: `0 0 16px ${c.main}` }} />
              </div>
              <div style={{ marginTop: 28, fontSize: 31, fontWeight: 700, color: COLORS.text, letterSpacing: -0.4, lineHeight: 1.2 }}>{card.title}</div>
              <div style={{ marginTop: 18, fontSize: 24, lineHeight: 1.5, color: COLORS.textSoft, position: "relative", zIndex: 1 }}>{card.text}</div>
            </div>
          );
        })}
      </div>

      {scene.footnote ? (
        <div
          style={{
            position: "absolute",
            left: 98,
            top: 826,
            display: "flex",
            alignItems: "center",
            gap: 12,
            fontSize: 24,
            color: COLORS.muted,
            ...appear(frame, scene.startFrame + 46, { dur: 14, rise: 10 }),
          }}
        >
          <span style={{ color: "#FFC65C", fontWeight: 700 }}>→</span>
          {scene.footnote}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
