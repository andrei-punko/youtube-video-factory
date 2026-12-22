import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { ACCENTS, COLORS, FONT_MONO, FONT_UI, accent } from "./theme";
import type { Accent, TimelineScene, TimelineSegment, VideoProps } from "./types";

export const Background: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg0 }}>
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1100px 700px at 12% -8%, rgba(139,124,255,0.24), transparent 60%)," +
            "radial-gradient(950px 650px at 96% 108%, rgba(56,214,245,0.16), transparent 58%)," +
            "radial-gradient(700px 500px at 70% 10%, rgba(61,220,151,0.06), transparent 60%)," +
            "linear-gradient(160deg, #070B16 0%, #0B1226 55%, #070B16 100%)",
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: "radial-gradient(rgba(148,163,184,0.11) 1px, transparent 1.2px)",
          backgroundSize: "38px 38px",
          maskImage: "linear-gradient(to bottom, rgba(0,0,0,0.85), rgba(0,0,0,0.25) 60%, rgba(0,0,0,0.5))",
          WebkitMaskImage: "linear-gradient(to bottom, rgba(0,0,0,0.85), rgba(0,0,0,0.25) 60%, rgba(0,0,0,0.5))",
        }}
      />
      <AbsoluteFill style={{ background: "linear-gradient(to bottom, rgba(7,11,22,0) 70%, rgba(4,7,15,0.65) 100%)" }} />
    </AbsoluteFill>
  );
};

export const ProgressBar: React.FC<{ frame: number; totalFrames: number }> = ({ frame, totalFrames }) => {
  const p = Math.max(0, Math.min(1, frame / Math.max(1, totalFrames)));
  return (
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 5, zIndex: 60, background: "rgba(148,163,184,0.08)" }}>
      <div
        style={{
          height: "100%",
          width: `${p * 100}%`,
          background: "linear-gradient(90deg, #8B7CFF 0%, #38D6F5 55%, #3DDC97 100%)",
          boxShadow: "0 0 18px rgba(56,214,245,0.55)",
        }}
      />
    </div>
  );
};

export const Chip: React.FC<{ text: string; accent?: Accent; size?: "sm" | "md"; style?: React.CSSProperties; mono?: boolean }> = ({
  text,
  accent: a = "violet",
  size = "md",
  style,
  mono,
}) => {
  const c = accent(a);
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: size === "sm" ? "6px 14px" : "9px 18px",
        borderRadius: 999,
        background: c.soft,
        border: `1px solid ${c.border}`,
        color: c.text,
        fontSize: size === "sm" ? 17 : 20,
        fontWeight: 700,
        letterSpacing: size === "sm" ? 0.6 : 0.3,
        fontFamily: mono ? FONT_MONO : FONT_UI,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {text}
    </div>
  );
};

export function difficultyAccent(difficulty: string): Accent {
  if (difficulty === "Easy") return "green";
  if (difficulty === "Medium") return "amber";
  return "red";
}

export const Header: React.FC<{ props: VideoProps; scene: TimelineScene }> = ({ props, scene }) => {
  const isProject = props.kind === "project";
  const dAccent = difficultyAccent(props.difficulty);
  return (
    <div
      style={{
        position: "absolute",
        top: 34,
        left: 96,
        right: 96,
        height: 64,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        zIndex: 30,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
        <div
          style={{
            width: 46,
            height: 46,
            flexShrink: 0,
            borderRadius: 14,
            background: "linear-gradient(135deg, #8B7CFF 0%, #38D6F5 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#07101F",
            fontWeight: 800,
            fontSize: 20,
            letterSpacing: -0.5,
            boxShadow: "0 8px 24px rgba(139,124,255,0.35)",
            fontFamily: FONT_MONO,
          }}
        >
          {isProject ? "LV" : "LC"}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: 2.2, color: COLORS.muted, textTransform: "uppercase" }}>
            {isProject ? props.brand?.badge ?? "Project overview" : `LeetCode #${props.number}`}
          </div>
          <div
            style={{
              fontSize: isProject ? 24 : 25,
              fontWeight: 700,
              color: COLORS.text,
              lineHeight: 1.2,
              marginTop: 2,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              maxWidth: isProject ? 1050 : 1300,
            }}
          >
            {isProject ? props.brand?.label ?? props.title : props.title}
          </div>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
        {isProject ? (
          props.brand?.chip ? <Chip text={props.brand.chip} accent="cyan" size="sm" /> : null
        ) : (
          <Chip text={props.difficulty} accent={dAccent} size="sm" />
        )}
        <Chip text={scene.sectionLabel} accent="violet" size="sm" />
      </div>
    </div>
  );
};

export const WindowFrame: React.FC<{
  title: string;
  right?: React.ReactNode;
  style?: React.CSSProperties;
  bodyStyle?: React.CSSProperties;
  accentColor?: Accent;
  children: React.ReactNode;
}> = ({ title, right, style, bodyStyle, accentColor, children }) => {
  const c = accent(accentColor);
  return (
    <div
      style={{
        position: "absolute",
        background: COLORS.panelSolid,
        borderRadius: 22,
        border: `1px solid ${COLORS.border}`,
        boxShadow: "0 28px 90px rgba(0,0,0,0.5)",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        ...style,
      }}
    >
      <div
        style={{
          height: 54,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "0 22px",
          background: "rgba(15,23,42,0.92)",
          borderBottom: `1px solid ${COLORS.border}`,
        }}
      >
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ width: 12, height: 12, borderRadius: 6, background: "#FF6B7A", opacity: 0.85 }} />
          <div style={{ width: 12, height: 12, borderRadius: 6, background: "#FFC65C", opacity: 0.85 }} />
          <div style={{ width: 12, height: 12, borderRadius: 6, background: "#3DDC97", opacity: 0.85 }} />
        </div>
        <div style={{ fontFamily: FONT_MONO, fontSize: 19, color: COLORS.textSoft, marginLeft: 6 }}>{title}</div>
        {accentColor ? <div style={{ width: 8, height: 8, borderRadius: 4, background: c.main, marginLeft: 4 }} /> : null}
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>{right}</div>
      </div>
      <div style={{ position: "relative", flex: 1, minHeight: 0, ...bodyStyle }}>{children}</div>
    </div>
  );
};

export const SubtitleOverlay: React.FC<{ frame: number; narration: TimelineSegment[] }> = ({ frame, narration }) => {
  let active: { cap: TimelineSegment["captions"][number] } | null = null;
  for (const seg of narration) {
    for (const cap of seg.captions) {
      if (frame >= cap.startFrame && frame < cap.endFrame) {
        active = { cap };
        break;
      }
    }
    if (active) break;
  }
  if (!active) return null;
  const cap = active.cap;
  const t = interpolate(frame, [cap.startFrame, cap.startFrame + 4], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 34,
        display: "flex",
        justifyContent: "center",
        zIndex: 80,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          maxWidth: 1600,
          padding: "14px 32px",
          borderRadius: 20,
          background: "rgba(4, 8, 18, 0.86)",
          border: "1px solid rgba(148,163,184,0.22)",
          boxShadow: "0 14px 44px rgba(0,0,0,0.45)",
          fontFamily: FONT_UI,
          fontSize: 33,
          fontWeight: 600,
          lineHeight: 1.32,
          color: COLORS.text,
          textAlign: "center",
          opacity: t,
          transform: `translateY(${(1 - t) * 8}px)`,
        }}
      >
        {cap.words.map((w, i) => {
          const isActive = frame >= w.startFrame && frame < w.endFrame + 2;
          const isDone = frame >= w.endFrame + 2;
          const color = isActive ? "#FFD166" : isDone ? COLORS.text : "rgba(232,237,247,0.72)";
          return (
            <span key={i} style={{ color, marginRight: i < cap.words.length - 1 ? 9 : 0 }}>
              {w.text}
              {/[,.!?;:…]$/.test(w.text) ? "" : ""}
            </span>
          );
        })}
      </div>
    </div>
  );
};

/** Small decorative dot + kicker label. */
export const Kicker: React.FC<{ text: string; accent?: Accent; style?: React.CSSProperties }> = ({ text, accent: a = "cyan", style }) => {
  const c = accent(a);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, ...style }}>
      <div style={{ width: 34, height: 4, borderRadius: 2, background: c.main }} />
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 3, textTransform: "uppercase", color: c.text }}>{text}</div>
    </div>
  );
};

export { ACCENTS, COLORS, accent };
