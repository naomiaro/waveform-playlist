# A clip's source length has one owner — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every place that works out a clip's source length uses one order (buffer, declared `sourceDuration`, peaks), the arrangement stores that length on every clip it takes, and a MIDI clip that carries an `audioBuffer` is refused.

**Architecture:** One exported core function, `clipSourceDuration(clip)`, called by core's factory and `audioTrack`, and by engine's `_ingest`, `assertValidLoadedClipNumbers` and `splitClip`. `_ingest` always writes its result to `sourceDuration`, so inside the arrangement the field is a projection of the owner. `constrainBoundaryTrim` is not changed.

**Tech Stack:** TypeScript, vitest; packages `core`, `engine`.

**Spec:** `docs/specs/2026-12-05-clip-source-length-design.md`

## Global Constraints

- `null` is "not given" for every optional field: test with `!= null` / `??`, never `!== undefined` (maintainer).
- Messages from the arrangement start with `[waveform-playlist] Track "<id>", clip "<id>": `; the factory's start with its caller (`createClipFromSeconds: ` / `createClipFromTicks: `).
- A field nothing reads is a `TypeError`; a number out of range is a `RangeError` (#985, #1007).
- The arrangement's checks run before any change, so a throw leaves tracks, history, mixer and adapter as they were.
- Tests adapted from contributor PR #1104 go in a commit with `Co-authored-by: Ray Wong <135116870+rayw-lab@users.noreply.github.com>`.
- Format only the files you changed (`npx prettier --write <paths>`); each check is its own Bash call.

## Review Focus

1. `sourceDuration: null` beside a buffer: the buffer's length is stored, nothing thrown (Task 2, test "a null sourceDuration beside a buffer").
2. `audioBuffer: null` on a MIDI clip: not refused (Tasks 1 and 2, "a null audioBuffer on a MIDI clip is not given").
3. A clip with peaks and no buffer (the MediaElement shape) and a declared `sourceDuration` shorter than the peaks: the declared length is kept (Task 2, "without a buffer the declared length is kept").
4. Undo after an edit of a clip whose declared length was replaced: the replaced (buffer) length comes back, and the restored track is accepted again by `setTracks` (Task 2, "undo restores the buffer's length").
5. A refused MIDI clip through `addClip`: nothing changes and no undo step is added (Task 2, "addClip of a MIDI clip with a buffer changes nothing").

---

### Task 1: core — `clipSourceDuration`, used by the factory and `audioTrack`; the factory refuses a MIDI clip with a buffer

**Files:**
- Modify: `packages/core/src/clipTime.ts` (add the function beside `clipRunsPastSource`; `index.ts` already `export *`s this file)
- Modify: `packages/core/src/types/clip.ts` (`buildClip`, ~line 433; JSDoc of `CreateClipOptionsSeconds.sourceDuration` and `createClipFromSeconds`)
- Modify: `packages/core/src/audioTrack.ts:143`
- Test: `packages/core/src/__tests__/clipSourceDuration.test.ts` (new)

**Interfaces:**
- Produces: `clipSourceDuration(clip: { audioBuffer?: { duration: number } | null; sourceDuration?: number | null; waveformData?: { duration: number } | null }): number | undefined` — the first of `audioBuffer.duration`, `sourceDuration`, `waveformData.duration` whose holder is given (`!= null`), returned as it is (no finite check); `undefined` when none is given.

- [ ] **Step 1: Write the failing tests** in `clipSourceDuration.test.ts`:

```ts
const buffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
const peaks = { duration: 4, sample_rate: 48000 } as WaveformDataObject;

it('the buffer, else the declared length, else the peaks', () => {
  expect(clipSourceDuration({ audioBuffer: buffer, sourceDuration: 10, waveformData: peaks })).toBe(3);
  expect(clipSourceDuration({ audioBuffer: buffer, sourceDuration: 2 })).toBe(3);
  expect(clipSourceDuration({ sourceDuration: 10, waveformData: peaks })).toBe(10);
  expect(clipSourceDuration({ waveformData: peaks })).toBe(4);
  expect(clipSourceDuration({})).toBeUndefined();
});
it('null is not given', () => {
  expect(clipSourceDuration({ audioBuffer: null, sourceDuration: null, waveformData: peaks })).toBe(4);
});
it('the factory stores the buffer length over a declared one', () => {
  expect(createClipFromSeconds({ start: 0, audioBuffer: buffer, sourceDuration: 10 }).sourceDuration).toBe(3);
});
it.each(['createClipFromSeconds', 'createClipFromTicks'])('%s refuses a MIDI clip with an audioBuffer', (caller) => {
  // createClipFromTicks with { startTick: 0, bpm: 120, ppqn: 960 }
  // expect TypeError with message `${caller}: a MIDI clip takes no audioBuffer; its notes are its source`
});
it('a null audioBuffer on a MIDI clip is not given', () => {
  // createClipFromSeconds({ start: 0, sourceDuration: 4, midiNotes: [], audioBuffer: null as never }) does not throw; sourceDuration 4
});
it('audioTrack takes the buffer length over the peaks', () => {
  // audioTrack({ audioBuffer: buffer, waveformData: peaks, name: 'A' }).clips[0].sourceDuration === 3
});
```

- [ ] **Step 2: Run** `(cd packages/core && npx vitest run src/__tests__/clipSourceDuration.test.ts)` — Expected: FAIL (`clipSourceDuration` is not exported; no MIDI refusal).

- [ ] **Step 3: Implement.** Add `clipSourceDuration` to `clipTime.ts`. In `buildClip`, before the source length is read: `if (midiNotes != null && audioBuffer != null) throw new TypeError(\`${caller}: a MIDI clip takes no audioBuffer; its notes are its source\`)`; then `const sourceDuration = clipSourceDuration({ audioBuffer, sourceDuration: options.sourceDuration, waveformData })`. In `audioTrack.ts:143`: `clipSourceDuration({ audioBuffer, waveformData }) ?? 0`. JSDoc: `sourceDuration` option "ignored when `audioBuffer` is given (the buffer is the source)"; `createClipFromSeconds` gets `@throws TypeError for a MIDI clip (midiNotes) given an audioBuffer`.

- [ ] **Step 4: Run** the new test file — Expected: PASS. Then `(cd packages/core && npx vitest run)` — Expected: all pass.

- [ ] **Step 5: Mutation check** (skill `mutation-testing`): swap the order inside `clipSourceDuration` (declared first) and remove the MIDI throw, one at a time; each must turn a test red. Restore.

- [ ] **Step 6: Commit** `feat(core)!: one order for a clip's source length; a MIDI clip takes no audioBuffer (#1096)`.

### Task 2: engine — the arrangement stores and judges the owner's length; refuses a MIDI clip with a buffer

**Files:**
- Modify: `packages/engine/src/arrangement/Arrangement.ts` (`sourceLengthOf` ~199, `_ingest` ~950)
- Modify: `packages/engine/src/arrangement/validate.ts` (`assertValidLoadedClipNumbers` ~214-224)
- Modify: `packages/engine/src/operations/clipOperations.ts:224` (`splitClip`)
- Test: `packages/engine/src/__tests__/clipPastSource.test.ts`

**Interfaces:**
- Consumes: `clipSourceDuration` from Task 1 (rebuild core first: `pnpm --filter @waveform-playlist/core build`).

- [ ] **Step 1: Change the tests that pin the old order** in `clipPastSource.test.ts`:
  - "reads the source as the arrangement will hold it: sourceDuration, the audio, the peaks" → rename "…: the audio, sourceDuration, the peaks" and add: `pastSource({ offset: 2, audioBuffer })` (declared 10, buffer 3) throws `/past the end of the source \(3 s\)/`.
  - "a given sourceDuration is the length judged, as the arrangement keeps it over the audio" → "a declared length beside a buffer is replaced by the buffer's": `pastSource({ offset: 0, duration: 2, audioBuffer })` is taken, held `sourceDuration` is 3; with `sourceDuration: 2` and `duration: 1` it is also 3.
  - "a clip given a sourceDuration longer than its buffer can be split, as before" → "the halves of a split carry the buffer's length": offset 0, duration 3, split at 1 → `[[0, 1, 3], [1, 2, 3]]`.

- [ ] **Step 2: Add the tests** (the first three adapted from #1104):
  - "a right trim stops at the end of the buffer when the declared length is longer": offset 0.5, duration 1, buffer 3, declared 10; `trimClip('t','c','right',6)` → `offset + duration === 3`, `sourceDuration === 3`; `constrainTrimDelta('t','c','right',6) === 1.5`.
  - "a right trim reaches the end of the buffer when the declared length is shorter": declared 2, buffer 3 → `offset + duration === 3`.
  - "a MIDI clip with an audioBuffer is refused on every way in": `createArrangement`, `setTracks`, `addTrack`, `updateTrack`, `addClip` each throw `TypeError` with `[waveform-playlist] Track "t", clip "c": a MIDI clip takes no audioBuffer; its notes are its source`, on a `kind: 'midi'` track.
  - "addClip of a MIDI clip with a buffer changes nothing": tracks and `canUndo` unchanged after the throw.
  - "a null audioBuffer on a MIDI clip is not given": taken.
  - "a null sourceDuration beside a buffer": taken, stored 3.
  - "without a buffer the declared length is kept": peaks 4, declared 3, offset 0, duration 2 → stored 3.
  - "undo restores the buffer's length": declared 10 / buffer 3, trim right −0.5, `undo()` → held `sourceDuration` 3; `setTracks(getTracks())` does not throw.
  - "random edits of clips declared longer than their buffer never run past the buffer" (#1096's probe): copy the seeded test's loop with `audioBuffer: { duration: s, sampleRate: 48000, length: Math.round(s * 48000) }` and `sourceDuration: s + 2` set after the factory (`{ ...createClipFromSeconds(...), sourceDuration: s + 2 }`), seeds 1–200, 60 steps; assert `clipRunsPastSource(c, c.audioBuffer!.duration) === false` after each step.

- [ ] **Step 3: Run** `(cd packages/engine && npx vitest run src/__tests__/clipPastSource.test.ts)` — Expected: the changed and new tests FAIL, the rest pass.

- [ ] **Step 4: Implement.**
  - `validate.ts`: before the past-source check, `if (clip.midiNotes != null && clip.audioBuffer != null)` throw the `TypeError` above; the source becomes `clipSourceDuration(clip)`. Update the JSDoc and comment ("the buffer's, else sourceDuration, else the peaks'").
  - `Arrangement.ts`: `sourceLengthOf(clip)` returns `clipSourceDuration(clip)` when it is a finite number, else `clipTimeSeconds(clipSourceEndUnits(clip))`; `_ingest` stores `sourceDuration: sourceLengthOf(clip)` always. Update both comments.
  - `clipOperations.ts:224`: `sourceDuration: clipSourceDuration(clip)`.

- [ ] **Step 5: Run** the file, then `(cd packages/engine && npx vitest run)` — Expected: all pass.

- [ ] **Step 6: Mutation check:** restore `clip.sourceDuration ??` in `_ingest`; restore the old order in `validate.ts`; remove the MIDI throw; each must turn a test red. Restore.

- [ ] **Step 7: Commit** `fix(engine)!: the arrangement stores and judges the buffer's length (#1096)` with the `Co-authored-by` line for the contributor.

### Task 3: the other packages' suites

**Files:** whatever test builds the refused states (candidates from the spec's grep: `browser` `derivePeaks`/`derivedPeaksAndDuration`, `dawcore` `daw-editor-midi`/`clip-peak-sync`, `playout` `TonePlayoutAdapter`, `transport`, `recording`).

- [ ] **Step 1:** `pnpm --filter @waveform-playlist/core build` and `pnpm --filter @waveform-playlist/engine build`.
- [ ] **Step 2:** Run each package's suite on its own call (`browser`, `dawcore`, `playout`, `transport`, `recording`, `annotations`, `spectrogram`, `ui-components`, `dawcore-midi`), output to a scratch log. Expected: pass.
- [ ] **Step 3:** For each failure, read it: a test that builds a MIDI clip with a buffer, or a declared length that disagrees with its buffer, through the factory or an arrangement, is changed to build the valid clip, unless the test is about that state (then it asserts the refusal). Any other failure is a finding: stop and report it.
- [ ] **Step 4:** `pnpm typecheck`, then `pnpm -w lint` (0 errors; no new warnings in changed files).
- [ ] **Step 5: Commit** `test: build valid clips where a test held a disagreeing source length (#1096)` (only if Step 3 changed files).

### Task 4: docs and changesets

**Files:**
- Modify: `website/docs/llm-reference.md` (`AudioClip.sourceDuration` comment; `CreateClipOptions.sourceDuration`; add `clipSourceDuration` where `clipRunsPastSource` is listed)
- Modify: `packages/engine/README.md`, `website/docs/framework-agnostic/engine.md` (where they state a right trim's bound and what the arrangement refuses)
- Modify: `packages/core/README.md` if it states the order
- Modify: `packages/engine/CLAUDE.md` (validation paragraph: "the length read from `sourceDuration`, else the buffer's, else the peaks', which is what `_ingest` keeps" → the new order, and `_ingest` always stores it; the MIDI refusal in the list of `TypeError`s)
- Modify: `website/docs/react/upgrading.md` (two entries, each with a Find pattern and a before/after: the factory refuses a MIDI clip with an `audioBuffer`; a clip's source length is its buffer's, so a hand-built clip whose `sourceDuration` (on `main`: `sourceDurationSamples`) is shorter than its buffer no longer limits a right trim, and nothing replaces that limit (maintainer's ruling (a), 2026-12-05))
- Modify: `.changeset/clip-past-source.md` (the length's order sentence)
- Create: `.changeset/clip-source-length-one-owner.md` (`'@waveform-playlist/core': major`, `'@waveform-playlist/engine': major`)

- [ ] **Step 1:** Grep for every sentence that states the old order or the old trim bound: `grep -rnE "sourceDuration, else|else (its|the) buffer|bound of a trim|kept over the audio" website/docs packages/*/README.md packages/*/CLAUDE.md packages/*/notes .changeset`. Rewrite each, checked against the source line.
- [ ] **Step 2:** Write the new changeset: what an app sees (rows of the spec's table that change), the factory's MIDI refusal, `clipSourceDuration`.
- [ ] **Step 3:** `pnpm --filter website build` — Expected: success (CSS calc warnings are pre-existing).
- [ ] **Step 4:** `npx prettier --check` on each changed Markdown file that was prettier-clean before (check at its path; `PROJECT_STRUCTURE.md` is not touched).
- [ ] **Step 5: Commit** `docs: one owner of a clip's source length (#1096)`.
