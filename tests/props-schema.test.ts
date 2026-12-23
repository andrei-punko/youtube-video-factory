import { test } from "node:test";
import assert from "node:assert/strict";
import { parseVideoProps } from "../src/props-schema.js";

function minimalProps() {
  return {
    fps: 30,
    width: 1920,
    height: 1080,
    totalFrames: 30,
    slug: "two-sum",
    title: "Two Sum",
    number: 1,
    difficulty: "Easy",
    tags: [],
    scenes: [
      {
        id: "title",
        type: "title",
        startFrame: 0,
        durationFrames: 30,
        sectionLabel: "Введение",
        chips: [],
        segments: [
          {
            id: "t1",
            sceneId: "title",
            text: "Добрый день!",
            audio: "audio/two-sum/t1.mp3",
            startFrame: 0,
            durationFrames: 30,
            words: [{ text: "Добрый", startFrame: 0, endFrame: 10 }],
            captions: [],
          },
        ],
      },
    ],
    narration: [],
  };
}

test("parseVideoProps accepts valid props with a title scene", () => {
  const props = minimalProps();
  assert.equal(parseVideoProps(props, "test").slug, "two-sum");
});

test("parseVideoProps rejects missing/unknown scene fields with a readable error", () => {
  const noScenes = { ...minimalProps(), scenes: [] };
  assert.throws(() => parseVideoProps(noScenes, "props.json"), /props\.json props\.json is invalid/);

  const badScene = minimalProps();
  (badScene.scenes[0] as Record<string, unknown>).type = "unknown";
  assert.throws(() => parseVideoProps(badScene, "p.json"), /scenes\.0/);

  const badSegment = minimalProps();
  delete (badSegment.scenes[0]!.segments[0] as Record<string, unknown>).audio;
  assert.throws(() => parseVideoProps(badSegment, "p.json"), /audio/);
});
