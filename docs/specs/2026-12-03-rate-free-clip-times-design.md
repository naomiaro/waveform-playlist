# Clip times that do not depend on a sample rate

Design for part 1 of #913. It also fixes #1059. Written on `dev` at b4499e89.

Status words used below: **read** (in the source, not run), **run** (a throwaway script in the session, not a test in the repository), **decided** (by the maintainer), **my call** (the author's choice, open to correction).

## Who owns what

| State | Stored where (every place) | Who writes each place | Owner | How others change it |
| --- | --- | --- | --- | --- |
| A clip's place on the timeline | `clip.startTick` and `clip.startSample`, on the clip the arrangement holds | The arrangement: at entry, in an edit, and `recomputeStartSamples` after a tempo change (start from tick) | The arrangement. `startTick` is authoritative when present; the start is its cached projection | `moveClip`, `trimClip`, `splitClip`, `updateTrack`, `setTracks` |
| A clip's window on its source | `clip.offsetSamples`, `clip.durationSamples` | The arrangement, in an edit and at the switch from loading to loaded | The arrangement | The same methods |
| **The rate the clip's sample counts are in** | **`clip.sampleRate` and `clip.audioBuffer.sampleRate`** | `createClip` copies the buffer's rate onto the clip; a hand-built clip writes its own | **Two places today** | See below |
| The length of the source | `clip.sourceDurationSamples`, and `audioBuffer.length` when there is a buffer | `createClip`; the arrangement's `_ingest` fills a missing one | The clip's field, filled once at entry. Needed when there is no buffer (peaks first, MIDI) | Not changed after entry |
| The unit of the ticks | `_tickPpqn` in the arrangement | `attachEngine` | The arrangement | An engine attaches |
| The timeline's sample rate | `EditorEngine._sampleRate`; transport's `SampleTimeline`; derived in the providers and in `<daw-editor>` | The engine constructor, from the adapter's context | The engine | A new engine |
| The audio graph | The adapter | The engine's `AdapterSync` | One-way cache | Not written back |

**The row with two places.** `clip.sampleRate` is a second copy of the buffer's rate, and the clip's start is counted in a rate that no field names. Readers pick one of three rates (the list is under "What is wrong today"). This design removes the row: a clip holds no sample counts and no rate, so nothing is left to keep in step.

## Why

1. **#913.** An arrangement cannot be saved and opened on a machine with another sample rate, because loaded clips hold integer samples at the rate of the machine that decoded them.
2. **#1059.** `exportAudio()` and the native player place the same clip at different times when its rate is not the timeline's.

Both come from one cause: a clip's times are sample counts, and the rate they are counted in is not part of the clip.

## What is wrong today (read)

A clip holds two kinds of time. Its **start** is a place on the timeline. Its **offset** and **duration** are places in the audio source. Only the native player treats them as two units.

| Reader | Start divided by | Offset and duration divided by |
| --- | --- | --- |
| transport `ClipPlayer`; engine `_tickAt`, `tickPreparer`, `recomputeStartSamples` | timeline rate | buffer rate |
| every `floor(startSample / samplesPerPixel)` (ui-components `Clip`, `<daw-editor>` render, `SpectrogramProvider`) | timeline rate, through the zoom | – |
| core `clipStartTime` and siblings, so the Tone adapter; engine `calculateDuration`; browser `timelineDuration`; dawcore `clipSeconds` (`editor.tracks`), `export-audio`, `_applyClipUpdate` | `clip.sampleRate` | `clip.sampleRate` |
| browser `useExportWav` | global context rate | global context rate |
| `<daw-editor>` render (`clipOffsetSeconds`, beats-mode segments) | timeline rate | timeline rate |

Trims, splits and carves add one sample delta to the start (timeline) and to the offset (source). The minimum clip length has three sources (engine rate, provider rate, clip rate). The overlap check reads loading clips at the first loaded clip's rate, else 48000.

All of this agrees only while every rate is the same number, which `decodeAudioData` usually arranges by resampling to the context's rate.

## Goals

- A clip's times mean the same on every machine: no sample count and no rate on the clip.
- No reader chooses a rate for a clip's start, offset or duration: every player, export and view reads the same numbers. #1059 cannot come back.
- The rule "clips on a track may touch and never overlap" (#859) stays exact, and gives the same answer on every machine.
- A loaded clip and a loading clip use the same time fields, so part 2 (saving) is "keep the fields, drop the buffer".

## Not in this part

- The saved form of an arrangement, loading a clip that has `src` and no audio, and registering a buffer that has no URL (recordings, dropped files). That is part 2 of #913.
- Refusing audio at another rate than the project's (#963).
- MIDI notes and MIDI clip lengths in ticks (#912).
- Time-stretching. A second of timeline is a second of source.
- Merging the `AudioClip` and `LoadingClip` types into one.
- The view's zoom unit. `samplesPerPixel` stays, counted at the view's rate.

## What would make this a failure

- A track that is valid on one machine and refused on another.
- A reader that still chooses a rate for a clip's start.
- Old field names kept beside the new ones "so nothing breaks".

## Approaches

**A. A stored form beside the sample model** (#913, option a). A function turns a track into seconds, and the arrangement takes that form back. Not chosen: the live clip keeps a start with no stated unit, so #1059 stays.

**B. Samples stay, with their units written down.** Start in timeline samples, offset and duration in buffer samples, each reader corrected, plus a converter to a stored form. Smaller. Not chosen: it needs #963 (one project rate) decided first, and every new reader can make the #1059 mistake again.

**C. The clip's own times do not depend on a rate. Chosen by the maintainer (decided, 2026-12-03).** The start is a tick or seconds; offset and duration are seconds of the source. Each reader that needs samples derives them with the rate it works at.

Inside C, three ways to hold a time were compared:

| Way | Precedent | Result |
| --- | --- | --- |
| Double seconds, compared exactly | – | Run: after random splits, trims and moves, `start + duration` differed from the next clip's start at 23% of 115,000 boundaries (largest difference 1.8e-12 s). Valid tracks would be refused |
| Double seconds, samples derived at the machine's rate for the comparison | today's loading clips | Run: times from a 48 kHz session read at 44.1 kHz overlapped by one sample at 0.03% of boundaries. The answer depends on the machine |
| Double seconds, read on one fixed grid | Ardour's "superclock", 282,240,000 units per second (read in its source). Audacity stores double seconds and compares with a tolerance (read) | Run: 0 mismatches at 460,000 boundaries, for times entered at 48000, 44100, 47999 Hz and as arbitrary doubles, read at ten rates from 8000 to 192000 Hz |

The third is the design (my call).

## The design

### 1. The fields

```ts
interface AudioClip {
  id: string;
  audioBuffer?: AudioBuffer;
  /** Seconds on the timeline. A cached projection of `startTick` when that is present. */
  start: number;
  /** Unchanged: ticks on the timeline, authoritative when present. */
  startTick?: number;
  /** Seconds of the source that play. */
  duration: number;
  /** Seconds into the source where playing starts. */
  offset: number;
  /** Length of the source in seconds. */
  sourceDuration: number;
  // gain, fades, name, color, waveformData, midiNotes, midiChannel, midiProgram, src: unchanged
}
```

Removed: `startSample`, `durationSamples`, `offsetSamples`, `sourceDurationSamples`, `sampleRate`.

The names are the ones `LoadingClip`, `audioTrack()` and `<daw-clip>` already use (`start`, `duration`, `offset`). `LoadingClip` does not change.

A rate is read where the audio is: `audioBuffer.sampleRate`, or `waveformData.sample_rate` for a clip that has peaks and no buffer. This answers #1059's question "is `clip.sampleRate` ever different from the buffer's": the field is gone.

`isLoadingClip(clip)` today tests for `sampleRate`, which is gone. New test (decided, 2026-12-03): a clip is loading when it has a `src` and neither an `audioBuffer` nor `midiNotes`. So a clip with `src`, peaks and no audio is now a loading clip and its audio is fetched; today it counts as loaded and is never fetched (#913, "Taken over from #836"). A clip with peaks, no audio and no `src` is a loaded clip without audio, and `_ingest` still fills its `sourceDuration` from the peaks, as it fills `sourceDurationSamples` today.

A clip in the old shape gets no guard (the maintainer's decision of 2026-11-12, skill `design-proposals`: removed names do not throw). With an `audioBuffer` or `midiNotes` it is a loaded clip without the required `start` and `duration`, which the existing number check refuses with a `TypeError`. The upgrade guide says what a leftover field does.

### 2. The one rule for comparing times

Core gets one constant and one function:

```ts
export const CLIP_TIME_UNITS_PER_SECOND = 282_240_000; // 2^10 · 3^2 · 5^4 · 7^2
export function clipTimeUnits(seconds: number): number; // Math.round(seconds * UNITS)
```

- Every comparison of clip times is made in units: the overlap check, move and trim bounds, the minimum length, the cut of an arriving clip, a carve.
- A clip's end is `clipTimeUnits(start + duration)` (`clipEndUnits`), and its length in units is the end minus the start's unit (`clipDurationUnits`). Changed during implementation from `clipTimeUnits(start) + clipTimeUnits(duration)`: run, 1.000015 s + 2.000015 s lands one unit past 3.00003 s when each part is rounded by itself, so clips an app laid end to end in decimal seconds were refused as an overlap. The error of the double sum is far below half a unit, and an edit stores grid values, whose sums are exact. Run: `0.1 + 0.2 === 0.3` is false; in units the two sides are equal.
- An edit computes in units and stores `units / UNITS`. A value the caller gave is stored as given.
- Two times less than one unit apart (3.5 ns) are the same time.
- Every common sample rate divides the constant (8000 up to 192000, and the 44100 family), so a time that is a whole sample at such a rate is a whole unit. Run: such times come back as the same sample.
- Exact up to 8,865 hours (2^53 units).

### 3. Samples are derived, in two named ways

```ts
/** Where the clip lies on a timeline counted at `rate`. */
clipTimelineSamples(clip, rate): { startSample: number; durationSamples: number };
/** Which samples of a source at `rate` the clip plays. */
clipSourceSamples(clip, rate): { offsetSamples: number; durationSamples: number };
```

Both round each end from its units and subtract (the #859 rule: clips that touch stay touching). There is no third function, so a reader has to say which of the two it means. That is the distinction #1059 is about.

These replace `durationSamplesFromSeconds` (on `dev` only).

### 4. Who reads what afterwards

| Reader | Reads |
| --- | --- |
| transport `ClipPlayer` | tick = `startTick`, else the tempo map's ticks at `clip.start`. `source.start(when, clip.offset, clip.duration)`: Web Audio takes seconds. The loop clamp is in seconds. `ClipEvent` carries seconds |
| playout (Tone adapter) | `clip.start`, `clip.offset`, `clip.duration`, in place of core's `clipStartTime` family, which is removed |
| dawcore `exportAudio()` | the same three fields. **#1059 is fixed here**: the export and the player read the same numbers and neither chooses a rate |
| browser `useExportWav` | the same three fields. Its division by the global context's rate goes |
| engine duration, browser `timelineDuration`, dawcore `clipSeconds` | field reads |
| peaks, spectrogram, the recording buffer slice | `clipSourceSamples(clip, buffer.sampleRate)`: they index a buffer |
| pixel positions and widths | `clipTimelineSamples(clip, viewRate)`, then today's integer floor math |

### 5. Edits take seconds

`Arrangement` and `EditorEngine`:

```ts
moveClip(trackId, clipId, delta): number;          // seconds; returns the delta applied
trimClip(trackId, clipId, boundary, delta): void;  // seconds
splitClip(trackId, clipId, at): void;              // seconds on the timeline
constrainTrimDelta(trackId, clipId, boundary, delta): number;
getClipBounds(...): { start, duration, offset, sourceDuration } | null;
```

The pure operations follow: `constrainClipDrag`, `constrainBoundaryTrim`, `splitClip`, `canSplitAt`, `ClipSpan { id, start, duration }`, `trackClipSpans(clips)`, `findClipOverlap(clips)`, `loadingClipSpan(clip)` → `{ start, end | null }`, `carveClipRange`, `carveTrackClipRange`. None takes a rate any more.

An arrangement with no engine has no rate, and its edits work the same as with one.

The minimum length of a trimmed or split clip is 0.1 s, from one constant. A clip is valid with a duration of one unit or more.

### 6. Loading to loaded

`resolveLoadingClip` no longer converts units. It copies `start` and `offset`, takes `duration` as given or the rest of the source, cuts a duration that runs past the audio (the same warning), and sets `sourceDuration = buffer.duration`. The cut against the next clip stays. The case "its start lies inside another clip at the decoding rate" can no longer come from rounding.

### 7. Ticks

Unchanged in meaning. After a tempo change `start` is the tempo map's seconds at `startTick`, no longer rounded to a sample. A clip without a tick gets one from `start`.

Two things about ticks are as they are today and are not changed here (read):

- **The native player places a clip by its tick; the export, the Tone adapter and the views place it by `start`.** After an edit the tick is the rounded tick at `start`, so the two can differ by up to half a tick (about 0.26 ms at 120 bpm and 960 ppqn) until the next tempo change. The #1059 regression test puts its clip on a whole tick, so it compares exactly.
- **A tempo change moves starts and keeps lengths**, so clips that touched can overlap afterwards, by a lot when the tempo rises. `recomputeStartSamples` makes no check. Both are in #1062; neither is part of #913.

### 8. MIDI

A MIDI clip no longer needs a rate to exist: `buildMidiClip(desc)` and `loadMidiTracks()` lose their `sampleRate` (both on `dev` only). Notes stay in seconds (#912).

### 9. Factories

- `createClip` (samples) is removed. `createClipFromSeconds` and `createClipFromTicks` stay and return the new shape (my call: an old `createClip` call then fails at the import, where the same name with new options would silently place the clip at 0).
- Their options use the clip's field names (my call). `createClipFromSeconds`: `startTime` becomes `start`; `duration`, `offset` and `sourceDuration` keep their names. `createClipFromTicks`: `durationSamples`, `offsetSamples` and `sourceDurationSamples` become `duration`, `offset` and `sourceDuration` in seconds. Both lose `sampleRate`; a leftover one is ignored. Each is a row of the rename table.
- Core helpers with no reader in the repository are removed (read: one file each, their own): `getClipsInRange`, `getClipsAtSample`, `clipsOverlap`, `sortClipsByTime`, `findGaps`, `Gap`, `createTimeline`.
- `clipStartTime`, `clipEndTime`, `clipOffsetTime`, `clipDurationTime` are removed: they are field reads now.

### 10. What stays in samples, and at which rate

Two kinds of public value keep sample counts, each with its rate stated in its doc comment (my call):

- **They index a buffer, at the buffer's rate:** `computeSpectrogram`, `computePaddedFftRange`, `ClipRegistration`, `SpectrogramWorkerFFTParams`, the spectrogram channel props, `editor.reextractClipPeaks`, `ClipPeaks.offsetSamples`.
- **They feed pixel math, at the view's rate:** `ClipProps.startSample` / `durationSamples`, `ClipPeaks.startSample` / `durationSamples`, the drag data and `SnapToGridModifier`, `WaveformRecordingState.startSample`.

The view converts once, where it calls the engine: a drag's sample delta divided by the view's rate.

### 11. dawcore events and options become seconds

`<daw-clip>` and `editor.tracks` already speak seconds. The rest follows:

| Today | After |
| --- | --- |
| `daw-clip-move` `{ deltaSamples }` | `{ delta }` |
| `daw-clip-trim` `{ deltaSamples }` | `{ delta }` |
| `daw-recording-complete` `{ startSample, durationSamples, offsetSamples }` | `{ start, duration, offset }` |
| `RecordingOptions.startSample` | `start` |

## Behaviour that changes

| Case | Before | After |
| --- | --- | --- |
| A clip whose buffer rate is not the context's (an app-built buffer, a custom `loadSource`, an adapter swap) | export, Tone playback and `editor.tracks` place it by one rate, the native player and the view by another | one place everywhere |
| A trim or a split of such a clip | the source window moves by the wrong amount | correct |
| Clips given as `{ start: 0.1, duration: 0.2 }` and `{ start: 0.3 }` | accepted or refused depending on the rate they are read at | accepted on every machine |
| A clip's start after a tempo change | rounded to a sample of the engine's rate | the tempo map's seconds |
| A move by a fraction of a sample | floored to a whole sample | kept (a view still passes whole samples of its rate) |
| The shortest clip | one sample of some rate | one unit to exist; 0.1 s after a trim or split |
| A punch-in's tail clip id `…-carve-<sample>` | a sample count | the unit count of the same time |
| A clip object in the old shape, in plain JavaScript | – | no guard; with audio or notes it is refused by the number check (`start` missing); see "The fields" |
| A clip with `src`, peaks and no audio | a loaded clip; its `src` is never fetched | a loading clip: its audio is fetched and its peaks are drawn meanwhile (decided) |
| `null` for an optional number | not given | not given (unchanged) |
| Peaks and spectrograms of a clip whose buffer rate is not the view's | indexed with the view's zoom, so drawn at the wrong width | unchanged; it belongs to #963 and is added to its body |

## Where it is documented

- `website/docs/react/upgrading.md`: a "Rename first" table (`startSample` → `start`, and so on, with a `grep -rnwE` Find), then one entry each for the edit methods, the factories, the removed helpers and the view props whose doc changes.
- `website/docs/framework-agnostic/engine.md`, `website/docs/llm-reference.md`, `website/static/llms.txt`, `website/docs/react/api/components.md`, `website/docs/react/guides/recording.md`.
- `packages/engine/README.md`, `packages/transport/README.md`, `packages/ui-components/README.md`, `packages/dawcore/COMPONENTS.md`, `docs/specs/web-components-migration.md`.
- Root `CLAUDE.md` ("Sample-Based Architecture", pattern 1), `packages/core/CLAUDE.md`, `packages/engine/CLAUDE.md`, `packages/transport/CLAUDE.md`, `PROJECT_STRUCTURE.md`.
- `packages/core/README.md` (it names `createClip` and the removed helpers).
- The examples that read the old fields: `examples/dawcore-native` and `dawcore-tone` (`programmatic.html`, `record.html`, `beat-map-grid.html`, `beats-grid.html`, `multiclip.html`), `website/src/components/examples/RecordingExample.tsx`.
- The e2e specs that read them: `e2e/dawcore-arrangement.spec.ts`, `e2e/dawcore-drag-undo-escape.spec.ts`.

The old names are on `main`, so this is a major for core, engine, browser and ui-components, and a patch for the `@dawcore/*` packages. Pending changesets are searched for the old names.

## Tests

1. **First, the run #1059 asks for**, before any fix: one clip whose buffer rate differs from the adapter context's, a few seconds in; where it starts in `exportAudio()` and in an offline render of the native player. In a browser. It should fail on `dev` and pass afterwards, and it stays as the regression test.
2. The grid rule: the fuzz from this design becomes a test in core.
3. The two derivations: clips that touch derive touching spans at every rate.
4. One test per reader in "Who reads what afterwards" with a buffer at another rate than the context.
5. A round trip: the times of a loaded clip, given back as a loading clip and decoded at another rate, give the same clip times.
6. The existing suites, moved to seconds.
7. The full e2e suite before the PR opens.

## One PR

Every merge to `dev` publishes `@next`, and no half of this is a finished state, so it is one PR. It closes #1059 and is "Part 1 of 2 for #913".

## Left to the builder

- The order of work across packages (core first, then engine, then the players, then the views).
- The names of internal helpers.
- Whether `ClipEvent` in transport keeps a derived sample field for its own scheduling.
- The exact wording of warnings and errors, following the ones beside them.

## Direction after this part (maintainer, 2026-12-03)

Scheduling moves towards ppqn for most clips, with seconds as an option, a fallback or a clip type of its own. A clip scheduled in ppqn needs a change of playback rate (a stretch; Signalsmith's was named), and a seconds timebase could allow overlaps. That work and the two tick items under "Ticks" are #1062.

This part does not add a timebase field. It leaves the two times a later timebase would choose between already apart on the clip: `startTick` for the musical place, `start` for the place in seconds, and `offset` / `duration` as times in the source, which is the one unit a stretch needs them in.
