import type { DiagramSceneT, DiagramStateT } from "../../types";

export type GridFocusCell = { row: number; col: number };

export type DiagramFrameState = {
  idx: number;
  cur: DiagramStateT;
  prev: DiagramStateT | null;
  afterMode: boolean;
  focusIndices: number[];
  focusVarLabels: string[];
  arrayFocus?: number[];
  mapFocus?: string[];
  setFocus?: string[];
  stackFocusTop: boolean;
  gridFocus?: GridFocusCell[];
  curDisplay: DiagramStateT;
  activeSet: Set<number>;
};

/**
 * Pure per-frame state resolution for a diagram scene: picks the active state, computes focus/highlights
 * for `during`/`after` timing, merges non-mutating overlay data, and selects active code lines.
 */
export function resolveDiagramFrame(scene: DiagramSceneT, frame: number): DiagramFrameState {
  let idx = 0;
  for (let i = 0; i < scene.states.length; i++) if (frame >= scene.states[i]!.atFrame) idx = i;
  const cur = scene.states[idx]!;
  const prev = idx > 0 ? scene.states[idx - 1]! : null;
  const afterMode = scene.stateTiming === "after";
  const linkedAfterMode = afterMode && scene.states.some((s) => s.linkedList !== undefined);
  const curHighlightIdx = cur.linkedList?.highlights?.map((h) => h.index) ?? [];
  const treeHighlightIdx = cur.tree?.highlights?.map((h) => h.index) ?? [];
  const prevHighlightSet = new Set(prev?.linkedList?.highlights?.map((h) => h.index) ?? []);
  const currentSegIdx = scene.segments.findIndex(
    (seg) => frame >= seg.startFrame && frame < seg.startFrame + seg.durationFrames,
  );
  const nextState = scene.states[idx + 1] ?? null;
  const focusVarLabels: string[] = [];
  let focusIndices: number[] = [];
  let arrayFocus: number[] | undefined;
  let mapFocus: string[] | undefined;
  let setFocus: string[] | undefined;
  let stackFocusTop = false;
  let gridFocus: GridFocusCell[] | undefined;
  let captionOverride = cur.caption;
  let displayState: DiagramStateT = cur;
  if (afterMode) {
    const stepState = currentSegIdx >= 1 && nextState ? nextState : null;
    const focusState = (stepState ?? cur)!;
    if (linkedAfterMode) {
      focusIndices = curHighlightIdx.filter((i) => !prevHighlightSet.has(i));
      // While the current narration describes the transition to the next state, keep the previous picture
      // (with source items highlighted red) but show the caption of the step being narrated.
      if (stepState?.caption !== undefined) captionOverride = stepState.caption;
      if (stepState) {
        const curVarLabels = new Set((cur.vars ?? []).map((v) => v.label));
        // Both compared list heads are discussed while merging: red-frame the head element of the compared
        // lists (single elements, not the whole list rows). The new result node is framed separately.
        const labels = cur.focusVars ?? stepState.focusVars ?? ["list1", "list2"];
        for (const label of labels) if (curVarLabels.has(label)) focusVarLabels.push(label);
      }
    } else {
      // "After" mode for arrays/maps/sets/stacks/grids: while the step is being narrated, keep the previous
      // collection values (the mutation has not happened yet) and only overlay the step's focus/vars/caption.
      // The resulting collection state appears when the narration segment ends.
      arrayFocus = focusState.array?.highlights?.map((h) => h.index) ?? [];
      stackFocusTop = Boolean(cur.stack && cur.stack.values.length > 0);
      gridFocus = focusState.grid?.highlights?.map((h) => ({ row: h.row, col: h.col })) ?? [];
      let mapDisplay = cur.map;
      if (cur.map !== undefined) {
        const nextByKey = new Map((focusState.map ?? []).map((e) => [e.key, e]));
        const present = new Set(cur.map.map((e) => e.key));
        mapDisplay = cur.map.map((e) => {
          const ne = nextByKey.get(e.key);
          return { ...e, isNew: false, ...(ne?.accent ? { accent: ne.accent } : {}) };
        });
        if (focusState.focusKeys?.length) {
          mapFocus = focusState.focusKeys.filter((k) => present.has(k));
        } else {
          const mapKeys = new Set<string>();
          for (const e of focusState.map ?? []) {
            if (present.has(e.key) && e.accent === "green") mapKeys.add(e.key);
          }
          for (const v of focusState.vars ?? []) {
            if (/^(complement|дополнение)$/i.test(v.label)) {
              const m = v.value.match(/(-?\d+)\s*$/);
              if (m && present.has(m[1]!)) mapKeys.add(m[1]!);
            }
          }
          mapFocus = [...mapKeys];
        }
        if (focusState.focusVars?.length) focusVarLabels.push(...focusState.focusVars);
      }
      let setDisplay = cur.set;
      if (cur.set !== undefined) {
        const highlights = (focusState.set?.highlights ?? []).filter((h) => h.index >= 0 && h.index < cur.set!.values.length);
        setDisplay = { ...cur.set, highlights };
        const setVals = new Set<string>();
        for (const h of highlights) {
          if (h.accent === "green") setVals.add(String(cur.set!.values[h.index]));
        }
        setFocus = [...setVals];
      }
      const arrayDisplay = cur.array
        ? {
            ...cur.array,
            highlights: focusState.array?.highlights ?? cur.array.highlights,
            pointers: focusState.array?.pointers ?? cur.array.pointers,
          }
        : undefined;
      const gridDisplay = cur.grid
        ? { ...cur.grid, highlights: focusState.grid?.highlights ?? cur.grid.highlights }
        : undefined;
      displayState = {
        ...cur,
        ...(arrayDisplay ? { array: arrayDisplay } : {}),
        ...(mapDisplay !== undefined ? { map: mapDisplay, mapTitle: cur.mapTitle ?? focusState.mapTitle } : {}),
        ...(setDisplay ? { set: setDisplay } : {}),
        ...(gridDisplay ? { grid: gridDisplay } : {}),
        vars: focusState.vars ?? cur.vars,
        caption: focusState.caption ?? cur.caption,
      };
      captionOverride = displayState.caption ?? cur.caption;
    }
  } else {
    // Default ("during"): highlight concrete elements of the current state that the narration discusses.
    arrayFocus = cur.array?.highlights?.map((h) => h.index) ?? [];
    focusIndices = cur.linkedList ? curHighlightIdx : treeHighlightIdx;
    if (cur.focusKeys?.length) {
      mapFocus = cur.focusKeys.filter((k) => (cur.map ?? []).some((e) => e.key === k));
    } else {
      const prevMapKeys = new Set((prev?.map ?? []).map((e) => e.key));
      const mapKeys = new Set<string>();
      for (const e of cur.map ?? []) if (e.isNew || !prevMapKeys.has(e.key)) mapKeys.add(e.key);
      for (const v of cur.vars ?? []) {
        if (/^(complement|дополнение)$/i.test(v.label)) {
          const m = v.value.match(/(-?\d+)\s*$/);
          if (m && (cur.map ?? []).some((e) => e.key === m[1]!)) mapKeys.add(m[1]!);
        }
      }
      mapFocus = [...mapKeys];
    }
    if (cur.focusVars?.length) focusVarLabels.push(...cur.focusVars);
    const prevSetVals = new Set((prev?.set?.values ?? []).map(String));
    const setVals = new Set<string>();
    for (const v of cur.set?.values ?? []) if (!prevSetVals.has(String(v))) setVals.add(String(v));
    for (const h of cur.set?.highlights ?? []) {
      if (h.isNew || h.accent === "green") {
        const v = cur.set?.values?.[h.index];
        if (v !== undefined) setVals.add(String(v));
      }
    }
    setFocus = [...setVals];
    stackFocusTop = Boolean(cur.stack && cur.stack.values.length > 0);
    gridFocus = cur.grid?.highlights?.map((h) => ({ row: h.row, col: h.col })) ?? [];
  }
  const curDisplay = captionOverride === displayState.caption ? displayState : { ...displayState, caption: captionOverride };

  // For code layout: which lines are highlighted, based on the latest activeLines group
  const activeSet = new Set<number>();
  if (scene.code) {
    let bestFrame = -1;
    for (const a of scene.code.activeLines) {
      if (a.atFrame <= frame) bestFrame = Math.max(bestFrame, a.atFrame);
    }
    if (bestFrame >= 0) {
      for (const a of scene.code.activeLines) {
        if (a.atFrame === bestFrame) {
          for (let l = a.from; l <= Math.min(a.to, scene.code.tokens.length); l++) activeSet.add(l);
        }
      }
    }
  }

  return {
    idx,
    cur,
    prev,
    afterMode,
    focusIndices,
    focusVarLabels,
    arrayFocus,
    mapFocus,
    setFocus,
    stackFocusTop,
    gridFocus,
    curDisplay,
    activeSet,
  };
}
