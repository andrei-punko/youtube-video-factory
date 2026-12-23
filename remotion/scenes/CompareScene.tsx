import type React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, FONT_UI, accent, appear } from "../theme";
import { Kicker } from "../components";
import type { CompareColumnT, CompareSceneT } from "../types";

const FOCUS_RED = "#FF5D5D";

const Column: React.FC<{ column: CompareColumnT; frame: number; compact: boolean }> = ({ column, frame, compact }) => {
  const c = accent(column.accent);
  const atFrames = column.items.map((it) => it.atFrame);
  const started = atFrames.filter((f) => f <= frame);
  const activeAt = started.length ? Math.max(...started) : -1;

  return (
    <div
      style={{
        width: 840,
        height: 480,
        boxSizing: "border-box",
        padding: compact ? "18px 22px" : "26px 28px",
        borderRadius: 26,
        background: `linear-gradient(160deg, ${c.soft}, rgba(12,19,38,0.96) 62%)`,
        border: `1.5px solid ${c.border}`,
        boxShadow: `0 24px 70px rgba(0,0,0,0.4), 0 0 38px ${c.soft}`,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ width: 12, height: 12, borderRadius: 6, background: c.main, boxShadow: `0 0 18px ${c.main}` }} />
          <div style={{ fontSize: compact ? 28 : 31, fontWeight: 800, letterSpacing: -0.6, color: COLORS.text }}>{column.title}</div>
        </div>
        {column.kicker ? (
          <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", color: c.text }}>{column.kicker}</div>
        ) : null}
      </div>
      <div style={{ marginTop: 14, height: 1, background: `linear-gradient(90deg, ${c.border}, transparent)`, flexShrink: 0 }} />

      <div style={{ marginTop: compact ? 10 : 16, flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: compact ? 9 : 14 }}>
        {column.items.map((it, i) => {
          const ia = accent(it.accent ?? column.accent);
          const isActive = activeAt >= 0 && it.atFrame === activeAt;
          const isDone = activeAt >= 0 && it.atFrame < activeAt;
          return (
            <div
              key={i}
              style={{
                flex: 1,
                minHeight: 0,
                boxSizing: "border-box",
                padding: compact ? "8px 14px" : "16px 18px",
                borderRadius: 16,
                background: isActive
                  ? `linear-gradient(150deg, ${ia.soft}, rgba(9,14,28,0.9) 75%)`
                  : "rgba(2,6,23,0.38)",
                border: isActive ? `2.5px solid ${FOCUS_RED}` : `1.5px solid ${isDone ? ia.border : "rgba(148,163,184,0.18)"}`,
                boxShadow: isActive ? "0 0 26px rgba(255,93,93,0.38)" : "none",
                opacity: isActive ? 1 : isDone ? 0.92 : activeAt >= 0 ? 0.56 : 0.72,
                display: "flex",
                alignItems: "center",
                gap: 14,
                overflow: "hidden",
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: compact ? 20 : 24, fontWeight: 700, color: COLORS.text, lineHeight: 1.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {it.title}
                </div>
                {it.text ? (
                  <div style={{ marginTop: compact ? 4 : 6, fontSize: compact ? 16 : 19, lineHeight: 1.3, color: COLORS.textSoft, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {it.text}
                  </div>
                ) : null}
              </div>
              {it.metric ? (
                <div
                  style={{
                    flexShrink: 0,
                    padding: compact ? "5px 10px" : "8px 14px",
                    borderRadius: 10,
                    background: ia.soft,
                    border: `1px solid ${ia.border}`,
                    color: ia.text,
                    fontFamily: FONT_MONO,
                    fontSize: compact ? 16 : 20,
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                  }}
                >
                  {it.metric}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const CompareScene: React.FC<{ scene: CompareSceneT; frame: number }> = ({ scene, frame }) => {
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 16 });
  const leftIn = appear(frame, scene.startFrame + 8, { dur: 12, rise: 18 });
  const rightIn = appear(frame, scene.startFrame + 12, { dur: 12, rise: 18 });
  const maxItems = Math.max(scene.left.items.length, scene.right.items.length);
  const compact = maxItems >= 4;
  const takeawayAt = scene.takeawayAtFrame ?? scene.startFrame + 20;
  const takeawayIn = appear(frame, takeawayAt, { dur: 12, rise: 12 });
  const footnoteIn = appear(frame, takeawayAt + 8, { dur: 12, rise: 6 });

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 96, top: 122, ...headIn }}>
        {scene.kicker ? <Kicker text={scene.kicker} accent="cyan" /> : null}
        <div style={{ marginTop: 10, fontSize: 50, fontWeight: 800, letterSpacing: -1.2, color: COLORS.text }}>{scene.title}</div>
        {scene.subtitle ? (
          <div style={{ marginTop: 8, fontSize: 24, lineHeight: 1.35, color: COLORS.textSoft, maxWidth: 1600 }}>{scene.subtitle}</div>
        ) : null}
      </div>

      <div style={{ position: "absolute", left: 96, top: 286, ...leftIn }}>
        <Column column={scene.left} frame={frame} compact={compact} />
      </div>
      <div style={{ position: "absolute", left: 984, top: 286, ...rightIn }}>
        <Column column={scene.right} frame={frame} compact={compact} />
      </div>

      {scene.takeaway ? (
        <div
          style={{
            position: "absolute",
            left: 96,
            top: 784,
            width: 1728,
            minHeight: 84,
            boxSizing: "border-box",
            padding: "18px 28px",
            borderRadius: 22,
            display: "flex",
            alignItems: "center",
            gap: 16,
            background: "linear-gradient(120deg, rgba(139,124,255,0.2), rgba(56,214,245,0.12) 55%, rgba(61,220,151,0.12))",
            border: "1.5px solid rgba(139,124,255,0.42)",
            boxShadow: "0 18px 52px rgba(0,0,0,0.35)",
            opacity: takeawayIn.opacity,
            transform: takeawayIn.transform,
          }}
        >
          <div style={{ flexShrink: 0, fontFamily: FONT_MONO, fontSize: 20, fontWeight: 700, letterSpacing: 1.4, textTransform: "uppercase", color: "#CFC7FF" }}>Вывод</div>
          <div style={{ width: 1, alignSelf: "stretch", background: "rgba(148,163,184,0.3)" }} />
          <div style={{ fontFamily: FONT_UI, fontSize: 25, lineHeight: 1.36, fontWeight: 600, color: COLORS.text }}>{scene.takeaway}</div>
        </div>
      ) : null}

      {scene.footnote ? (
        <div
          style={{
            position: "absolute",
            left: 98,
            top: 890,
            display: "flex",
            alignItems: "flex-start",
            gap: 12,
            fontSize: 21,
            lineHeight: 1.35,
            color: COLORS.muted,
            opacity: footnoteIn.opacity,
            transform: footnoteIn.transform,
          }}
        >
          <span style={{ color: "#FFC65C", fontWeight: 700 }}>→</span>
          <span style={{ fontFamily: FONT_UI, maxWidth: 1660 }}>{scene.footnote}</span>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
