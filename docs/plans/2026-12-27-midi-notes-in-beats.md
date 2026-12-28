# MIDI Notes in Beats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The notes, the place and the length of a MIDI clip follow the song's tempo, in both editors, and a MIDI file can bring its tempos.

**Architecture:** Core holds the shapes and the conversions, the arrangement owns one record of three places per MIDI clip and projects ticks and seconds from it, and players get notes already timed, and views draw them in beats. Two small finished parts go first, each in a PR of its own (tasks 1 and 2); the rest is one PR, because no part of it is a finished state.

**Tech Stack:** TypeScript, vitest, Playwright, React 19, Lit, Tone.js 15.1.22, @tonejs/midi.

**Spec:** `docs/specs/2026-12-27-midi-notes-in-beats-design.md` (its rulings are cited below as R1 to R18).

## Global Constraints

- Clip times are compared in grid units (`clipTimeUnits`, `clipEndUnits`), never as doubles. Ticks are whole numbers; the record is never rounded.
- One rule for both editors, in core or engine. No copy in browser or dawcore.
- The length of an audio clip stays in seconds (R3); its place follows the track's timebase (task 1).
- `@dawcore/*` changesets are `patch`; a changed required field or public shape elsewhere is `major`.
- Every new regression test is seen failing on the old line before the PR is opened.
- Reviews start when a PR is open. Spec and plan are `git rm`ed before the last PR merges.
- Peer floors on core and engine are raised to the versions the merge publishes: read `npm view <pkg> dist-tags` first.

## Review Focus

1. A song whose tempo changes under a clip: preview, release, sound and drawing show one length (task 6, 8, 11).
2. A MIDI clip edited before the first engine, or between two engines with another ppqn: it keeps its beats (task 4).
3. An app that still gives notes with `time` and `duration`: one message per clip that names the change, no silent empty clip (task 3).
4. Undo of a MIDI load while something plays: nothing changes, one warning, the step is still there (task 9).
5. A file with hundreds of tempos, or with time signatures off the bar line: it loads, with one warning at most (task 10).

---

## PR 1: the timebase of a track

### Task 1: `track.timebase` (R16 to R18)

**Files:** `packages/core/src/types/clip.ts`, new `packages/core/src/timebase.ts`, `packages/engine/src/arrangement/Arrangement.ts` (`_place` before the overlap rule, `_recomputeStarts`, attach), `ticks.ts`, `EditorEngine.ts`, `packages/browser` (the engine's option), `packages/dawcore` (`<daw-track timebase>`, `addTrack` / `updateTrack`, the option from `scale-mode`; `placeFrom` stays), docs, changeset (`major` for core, engine, browser: audio in React no longer moves at a tempo change).

**Produces:**

```ts
type Timebase = 'seconds' | 'ticks';
// core: a track's own, else ticks for MIDI, else what audio follows
function timebaseOf(track: Pick<ClipTrack, 'kind' | 'timebase'>, audio: Timebase): Timebase;
// engine
interface EditorEngineOptions {
  audioTimebase?: Timebase;
} // default 'seconds'
```

Both are ruled (maintainer, 2026-12-27), and a MIDI track with `timebase: 'seconds'` is refused with a `TypeError`.

- [ ] Tests, at 960 ppqn and 120 bpm, a clip at 4 s (tick 7680), each through `updateTrack`, its function form and `setTracks`:
  - in seconds: `{ ...clip, start: 5 }` is at 5 s with tick 9600 and still at 5 s after 60 bpm; `{ ...clip, startTick: 9600 }` stays at 4 s;
  - in ticks: `{ ...clip, startTick: 9600 }` is at 5 s; `{ ...clip, start: 5 }` stays at 4 s with one development warning that names `startTick`;
  - a new clip and a copy with another id: the same two rules, through `addClip` and `addTrack`;
  - two touching clips in seconds still touch and do not overlap after 150 bpm; in ticks they overlap, as today;
  - the timebase set, or the engine replaced by one with the other default: no clip moves until the next tempo change;
  - undo and redo states follow the timebase their track has in that state;
  - a clip moved to a track with the other timebase keeps its place;
  - a loading clip, and one whose audio arrives after the tempo change, follow the track.
- [ ] See them fail, implement, run the engine, browser, playout and dawcore suites. The local branch `fix/seconds-given-alone` has a `_place` step that can be reused.
- [ ] Commit, PR.

## PR 2: a tempo list says its resolution

### Task 2: `setMusicalTime({ ppqn, tempos, meters })` (R8)

**Files:** `packages/core/src/musicalTime.ts`, `packages/engine/src/checkedMusicalTime.ts`, `musicalTime.ts`, `arrangement/Arrangement.ts`, tests beside `ticksOfAnotherPpqn.test.ts`, docs, changeset.

**Produces:** `MusicalTime.ppqn?: number`. Given: the lists are counted in it. Left out: in the engine's, as now. `arrangement.musicalTime.ppqn` is the engine's once one has attached, and before that the given one.

- [ ] Tests:
  - `{ ppqn: 480, tempos: [{ tick: 0, bpm: 120 }, { tick: 960, bpm: 60 }] }` on an engine at 960 reads back with tick 1920 and `ppqn` 960;
  - the same before any engine, then one at 192: tick 384; then one at 960: tick 1920 exactly (kept, not rescaled twice);
  - `{ ...arrangement.musicalTime, meters }` given back changes no tempo;
  - `ppqn` of 0, 1.5, `NaN`, `2 ** 53` and `'480'` throws a `RangeError` that names `ppqn`, and changes nothing;
  - tempos `[0: 120, 1920: 60]` with `ppqn: 960` and a clip at 2 s, before an engine: beat 3 with an engine at 960 and with one at 192.
- [ ] See them fail, implement in `KeptTime` (its lists already have a ppqn each), run the engine, browser and dawcore suites.
- [ ] Commit, PR.

---

## PR 3: notes in beats

### Task 3: core shapes and conversions (R1, R2, R6, R7)

**Files:** `packages/core/src/types/clip.ts`, `midiClip.ts`, new `midiClipTime.ts`; tests `midiClip.test.ts`, `midiClipTime.test.ts`.

**Produces:**

```ts
interface MidiNoteData {
  midi;
  name;
  startBeat: number;
  durationBeats: number;
  velocity;
  channel?;
}
interface MidiClip extends BaseClip {
  durationTicks?: number;
  offsetTicks?: number /* rest as now */;
}
type NewMidiClip = Omit<MidiClip, 'start' | 'duration' | 'offset' | 'sourceDuration'> &
  Partial<Pick<MidiClip, 'start' | 'duration' | 'offset'>>;
function createMidiClip(options: CreateMidiClipOptions): NewMidiClip;

/** A note where it is heard: seconds from the start of its clip, not cut to the clip. */
interface TimedNote {
  readonly note: MidiNoteData;
  readonly start: number;
  readonly duration: number;
}
function timedNotes(clip: MidiClip, tempo: SnapTempo): readonly TimedNote[];
/** The beat the notes end on, and at least 1. */
function midiNotesEndBeat(notes: readonly MidiNoteData[]): number;
/** ticksToSeconds, going on below tick 0 at the first tempo; a whole number of grid units. */
function secondsAtTick(tempo: SnapTempo, tick: number): number;
```

`AudioClip` gets `durationTicks?: undefined` and `offsetTicks?: undefined`. `midiSourceSeconds` and the 1 s minimum go. `CreateMidiClipOptions` takes `startTick`, `durationTicks`, `offsetTicks` with or without seconds; the refusal of a `startTick` without `start` goes (type, `TypeError`, test).

- [ ] Tests, tempos 120 then 60 from tick 1920 at 960 ppqn:
  - a clip at tick 0 of 3840 ticks: notes on beats 0, 2 and 3 start at 0, 1 and 2 s; one of two beats on beat 1 lasts 1.5 s;
  - `offsetTicks: 960`: the note on beat 0 starts at -0.5 s;
  - `startTick: 0, offsetTicks: 960`: the notes begin at -0.5 s on the timeline, also with a ramp as the second tempo;
  - `midiNotesEndBeat([])` is 1, of a note 0.25 long is 1, of one from 3 lasting 2 is 5;
  - `validMidiNotes`: `startBeat` of -1, `NaN` and `'0'`, `durationBeats` of 0 and `Infinity` are left out with a warning each; three notes with `time` and no `startBeat` give ONE warning that names `startBeat` and `durationBeats`;
- [ ] See them fail, implement, core suite and typecheck pass, commit.

### Task 4: the arrangement's record (R2, R5, R7)

**Files:** `packages/engine/src/arrangement/places.ts`, `ticks.ts`, `Arrangement.ts`, `validate.ts`; tests `midiClipPlaces.test.ts`, a MIDI branch in `ticksOfAnotherPpqn.test.ts`.

**Consumes:** task 1's `tickGiven`, task 3's types.
**Produces:** `ClipPlaces.midi(clip): MidiPlaces | undefined`, with `MidiPlaces { notes: CountedTick; start: CountedTick; end: CountedTick }` (`CountedTick.ppqn` may be `null` before the first engine), and `projectMidiClip(clip, places, tempo, ppqn): MidiClip`, the ONE function that writes a MIDI clip's ticks and seconds. A MIDI clip has a record from its entry on, with or without an engine.

- [ ] Tests:
  - entry with no length: notes to beat 2.5 give 2400 ticks at 960, and no notes give 960;
  - entry with seconds alone gets its ticks; with ticks alone its seconds; `durationTicks` 0, 1.5 or -1 throws, changing nothing;
  - 120 to 60 bpm: 2 s becomes 4 s, and two clips that touched still touch (`clipEndUnits` equal) over 200 random tempo lists;
  - a tempo set before the first engine, and one set between two engines, stretch the clip at once;
  - 960 to 192 to 960: every tick as before; the split of the design (notes begin on tick 3) has both halves' notes begin on tick 1 at 192;
  - a window that rounds to nothing at the coarser ppqn is one tick long there, and its real length after;
  - undo and redo across a tempo change give the lengths of the tempo of now, also for a clip at tick 0;
  - every tempo change gives every MIDI clip a new object, one object per clip over all states; an audio clip that does not move keeps its own;
  - `{ ...clip, name }` with the same ticks keeps the record.
- [ ] See them fail, implement, engine suite passes, commit.

### Task 5: edits in ticks (R6)

**Files:** `packages/engine/src/operations/clipOperations.ts`, `arrangement/clipEdits.ts`, `arrangement/clipEditing.ts`; tests `midiClipEdits.test.ts`, `clipEditing.test.ts`.

**Produces:** `constrainClipDrag`, `constrainBoundaryTrim`, `canSplitAt` and `splitClip` take the song's `tempo: SnapTempo` as a last, required argument and judge a MIDI clip in ticks; and

```ts
/** Where a clip is after an edit: what a preview draws and what a release stores. */
interface ClipTimes {
  start: number;
  duration: number;
  offset: number;
  startTick?: number;
  durationTicks?: number;
  offsetTicks?: number;
}
function timesAfterMove(clip: TrackClip, delta: number, tempo: SnapTempo): ClipTimes;
function timesAfterTrim(
  clip: TrackClip,
  boundary: 'left' | 'right',
  delta: number,
  tempo: SnapTempo
): ClipTimes;
```

- [ ] Tests, 120 bpm then 60 from tick 3840:
  - a clip of ticks 0 to 1920 with a neighbour on 5760, dragged far right, ends on tick 5760 exactly, twice as long in seconds as before;
  - a right trim passes the last note and stops at the next clip;
  - a left trim, then the same back, gives the first ticks and `offsetTicks` 0;
  - a split between two ticks lands on the nearest; both halves' notes begin on one tick and they touch; one that rounds to an end changes nothing and makes no undo step;
  - a trim or move of under half a tick changes nothing and makes no undo step;
  - a keyboard step at 192 ppqn, 120 bpm, 16 samples per pixel, 48 kHz moves the edge by one tick;
  - a clip of 0.05 s after a tempo change can still be moved, and trimmed longer.
- [ ] See them fail, implement, engine suite passes, commit.

### Task 6: playing

**Files:** `packages/playout/src/midiTrackParts.ts`, `midiPart.ts`, `midiWindow.ts`, `MidiToneTrack.ts`, `SoundFontToneTrack.ts`, `TonePlayoutAdapter.ts`, `midiRender.ts`; their tests.

**Consumes:** `timedNotes`. **Produces:** `MidiClipInfo { notes: readonly TimedNote[]; startTime: number; duration: number }` (no `offset`: the notes are timed from the clip's start). The adapter times the notes from the tempo it was last told.

- [ ] Tests: the 120/60 against 60/120 pair of the design schedules beat 1 at 0.5 s and at 1 s after a tempo change at rest; an export starts the same notes at the same times; `midiRingEnd` follows.
- [ ] See them fail, implement, playout suite passes on both Tone lines, commit.

### Task 7: drawing

**Files:** `packages/core/src/noteBoxes.ts` and its test, `packages/browser/src/utils/derivePeaks.ts`, `WebAudioProvider.tsx` (`ClipPeaks`), `components/ChannelWithProgress.tsx`, `TrackRows.tsx`; `packages/ui-components/src/components/PianoRollChannel.tsx`, `SmartChannel.tsx`; `packages/dawcore/src/elements/daw-piano-roll.ts`, `daw-editor.ts`; their tests.

**Ruling (maintainer, 2026-12-27):** the notes are drawn in ppqn, not through seconds. Built so that parts 2 to 4 of #1234 only swap the mapping:

**Produces:** in core, `placeNotes(notes: readonly MidiNoteData[], view: { pixelAtBeat(beat: number): number; clipWidth: number })`, where `pixelAtBeat` gives pixels from the clip's left edge for a beat counted from where the notes begin. With bars of even width it is a straight line and no tempo is read; with time of even width it goes through `secondsAtTick`. One core function makes it for a clip, `beatPixels(clip, axis)`, and returns the same function until the clip or the axis changes, so it is the key a drawing is cached by.

`PianoRollChannel` and `<daw-piano-roll>` keep `midiNotes` (now in beats) and take `pixelAtBeat` in place of `clipOffsetSeconds`, `samplesPerPixel`, `sampleRate` and (dawcore) `segments`. `ClipPeaks` keeps `midiNotes`; the row makes the mapping. The exact prop names go to the maintainer before this task is built.

- [ ] Tests: in `<daw-editor>`'s beats mode a note on beat n is at exactly `n * ppqn / ticksPerPixel` pixels under any tempo list, and `ticksToSeconds` is not called to draw it; a tempo change at rest, on a time axis, redraws the piano roll with the notes at their new pixels (both editors); a clip with a left trim draws the note that begins before it; the same tracks and tempo give the same `ClipPeaks` object.
- [ ] See them fail, implement, the three suites pass, commit.

### Task 8: previews, keys and elements in both editors

**Files:** `packages/browser/src/modifiers/ClipCollisionModifier.ts`, `utils/boundaryTrim.ts`, `hooks/useClipSplitting.ts`, `hooks/useClipDragHandlers.ts`; `packages/dawcore/src/interactions/clip-pointer-handler.ts`, `split-handler.ts`, `track-entry.ts`, `element-links.ts`, `clip-rehome.ts`, `elements/daw-midi-clip.ts`, `clip-element.ts`, `daw-editor.ts`, `types.ts`; their tests.

**Consumes:** task 5's functions, with the arrangement's tempo.

- [ ] Tests, in each editor: during a drag across the tempo change the drawn width is the width after the release; the preview stops where the release does, next to a clip; a typed length on a MIDI clip past its last note is kept.
- [ ] Tests, dawcore: `<daw-midi-clip>` without `duration` ends at its last note, `clip.duration` reads seconds at the tempo of now; `updateClip(id, { start })` and `{ duration }` place by seconds; a moved clip element (`withMovedClips`) keeps its ticks.
- [ ] See them fail, implement, both suites pass, commit.

### Task 9: tempos in the history (R11)

**Files:** `packages/engine/src/arrangement/history.ts`, `Arrangement.ts`, `types.ts`, `describeEdit.ts`; test `tempoHistory.test.ts`.

**Produces:** `setMusicalTime(time, options?: { undoable?: boolean })`, default `false`. With `true` it is an undo step, or part of the open transaction. `SavedState.time?: KeptTime`, present only on a step that set it.

- [ ] Tests: in one transaction, tempos and a track; undo puts back both, redo sets both, `abortTransaction` puts back both; a tempo changed after the load is left by the undo; undo while playing changes nothing, warns once and leaves `canUndo` true; an undo of any other step works while playing; without the option there is no step, as today.
- [ ] See them fail, implement, engine suite passes, commit.

### Task 10: MIDI files (R4, R9, R10, R12, R13)

**Files:** `packages/dawcore-midi/src/parseMidiFile.ts`, `loadMidiTracks.ts`, new `addMidiTracks.ts`, `types.ts`, `index.ts`; `packages/dawcore/src/interactions/midi-loader.ts`; their tests.

**Produces:**

```ts
interface ParsedMidiTrack {
  name;
  notes;
  durationBeats: number;
  channel;
  instrument;
  programNumber;
}
interface ParsedMidi {
  tracks;
  durationBeats: number;
  name;
  musicalTime: MusicalTime;
}
function loadMidiTracks(src, options?): Promise<LoadedMidi>; // { tracks, musicalTime }
function addMidiTracks(
  arrangement: MidiArrangement,
  loaded: LoadedMidi,
  options?: { undoable?: boolean }
): void;
```

`MidiArrangement` is a structural type of the public methods used, with one test against the real arrangement. `MidiLoadResult` is `{ trackIds, musicalTime, durationBeats, name }`.

- [ ] Tests:
  - Otherside: every tempo of the file, first two at ticks 0 and 5 with 100 and 127 bpm, `ppqn` 120; each note's seconds in an empty song equal `@tonejs/midi`'s `note.time` within half a tick;
  - a song with a track, or with a tempo set, keeps its tempos;
  - two tempos on one tick: the later one; none at tick 0: 120 and 4/4 there;
  - a time signature off the bar line: all are left out with one warning that names it, tracks and tempos load;
  - a start of 2 s in an empty song: the first tempo covers the gap, notes and tempos move by the same ticks; in a song with a tempo only the clips move;
  - one undo step takes back tracks and tempos;
  - a load while something plays that would set the tempo adds no track; `<daw-editor>`: a failed track or an abort takes back the tempos too, also with `undoable: false`.
- [ ] See them fail, implement, both suites pass, commit.

### Task 11: random sequences and the browser

**Files:** `packages/engine/src/__tests__/midiClipSequences.test.ts`, `e2e/midi-tempo.spec.ts`, `e2e/dawcore-midi-tempo.spec.ts`, and the specs the design lists.

- [ ] 200 seeds (mulberry32, own `timeout`) of 60 steps: tempo, move, trim, split, undo, redo, engines at 192, 480 and 960 coming and going. After each step: clips that touched in ticks touch in seconds, none overlap, every MIDI clip has a record, seconds equal the projection.
- [ ] Browser, both editors: load a file, change the tempo, the notes' pixels follow; drag a clip over a tempo change, the preview's width equals the width after the drop; export, the notes sound at their new times.
- [ ] Commit.

### Task 12: examples, docs, release texts

- [ ] Examples, debug pages and website pages of the design's reader list. `midi.html`, `midi-load.html` and `soundfont.html` stop writing the tempo back.
- [ ] Upgrade entries: React's `upgrading.md` (`time`/`duration` to `startBeat`/`durationBeats` with a Find; `loadMidiTracks` returns an object; `createMidiClip`), dawcore's README; remove the `startTick` needs `start` row and its clause in `.changeset/clip-kinds.md`.
- [ ] The doc list of the design, package notes, and the skills `ppqn` and `tempo-and-clocks`.
- [ ] Changesets, peer floors (`@dawcore/midi` in dawcore drops 0.0.7), `pnpm build`, `pnpm lint`, all unit tests, `pnpm --filter website build`, full Playwright run.
- [ ] `git rm` spec and plan, push, PR, code and docs reviews until a round finds nothing, ask before the merge.
