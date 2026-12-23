import type React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, accent, appear, clamp01 } from "../theme";
import { Kicker, WindowFrame } from "../components";
import type { TerminalSceneT, TerminalTone } from "../types";

const TONE_COLOR: Record<TerminalTone, { color: string; weight: number }> = {
  plain: { color: "#CBD5E1", weight: 400 },
  dim: { color: "#64748B", weight: 400 },
  red: { color: "#FF7A85", weight: 500 },
  green: { color: "#4ADE80", weight: 500 },
  amber: { color: "#FBBF24", weight: 500 },
  bold: { color: "#F8FAFC", weight: 700 },
  cyan: { color: "#67E8F9", weight: 500 },
};

export const TerminalScene: React.FC<{ scene: TerminalSceneT; frame: number }> = ({ scene, frame }) => {
  const hasStub = Boolean(scene.stub);
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 14 });
  const badgeT = scene.badge ? clamp01((frame - scene.badge.atFrame) / 10) : 0;
  const badgeColor = scene.badge ? accent(scene.badge.tone) : null;
  const promptOn = appear(frame, scene.revealStartFrame, { dur: 6, rise: 4 });
  const stubIn = appear(frame, scene.startFrame + 8, { dur: 12, rise: 12 });
  const kicker = scene.kicker ?? (scene.badge?.tone === "green" ? "GREEN" : scene.badge?.tone === "red" ? "RED" : "Терминал");
  const kickerAccent = scene.badge?.tone === "green" ? "green" : scene.badge?.tone === "red" ? "red" : "cyan";
  const lineCount = Math.max(1, scene.lines.length + 1);
  const bodyHeight = hasStub ? 528 - 54 - 28 : 620 - 54 - 48;
  const lineHeight = Math.max(15, Math.min(hasStub ? 22 : 34, Math.floor(bodyHeight / lineCount)));
  const fontSize = hasStub ? Math.max(13, Math.min(17.5, lineHeight * 0.78)) : Math.max(16, Math.min(23, lineHeight * 0.68));

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 96, top: 122, ...headIn }}>
        <Kicker text={kicker} accent={kickerAccent} />
        <div style={{ marginTop: 10, fontSize: 48, fontWeight: 800, letterSpacing: -1.1, color: COLORS.text }}>{scene.title}</div>
      </div>

      {scene.badge && badgeColor ? (
        <div
          style={{
            position: "absolute",
            right: 96,
            top: 136,
            display: "inline-flex",
            alignItems: "center",
            gap: 12,
            padding: "13px 24px",
            borderRadius: 16,
            background: badgeColor.soft,
            border: `1.5px solid ${badgeColor.border}`,
            color: badgeColor.text,
            fontSize: 25,
            fontWeight: 700,
            opacity: badgeT,
            transform: `scale(${0.9 + 0.1 * badgeT})`,
            transformOrigin: "right center",
            boxShadow: `0 0 34px ${badgeColor.soft}`,
          }}
        >
          <span style={{ width: 11, height: 11, borderRadius: 6, background: badgeColor.main, boxShadow: `0 0 14px ${badgeColor.main}`, display: "inline-block" }} />
          {scene.badge.label}
        </div>
      ) : null}

      <WindowFrame
        title={scene.windowTitle ?? "Терминал · Gradle"}
        accentColor={kickerAccent === "cyan" ? "cyan" : kickerAccent === "red" ? "red" : "green"}
        style={{ left: 180, top: hasStub ? 226 : 246, width: 1560, height: hasStub ? 528 : 620 }}
        right={<div style={{ fontFamily: FONT_MONO, fontSize: 17, color: COLORS.dim }}>{scene.windowRight ?? "JUnit 5 · Java 21"}</div>}
        bodyStyle={{ background: COLORS.terminalBg, padding: hasStub ? "14px 28px" : "24px 34px", overflow: "hidden" }}
      >
        <div style={{ position: "absolute", inset: 0, padding: hasStub ? "14px 28px" : "24px 34px", background: "radial-gradient(900px 400px at 80% 0%, rgba(56,214,245,0.045), transparent 70%)" }} />
        <div style={{ position: "relative", fontFamily: FONT_MONO, fontSize, lineHeight: `${lineHeight}px` }}>
          <div style={{ ...promptOn, whiteSpace: "pre" }}>
            <span style={{ color: "#3DDC97", fontWeight: 700 }}>youtube-video-factory</span>
            <span style={{ color: COLORS.dim }}> $ </span>
            <span style={{ color: COLORS.text, fontWeight: 500 }}>{scene.command}</span>
          </div>
          {scene.lines.map((line, i) => {
            const at = line.atFrame ?? scene.revealStartFrame;
            const t = clamp01((frame - at) / 4);
            const tone = TONE_COLOR[line.tone];
            return (
              <div
                key={i}
                style={{
                  whiteSpace: "pre",
                  color: tone.color,
                  fontWeight: tone.weight,
                  opacity: t,
                  transform: `translateX(${(1 - t) * 8}px)`,
                }}
              >
                {line.text}
              </div>
            );
          })}
        </div>
      </WindowFrame>

      {hasStub && scene.stub ? (
        <div style={{ position: "absolute", inset: 0, ...stubIn }}>
          <WindowFrame
            title="Solution.java · заглушка TDD"
            accentColor="red"
            style={{ left: 180, top: 768, width: 1560, height: 250 }}
            right={<div style={{ fontFamily: FONT_MONO, fontSize: 17, color: "#FF7A85" }}>UnsupportedOperationException</div>}
            bodyStyle={{ background: COLORS.codeBg, padding: "8px 20px" }}
          >
            <div style={{ position: "absolute", inset: 0, padding: "8px 20px", display: "flex", flexDirection: "column", justifyContent: "center", gap: 0 }}>
              {scene.stub.tokens.map((line, i) => {
                const isThrow = line.some((t) => t.content.includes("UnsupportedOperationException") || t.content.includes("throw"));
                return (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      height: 25,
                      borderRadius: 6,
                      background: isThrow ? "rgba(255,93,93,0.13)" : "transparent",
                      borderLeft: `4px solid ${isThrow ? "#FF5D5D" : "transparent"}`,
                      paddingLeft: 4,
                    }}
                  >
                    <span style={{ width: 34, textAlign: "right", paddingRight: 12, boxSizing: "border-box", fontFamily: FONT_MONO, fontSize: 16, color: isThrow ? "#FFB3B8" : "#64748B" }}>{i + 1}</span>
                    <span style={{ whiteSpace: "pre", fontFamily: FONT_MONO, fontSize: 18, fontWeight: 500 }}>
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
                    </span>
                  </div>
                );
              })}
            </div>
          </WindowFrame>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
