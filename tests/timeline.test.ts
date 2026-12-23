import { test } from "node:test";
import assert from "node:assert/strict";
import { autoTerminalLineFrames, AUTO_TERMINAL_LINE_STAGGER_FRAMES } from "../src/timeline/timing.js";
import { toSrt } from "../src/timeline/build.js";
import { stripTrailingPeriod } from "../remotion/format.js";

test("auto terminal lines cascade quickly and stay within narration", () => {
  const red = autoTerminalLineFrames(19, 7651, 8196);
  assert.equal(red.length, 19);
  assert.equal(red[0], 7651);
  assert.equal(red[red.length - 1], 7651 + 18 * AUTO_TERMINAL_LINE_STAGGER_FRAMES);
  assert.ok(red[red.length - 1]! <= 8196 - 18);

  const green = autoTerminalLineFrames(11, 11653, 12131);
  assert.equal(green[green.length - 1], 11653 + 10 * AUTO_TERMINAL_LINE_STAGGER_FRAMES);

  assert.deepEqual(autoTerminalLineFrames(0, 10, 100), []);
  assert.deepEqual(autoTerminalLineFrames(1, 10, 100), [10]);
  const capped = autoTerminalLineFrames(100, 0, 100);
  assert.equal(capped[capped.length - 1], 100 - 18);
});

test("stripTrailingPeriod removes sentence periods from captions", () => {
  assert.equal(stripTrailingPeriod("reversed = 1·10 + 2 = 12, x = 123."), "reversed = 1·10 + 2 = 12, x = 123");
  assert.equal(stripTrailingPeriod("условие ложно, выход."), "условие ложно, выход");
  assert.equal(stripTrailingPeriod("x == reversed / 10 → 12 == 12 → true."), "x == reversed / 10 → 12 == 12 → true");
  assert.equal(stripTrailingPeriod("без точки"), "без точки");
});

test("toSrt formats narration with word timings", () => {
  const srt = toSrt(
    [
      {
        id: "t1",
        sceneId: "title",
        text: "Добрый день!",
        audio: "audio/x.mp3",
        startFrame: 0,
        durationFrames: 60,
        words: [
          { text: "Добрый", startFrame: 5, endFrame: 20 },
          { text: "день!", startFrame: 21, endFrame: 50 },
        ],
        captions: [],
      } as never,
    ],
    30,
  );
  assert.match(srt, /^1\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\nДобрый день!\n$/);
});
