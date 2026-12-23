import type React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT_MONO, FONT_UI, appear, clamp01 } from "../theme";
import { Kicker, WindowFrame } from "../components";
import type { DiagramSceneT } from "../types";
import { CodePanel } from "./diagram/CodePanel";
import { StateBlocks } from "./diagram/StateBlocks";
import { resolveDiagramFrame } from "./diagram/state";

export const DiagramScene: React.FC<{ scene: DiagramSceneT; frame: number }> = ({ scene, frame }) => {
  const isCode = Boolean(scene.code);
  const layout: "theory" | "walkthrough" = isCode ? "walkthrough" : "theory";
  const hasMap = scene.states.some((s) => s.map !== undefined || s.mapTitle !== undefined);
  const hasSet = scene.states.some((s) => s.set !== undefined);
  const hasStack = scene.states.some((s) => s.stack !== undefined);
  const headIn = appear(frame, scene.startFrame + 2, { dur: 12, rise: 14 });
  const { cur, prev, afterMode, focusIndices, focusVarLabels, arrayFocus, mapFocus, setFocus, stackFocusTop, gridFocus, curDisplay, activeSet } =
    resolveDiagramFrame(scene, frame);
  const t = prev && !afterMode ? clamp01((frame - cur.atFrame) / 8) : 1;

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

export { ArrayView } from "./diagram/ArrayView";
export { MapView } from "./diagram/MapView";
export const DIAGRAM_FONT_UI = FONT_UI;
