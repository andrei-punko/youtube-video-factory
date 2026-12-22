# Rules and conventions

Rules accumulated after reviews and video walkthroughs. They are also included in `docs/AUTHORING.md` and in the generator prompt (`authorPrompt` in `src/generate/opencode.ts`).

## Tests

There is no fixed number of `@Test` methods — neither “exactly 6” nor “not 6”. Cover every example from the statement, meaningful edge cases from the constraints, and if `Solution.java` contains a guard or an exception branch and the method's cyclomatic complexity allows testing it, cover that guard too (`assertThrows`, etc.). Do not add artificial guards or tests just to reach a count. Tasks currently have 5 to 10 tests — that is a consequence of the examples, edge cases, and guards, not a target.

## Visuals, timing, and tracing

- **Red focus frame.** Highlights the active theory card, the active solution plan item, and concrete diagram elements: array cells, a `HashMap` entry, a `HashSet` element, the stack top, grid cells, linked-list heads and new nodes, and tree nodes.
- **Timing.** The picture does not change before speech. For scenes with collection changes (`set`, `map`, `stack`, `linkedList`) in `idea`/`walkthrough`, `stateTiming: "after"` is enabled: during a narration segment the previous collection state is shown with a red frame on the element being discussed, and the resulting change (`add`/`put`/`push`/`pop`/new node) appears only after speech ends. “Check → change” steps are split into separate segments and states (for example, in `valid-parentheses`: “the top matches” → “pop the top”). In `tests` and `solution`, code is typed ahead by ~0.5 s and at an accelerated pace.
- **Tracing.** Active code lines switch sequentially by sentence within a narration segment.
- **RED.** Shows a `Solution.java · TDD stub` panel with `throw new UnsupportedOperationException("not implemented yet")` and the line highlighted in red; `red1` explains this.
- **Helper methods.** If tests use `build`, `toArray`, or similar helpers, mention them in the first narration segment of the `tests` scene.
- **Result pause.** After the algorithm explanation ends, the final state stays on screen for ~2.2 s.

## Text, audio, and descriptions

- **Text.** Say “hash table” rather than an unnamed “table”; `statement` covers every example; `idea` and `walkthrough` use a non-trivial example; in `valid-parentheses`, the stack explanation avoids a plates analogy.
- **Pronunciation.** Terms, stress, and Latin words are handled automatically by the `ttsPronounce()` dictionary (see [`docs/VOICE.md`](VOICE.md#pronunciation-tts-dictionary) for details). Numbers are written out as words with the correct gender and case.
- **Audio master.** After a full render, two-pass loudnorm is applied to −16 LUFS / TP ≤ −1.5 dBTP: video is not re-encoded, audio is AAC 192k 48k stereo, `+faststart`.
- **Subtitles and descriptions.** `description.md` and `subtitles.srt` are generated from the current props: accurate durations, neutral chapter titles, and relative file links.
