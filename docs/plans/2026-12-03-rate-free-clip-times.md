# Rate-Free Clip Times Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A clip holds its times in seconds (and its start also in ticks), with no sample count and no sample rate, so that every player, export and view reads the same numbers (#1059) and an arrangement means the same on every machine (part 1 of 2 for #913).

**Architecture:** Core gets one comparison rule (a fixed grid of 282,240,000 units per second) and two named derivations of sample counts (timeline, source). `AudioClip` takes the field names `LoadingClip` already has. The engine's edits and checks work in seconds through the grid. Players and exports pass the clip's seconds to Web Audio. Views derive timeline samples at their own rate for pixel math.

**Tech Stack:** TypeScript, pnpm workspace, tsup, vitest, Lit (dawcore), React 19 (browser), Playwright (e2e).

**Spec:** `docs/specs/2026-12-03-rate-free-clip-times-design.md`. Read it first; this plan does not repeat its reasons.

## Global Constraints

- Worktree `/Users/naomiaro/Code/waveform-playlist-913`, branch `feat/913-rate-free-clip-times`. One PR; it closes #1059 and its text says "Part 1 of 2 for #913" with no closing keyword next to #913.
- Removed from `AudioClip`: `startSample`, `durationSamples`, `offsetSamples`, `sourceDurationSamples`, `sampleRate`. No old name is kept beside a new one, and no guard or throwing getter for an old name.
- New fields: `start`, `duration`, `offset`, `sourceDuration`, all seconds. `startTick` is unchanged.
- `CLIP_TIME_UNITS_PER_SECOND = 282_240_000`. Every comparison of clip times goes through `clipTimeUnits`. A clip's end is `clipTimeUnits(start) + clipTimeUnits(duration)`, never `clipTimeUnits(start + duration)`.
- An edit computes in units and stores `units / CLIP_TIME_UNITS_PER_SECOND`. A value the caller gave is stored as given.
- `null` and `undefined` are "not given" for an optional number (`!= null` checks).
- The minimum length after a trim or a split is 0.1 s from one constant; a clip is valid with a duration of one unit or more.
- No reader divides a clip time by a rate except through `clipTimelineSamples` or `clipSourceSamples`.
- Workspace packages resolve through `dist`: after changing a package, `pnpm --filter <pkg> build` before running a downstream package's typecheck or tests.
- Every check is its own Bash call. `pnpm lint` from the root before each commit that touches `packages/*/src`. Format changed files only.
- Port 3000 is checked before any `pnpm build` or Playwright run; a server of our own runs on 3077 and every Playwright command gets `PORT=3077`.
- The spec and this plan are `git rm`'d before the PR merges.

## Review Focus

1. **A plain-JavaScript clip in the old shape with `src`, peaks and no audio** is read as a loading clip at start 0 and its audio is fetched. Expected: exactly that, no throw, and the upgrade guide says so. Test in Task 2.
2. **A clip whose `src` was a label, not a URL, with peaks and no audio** (loaded before, loading now): the fetch fails. Expected: the clip stays, its peaks stay drawn, its source shows failed, `retry` works. Test in Task 3.
3. **Clip times that are not whole samples at any rate** (`start: 1 / 3`, a duration typed by hand): touching clips are accepted, and both derivations give touching spans at 44100 and 48000. Tests in Tasks 1 and 3.
4. **A buffer at another rate than the context** (48000 on 44100): a left trim and a split move the source window by the same seconds as the timeline, and playback, both exports and `editor.tracks` agree. Tests in Tasks 3, 4, 5, 6.
5. **A tempo change with clips shared between undo states**: a clip whose start is already right keeps its object (compared in units, not with `===` on a recomputed double), so states go on sharing it. Test in Task 3.

---

### Task 0: Run #1059 before the fix

**Files:**
- Create: `e2e/dawcore-export-clip-rate.spec.ts` (area tags `webcomponents`, `export`; load the skills `e2e-playwright` and `browser-probes` first)

- [ ] **Step 1: Write the spec.** On `examples/dawcore-native` build, in the page: an `AudioContext({ sampleRate: 44100 })` adapter; one clip with a 48000 Hz `AudioBuffer` of 1.0 samples, 1 s long, placed 4 s in (a whole tick at 120 bpm), handed to the arrangement as a loaded clip. Measure (a) the first non-zero sample of `editor.exportAudio()` and (b) the first non-zero sample of an offline render of the native player (`browser-probes`, "A gain envelope is read exactly from a buffer of 1.0"). Assert both starts are 4 s within 1 ms.
- [ ] **Step 2: Run it on the branch as it is.** `PORT=3077 E2E_AREA=export pnpm test -- dawcore-export-clip-rate`. Expected: FAIL, with the export about 0.33 s early (4 × 44100 / 48000 = 3.675 s). Write the two measured numbers into the PR notes. If it passes, stop and report: #1059's premise is wrong.
- [ ] **Step 3: Commit** the spec marked `test.fail()` with a comment naming Task 5, which removes the mark.

### Task 1: Core, the time grid

**Files:**
- Create: `packages/core/src/clipTime.ts`, `packages/core/src/__tests__/clipTime.test.ts`
- Modify: `packages/core/src/index.ts` (export the module)

**Interfaces, produces:**

```ts
export const CLIP_TIME_UNITS_PER_SECOND = 282_240_000;
export const MIN_CLIP_DURATION_SECONDS = 0.1;
export function clipTimeUnits(seconds: number): number;      // Math.round(seconds * UNITS)
export function clipTimeSeconds(units: number): number;      // units / UNITS
export function clipEndUnits(clip: { start: number; duration: number }): number;
export function clipTimelineSamples(
  clip: { start: number; duration: number }, rate: number
): { startSample: number; durationSamples: number };
export function clipSourceSamples(
  clip: { offset: number; duration: number }, rate: number
): { offsetSamples: number; durationSamples: number };
```

A sample from units is `Math.round(units / (CLIP_TIME_UNITS_PER_SECOND / rate))`; each derivation rounds both ends and subtracts.

- [ ] **Step 1: Write the failing tests.**
  - `clipTimeUnits(0.1) + clipTimeUnits(0.2) === clipTimeUnits(0.3)`.
  - For each rate of 8000, 11025, 22050, 32000, 44100, 48000, 88200, 96000, 192000 and sample `s` of 0, 1, 12345, 480000001: `clipTimelineSamples({ start: s / rate, duration: 1 }, rate).startSample === s`.
  - `clipTimeUnits(clipTimeSeconds(k)) === k` for `k` of 1, 2 ** 40, 2 ** 52.
  - The fuzz of the design (seeded LCG; 60 random splits, boundary trims and moves on 500 tracks, edits computed in units; times entered at 48000, 44100, 47999 and as arbitrary doubles): for every boundary `clipEndUnits(a) === clipTimeUnits(b.start)`, and the two clips' timeline spans touch at 44100, 48000, 96000 and 47999.
  - `clipSourceSamples({ offset: 0.5, duration: 1 }, 48000)` is `{ offsetSamples: 24000, durationSamples: 48000 }`.
- [ ] **Step 2:** `(cd packages/core && npx vitest run src/__tests__/clipTime.test.ts)`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the module.**
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): one grid for comparing clip times`.

### Task 2: Core, the clip's shape

**Files:**
- Modify: `packages/core/src/types/clip.ts`, `clipTimeHelpers.ts`, `loadingClipSpan.ts`, `utils/carveClipRange.ts`, `utils/conversions.ts`, `audioTrack.ts`, their tests in `src/__tests__/`, `packages/core/README.md`, `packages/core/CLAUDE.md`

**Interfaces, consumes:** Task 1. **Produces:**

```ts
interface AudioClip { id; audioBuffer?; start: number; startTick?: number; duration: number;
  offset: number; sourceDuration: number; /* the other fields unchanged */ }
function isLoadingClip(clip): clip is LoadingClip;  // src != null && audioBuffer == null && midiNotes == null
interface CreateClipOptionsSeconds { start: number; duration?: number; offset?: number;
  sourceDuration?: number; /* no startTime, no sampleRate; the rest unchanged */ }
interface CreateClipOptionsTicks { startTick: number; duration?: number; offset?: number;
  sourceDuration?: number; /* no …Samples, no sampleRate; the rest unchanged */ }
interface LoadingClipSpan { start: number; end: number | null }
function loadingClipSpan(clip: LoadingClip): LoadingClipSpan | null;
function carveClipRange(clips, rangeStart: number, rangeEnd: number);       // seconds
function carveTrackClipRange(clips, rangeStart: number, rangeEnd: number);  // seconds
```

Removed: `createClip`, `CreateClipOptions`, `getClipsInRange`, `getClipsAtSample`, `clipsOverlap`, `sortClipsByTime`, `findGaps`, `Gap`, `createTimeline`, `Timeline` (if `createTimeline` was its only reader), `clipStartTime`, `clipEndTime`, `clipOffsetTime`, `clipDurationTime`, `durationSamplesFromSeconds`. `clipPixelWidth` stays. A carve's tail id becomes `` `${id}-carve-${clipTimeUnits(rangeEnd)}` ``. `sourceDuration` of a clip with a buffer is `audioBuffer.duration`; with peaks only, `waveformData.duration`.

- [ ] **Step 1: Rewrite the tests for the new shape first**, and add:
  - `isLoadingClip`: `{ src, waveformData }` → true; `{ src, audioBuffer }` → false; `{ waveformData, start: 0, duration: 1, offset: 0 }` (no `src`) → false; `{ src, midiNotes: [] }` → false.
  - Review Focus 1: `isLoadingClip({ id, src: 'a.mp3', waveformData, startSample: 96000, durationSamples: 48000, sampleRate: 48000, sourceDurationSamples: 48000 })` is true.
  - `createClipFromSeconds({ audioBuffer /* 48000 Hz, 2 s */, start: 1 / 3 })` gives `start: 1 / 3`, `duration: 2`, `offset: 0`, `sourceDuration: 2`, and no `sampleRate` key.
  - `loadingClipSpan({ id, src, start: 0.1, duration: 0.2 })` is `{ start: 0.1, end: … }` with `clipTimeUnits(end) === clipTimeUnits(0.3)`.
  - Carving `[1, 2]` out of a clip `{ start: 0, duration: 3, offset: 0.5 }` leaves `{ start: 0, duration: 1, offset: 0.5 }` and `{ start: 2, duration: 1, offset: 2.5 }`.
- [ ] **Step 2:** `(cd packages/core && npx vitest run)`. Expected: FAIL.
- [ ] **Step 3: Implement.** Count the readers of each removed name with `git grep -l -w` before deleting it (control: a name known to have readers).
- [ ] **Step 4:** `(cd packages/core && npx vitest run)`, then `pnpm --filter @waveform-playlist/core build`. Expected: both pass. Downstream packages do not compile until their tasks.
- [ ] **Step 5: Commit** `feat(core)!: clip times in seconds`.

### Task 3: Engine

**Files:**
- Modify: `packages/engine/src/operations/clipOperations.ts`, `operations/timelineOperations.ts`, `arrangement/clipEdits.ts`, `arrangement/Arrangement.ts`, `arrangement/types.ts`, `arrangement/resolveLoadingClip.ts`, `arrangement/sources.ts`, `arrangement/ticks.ts`, `arrangement/validate.ts`, `EditorEngine.ts`, `types.ts`, the tests in `src/__tests__/`, `packages/engine/README.md`, `packages/engine/CLAUDE.md`

**Interfaces, consumes:** Tasks 1 and 2. **Produces:**

```ts
interface ClipSpan { readonly id: string; readonly start: number; readonly duration: number }
function trackClipSpans(clips: readonly (AudioClip | LoadingClip)[]): ClipSpan[];
function constrainClipDrag(clip, delta: number, sortedClips, clipIndex): number;
function constrainBoundaryTrim(clip, delta: number, boundary, sortedClips, clipIndex, minDuration: number): number;
function splitClip(clip, at: number);                                  // return shape as today
function canSplitAt(clip, at: number, minDuration: number): boolean;
function findClipOverlap(clips);                                       // no rate
interface ClipBounds { start: number; duration: number; offset: number; sourceDuration: number }
// Arrangement and EditorEngine
moveClip(trackId, clipId, delta: number): number;
trimClip(trackId, clipId, boundary: 'left' | 'right', delta: number): void;
splitClip(trackId, clipId, at: number): void;
constrainTrimDelta(trackId, clipId, boundary, delta: number): number;
getClipBounds(trackId, clipId): ClipBounds | null;
```

`calculateSplitPoint(splitSample, samplesPerPixel)` stays: it snaps a view's sample to a pixel. `recomputeStartSamples` becomes `recomputeStarts`. `ArrangementTimeBase` keeps `sampleRate` only if a reader is left; otherwise it goes.

- [ ] **Step 1: Move the existing tests to seconds, and add:**
  - Review Focus 3: `setTracks` accepts `[{ start: 0.1, duration: 0.2 }, { start: 0.3, duration: 1 }]` on one track; refuses `{ start: 0.3 - 1e-6, … }` as the second with the overlap error.
  - `findClipOverlap` gives the same answer for the same clips whether or not an engine at 44100 or 48000 is attached.
  - Review Focus 4: a clip with a 48000 Hz buffer on an engine at 44100; `trimClip(…, 'left', 0.5)` gives `start + 0.5`, `offset + 0.5`, `duration - 0.5`; `splitClip(…, at)` gives a right half whose `offset` is the left's `offset + (at - start)`.
  - `moveClip(…, 1 / 3)` returns `1 / 3` within one unit and stores a start of `clipTimeSeconds(clipTimeUnits(old) + clipTimeUnits(1 / 3))`.
  - A trim cannot leave less than `MIN_CLIP_DURATION_SECONDS`, with and without an engine.
  - `resolveLoadingClip({ start: 1 / 3, offset: 0.25 }, buffer /* 44100 Hz, 2 s */)` gives `start: 1 / 3`, `offset: 0.25`, `duration: 1.75`, `sourceDuration: 2`; a duration past the audio is cut with the existing warning.
  - Review Focus 2: a clip `{ src: 'label', waveformData }` with a `loadSource` that rejects: the clip is still in `getTracks()` with its peaks, `sources` shows it failed, `retry('label')` starts a load.
  - A loaded clip that carries `src` and `audioBuffer` is still provided to the loader and not fetched.
  - Review Focus 5: after `setTempo` to the same placement (ticks unchanged, tempo unchanged or a clip at tick 0), the clip object and its track object are the ones from before, and an undo state still shares them.
  - After a tempo change a clip's `start` equals the time base's seconds at its tick, with no sample rounding (`start * 48000` is not an integer for a tick chosen so).
  - A clip in the old shape with an `audioBuffer` and no `start` is refused with the number check's `TypeError` naming `start`.
- [ ] **Step 2:** `(cd packages/engine && npx vitest run)` with output to a file. Expected: FAIL.
- [ ] **Step 3: Implement**, operations first, then `clipEdits`, `validate`, `resolveLoadingClip` and `sources` (the `cuts` Map is keyed by units), `ticks`, `Arrangement`, `EditorEngine`. Keep every assertion ahead of any mutation. After each removal, grep the tests for the removed name.
- [ ] **Step 4:** `(cd packages/engine && npx vitest run)`, then `pnpm --filter @waveform-playlist/engine build`. Expected: pass.
- [ ] **Step 5: Commit** `feat(engine)!: edits and checks in seconds`.

### Task 4: Players (transport, playout)

**Files:**
- Modify: `packages/transport/src/audio/clip-player.ts`, `src/__tests__/clip-player.test.ts`, `packages/transport/README.md`, `packages/transport/CLAUDE.md`, `packages/playout/src/TonePlayoutAdapter.ts` and its tests

**Interfaces, produces:** `ClipEvent` with `start`, `offset`, `duration`, `fadeInDuration`, `fadeOutDuration`, `clipElapsed?`, `clipDuration?` in seconds, replacing the seven `…Samples` fields. The tick is `clip.startTick`, else the tempo map's tick at `clip.start`. The loop end stays a timeline sample count on the transport and is compared in seconds.

- [ ] **Step 1: Tests.** Move the existing ones, and add (Review Focus 4): a clip with a 48000 Hz buffer on a 44100 Hz timeline, `offset: 0.5`, `duration: 1`: the source is started with offset 0.5 and duration 1; a seek 0.25 s into the clip starts it with offset 0.75 and duration 0.75; a loop end 0.4 s into the clip gives duration 0.4. The Tone adapter passes `startTime`, `duration` and `offset` equal to the clip's `start` (minus the track start), `duration` and `offset`.
- [ ] **Step 2:** Run both packages' suites. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run both suites and build both packages. Expected: pass.
- [ ] **Step 5: Commit** `feat(transport,playout): schedule clips from their seconds`.

### Task 5: dawcore and dawcore-midi

**Files:**
- Modify: `packages/dawcore/src/interactions/export-audio.ts`, `arrangement-view.ts`, `clip-pointer-handler.ts`, `drag-watch.ts`, `split-handler.ts`, `track-entry.ts`, `recording-clip.ts`, `clip-peak-sync.ts`, `controllers/recording-controller.ts`, `events.ts`, `elements/daw-editor.ts`, `workers/peakPipeline.ts`; `packages/dawcore-midi/src/loadMidiTracks.ts`; their tests; `packages/dawcore/COMPONENTS.md`, `packages/dawcore/CLAUDE.md` and notes; `docs/specs/web-components-migration.md`; `e2e/dawcore-export-clip-rate.spec.ts`, `e2e/dawcore-arrangement.spec.ts`, `e2e/dawcore-drag-undo-escape.spec.ts`

**Interfaces, produces:**

```ts
interface DawClipMoveDetail { clipId; trackId; delta: number }              // seconds
interface DawClipTrimDetail { clipId; trackId; boundary; delta: number }    // seconds
interface DawRecordingCompleteDetail { trackId; audioBuffer; start: number; duration: number; offset: number }
interface RecordingOptions { start?: number /* replaces startSample */ }
function buildMidiClip(clipDesc: ClipDescriptor): AudioClip;                // no rate
// loadMidiTracks: the sampleRate option and MidiTrackShape.sampleRate are removed
```

`editor.reextractClipPeaks(clipId, offsetSamples, durationSamples)` keeps buffer samples; its doc comment says so. Peaks and the recording buffer slice use `clipSourceSamples(clip, buffer.sampleRate)`; pixel positions use `clipTimelineSamples(clip, effectiveSampleRate)`.

- [ ] **Step 1: Tests.** Move the existing ones, and add:
  - `exportAudioImpl` with a clip `{ start: 4, offset: 0.5, duration: 1 }` whose buffer is 48000 Hz on a host at 44100: `source.start(4, 0.5, 1)`.
  - `clipSeconds` / `editor.tracks` for the same clip reports `start: 4`.
  - `_applyClipUpdate` from `<daw-clip start="1.5">` stores `start: 1.5` whatever the buffer's rate.
  - The three events carry the new details; a recorded take's clip has `start` equal to the take's start time and `sourceDuration` equal to the buffer's duration.
  - A MIDI track enters an editor that has no adapter and keeps its times when an adapter at 44100 is set.
- [ ] **Step 2:** `(cd packages/dawcore && npx vitest run)` to a file. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the suites of both packages, build both. Expected: pass.
- [ ] **Step 5:** Remove `test.fail()` from `e2e/dawcore-export-clip-rate.spec.ts`; run it (`PORT=3077`). Expected: PASS, both starts at 4 s.
- [ ] **Step 6: Commit** `fix(dawcore): the export and the player read one clip start (#1059)`.

### Task 6: React packages (browser, ui-components, recording, spectrogram)

**Files:**
- Modify (browser): `utils/derivePeaks.ts`, `utils/placeholderPeaks.ts`, `utils/timelineDuration.ts`, `utils/boundaryTrim.ts`, `hooks/useClipDragHandlers.ts`, `hooks/useClipSplitting.ts`, `hooks/useExportWav.ts`, `hooks/useTrimPreviewView.ts`, `modifiers/ClipCollisionModifier.ts`, `components/TrackRows.tsx`, `components/ChannelWithProgress.tsx`, `providerInternals/DragWatch.tsx`, `providerInternals/useTrimPreview.ts`, `providerInternals/useArrangementView.ts`, `WebAudioProvider.tsx`; (recording) `hooks/useIntegratedRecording.ts`, `hooks/takeTarget.ts`; (spectrogram) `SpectrogramProvider.tsx`, `spectrogram-helpers.ts`; (ui-components) doc comments of `Clip.tsx`, `SmartChannel.tsx`, `SpectrogramChannel.tsx`; their tests; each package's README and CLAUDE.md where they name the old fields

**Interfaces:** the public view types keep their fields and gain a stated rate in their doc comments: `ClipProps.startSample` / `durationSamples`, `ClipPeaks.startSample` / `durationSamples`, drag data, `SnapToGridModifier`, `WaveformRecordingState.startSample` are timeline samples at the provider's rate; `ClipPeaks.offsetSamples` and the spectrogram ranges are samples of the clip's buffer. The view calls the engine with seconds: a drag's sample delta divided by the provider's rate, a split at the playhead's seconds.

- [ ] **Step 1: Tests.** Move the existing ones, and add:
  - `derivePeaks` for a clip `{ start: 1, duration: 2, offset: 0.5 }` at provider rate 48000 gives `startSample: 48000`, `durationSamples: 96000`; with a 44100 Hz buffer, `offsetSamples: 22050`.
  - Two clips touching in seconds give `ClipPeaks` whose pixel boxes touch (`clipPixelWidth`), at provider rates 44100 and 48000.
  - A move drag of `n` pixels calls `moveClip` with `n * samplesPerPixel / sampleRate`.
  - `useExportWav` schedules a clip with a 48000 Hz buffer under a 44100 Hz context at `clip.start`, with `clip.offset` and `clip.duration`.
  - `useIntegratedRecording` builds a take with `start` equal to the record-start time and `sourceDuration` equal to the buffer's duration; a punch-in carves in seconds.
- [ ] **Step 2:** Run the four suites to files. Expected: FAIL.
- [ ] **Step 3: Implement**, browser last.
- [ ] **Step 4:** Run the four suites; `pnpm build`; `pnpm typecheck`; `pnpm lint`, each its own call. Expected: all pass, lint with 0 errors.
- [ ] **Step 5: Commit** `feat(browser,recording,spectrogram)!: views derive samples from clip seconds`.

### Task 7: Examples and the website

**Files:**
- Modify: `examples/dawcore-native/` and `examples/dawcore-tone/`: `programmatic.html`, `record.html`, `beats-grid.html`, `multiclip.html`; `examples/dawcore-native/beat-map-grid.html`; `website/src/components/examples/RecordingExample.tsx`; `debug/standalone-multi-clip/src/App.tsx`; `debug/standalone-midi/src/App.tsx`

- [ ] **Step 1:** Replace each read of an old field or event detail with the new one (`e.detail.delta`, `clip.start`, `createClipFromSeconds({ start })`). Match each file's style by hand.
- [ ] **Step 2:** `git grep -n -w -E 'startSample|durationSamples|offsetSamples|sourceDurationSamples|deltaSamples|atSample|clipStartTime|clipEndTime|clipOffsetTime|clipDurationTime|createClip' -- packages website/src examples debug e2e | grep -v CHANGELOG`. Expected: only the view and buffer-range names the design keeps (`ClipProps`, `ClipPeaks`, drag data, spectrogram ranges, `reextractClipPeaks`, `WaveformRecordingState`). List every remaining hit in the PR notes with its reason.
- [ ] **Step 3:** Open each changed example page in a headless browser and check it draws and plays a clip (no console error).
- [ ] **Step 4: Commit** `chore(examples): clip times in seconds`.

### Task 8: Documentation and changesets

**Files:**
- Modify: `website/docs/react/upgrading.md`, `website/docs/framework-agnostic/engine.md`, `website/docs/llm-reference.md`, `website/static/llms.txt`, `website/docs/react/api/components.md`, `website/docs/react/guides/recording.md`, root `CLAUDE.md` ("Sample-Based Architecture", pattern 1 of "Important Patterns"), `PROJECT_STRUCTURE.md` (by hand)
- Create: one changeset

- [ ] **Step 1: The upgrade guide.** A "Rename first" entry at the top of the new section with this table and a `grep -rnwE` Find; the rest of the guide then uses the new names.

  | Old | New |
  | --- | --- |
  | `clip.startSample` | `clip.start` (seconds) |
  | `clip.durationSamples` | `clip.duration` (seconds) |
  | `clip.offsetSamples` | `clip.offset` (seconds) |
  | `clip.sourceDurationSamples` | `clip.sourceDuration` (seconds) |
  | `clip.sampleRate` | removed: `clip.audioBuffer.sampleRate` |
  | `createClip({ startSample, … })` | `createClipFromSeconds({ start, … })` |
  | `createClipFromSeconds({ startTime })` | `{ start }` |
  | `createClipFromTicks({ durationSamples, offsetSamples, sourceDurationSamples })` | `{ duration, offset, sourceDuration }` |
  | `clipStartTime(clip)` and siblings | `clip.start`, `clip.start + clip.duration`, `clip.offset`, `clip.duration` |
  | `moveClip` / `trimClip` `deltaSamples`, `splitClip` `atSample` | seconds |
  | `getClipBounds()` fields | `start`, `duration`, `offset`, `sourceDuration` |
  | `daw-clip-move` / `daw-clip-trim` `detail.deltaSamples` | `detail.delta` |
  | `daw-recording-complete` `startSample`, `durationSamples`, `offsetSamples` | `start`, `duration`, `offset` |
  | `RecordingOptions.startSample` | `start` |

  Then entries for: what a leftover old field does (ignored; a clip with audio and no `start` is refused; a clip with `src`, peaks and no audio is now loaded from its `src`); the removed core helpers; the grid rule in two sentences. Check each "Before" against `git show origin/main:<file>`; names on `dev` only get no row.
- [ ] **Step 2: The reference pages**, each sentence checked against the source line it describes.
- [ ] **Step 3: The changeset.** `major` for `@waveform-playlist/core`, `engine`, `browser`, `ui-components`; `patch` for `playout`, `recording`, `spectrogram` and every `@dawcore/*` package touched. Then `git grep -n -w -E '<the old names>' -- .changeset` and correct any pending changeset that names one.
- [ ] **Step 4:** `pnpm --filter website build`. Expected: success (CSS calc warnings are known).
- [ ] **Step 5: Commit** `docs: clip times in seconds`.

### Task 9: Before the PR

- [ ] **Step 1:** `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test:areas`, and each package's `npx vitest run`, each its own call with output to a file. Expected: all pass.
- [ ] **Step 2:** Mutation-check the new regression tests (skill `mutation-testing`): put `clip.sampleRate`-style division back in `export-audio.ts`, replace the unit sum in `clipEndUnits` with `clipTimeUnits(start + duration)`, drop `src` from the `isLoadingClip` test. Expected: each is caught by a named test.
- [ ] **Step 3:** The full e2e suite, `PORT=3077 pnpm test`, with a clean tree. Expected: all green.
- [ ] **Step 4:** Learnings into the CLAUDE.md files, skills and package notes they belong to.
- [ ] **Step 5:** `git rm` the spec and this plan; open the PR against `dev`; read `gh pr view <n> --json closingIssuesReferences` (only #1059). After the merge: rewrite the bodies of #913 (part 1 done), #963 (positions no longer mix units; the peaks and spectrogram width at a mixed rate is added) and #912 (a MIDI clip no longer needs a rate).
