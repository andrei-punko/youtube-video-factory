import React from "react";
import { COLORS, FONT_MONO, FONT_UI, accent, appear, clamp01, progress } from "../../theme";
import type { Accent, DiagramStateT } from "../../types";
import { ArrayView } from "./ArrayView";
import { CaptionBand } from "./CaptionBand";
import { GridView } from "./GridView";
import { LinkedListView } from "./LinkedListView";
import { MapView } from "./MapView";
import { SetView } from "./SetView";
import { StackView } from "./StackView";
import { TreeView } from "./TreeView";
import { VarsPanel, VarsRow } from "./Vars";

export function StateBlocks({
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

// ---------- scene ----------
