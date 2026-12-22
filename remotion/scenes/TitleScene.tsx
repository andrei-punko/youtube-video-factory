import React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, FONT_UI, accent, appear } from "../theme";
import type { TitleSceneT, VideoProps } from "../types";

export const TitleScene: React.FC<{ scene: TitleSceneT; frame: number; props: VideoProps }> = ({ scene, frame, props }) => {
  const chipsIn = appear(frame, scene.startFrame + 26, { dur: 16, rise: 16 });
  const heroIn = appear(frame, scene.startFrame + 4, { dur: 18, rise: 26 });

  const rawTitleSize =
    props.title.length > 26 ? 92 : props.title.length > 20 ? 110 : props.title.length > 15 ? 138 : props.title.length > 10 ? 168 : 196;
  // Short titles stay on one full-width line. Titles longer than this threshold may wrap, so the
  // font never has to shrink below the base size just to fit one line.
  const WRAP_TITLE_THRESHOLD = 32;
  const allowTitleWrap = props.title.length > WRAP_TITLE_THRESHOLD;
  const titleFitSize = Math.floor(1650 / Math.max(1, props.title.length * 0.55));
  const titleSize = allowTitleWrap ? rawTitleSize : Math.min(rawTitleSize, titleFitSize);

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 128, top: 178, width: 1660, ...heroIn }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 20px",
            borderRadius: 999,
            background: "rgba(139,124,255,0.14)",
            border: "1px solid rgba(139,124,255,0.5)",
            color: "#CFC7FF",
            fontWeight: 700,
            fontSize: 22,
            letterSpacing: 1.4,
          }}
        >
          <span style={{ width: 9, height: 9, borderRadius: 5, background: "#8B7CFF", display: "inline-block" }} />
          {scene.badge ?? `LeetCode #${props.number} · ${props.difficulty}`}
        </div>

        <div
          style={{
            marginTop: 34,
            fontSize: titleSize,
            fontWeight: 800,
            lineHeight: 1.05,
            letterSpacing: props.title.length > 15 ? -3 : -5,
            whiteSpace: allowTitleWrap ? "normal" : "nowrap",
            fontFamily: FONT_UI,
            backgroundImage: "linear-gradient(100deg, #FFFFFF 8%, #D7D3FF 48%, #7DD3FC 100%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            backgroundClip: "text",
          }}
        >
          {props.title}
        </div>
        {props.titleRu ? (
          <div
            style={{
              marginTop: 10,
              fontSize: props.titleRu.length > 28 ? 40 : props.titleRu.length > 18 ? 48 : 58,
              fontWeight: 600,
              lineHeight: 1.15,
              color: "#A9B8FF",
              letterSpacing: -0.5,
            }}
          >
            {props.titleRu}
          </div>
        ) : null}

        <div style={{ marginTop: 40, width: 150, height: 5, borderRadius: 3, background: "linear-gradient(90deg, #8B7CFF, #38D6F5)" }} />

        {scene.subtitle ? (
          <div style={{ marginTop: 34, fontSize: 38, fontWeight: 500, color: COLORS.textSoft, letterSpacing: 0.2 }}>{scene.subtitle}</div>
        ) : null}

        <div style={{ marginTop: 42, display: "flex", gap: 14, flexWrap: "wrap", ...chipsIn }}>
          {scene.chips.map((c, i) => {
            const a = accent(c.accent);
            return (
              <div
                key={i}
                style={{
                  padding: "11px 22px",
                  borderRadius: 16,
                  background: a.soft,
                  border: `1px solid ${a.border}`,
                  color: a.text,
                  fontSize: 24,
                  fontWeight: 700,
                  letterSpacing: 0.3,
                }}
              >
                {c.text}
              </div>
            );
          })}
        </div>

        {props.brand?.repoUrl ? (
          <div
            style={{
              marginTop: 30,
              display: "inline-flex",
              alignItems: "center",
              gap: 12,
              fontFamily: FONT_MONO,
              fontSize: 24,
              fontWeight: 500,
              color: COLORS.muted,
              letterSpacing: 0.1,
              ...appear(frame, scene.startFrame + 36, { dur: 16, rise: 12 }),
            }}
          >
            <span style={{ width: 9, height: 9, borderRadius: 5, background: "#3DDC97", display: "inline-block", boxShadow: "0 0 14px rgba(61,220,151,0.7)" }} />
            {props.brand.repoUrl.replace(/^https?:\/\//, "")}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
