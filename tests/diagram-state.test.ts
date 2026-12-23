import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDiagramFrame } from "../remotion/scenes/diagram/state.js";
import type { DiagramSceneT } from "../remotion/types.js";

const seg = (id: string, startFrame: number, durationFrames: number) => ({
  id,
  sceneId: "idea",
  text: "текст",
  audio: "audio/x.mp3",
  startFrame,
  durationFrames,
  words: [],
  captions: [],
});

function scene(overrides: Record<string, unknown>): DiagramSceneT {
  return {
    id: "idea",
    type: "diagram",
    title: "Idea",
    arrayLabel: "nums",
    startFrame: 0,
    durationFrames: 100,
    sectionLabel: "Идея",
    segments: [seg("s1", 0, 50), seg("s2", 50, 50)],
    states: [],
    ...overrides,
  } as DiagramSceneT;
}

test("resolveDiagramFrame during mode highlights new map keys and explicit focus", () => {
  const s = scene({
    states: [
      { atFrame: 0, map: [{ key: "1", value: "0" }] },
      { atFrame: 50, map: [{ key: "1", value: "0" }, { key: "2", value: "1", isNew: true }], focusVars: ["target"] },
    ],
  });
  const atStart = resolveDiagramFrame(s, 10);
  assert.equal(atStart.cur.atFrame, 0);
  assert.deepEqual(atStart.mapFocus, ["1"]);
  const atSecond = resolveDiagramFrame(s, 60);
  assert.equal(atSecond.cur.atFrame, 50);
  assert.deepEqual(atSecond.mapFocus, ["2"]);
  assert.deepEqual(atSecond.focusVarLabels, ["target"]);

  const explicit = scene({
    states: [
      { atFrame: 0, map: [{ key: "1", value: "0" }, { key: "2", value: "1" }], focusKeys: ["1"] },
    ],
  });
  assert.deepEqual(resolveDiagramFrame(explicit, 10).mapFocus, ["1"]);
});

test("resolveDiagramFrame after mode keeps previous map values and overlays next step focus/caption", () => {
  const s = scene({
    stateTiming: "after",
    states: [
      { atFrame: 0, map: [{ key: "1", value: "0" }], caption: "init" },
      { atFrame: 50, map: [{ key: "1", value: "0" }], caption: "prev" },
      {
        atFrame: 100,
        map: [{ key: "1", value: "0" }, { key: "2", value: "1", isNew: true }],
        focusKeys: ["1", "2"],
        vars: [{ label: "target", value: "6" }],
        caption: "next",
      },
    ],
  });
  const state = resolveDiagramFrame(s, 75);
  assert.equal(state.cur.atFrame, 50);
  assert.equal(state.curDisplay.map?.length, 1, "mutation must not appear during narration");
  assert.deepEqual(state.mapFocus, ["1"]);
  assert.equal(state.curDisplay.caption, "next");
  assert.deepEqual(state.curDisplay.vars, [{ label: "target", value: "6" }]);
});

test("resolveDiagramFrame selects active code lines from the latest group", () => {
  const s = scene({
    states: [{ atFrame: 0 }],
    code: {
      fileName: "Solution.java",
      tokens: [[{ content: "line1" }], [{ content: "line2" }], [{ content: "line3" }]],
      activeLines: [
        { from: 1, to: 2, atFrame: 0 },
        { from: 3, to: 3, atFrame: 50 },
      ],
    },
  });
  assert.deepEqual([...resolveDiagramFrame(s, 10).activeSet], [1, 2]);
  assert.deepEqual([...resolveDiagramFrame(s, 60).activeSet], [3]);
});
