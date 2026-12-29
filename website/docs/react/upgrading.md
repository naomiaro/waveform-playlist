---
sidebar_position: 3
description: 'Upgrade guide for the Waveform Playlist React packages: every breaking change, and the changes a page or a test can observe, from v18 to v19, from v17 to v18, and from v16 to v17, with its before/after'
---

# Upgrading

This page lists every breaking change of the React packages, and the changes a page or a test can observe, in three parts: [from v18 to v19](#from-v18-to-v19), [from v17 to v18](#from-v17-to-v18) and [from v16 to v17](#from-v16-to-v17). Each part lists its changes in the order you should apply them. Coming from an older version, apply its part first, then the newer ones in order. Each entry says what changed, how to find affected code, and what to replace it with.

It is written to be followed mechanically, by a person or by a coding agent: search for the pattern under **Find**, apply the change under **Replace with**.

## From v18 to v19

The breaking changes since v18.0.0, and the changes a page or a test can observe, which are not released yet: they are in the `next` builds (`npm install @waveform-playlist/browser@next`). They are breaking in `@waveform-playlist/annotations`, `browser`, `core`, `engine`, `media-element-playout`, `playout`, `recording`, `spectrogram`, `ui-components` and `worklets` ([a song is counted in beats](#the-song-is-counted-in-beats) and holds no ticks; [places on the timeline come from an `axis`](#places-on-the-timeline-come-from-an-axis) and not from `samplesPerPixel` and `sampleRate`; `useIntegratedRecording` takes the engine's `Arrangement`, whose clip methods changed; `core`, `playout` and `media-element-playout` play a fade with no `type` logarithmic; `browser` also loses `useRecordingSession`, `setRecordingActive` and `setCurrentTime`; `recording` its functions to pause a take; `core` `trackChannelCount`, `resolveRecordingOffsetSamples` and `audibleLatencySamples`, and its `AudioClip` is an audio clip only; and `ui-components` the theme key `pianoRollSelectedNoteColor`, and the `bpm` and `timeSignature` of [`BeatsAndBarsProvider`](#beatsandbarsprovider-has-no-bpm-and-no-timesignature)). Upgrade all `@waveform-playlist/*` packages together.

## The song is counted in beats

**Packages:** `@waveform-playlist/core`, `engine`, `browser`, `annotations`, `playout`; `@dawcore/transport`.

Apply this entry first. **The rest of this part uses the new names**, in its **Find** patterns too.

A place in a song was a number of ticks, and how long a tick is depended on the audio engine: 192 to a quarter note with Tone.js, 960 with the native transport. A place is now a number of beats. A beat is a quarter note, counted from 0, in every time signature, so it means the same with every engine and before there is one.

| In v18                                                                                 | Now                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startTick` of a clip                                                                  | `startBeat`                                                                                                                                             |
| `startTick` and `endTick` of an annotation                                             | `startBeat` and `endBeat`                                                                                                                               |
| `createClipFromTicks({ startTick, bpm, ppqn, … })`                                     | `createClipFromBeats({ startBeat, bpm, … })`                                                                                                            |
| `createClipFromTicks({ startTick, ticksToSeconds, … })`                                | `createClipFromBeats({ startBeat, musicalTime, … })`, with `arrangement.musicalTime`                                                                    |
| the type `CreateClipOptionsTicks`                                                      | `CreateClipOptionsBeats`                                                                                                                                |
| `detectMeterChanges(beats, firstBeatTick, ppqn)`, which returned `MeterEntry[]`        | `detectMeterChanges(beats, firstBeat)`, which returns `MeterChange[]`: `{ beat, numerator, denominator }`                                               |
| `isTickBasedAnnotation`, `changedTickBasedAnnotation`                                  | `isBeatBasedAnnotation`, `changedBeatBasedAnnotation`                                                                                                   |
| `'startTick'` and `'endTick'`, values of `AnnotationTimeField`                         | `'startBeat'` and `'endBeat'`                                                                                                                           |
| `ANNOTATION_LINK_THRESHOLD_TICKS`, `annotationMinDurationTicks(ppqn)`                  | removed: `moveAnnotationEdge()` moves an edge in either kind of list, with the right limits                                                             |
| `engine.setTempo(bpm, atTick)`                                                         | `engine.setTempo(bpm, atBeat)`                                                                                                                          |
| `ppqn` of `engine.getState()` (`EngineState`) and of the options of `new EditorEngine` | removed: the engine counts no ticks                                                                                                                     |
| `ppqn` and `setPpqn()` of a `PlayoutAdapter`                                           | removed: an adapter of your own leaves both out                                                                                                         |
| the property `ppqn` of the Tone.js adapter and of `NativePlayoutAdapter`               | removed; the option `ppqn` of both stays. `Tone.getTransport().PPQ` and `adapter.transport.ppqn` of the native adapter say what the transport counts in |

`updateAnnotationBoundaries` has the same arguments as in v18, and works in whatever unit the list has its `start` and `end` in.

**Find:** in TypeScript and JavaScript, in tests, and in saved projects (JSON):

```bash
grep -rnwE "startTick|endTick|createClipFromTicks|CreateClipOptionsTicks|detectMeterChanges|isTickBasedAnnotation|changedTickBasedAnnotation|ANNOTATION_LINK_THRESHOLD_TICKS|annotationMinDurationTicks|ppqn|setPpqn" src
grep -rnE "setTempo\([^)]*," src
```

The second one finds the calls of `setTempo` with a place. TypeScript does not report those: a tick that is left there is read as a beat. The calls of a `Transport` of `@dawcore/transport` that no engine plays stay in ticks.

The first one also finds names that stay: the option `ppqn` of `createToneAdapter()`, `useToneAdapter()` and `NativePlayoutAdapter`, and the `ppqn` of core's functions that draw a ruler or snap to its lines (`computeMusicalTicks`, `snapTickToGrid`, `ticksPerBeat`), which still count ticks.

**Replace with:** the tick divided by the ppqn it was counted in:

```ts
// Before
import { createClipFromTicks, detectMeterChanges } from '@waveform-playlist/core';

const clip = createClipFromTicks({ audioBuffer, startTick: 3840, bpm: 120, ppqn: 960 });
const meters = detectMeterChanges(beats, 0, 960); // [{ tick: 0, numerator: 3, denominator: 4 }]
engine.setTempo(90, 7680);
const verse = { id: 'verse', start: 2, end: 2.5, startTick: 768, endTick: 960, lines: ['Verse'] }; // at 192

// After
import { createClipFromBeats, detectMeterChanges } from '@waveform-playlist/core';

const clip = createClipFromBeats({ audioBuffer, startBeat: 4, bpm: 120 });
const meters = detectMeterChanges(beats, 0); // [{ beat: 0, numerator: 3, denominator: 4 }]
engine.setTempo(90, 8);
const verse = { id: 'verse', start: 2, end: 2.5, startBeat: 4, endBeat: 5, lines: ['Verse'] };
```

A beat places an audio clip only on a track with `timebase: 'beats'`; on any other its `start` does ([below](#audio-clips-stay-where-they-are-when-the-tempo-changes)).

An annotation editor of your own that moved an edge in ticks:

```ts
// Before
const next = updateAnnotationBoundaries(
  {
    annotationIndex,
    newTime: newTick,
    isDraggingStart: false,
    annotations: list.map((a) => ({ ...a, start: a.startTick!, end: a.endTick! })),
    duration: Infinity,
    linkEndpoints: true,
  },
  {
    linkThreshold: ANNOTATION_LINK_THRESHOLD_TICKS,
    minDuration: annotationMinDurationTicks(ppqn),
    endLimit: Infinity,
  }
);
// … and then the ticks and seconds of `next` written back into the list

// After: the end of one annotation, 0.5 s later, in beats or in seconds as the list is
import { moveAnnotationEdge, tempoOf } from '@waveform-playlist/core';

const next = moveAnnotationEdge(list, {
  id: 'verse',
  edge: 'end',
  by: 0.5,
  tempo: tempoOf(arrangement.musicalTime),
  linkEndpoints: true,
});
```

**A saved project** is converted once: `beat = tick / ppqn`, where `ppqn` is the one the ticks were counted in. That is 192 with the Tone.js adapter, unless your app gave `createToneAdapter()` a `ppqn`, and 960 with `NativePlayoutAdapter`, unless your app gave it one:

```ts
const SAVED_PPQN = 192;

const clipInBeats = ({ startTick, ...clip }, ppqn) =>
  startTick == null ? clip : { ...clip, startBeat: startTick / ppqn };

const annotationInBeats = ({ startTick, endTick, ...annotation }, ppqn) => ({
  ...annotation,
  ...(startTick != null && { startBeat: startTick / ppqn }),
  ...(endTick != null && { endBeat: endTick / ppqn }),
});

const tracks = saved.tracks.map((track) => ({
  ...track,
  clips: track.clips.map((clip) => clipInBeats(clip, SAVED_PPQN)),
}));
const annotations = saved.annotations.map((a) => annotationInBeats(a, SAVED_PPQN));
```

A clip that names its audio with `src` and has no `audioBuffer` yet is placed by its `start`, also with a `startBeat`, so save `start` as well, and give the arrangement the tempos of the project first. The notes of a MIDI clip have [a conversion of their own](#midi-notes-are-in-quarter-notes-startbeat-and-durationbeats).

Data that still has ticks loads, and each item is placed by its seconds: a clip by its `start`, an annotation by its `start` and `end`, which makes it a seconds-based one. The console warns once for clips and once for annotations. A MIDI clip gets its beats from those seconds, at the tempo the song has when the clip enters, so give the arrangement its tempo first.

What else you can see:

- **An edit lands where it was put.** In v18 the `startTick` of a moved clip was the nearest tick, and the clip went there at the next tempo change. Its `startBeat` is on a much finer grid, 322,560 places to the beat, and is seldom a round number. To land on beats, use [`snap`](/docs/react/guides/beats-and-bars#snap-to-grid). To compare two beats, compare core's `beatUnits(a)` and `beatUnits(b)`.
- **A song needs no engine to follow its tempo.** `arrangement.setMusicalTime()` moves the clips on beats, the beat-based annotations and the loop at once, also before the first engine and between two. In v18 the tempo was the engine's.
- **A clip has its `startBeat` as soon as it is in an arrangement.** In v18 it had no `startTick` before an engine was there.

## MIDI notes are in quarter notes: `startBeat` and `durationBeats`

**Packages:** `@waveform-playlist/core`, `engine`, `browser`, `ui-components`, `playout`; `@dawcore/midi`.

A note said when it sounds in seconds, `time` and `duration`. It now says it in quarter notes, counted from where the notes of its clip begin: `startBeat` and `durationBeats`. One quarter note is 1 in every time signature. How long a note sounds follows from the tempos of the song, so notes stay on their beats when the tempo changes. In v18 they kept their seconds.

A MIDI clip keeps its beats too. An arrangement holds its place, its length and its offset in quarter notes (`startBeat`, `durationBeats`, `offsetBeats`) and works out `start`, `duration` and `offset`, in seconds, from them. Moved to a stretch with another tempo, the clip has another length in seconds.

**Find:** the notes your app makes, saves or reads:

```bash
grep -rnE "midiNotes|MidiNoteData|velocity:" src
```

TypeScript reports each `time` and `duration` of a note. In plain JavaScript a note with `time` and no `startBeat` is left out, with one warning for all of them, so convert saved projects before you load them.

**Replace with:** at one tempo, beats are `seconds * bpm / 60`, with the tempo the notes were timed at:

```ts
// Before
const note = { midi: 60, name: 'C4', time: 1, duration: 0.5, velocity: 0.8 };

// After, at 120 bpm
const note = { midi: 60, name: 'C4', startBeat: 2, durationBeats: 1, velocity: 0.8 };

// A saved project in seconds
const inBeats = ({ time, duration, ...rest }, bpm) => ({
  ...rest,
  startBeat: (time * bpm) / 60,
  durationBeats: (duration * bpm) / 60,
});
```

To know when a note is heard, ask core's `timedNotes(clip, songTempoOf(arrangement))` (`songTempoOf` is from `@waveform-playlist/engine`): it gives each note with its seconds from the start of the clip.

## A MIDI clip is a `MidiClip`, made with `createMidiClip`

**Packages:** `@waveform-playlist/core`, `engine`, `browser`; `@dawcore/midi`.

`AudioClip` was the type of every clip. Now an `AudioClip` is an audio clip, a `MidiClip` a MIDI clip, and the clips of a track (`ClipTrack.clips`, `ArrangementTrack.clips`) are `TrackClip`: either of the two.

| In v18                                                        | Now                                                                                                                           |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `createClipFromSeconds({ midiNotes, … })`                     | `createMidiClip({ midiNotes, … })`; `createClipFromSeconds` and `createClipFromBeats` throw a `TypeError` for `midiNotes`     |
| `createClipFromTicks({ startTick, bpm, ppqn, midiNotes, … })` | `createMidiClip({ midiNotes, startBeat, … })`; the length and the offset can be in beats too (`durationBeats`, `offsetBeats`) |
| `sourceDuration`, required for a MIDI clip                    | not an option of `createMidiClip` (a `TypeError`): it follows from the notes                                                  |
| `AudioClip`, for any clip of a track                          | `TrackClip`                                                                                                                   |
| `gain`, `fadeIn` and `fadeOut` of a MIDI clip                 | none: use the track's volume, or the velocity of the notes                                                                    |

- `createMidiClip` returns a `NewMidiClip`, whose times can be missing: only the song knows its tempo. The arrangement fills them in when the clip enters. To read `start` or `duration`, take the clip from `arrangement.getTracks()`. `createTrack` with such a clip gives a `NewTrack`, which `addTrack`, `setTracks`, `updateTrack` and `useCreateArrangement` take.
- With no `duration` the clip ends with its last note, and is at least one quarter note long.
- `clip.midiNotes != null`, or core's `isMidiClip(clip)`, tells the two apart, and TypeScript narrows on it. The fields of the other kind are typed `undefined`.
- A gain or a fade on a MIDI clip was never heard. The arrangement does not keep one given from plain JavaScript.
- `createMidiClip` and `loadMidiTracks` leave out a note that cannot be played, with a warning: a `startBeat` below 0, no length, a `midi` that is not a whole number from 0 to 127, a `velocity` outside 0 to 1.
- A MIDI clip can be trimmed out past its last note, and one loaded with a `duration` shorter than its notes out again to them.

**Find:** the clips you make with notes, and the code that takes the clips of a track as audio clips:

```bash
grep -rnE "midiNotes|\bAudioClip\b" src
```

TypeScript also reports code that sets a `gain` or a fade on every clip of a track, which this search does not find.

**Replace with:**

```tsx
// Before
import { createClipFromSeconds, type AudioClip } from '@waveform-playlist/core';

const clip = createClipFromSeconds({ start: 0, duration: 4, sourceDuration: 4, midiNotes: notes });

arrangement.updateTrack(trackId, (track) => ({
  ...track,
  clips: track.clips.map((c) => ({ ...c, gain: 0.5 })),
}));

const endOf = (c: AudioClip) => c.start + c.duration;

// After
import { createMidiClip, isMidiClip, type TrackClip } from '@waveform-playlist/core';

const clip = createMidiClip({ start: 0, duration: 4, midiNotes: notes });

arrangement.updateTrack(trackId, (track) => ({
  ...track,
  clips: track.clips.map((c) => (isMidiClip(c) ? c : { ...c, gain: 0.5 })),
}));

const endOf = (c: TrackClip) => c.start + c.duration;
```

## A `LoadingClip` can be a MIDI clip

**Package:** `@waveform-playlist/core`.

A clip of a MIDI track can name a MIDI file, `{ kind: 'midi', id, src, midiTrack }`, and the arrangement loads its notes ([MIDI guide](/docs/react/guides/midi#clips-that-name-a-midi-file)). `LoadingClip` is therefore a union: `LoadingAudioClip`, which is what it was, or `LoadingMidiClip`. In v18 the arrangement refused every loading clip on a MIDI track; now it refuses one without `kind: 'midi'`.

Only an app that puts such clips in its arrangement meets one, so nothing changes at run time for the others. In TypeScript an interface cannot extend a union, and `{ ...clip, gain: 1 }` on a `LoadingClip` no longer compiles: write `LoadingAudioClip` for the audio kind. `clipKind()` answers `'midi'` for a loading MIDI clip too, and takes a whole clip, no longer any object with `midiNotes`.

**Find:**

```bash
grep -rnwE "LoadingClip|isLoadingClip|clipKind" src
```

**Replace with:** `LoadingAudioClip` where only audio is meant, and `isLoadingMidiClip` to tell them apart:

```ts
// Before
interface MyClip extends LoadingClip {
  take: number;
}
if (isLoadingClip(clip)) showAudioSpinner(clip.src);

// After
interface MyClip extends LoadingAudioClip {
  take: number;
}
if (isLoadingMidiClip(clip)) showNotesSpinner(clip.src);
else if (isLoadingClip(clip)) showAudioSpinner(clip.src);
```

## `loadMidiTracks` gives the tempos of the file too: add it with `addMidiTracks`

**Package:** `@dawcore/midi`.

`loadMidiTracks` resolved to the tracks. It now resolves to an object: `tracks`, `musicalTime` (every tempo and time signature of the file, in quarter notes from its own beginning, whatever the `start`), `durationBeats` and `name`. `addMidiTracks(arrangement, loaded)` adds the tracks. A song with no tracks takes the tempos and the time signatures of the file, each only if it has set none: a song set to 90 bpm stays at 90 and takes a 7/8. A song with tracks keeps its own. The notes follow the song's tempo.

- `addMidiTracks(arrangement, loaded, { musicalTime })` changes that: `'replace'` takes both in any song (120 bpm or 4/4 where the file has none), `'region'` only where the file plays, up to the end of the bar its last note ends in, `'keep'` neither. The default is `'ifUnset'`. Left out, a console warning says so when the file sets a tempo where a song with tracks has another.
- `addMidiTracks` makes undo steps unless you pass `{ undoable: false }`: one for the tracks and, before it, one for the tempos when the song takes them. `arrangement.addTrack()` alone makes none.
- It changes everything or nothing: when a track or the tempos are refused, the arrangement is as before and the error is thrown. A song that would take another tempo than it has refuses it while something plays.
- `parseMidiFile` and `parseMidiUrl` return `durationBeats` in place of `duration`, for the file and for each track, and `musicalTime` in place of `bpm` and `timeSignature`. An empty list means the file has none: 120 bpm or 4/4.

**Find:**

```bash
grep -rnwE "loadMidiTracks|parseMidiFile|parseMidiUrl|ParsedMidi|ParsedMidiTrack" src
```

**Replace with:**

```ts
// Before
const tracks = await loadMidiTracks('/song.mid');
for (const track of tracks) arrangement.addTrack(track);

// After
import { addMidiTracks, loadMidiTracks } from '@dawcore/midi';

addMidiTracks(arrangement, await loadMidiTracks('/song.mid'), { undoable: false });
```

To change the tracks on the way in, for example their volume:

```ts
const loaded = await loadMidiTracks('/song.mid');
addMidiTracks(arrangement, {
  ...loaded,
  tracks: loaded.tracks.map((track) => ({ ...track, volume: 0.8 })),
});
```

An app that keeps its own tempo passes the option `{ musicalTime: 'keep' }`. For the first tempo of a file: `loaded.musicalTime.tempos[0]?.bpm ?? 120`.

## An undo can wait until playback stops

**Packages:** `@waveform-playlist/engine`, `browser`, `core`.

`arrangement.setMusicalTime(time, { undoable: true })` is an undo step; without the option it is none. The tempo changes [only while nothing plays](#the-tempo-changes-only-while-nothing-plays), so while the next undo would bring back another tempo, `canUndo` is `false` during playback and a take, and `true` again after. The same holds for `canRedo`. `UndoButton` and `RedoButton` are unavailable then, and `undo()` does nothing.

Such a step is announced with a new kind of edit, `'tempoChange'`: a value of `ArrangementEditKind`, which `UndoAnnouncement.edit` holds.

**Find:** a `switch` or a table over the kinds of edit in your own announcements:

```bash
grep -rnE "ArrangementEditKind|panLaw" src
```

**Replace with:** an entry for `'tempoChange'`. TypeScript reports a `Record<ArrangementEditKind, …>` without one.

## Places on the timeline come from an `axis`

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/ui-components`. For an app with a playhead, a drag setup, annotation boxes or a view of its own. `<Waveform />`, `<WaveformEditor />` and `ClipInteractionProvider` need no change.

The timeline can space bars evenly now ([Even Time or Even Bars](/docs/react/guides/beats-and-bars#even-time-or-even-bars)). A pixel is then not `samplesPerPixel / sampleRate` seconds everywhere, so what places something on the timeline takes one value, `axis`, in place of these two. An app passes on what the new hook `useTimelineAxis()` returns. It has `pixelAtSeconds`, `secondsAtPixel`, `pixelAtBeat` and `beatAtPixel`.

| What                                                                                                              | In v18                          | Now    |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------ |
| `SnapToGridModifier.configure()`                                                                                  | `samplesPerPixel`               | `axis` |
| `ClipCollisionModifier.configure()`, `useAnnotationDragHandlers()`, `useAnnotationKeyboardControls()`             | `samplesPerPixel`, `sampleRate` | `axis` |
| `<Clip>`, `<Playhead>`, `<PlayheadWithMarker>`, and what the function `renderPlayhead` is given (`PlayheadProps`) | `samplesPerPixel`, `sampleRate` | `axis` |
| `useWaveformViewInfo()`, and the value of a `<WaveformViewInfoContext>` of your own                               | `samplesPerPixel`, `sampleRate` | `axis` |
| `FrameData`, which a callback of `registerFrameCallback()` gets                                                   | `samplesPerPixel`, `sampleRate` | `axis` |

The axis has the two numbers too, as `axis.samplesPerPixel` and `axis.sampleRate`. `useZoom()` and `useAudioSettings()` keep theirs.

**Find:** the parts and hooks, and arithmetic with the two numbers:

```bash
grep -rnE "SnapToGridModifier|ClipCollisionModifier|useAnnotationDragHandlers|useAnnotationKeyboardControls|renderPlayhead|PlayheadProps|<Playhead|<Clip$|<Clip |[wW]aveformViewInfo|registerFrameCallback|\* *sampleRate|/ *samplesPerPixel|\* *samplesPerPixel" src
```

**Replace with:**

```tsx
// Before
const { samplesPerPixel } = useZoom();
const { sampleRate } = useAudioSettings();
SnapToGridModifier.configure({ snap, samplesPerPixel });
const left = (seconds * sampleRate) / samplesPerPixel;

// After
const axis = useTimelineAxis();
SnapToGridModifier.configure({ snap, axis });
const left = axis.pixelAtSeconds(seconds);
```

A playhead of your own:

```tsx
// Before
function MyPlayhead({ visualTimeRef, samplesPerPixel, sampleRate }: PlayheadProps) {
  // …in an animation frame:
  const x = (visualTimeRef.current * sampleRate) / samplesPerPixel;
}

// After
function MyPlayhead({ visualTimeRef, axis }: PlayheadProps) {
  // …in an animation frame:
  const x = axis.pixelAtSeconds(visualTimeRef.current);
}
```

A view built from ui-components alone makes the axis itself, for the tempos of its `MusicalTimeContext`, and keeps it until they, the zoom or the rate change:

```tsx
import { timeAxis } from '@waveform-playlist/core';

const axis = useMemo(
  () => timeAxis.create({ tempos: musicalTime.tempos, sampleRate, samplesPerPixel }),
  [musicalTime.tempos, sampleRate, samplesPerPixel]
);
```

TypeScript reports each place. In plain JavaScript a number that is left is not read: a playhead of your own that computes with it draws at `NaN` pixels, `ClipCollisionModifier` and `SnapToGridModifier` leave the drag free with a console warning, `useAnnotationKeyboardControls` uses the provider's axis, and the other parts throw when they need the missing one.

Arithmetic with `useZoom()` and `useAudioSettings()` that you leave stays right while time is even, which is the default.

## A clip is split where the playhead is; `calculateSplitPoint` is removed

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/engine`.

`useClipSplitting()` and the split key moved the split to the start of the pixel under the playhead, so how exact a split was depended on the zoom. The split is at the time of the playhead now, as in `<daw-editor>`. The function that did it, `calculateSplitPoint` of the engine, is removed.

**Find:**

```bash
grep -rnw calculateSplitPoint src
```

**Replace with:** the time itself. To keep a split on a pixel, round the time with the axis:

```ts
// Before
const at = calculateSplitPoint(sample, samplesPerPixel) / sampleRate;

// After
// (a time on a pixel can come back a hair under it)
const at = axis.secondsAtPixel(Math.floor(axis.pixelAtSeconds(seconds) + 1e-3));
```

## `ClipCollisionModifier` takes the arrangement

**Package:** `@waveform-playlist/browser`. For an app with its own [drag setup](/docs/react/guides/custom-drag-setup); `ClipInteractionProvider` needs no change.

The option `arrangement` replaces `tracks`: the modifier needs the tempo as well as the tracks, to stop a MIDI clip where the drop puts it. The arrangement stays the same object, so the array of modifiers does too.

The move of a MIDI clip is now drawn by the view and not by dnd-kit, since its length can change on the way. Pass `onDragMove` of `useClipDragHandlers` to `DragDropProvider` as it is. A handler of your own around it hands on both arguments: with the event alone the clip is drawn one pointer move behind. The drop is right either way.

**Find:**

```bash
grep -rnE "ClipCollisionModifier|onDragMove" src
```

**Replace with:**

```tsx
// Before
ClipCollisionModifier.configure({ tracks: () => arrangement.getTracks(), samplesPerPixel, sampleRate });
<DragDropProvider onDragMove={(event) => onDragMove(event)}>

// After (`axis` is what `useTimelineAxis()` returns)
ClipCollisionModifier.configure({ arrangement, axis });
<DragDropProvider onDragMove={onDragMove}>
```

TypeScript reports the option. In plain JavaScript a modifier without `arrangement` leaves the drag free, with a console warning; the drop is still constrained.

## The piano roll takes `pixelAtBeat`

**Package:** `@waveform-playlist/ui-components`. For an app that renders `SmartChannel` or `PianoRollChannel` itself.

A note's place depends on the tempos under its clip, so the piano roll is told where the beats are. `pixelAtBeat` replaces `sampleRate` and `clipOffsetSeconds` on both components, and `samplesPerPixel` on `PianoRollChannel`. The provider gives it with each clip's peaks, as `ClipPeaks.pixelAtBeat`. For a clip of your own, core's `beatPixels(clip, axis, songTempoOf(arrangement), clipLeft)` makes one, with the `axis` of `useTimelineAxis()`.

**Find:**

```bash
grep -rnE "clipOffsetSeconds|<PianoRollChannel|<SmartChannel" src
```

**Replace with:**

```tsx
// Before
<SmartChannel midiNotes={clip.midiNotes} sampleRate={sampleRate} clipOffsetSeconds={offset} {...rest} />

// After
<SmartChannel midiNotes={clip.midiNotes} pixelAtBeat={clip.pixelAtBeat} {...rest} />
```

`SmartChannel` without `pixelAtBeat` draws an empty piano roll, and a development build warns.

A `<Clip>` you render yourself for a MIDI clip that can be dragged takes the new prop `drawsOwnMove`: dnd-kit then leaves its box alone, and you draw it at the `startSample` and `durationSamples` of its peaks, which follow the drag.

## The clip functions of the engine take the song's tempo

**Package:** `@waveform-playlist/engine`. For an app that calls them itself, without an arrangement.

`constrainClipDrag`, `constrainBoundaryTrim`, `splitClip` and `canSplitAt` have a new last argument, the tempo of the song: `songTempoOf(arrangement)`, or core's `tempoOf(musicalTime)`. A MIDI clip is judged in beats, since its length in seconds depends on where it is; an audio clip in seconds, as before.

**Find:**

```bash
grep -rnwE "constrainClipDrag|constrainBoundaryTrim|splitClip|canSplitAt" src
```

`arrangement.splitClip()` and `engine.splitClip()` are not these, and do not change.

**Replace with:**

```ts
// Before
const { left, right } = splitClip(clip, at);

// After
import { songTempoOf, splitClip } from '@waveform-playlist/engine';

const { left, right } = splitClip(clip, at, songTempoOf(arrangement));
```

## Pre-computed peaks shorter than their clip fill only their own part

**Package:** `@waveform-playlist/browser`.

A clip's `waveformData` that covers less time than the clip, and is at another sample rate than the `AudioContext`, was stretched over the whole clip, so its sounds were drawn too late. It is now drawn at its own place and the rest of the clip is empty, as peaks at the context's rate already were.

Peaks at another rate are still drawn scaled, and stay. The new `regeneratePeaks` prop of `WebAudioProvider`, off by default, replaces them with peaks generated from the clip's audio once these are ready.

**Find:** clips given peaks from a file:

```bash
grep -rnE "waveformData|loadWaveformData" src
```

**Replace with:** nothing, when the peaks cover their clips. Generate a peaks file that ends early again, from the whole audio; for exact peaks at every rate:

```tsx
// Before
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>

// After
<WebAudioProvider regeneratePeaks arrangement={arrangement} createAdapter={createAdapter}>
```

## A clip is blank at a zoom finer than its pre-computed peaks, unless `regeneratePeaks` is on

**Package:** `@waveform-playlist/browser`.

A clip with `waveformData` is drawn only from it, at every zoom, and nothing is generated from its audio. At a zoom finer than the peaks reach, the clip keeps its place and its lanes and is blank. v18 drew nothing there either, with a warning for each clip at each such zoom; the console now names the clip once. To draw that zoom from the clip's audio, turn on the new `regeneratePeaks` prop. The zoom is never limited or moved by a clip's peaks.

A clip also keeps the lanes of its audio at every zoom. With a two-channel peaks file of six-channel audio it had two lanes; and a clip whose `offset` is past the end of its peaks had none.

**Find:** peaks files, and the zoom levels the page offers (the default ones start at 256):

```bash
grep -rnE "samplesPerPixel=|zoomLevels=|waveformData|loadWaveformData" src
```

**Replace with:** nothing, when the peaks files are at least as fine as the finest zoom level. Otherwise make them finer (`audiowaveform -z 256`), leave the finer levels out, or draw those from the audio:

```tsx
// Before
<WebAudioProvider zoomLevels={[128, 256, 512, 1024]} arrangement={arrangement} createAdapter={createAdapter}>

// After
<WebAudioProvider
  regeneratePeaks
  zoomLevels={[128, 256, 512, 1024]}
  arrangement={arrangement}
  createAdapter={createAdapter}
>
```

## A take cannot be paused: `pauseRecording`, `resumeRecording` and `isPaused` are removed

**Packages:** `@waveform-playlist/recording`, `worklets`.

| Removed                                                                                                   | Instead                                                     |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `pauseRecording()`, `resumeRecording()` and `isPaused` of `useIntegratedRecording()` and `useRecording()` | end the take with `stopRecording()` and record a second one |
| the `pause` and `resume` commands of the `recording-processor` worklet (`worklets`)                       | `stop`, then `start` for the next take                      |

In v18 a paused take that was resumed was saved as one clip with the two parts joined. Two takes are two clips and two undo steps, and the second can start anywhere, on any track.

**Find:**

```bash
grep -rnwE "pauseRecording|resumeRecording|isPaused|command['\"]?: *['\"](pause|resume)" src
```

**Replace with:**

```tsx
// Before
const { isRecording, isPaused, startRecording, stopRecording, pauseRecording, resumeRecording } =
  useIntegratedRecording(arrangement, selectedTrackId, { currentTime });

<button onClick={isRecording ? stopRecording : () => startRecording()}>…</button>
<button onClick={isPaused ? resumeRecording : pauseRecording}>{isPaused ? 'Resume' : 'Pause'}</button>;

// After: the Pause button goes. To carry on where a take ended, move the cursor there and record again
const { isRecording, startRecording, stopRecording } = useIntegratedRecording(
  arrangement,
  selectedTrackId
);

<button onClick={isRecording ? stopRecording : () => startRecording()}>…</button>;
```

## A take starts at rest, at the cursor; the `currentTime` option of `useIntegratedRecording` is removed

**Packages:** `@waveform-playlist/recording`, `engine`.

- **`startRecording()` is refused while the playlist plays,** also while a play still waits for the audio context: it resolves `false`, `error` says `Cannot start recording: the playlist is playing. …`, and playback goes on. In v18 a take could start during playback. Paused playback is not playing: a take started there begins at the cursor.
- **An overdub starts the take first, then the playback.** `play()` followed by `startRecording()` in one handler is refused.
- **The take is placed at the cursor by the library.** The `currentTime` option is gone: it was the app's copy of the cursor, and with `useCurrentTime()` it was the place where playback had last rested.

**Find:**

```bash
grep -rnwE "startRecording|useIntegratedRecording" src
```

**Replace with:**

```tsx
// Before
const { currentTime } = useCurrentTime();
const { startRecording } = useIntegratedRecording(arrangement, selectedTrackId, { currentTime });

const overdub = async () => {
  await play(currentTime);
  await startRecording();
};
<button onClick={overdub}>Record</button>;

// After
const { isPlaying, isStarting, canPlay } = useIsPlaying();
const { isRecording, startRecording } = useIntegratedRecording(arrangement, selectedTrackId);

const overdub = async () => {
  if (await startRecording()) await play();
};
<button
  ref={stopUnavailableClicks} // from @waveform-playlist/ui-components
  aria-disabled={isRecording || isPlaying || isStarting || !canPlay || undefined}
  onClick={overdub}
>
  Record
</button>;
```

A page that let the user press Record while listening stops or pauses first (`pause()`), and the take then begins where the cursor rests.

## Pause and Stop end a running take; `useRecordingSession` and `setRecordingActive` are removed

**Packages:** `@waveform-playlist/engine`, `browser`, `recording`.

`useIntegratedRecording` now puts the running take on the arrangement (`arrangement.takes`), where the provider finds it. In v18 the app told the provider that a take runs, and only which track it was on, so the provider's Pause and Stop acted on playback while the take recorded on.

| Removed                                                        | Instead                                                                                                        |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `useRecordingSession()`, `RecordingSessionOptions` (browser)   | nothing: `useIntegratedRecording` does it                                                                      |
| `setRecordingActive()` of `useEditorControls()`                | nothing: the take's track plays muted from its first moment, before a `play()` that follows `startRecording()` |
| `setTrackRecording()` of the arrangement and of `EditorEngine` | `arrangement.addTake(take)`, for an app that captures audio itself (below)                                     |

What the playlist does during a take, in both editors:

- **Space, the Play/Pause button, `pause()`, Stop, Escape, `stop()` and `stopRecording()` do one thing:** the take ends and is saved, and the playback that runs with it stops. A play that reaches its own end, and an app that pauses or stops the engine itself, end the take too. In v18 the take recorded on, and `stopRecording()` left playback running. Escape goes before the annotation keys during a take: it ends the take, and a selected annotation stays selected.
- **A playback that fails ends the take too,** and it is saved: the audio engine refuses the `play()` of an overdub or breaks, or an engine built during the take fails. The error goes to `onPlayRefused`, or to `onError` for a failed build. In v18 the take recorded on alone, with the playhead standing still. A take recorded without playback goes on.
- **`<PlayPauseButton>` is labelled "Stop" during a take** (the new `stopLabel` prop).
- **The playhead cannot be moved.** A click or a drag on the timeline, `seekTo()`, `setSelection()`, `playAnnotation()`, the `0` key and `play(time)` with a time other than the cursor's do nothing. `<RewindButton>`, `<FastForwardButton>` and the skip buttons are unavailable (`aria-disabled="true"`). A loop does not wrap; it stays switched on and applies again after the take. In v18 the playback moved and the rest of the take landed at the wrong time.
- **After a take the cursor is where the take began.** To leave it at the end of the take, call `seekTo()` once `stopRecording()` has resolved.
- **Another arrangement given to the provider and the hook ends the take,** and saves it into the arrangement it was started on.
- **A stop while the take is starting cancels it at once:** `startRecording()` resolves `false` with no `error`.

**Find:**

```bash
grep -rnwE "useRecordingSession|RecordingSessionOptions|setRecordingActive|setTrackRecording|stopRecording" src
```

**Replace with:**

```tsx
// Before
const { play, pause } = usePlaybackControls();
const { setRecordingActive } = useEditorControls();
useRecordingSession({ isRecording, trackId: recordingTrackId });

const record = async () => {
  setRecordingActive(true, selectedTrackId);
  if (await startRecording()) await play(currentTime);
  else setRecordingActive(false);
};
const stopTake = () => {
  stopRecording();
  pause();
};

// After
const { play } = usePlaybackControls();

const record = async () => {
  if (await startRecording()) await play();
};
// <PlayPauseButton />, <StopButton /> and <KeyboardShortcuts playback /> end the take
```

An app that captures audio without `useIntegratedRecording` adds its own take, so that the same controls reach it:

```ts
import { createValueSource } from '@waveform-playlist/core';
import type { TakePhase } from '@waveform-playlist/engine';

const phase = createValueSource<TakePhase>('starting');
// Throws while the playlist plays: a take starts at rest
const removeTake = arrangement.addTake({
  trackId,
  phase: phase.source, // phase.publish('recording') once it captures, 'stopping' as it ends
  captureStart: () => firstSample, // { context, time } of the first captured sample; null until it is known
  stop: stopAndSaveCapture, // returns a promise
});
// once the take is saved, or its start failed
removeTake();
```

An arrangement and an engine come from the same version of `@waveform-playlist/engine`: the arrangement's interface changed, so engine 15 refuses an arrangement made by engine 16, and engine 16 one made by engine 15.

## The track of a take cannot be removed, and a lost take is handed to your app

**Packages:** `@waveform-playlist/engine`, `browser`, `recording`, `ui-components`.

In v18 a track removed during a take left the take recording, and its audio was lost at the end. Now the track stays from the take's start until its clip is on it:

- **`arrangement.removeTrack()`, `arrangement.setTracks()` without the track, and an `arrangement.updateTrack()` that gives it another id throw,** and change nothing. `arrangement.takeTrackIds` lists the tracks that stay.
- **`<TrackRemoveButton>` of that track and `<ClearAllButton>` are unavailable** (`aria-disabled="true"`, they keep the focus). ui-components' `CloseButton` takes `'aria-disabled'` for a remove button of your own.
- **An Undo, a Redo and an aborted transaction can still take the track away.** The take goes on and is saved when the track is back at its end. When it is not, `error` is set, and the new `lostTake` holds the audio with its `start`, `duration` and `offset` in seconds. It is set too when the arrangement refuses the finished take.
- **The messages changed:** `The recording on "Vocals" could not be saved: the track is gone.` (was `Recording completed but track "<id>" no longer exists. …`) and `… the track does not take it.` (was `Recording completed but the take could not be saved on track "<id>": …`; the reason is in the error's `cause`).

**Find:**

```bash
grep -rnE "removeTrack|setTracks|updateTrack|ClearAllButton|Recording completed but" src
```

**Replace with:** nothing for an app that removes tracks through the two buttons, nor for an `updateTrack()` that keeps the track's id. Where your own code may remove the track of a take, end the take first:

```tsx
// Before
const remove = (trackId: string) => arrangement.removeTrack(trackId);

// After
const remove = async (trackId: string) => {
  if (arrangement.takeTrackIds.has(trackId)) await stopRecording();
  arrangement.removeTrack(trackId);
};
```

A test double of `Arrangement` needs the new members `takes`, `addTake()` and `takeTrackIds`.

## A press that began while a button was unavailable does nothing

**Packages:** `@waveform-playlist/browser`, `ui-components`, `annotations`, `core`.

A press (of a mouse, a finger, `Space` or `Enter`) that began while the button was unavailable does nothing, also when the button is available before the release: one held `Space` that stops a recording does not go on to remove its track. To do so the button prevents the default of the `keydown` of `Space` and `Enter` while it is unavailable, and of the repeats of such a press. The event still bubbles, but a listener of yours that ignores an event with `defaultPrevented` ignores these: let it look at the button too (`event.target.getAttribute('aria-disabled') === 'true'`).

In v18 such a button stopped only the click. It holds for the library's buttons that carry `aria-disabled` and for a button of your own with `stopUnavailableClicks`.

**Find:** key listeners that leave a prevented event alone, and tests that hold a key or a pointer on one of these buttons:

```bash
grep -rn "defaultPrevented" src
```

**Replace with:** in a listener that acts on `Space` or `Enter` also over an unavailable button, a test of the button beside `defaultPrevented`:

```ts
// Before
window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.key !== 'Enter') return;
  openDetails();
});

// After
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.repeat) return;
  const isUnavailable =
    event.target instanceof Element && event.target.getAttribute('aria-disabled') === 'true';
  if (event.defaultPrevented && !isUnavailable) return;
  openDetails();
});
```

## `useIntegratedRecording` returns where the take starts: drop your own `startSample`

**Packages:** `@waveform-playlist/recording`.

The new `recordingStartSample` is where the running take begins, in samples at the provider's rate (`null` whenever `isRecording` is false). It is the value `<WaveformRecordingPreview>` takes as `recordingState.startSample`, and the place the clip gets. An app that noted the cursor itself may keep doing so, but its preview is drawn too early when playback starts before the capture does (a `play()` that does not wait for `startRecording()`).

**Find:**

```bash
grep -rnw "startSample" src
```

(and keep the hits in a `recordingState`.)

**Replace with:**

```tsx
// Before
const startRef = useRef(0);
const record = async () => {
  startRef.current = currentTimeRef.current;
  if (await startRecording()) await play();
};
const startSample = Math.floor(startRef.current * sampleRate);

<WaveformTracks>
  {isRecording && recordingTrackId ? (
    <WaveformRecordingPreview
      recordingState={{ isRecording, trackId: recordingTrackId, startSample, progress, bits: 16 }}
    />
  ) : null}
</WaveformTracks>;

// After
const { recordingTrackId, recordingStartSample, progress, startRecording } = useIntegratedRecording(
  arrangement,
  selectedTrackId
);
const record = async () => {
  if (await startRecording()) await play();
};

<WaveformTracks>
  {recordingTrackId !== null && recordingStartSample !== null ? (
    <WaveformRecordingPreview
      recordingState={{
        isRecording: true,
        trackId: recordingTrackId,
        startSample: recordingStartSample,
        progress,
        bits: 16,
      }}
    />
  ) : null}
</WaveformTracks>;
```

## `latencyOffset` is removed: give the adapter the latency you measured

**Packages:** `@waveform-playlist/recording`, `browser`, `core`, `playout`.

| Removed                                                                          | Instead                                                                                                                           |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| the `latencyOffset` option of `useIntegratedRecording()`                         | `roundTripLatency` of `useToneAdapter()`, or of the adapter you make                                                              |
| the `latencyOffset` of the preview's `recordingState` (`WaveformRecordingState`) | nothing: the preview reads what the clip reads                                                                                    |
| `resolveRecordingOffsetSamples()` and `audibleLatencySamples()` of `core`        | `takeSkip(arrangement, take)` of `@waveform-playlist/engine` for the seconds, and `latencySamples(seconds, sampleRate)` of `core` |

`latencyOffset` replaced everything a take skips, the look-ahead of the adapter included. With Tone.js a measured round trip of 0.05 s skipped 0.05 s where 0.15 s is right, and the take landed 0.1 s late. `roundTripLatency` is the device's part alone, output and input together, and the look-ahead is added to it. There is a second value, `outputLatency`, for the output alone: the playhead waits for it. [Latency Compensation](/docs/react/guides/recording#latency-compensation) has both.

**Find:**

```bash
grep -rnwE "latencyOffset|resolveRecordingOffsetSamples|audibleLatencySamples" src
```

**Replace with:**

```tsx
// Before
const createAdapter = useToneAdapter();
const recording = useIntegratedRecording(arrangement, selectedTrackId, { latencyOffset: 0.05 });

<WaveformRecordingPreview recordingState={{ …, latencyOffset: 0.05 }} />;

// After
const createAdapter = useToneAdapter({ roundTripLatency: 0.05 });
const recording = useIntegratedRecording(arrangement, selectedTrackId);

<WaveformRecordingPreview recordingState={{ … }} />;
```

- **A value that had Tone's 0.1 s look-ahead counted in** (one you found by moving it until takes landed right with Tone.js): subtract 0.1. A `latencyOffset` of 0.15 is a `roundTripLatency` of 0.05. A round trip you measured outside the playlist stays as it is.
- **With a `NativePlayoutAdapter`**, which has no look-ahead, the value stays as it is: `new NativePlayoutAdapter(audioContext, { roundTripLatency: 0.05 })`, or `adapter.roundTripLatency = 0.05` later.
- **`latencyOffset: 0`** (compensation off) is `roundTripLatency: 0` with a `NativePlayoutAdapter`. With Tone.js it has no exact equal: `roundTripLatency: 0` takes the device's part away, and a take still skips the look-ahead, by which the musician does hear the playback late. If you apply a correction of your own to the clips, take the clip's `offset` into account: it is what was skipped, and the audio before it is still in the clip's buffer.
- **A take without playback skips nothing.** A `latencyOffset` was cut from it too.
- **The first `next` builds with the two options** are `@waveform-playlist/browser` 19.0.0-next.36 (`useToneAdapter`), `@waveform-playlist/playout` 15.0.0-next.26 (`createToneAdapter`) and `@dawcore/transport` 0.0.18-next.27 (`NativePlayoutAdapter`). An earlier adapter ignores them without a word.

## A take skips the latency of the adapter that plays, and nothing without playback

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/recording`.

A take skips at its start what the playback that runs with it is heard late: the round trip you gave your playlist's adapter, else its output latency, plus the adapter's `lookAhead`. In v18 the clip skipped the latency of the Tone.js context, whatever played.

- With `useToneAdapter`, a take recorded with playback skips the device's output latency as well as the 0.1 s look-ahead (the next entry). With `configureGlobalContext({ nativeAudioContext: true })` it did in v18 already.
- With another adapter (a `NativePlayoutAdapter`), the clip skipped Tone's 0.1 s look-ahead although nothing was heard that late, so the performance landed 0.1 s too early. It lands 0.1 s later now, and the live preview agrees with the clip.
- A take recorded without playback is kept whole. In v18 its first 0.1 s was cut off (plus the `outputLatency` of the Tone.js context, with `configureGlobalContext({ nativeAudioContext: true })`).

**Find:**

```bash
grep -rnw useIntegratedRecording src
```

**Replace with:** nothing, unless you moved the recorded clips yourself to make up for the 0.1 s: remove that.

## A take recorded with playback starts where the playback did, also after a count-in

**Packages:** `@waveform-playlist/recording`, `@waveform-playlist/browser`, `@waveform-playlist/engine`, `@waveform-playlist/worklets`.

A capture begins before the playback that runs with it. In v18 that time was in the clip, so the performance landed late by it: by some milliseconds, more on a busy machine, and by the whole bar with a count-in. Now the clip's `offset` skips it, in the live preview too, and the first beat of the playback is where the clip starts.

- **The clip's `offset` is larger** by the time the capture was ahead, and its `duration` smaller. What is skipped stays in the clip's audio: drag its left edge to bring a count-in back (move a clip that starts at 0 to the right first: nothing goes before 0).
- **During a count-in the preview is empty.** It begins on the bar. A take that is stopped before the bar saves nothing and sets `error`.
- **A count-in for recordings only works by itself.** With `setCountIn(true)` and the default mode, `'recording-only'`, the native transport counts in for every take that is recorded with playback, and for no other play. In v18 it never did unless your app called `setRecording(true)`.
- **A capture of your own** gives its take a `captureStart()` and skips `takeSkip(arrangement, take)` ([Recording State](/docs/framework-agnostic/engine#volume)). **An adapter of your own** may have a `setRecording(recording)`, which the engine calls.

**Find:**

```bash
grep -rnE "setCountIn|setRecording\(|useIntegratedRecording" src
```

**Replace with:** remove your own `setRecording()` calls around a take, and code that moves a recorded clip to make up for the count-in or for a few late milliseconds. An app that turned the count-in on and wants none for a take calls `setCountIn(false)`.

## With Tone.js, the playhead and the takes allow for the latency of the audio output

**Packages:** `@waveform-playlist/playout`, `engine`, `browser`, `recording`.

The default audio context of Tone.js does not report how late the audio output is heard (`audioContext.outputLatency` is `undefined`), so with it the playhead ran ahead of the sound by that much, and a take recorded with playback landed late by it. The adapter reads the browser's value now, as a `NativePlayoutAdapter` always could: 24 ms on the Mac we ran it on (Chromium). The playhead, the time readout and the playing annotation come later by that much, and the clip of a take skips it.

**Find:** corrections of your own, which are counted twice now:

```bash
grep -rnE "outputLatency|getOutputLatency|getLookAhead|visualTimeRef|visualTime|nativeAudioContext" src
```

**Replace with:** nothing for the correction: remove it. If the browser's value is wrong for a device, give your own as `useToneAdapter({ outputLatency })`. `getOutputLatency()` returns the value in use, and no longer 0 with Tone.js: do not take it off `visualTimeRef`, which has it taken off already. A position of your own that takes only `getLookAhead()` off `currentTimeRef` is ahead of the playhead by the output latency now: show `visualTimeRef`. A `configureGlobalContext({ nativeAudioContext: true })` that was there only to get the latency can go.

## `useIntegratedRecording`: the peaks of a running take follow the provider's zoom

**Package:** `@waveform-playlist/recording`.

In v18 the `progress.peaks` of `useIntegratedRecording` were cut at its `samplesPerPixel` option (1024 by default), counted at the rate of the recording. Under `WebAudioProvider` they are cut at the provider's zoom now, counted at the provider's rate, and cut again when the view is zoomed; the option counts only while no provider plays the arrangement. `useRecording` alone is unchanged.

**Find:**

```bash
grep -rnE "useIntegratedRecording|useRecordingProgress|progress\.(getSnapshot|subscribe)" src
```

**Replace with:**

- An app that passes its zoom so that `<WaveformRecordingPreview>` fits: drop the option.

  ```tsx
  // Before
  const { samplesPerPixel } = useZoom();
  const recording = useIntegratedRecording(arrangement, selectedTrackId, { samplesPerPixel });

  // After
  const recording = useIntegratedRecording(arrangement, selectedTrackId);
  ```

- An app that draws `progress.peaks` itself: read their scale from the provider instead of from the option. A pair of values (minimum, maximum) is one pixel of the view, `samplesPerPixel / sampleRate` seconds. With [even bars](/docs/react/guides/beats-and-bars#even-time-or-even-bars) it is `Math.ceil(firstTempoZoom(axis, tempos))` samples (`firstTempoZoom` is core's), at the first tempo of the song. To draw at a scale of your own, stretch them from that one.

  ```tsx
  // Before: the option's scale
  const secondsPerPair = 1024 / recordingSampleRate;

  // After
  const { samplesPerPixel } = useZoom();
  const { sampleRate } = useAudioSettings();
  const secondsPerPair = samplesPerPixel / sampleRate;
  ```

  The peaks have the new scale from the first audio that arrives after the zoom. At 2 samples per pixel and closer a pair is one sample ([the next entry](#from-2-samples-per-pixel-on-the-waveform-is-a-line-through-the-samples)).

## From 2 samples per pixel on, the waveform is a line through the samples

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/ui-components`, `@waveform-playlist/recording`, `@waveform-playlist/core`.

At 2 samples per pixel and closer a clip was drawn as bars, which had no height at 1. It is a line through the audio's samples now, and `barWidth`, `barGap` and `roundedBars` do nothing there. The peaks for it have a minimum/maximum pair for each sample, not for each pixel, and say so with a new field, `lineSamplesPerPixel`: how many pairs fill a pixel. That is on the `peaks` of a clip in `peaksDataArray` and on the `progress` of a take. `peaks.length` is still the width in pixels. Farther out the field is not set and the waveform is bars, a pair for each pixel. `data` can hold one pair more than the clip plays, the audio's next sample, where the line goes on to.

No finer peaks are generated for a level below 128 now: the bars there are cut from the audio itself. Under `mono` bars average the channels' lowest and highest values, as before, and the line is the true mix of the channels.

**Find:** code that draws the peaks itself, in an app with zoom levels of 2 or below:

```bash
grep -rnE "peaksDataArray|<(Smart)?Channel|useRecordingProgress|progress\.(getSnapshot|subscribe)" src
```

**Replace with:** hand the field on to `Channel` or `SmartChannel`; where you draw the peaks on your own canvas, use it as the number of pairs per pixel.

```tsx
// Before
<SmartChannel index={0} data={peaks.data[0]} bits={peaks.bits} length={peaks.length} />

// After
<SmartChannel
  index={0}
  data={peaks.data[0]}
  bits={peaks.bits}
  length={peaks.length}
  lineSamplesPerPixel={peaks.lineSamplesPerPixel}
/>
```

```ts
// Before: pair i is at pixel i
const x = i;

// After
const x = i / (peaks.lineSamplesPerPixel ?? 1);
```

## A recording's playback no longer carries on a paused play of an annotation

**Packages:** `@waveform-playlist/browser`.

Under `WebAudioProvider`, a play while a take runs is a plain play from where it starts. In v18 a recording started or resumed while a play of an annotation was paused, with the cursor inside that annotation, carried that play on: the overdub's playback (`play(cursor)`) stopped at the annotation's end while the take kept recording. `<daw-editor>` does the same.

**Find:**

```bash
grep -rnw useIntegratedRecording src
```

**Replace with:** nothing to change; a recording's playback no longer stops at a paused annotation's end.

## An annotation's end edited while it plays moves the end of the play

**Packages:** `@waveform-playlist/browser`.

A play of an annotation (a click on it, Enter, `playAnnotation`, with continuous play off) ends where the annotation ends now, when its end is moved during the play: an edge drag (at its release), a boundary key, a linked neighbour, an undo, any change of the store.

- Under `WebAudioProvider`, in v18 an end moved later did not count: playback stopped at the old end. Now playback ends at the new end, earlier or later, and nothing starts again: no gap and no count-in. An end at the playhead or behind it stops playback at once.
- Under `MediaElementProvider`, in v18 an annotation removed or renamed during its play left the play without an end. Now a removed one leaves the play the last end it had, and a rename (with the store's `rename`) is followed.
- A play that is still starting (the audio context) reads the end when it starts. One whose annotation was moved to end at or before the start of the play does not start.

**Find:** code that writes annotations during playback:

```bash
grep -rnE "playAnnotation|annotationStore|useCreateAnnotationStore" src
```

**Replace with:** nothing to change. To play a range whatever happens to the annotation, play it as a range: `play(annotation.start, annotation.end - annotation.start)`.

## A count-in plays only when Play starts

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/engine`, `@waveform-playlist/playout`, `@dawcore/transport`.

With the native transport (`createAdapter` returning a `NativePlayoutAdapter`) and `setCountInMode('always')`, a `seekTo`, a `setSelection` and continuous play switched on during playback go on with no count-in: they change the running play. In v18 the provider stopped the engine and played it again for each, so every one of them played the count-in in the middle of playback. A `play()`, and a click or Enter on another annotation, are plays, and count in. A seek or a selection during the count-in starts the count-in again and then plays from the new place. `<daw-editor>` does the same.

- **`engine.setPlayEnd(endTime?)` is new:** it moves the end of the play that runs, or takes it away, and sends no `stop` or `play`.
- **`engine.seek(time)` during playback** moves the audio with every adapter of the library. On the Tone.js adapter it moved only the position in v18, and the clips that sounded played on from where they were. The play has no end after it.
- **`PlayoutAdapter.setPlayEnd?(endTime?)` is new and optional.** `engine.setPlayEnd()` stops an adapter without it and plays it again from the position that is heard. The provider calls that after every seek, selection and moved end, so each is heard as a gap, and for an adapter with a count-in, as the count-in. `engine.seek()` by itself calls only the adapter's `seek()`: when that does not move the audio, call `engine.setPlayEnd()` after it.

**Find:** the count-in, `engine.seek` and an adapter of your own:

```bash
grep -rnE "setCountIn|\.seek\(|onPlaybackEnded|PlayoutAdapter" src
```

**Replace with:** nothing to change with the library's adapters. To count in after a seek, stop first: `stop()`, `seekTo(time)`, `play()`. Code that calls `engine.stop()`, `engine.seek(time)` and `engine.play(time, end)` to move a running play can call `engine.seek(time)` and `engine.setPlayEnd(end)`. In an adapter of your own, add `setPlayEnd` ([Implementing a PlayoutAdapter](/docs/framework-agnostic/engine#implementing-a-playoutadapter)).

## `MediaElementProvider`: an annotation played over its own selection keeps its end

**Packages:** `@waveform-playlist/browser`.

An annotation that starts inside the highlighted selection and ends where the selection ends is played as the selection, as under `WebAudioProvider`: continuous play switched on during that play leaves its end, and a Stop or the end returns the cursor to the selection's start. In v18 continuous play took the end away, and the cursor returned to the annotation's start.

**Find:**

```bash
grep -rnE "setContinuousPlay|ContinuousPlayCheckbox" src
```

**Replace with:** nothing to change. To play on past the annotation, clear the selection first (`setSelection(t, t)`), or switch continuous play on before the play starts.

## While paused, the playing annotation follows the cursor

**Packages:** `@waveform-playlist/browser`.

`playingAnnotationId` (and with it `aria-current="true"` and the playing look of the box and the list row) is the annotation the cursor is in while playback is paused: a `seekTo`, a `setSelection`, a click on the timeline or an edit of the annotations moves it, and it is `null` in a gap. The annotation list scrolls to the marked row, as during playback. In v18 it stayed on the annotation playback was paused in until playback ran again. Stopped, it is `null` as before, and a cursor moved then marks nothing. Under `MediaElementProvider`, a player replaced for the same audio during playback (the track renamed, for example) now sets it to `null`, since playback is stopped then; in v18 it kept it. `<daw-editor>` does the same.

**Find:**

```bash
grep -rnE "playingAnnotationId|annotation.*\bisPlaying\b|\bisPlaying\b.*annotation|aria-current" src
```

**Replace with:** nothing to change for an app that shows where the cursor is. One that needs the annotation playback was paused in keeps the id itself when it pauses.

## The playhead stays while a range is selected

**Packages:** `@waveform-playlist/browser`.

`<WaveformPlayhead />` draws the playhead at rest and paused with a range selected too, under both providers, and calls `renderPlayhead` then. In v18 it was hidden until playback started, so pausing inside a range left no mark of where it stopped. A custom playhead stays mounted and keeps its state; it is no longer called on a selection change that leaves the cursor where it is.

**Find:** a custom playhead, and tests that expect none while a range is selected:

```bash
grep -rnE "renderPlayhead|WaveformPlayhead|data-playhead" src
```

**Replace with:** nothing to change when the playhead takes no clicks (`pointer-events: none`, as the default one and `PlayheadWithMarker` have). To hide a custom one as before:

```tsx
function MyPlayhead(props: PlayheadProps) {
  const { selectionStart, selectionEnd } = useSelection();
  if (!props.isPlaying && selectionStart !== selectionEnd) return null;
  return <PlayheadWithMarker {...props} />;
}

<WaveformPlayhead renderPlayhead={(props) => <MyPlayhead {...props} />} />;
```

## A loop stays on its beats when the tempo changes

**Packages:** `@waveform-playlist/engine`, `browser`.

`engine.setTempo()` moves the loop region, which stays on its beats. A loop from 2 to 2.6 s at 120 bpm is from about 1.71 to 2.23 s at 140 bpm: `useLoop()` and the engine's `loopStart` and `loopEnd` say so, the region is drawn there, and that is what plays. `<daw-editor>` does the same. In v18 `useLoop()` and the engine kept 2 to 2.6 s, and so did playback on the Tone.js adapter, while the clips moved.

A loop that is set or switched on while a selection or an annotation plays no longer loops that play: it still ends at its end. The next play that has no end and starts before the loop's end loops; Play after a pause of that play still has the end.

**Find:**

```bash
grep -rnwE "setTempo|setLoopRegion|setLoopRegionFromSelection|setLoopEnabled|loopStart|loopEnd" src
```

**Replace with:** code of yours that moves the loop after a tempo change goes. In a handler like this one, whose `loopStart` is from the last render, it only sets the loop where it is already. Code that reads the loop after the change (an effect on the tempo, `engine.getState()`) would move it twice:

```tsx
// Before
engine.setTempo(140);
setLoopRegion((loopStart * 120) / 140, (loopEnd * 120) / 140);

// After
engine.setTempo(140);
```

To keep a loop on its seconds, set it again after the change:

```tsx
engine.setTempo(140);
setLoopRegion(loopStart, loopEnd); // the values from before the change
```

For a loop that is set during a selection or an annotation there is nothing to replace.

## Beat-based annotations can be edited: a drag, a boundary key and an action button change their beats

**Packages:** `@waveform-playlist/browser`, `annotations`.

Under `WebAudioProvider`, dragging an edge and the boundary keys (`[` `]` `{` `}`) now move the `startBeat` and `endBeat` of a beat-based annotation (one with both), as in `<daw-editor>`. In v18 they changed nothing and wrote a warning.

An action button of the list may change `startBeat` and `endBeat` too, or turn a list from one kind into the other. One that changes only the seconds of a beat-based annotation is still refused, with a warning that names the beats.

Under `MediaElementProvider` they work once it has the new prop `musicalTime`, the tempos of the audio. The seconds of the beat-based annotations then follow their beats at those tempos. Without the prop there is no tempo, and all of these are refused as in v18, with a new text.

If you render `AnnotationText` yourself with a `store` and `controls`, give it the new prop `hasTempo`, a function that says whether there is a tempo. Without it, a button cannot change the times of a beat-based annotation, as in v18. `AnnotationList` passes it. A list component of your own in `AnnotationIntegrationContext` gets it in its props.

**Find:** beat-based annotations, their buttons, and code that waits for the old warning:

```bash
grep -rnE "startBeat|endBeat|AnnotationAction|edits seconds-based annotations only" src
```

**Replace with:** nothing, if the user may edit them. To keep a beat-based list as it is, turn editing off (the `editable` option), or refuse the change in the store's `beforeChange`. A button that changes the seconds changes the beats instead:

```tsx
// Before
action: (annotation) => {
  annotation.end += 0.01;
},

// After, in a beat-based list
action: (annotation) => {
  annotation.endBeat! += 0.25; // a 16th note
},
```

## Beat-based annotations stay on their beats when the tempo changes

**Packages:** `@waveform-playlist/browser`, `core`.

Under `WebAudioProvider`, the `start` and `end` of an annotation with both `startBeat` and `endBeat` now follow the tempos of the arrangement, as in `<daw-editor>`. One on 2 to 2.6 s at 120 bpm is on about 1.71 to 2.23 s at 140 bpm: in your store, where it is drawn, and where a play of it ends. In v18 it stayed at 2 to 2.6 s until your app wrote other seconds. The seconds are also worked out when the provider mounts and after each change of the store, so `start` and `end` that do not match the beats at the tempo are replaced.

The store's subscribers are told of the new seconds, and `beforeChange` is asked. A rule that refuses every change of an annotation leaves it on its old seconds, and is asked again at the next change of the store or the tempo.

When your app writes only the seconds of a beat-based annotation, they are put back, with one warning per annotation: set `startBeat` and `endBeat`. An older list put back after a tempo change gives the warning too, and gets the seconds of the new tempo.

A change of the tempo also ends an annotation edge drag in progress, and the edges go back.

Seconds-based annotations are as before, and so is `MediaElementProvider` without its new prop `musicalTime`. With the prop, the seconds follow the beats there too.

**Find:**

```bash
grep -rnwE "startBeat|endBeat|setTempo|setMusicalTime|beforeChange" src
```

**Replace with:** code of yours that writes the new seconds after a tempo change goes:

```tsx
// Before
engine.setTempo(140);
annotationStore.update((current) =>
  current.map((a) => ({ ...a, start: toSeconds(a.startBeat), end: toSeconds(a.endBeat) }))
);

// After
engine.setTempo(140);
```

A `beforeChange` that locks beat-based annotations should let their new seconds through, or they no longer match the clips. The change is of the seconds alone when the ids, the beats and the text are the same. The sample compares no more than those, so a change of an annotation's `language`, or of a field of your own, passes the lock: compare those too if your app edits them.

```tsx
const isSameButSeconds = (a: AnnotationData, b: AnnotationData | undefined) =>
  a.id === b?.id &&
  a.startBeat != null &&
  a.startBeat === b.startBeat &&
  a.endBeat != null &&
  a.endBeat === b.endBeat &&
  a.lines.join('\n') === b.lines.join('\n');

const annotationStore = useCreateAnnotationStore(() => initialAnnotations, {
  beforeChange: (next, current) => {
    const isTempoChange =
      next.length === current.length && next.every((a, i) => isSameButSeconds(a, current[i]));
    return isLocked && !isTempoChange ? current : next;
  },
});
```

## `beforeChange`: a list adjusted back to what is held tells nobody

**Packages:** `@waveform-playlist/core`, `browser`.

When your `beforeChange` adjusts a change (it returns another list than `next`) and the result has the same content as the list the annotation store holds, the store keeps the array it has and calls no subscriber. In v18 every list but `current` itself was stored and told: a rule that keeps a locked annotation by returning its old object, or that rounds a time back to what it was, gave a notification with nothing in it, and an undo built from the notifications an empty step.

A rule that returns `next` itself is as before, and so is a store without a rule. Every field counts, your own included, and the order; the `lines` are compared by their text. An object or an array in a field of your own is compared by identity: replace such an object to change it. A change made inside it is not seen, and under a rule that adjusts, nobody is told of it.

**Find:**

```bash
grep -rnw "beforeChange" src
```

**Replace with:** nothing, unless your app waits for a notification after every `set` or `update` under such a rule (read `getAnnotations()` after the call), or changes an object in a field of its own in place (give the annotation a new object).

## The arrangement owns the tempo and the time signature

**Packages:** `@waveform-playlist/engine`, `browser`, `playout`, `@dawcore/transport`.

`arrangement.musicalTime` is every tempo and time signature, with or without an engine, and `arrangement.setMusicalTime({ tempos, meters })` replaces them. `useCreateArrangement` and `createArrangement` take them as the option `musicalTime`. `engine.setTempo()` asks the arrangement. The engine tells its audio adapter what to play and reads no tempo from it ([The Tempos and Time Signatures](/docs/framework-agnostic/engine#the-tempos-and-time-signatures)). What follows from that:

- **A new engine keeps them.** `WebAudioProvider` builds a new engine when `createAdapter` or the content of `zoomLevels` changes (new master `effects`, for example). In v18 it was back at 120 bpm and 4/4 until your app set them again, and with the native transport the clips were then heard at the wrong time.
- **A native transport that an engine plays refuses your changes.** `transport.setTempo()`, `removeTempo()`, `clearTempos()`, `setMeter()`, `removeMeter()` and `clearMeters()` throw. In v18 the transport played the clips at their new places while the editor drew them at the old ones. A transport without an engine is as before.
- **What you set on an adapter before its engine is replaced** by what the arrangement has, 120 bpm and 4/4 when it has none, with a warning when that differs: `new NativePlayoutAdapter(audioContext, { tempo: 100 })`, or `transport.setMeter()` in `createAdapter`.
- **The Tone.js adapter plays several tempos and ramps**, as the native transport does. In v18 it had one tempo, and `engine.setTempo(60, 3840)` threw an `Error`. Tone's own Transport runs at them too ([its own entry](#tonejss-transport-runs-at-the-tempos-of-the-arrangement)).
- **A `bpm` you give the engine moves the clips** that are [placed by beats](#audio-clips-stay-where-they-are-when-the-tempo-changes) to their beats at it. In v18 they stayed where they were drawn, and the adapter was not told.
- **`engine.setTempo(bpm)` without a beat is ignored on a timeline with several tempos,** with a warning.
- `engine.getState().bpm` is the tempo at the start of the timeline. In v18 it was the last one set, also after `setTempo(60, 3840)`.
- An adapter that throws on the tempos while an engine is built stops the build: `new EditorEngine()` throws, and `WebAudioProvider` calls `onError` and stays in its loading state until a new `createAdapter` builds an engine.

**Find:**

```bash
grep -rnE "setTempo|setMeter|clearTempos|clearMeters|removeTempo|removeMeter|new NativePlayoutAdapter|new EditorEngine|getState\(\)" src
```

**Replace with:** the tempos and time signatures go to the arrangement, in one call, which moves the clips once:

```ts
// Before
adapter.transport.clearTempos();
adapter.transport.setTempo(100, 0);
adapter.transport.setTempo(80, 7680);
adapter.transport.setMeter(3, 4);
engine.setTempo(100, 0); // for the clips

// After
arrangement.setMusicalTime({
  tempos: [
    { beat: 0, bpm: 100 },
    { beat: 8, bpm: 80 }, // tick 7680 at the 960 of the native transport
  ],
  meters: [{ beat: 0, numerator: 3, denominator: 4 }],
});
```

To replace one list and keep the other: `arrangement.setMusicalTime({ ...arrangement.musicalTime, tempos })`. Code that sets the same tempos again on each new engine goes. Code that counts on 120 bpm after a new engine sets it.

## `BeatsAndBarsProvider` has no `bpm` and no `timeSignature`

**Packages:** `@waveform-playlist/ui-components`, `browser`, `core`.

The beats ruler, the grid and a musical `snap` value go by the tempos and time signatures of the song, every one of them. In v18 they went by one `bpm` and one `timeSignature` of the provider, which could be another tempo than the one that plays. `BeatsAndBarsProvider` keeps `scaleMode` alone.

| In v18                                                   | Now                                                                                                                               |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `<BeatsAndBarsProvider bpm timeSignature>`               | under `WebAudioProvider` the arrangement's: `arrangement.setMusicalTime()`, or the option `musicalTime` of `useCreateArrangement` |
| the same under `MediaElementProvider`                    | its new prop `musicalTime`                                                                                                        |
| the same in a view with neither provider                 | `<MusicalTimeContext value={musicalTime}>` of ui-components around it                                                             |
| `bpm` and `timeSignature` of `useBeatsAndBars()`         | `musicalTime.tempos` and `musicalTime.meters`, each by beat; an empty list is 120 bpm or 4/4                                      |
| `ticksPerBeat` and `ticksPerBar` of `useBeatsAndBars()`  | removed: core's functions of the same names, or `tempoOf(musicalTime)`                                                            |
| `hasTempo` of `useBeatsAndBars()`                        | removed: there always is a tempo                                                                                                  |
| `useBeatsAndBars()` is `null` without the provider       | always an object, with `scaleMode: 'temporal'`                                                                                    |
| `isGridDrawn({ requested, scaleMode, hasTempo })` (core) | removed: the grid is drawn when it is asked for                                                                                   |

What a user sees:

- **A tempo that was only on the provider is gone** until the arrangement has it: the ruler shows 120 bpm in 4/4. TypeScript reports the props. In plain JavaScript they are ignored.
- **Setting it on the arrangement also sets what plays:** MIDI clips and clips on a track in beats move to it. It is refused while something plays or a take is recorded, so make a tempo field unavailable then.
- **A musical `snap` value works without a `BeatsAndBarsProvider`.** In v18 it did nothing, with a warning. Look at each `snap` value in a view with no such provider: clips snap there now.
- **An invalid tempo draws 120 bpm in 4/4**, with a development warning, in `MusicalTimeContext` and the `musicalTime` prop. `setMusicalTime()` throws. In v18 an invalid `bpm` drew no beats.

**Find:**

```bash
grep -rnE "BeatsAndBars(Provider|ContextValue)|useBeatsAndBars|isGridDrawn" src
```

**Replace with:**

```tsx
// Before
const [bpm, setBpm] = useState(126);
const arrangement = useCreateArrangement(tracks);

<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <BeatsAndBarsProvider bpm={bpm} timeSignature={[3, 4]}>
    <button onClick={() => setBpm(90)}>90 bpm</button>
    <WaveformEditor />
  </BeatsAndBarsProvider>
</WebAudioProvider>;

// After
const arrangement = useCreateArrangement(tracks, {
  musicalTime: {
    tempos: [{ beat: 0, bpm: 126 }],
    meters: [{ beat: 0, numerator: 3, denominator: 4 }],
  },
});
// Throws while something plays
const setBpm = (bpm: number) =>
  arrangement.setMusicalTime({ ...arrangement.musicalTime, tempos: [{ beat: 0, bpm }] });

<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <BeatsAndBarsProvider>
    <button onClick={() => setBpm(90)}>90 bpm</button>
    <WaveformEditor />
  </BeatsAndBarsProvider>
</WebAudioProvider>;
```

To show the tempo, read it with `useMusicalTime(arrangement)`. Under `MediaElementProvider`:

```tsx
// Before
<MediaElementProvider track={track}>
  <BeatsAndBarsProvider bpm={98} timeSignature={[4, 4]}>

// After
<MediaElementProvider track={track} musicalTime={{ tempos: [{ beat: 0, bpm: 98 }], meters: [] }}>
  <BeatsAndBarsProvider>
```

## The tempo changes only while nothing plays

**Packages:** `@waveform-playlist/engine`, `browser`.

`arrangement.setMusicalTime()` and `engine.setTempo()` throw an `Error` for another tempo while something plays, while a play waits to start (the audio context, a count-in) and during a take, until its clip is saved (`await stopRecording()` of `useIntegratedRecording`). Nothing has changed then. In v18 the tempo changed at once: on the Tone.js adapter every clip that sounded jumped to its new place, which skipped or repeated beats and could click; on the native one it fell silent until the next clip began. It may come back once audio can be stretched ([#1384](https://github.com/naomiaro/waveform-playlist/issues/1384)). Tempos and ramps set before Play are played through, and other time signatures are accepted at any time.

At rest the paused or stopped cursor, the place Stop returns to and the selection now keep their beats, as the loop and the clips placed by beats do. In v18 they kept their seconds, so Play after a pause went on from another beat.

**Find:**

```bash
grep -rnE "setTempo\(|setMusicalTime\(" src
```

**Replace with:** pause, set the tempo and play again, or make the tempo control unavailable while `isPlaying` or `isStarting` of `useIsPlaying()` is true:

```tsx
// Before
engine.setTempo(140);

// After, with pause and play from usePlaybackControls()
pause();
engine.setTempo(140);
await play(); // from the same beat
```

A paused play of a beat-based annotation still ends on the annotation's beat; an annotation in seconds keeps its seconds. `play()` after a pause in a selection goes on past the selection's end, as before; Space and the Play button play to it. Code that seeks after a tempo change to put the cursor back on its beat goes.

## A tempo is from 1 to 1000 bpm

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/engine`, `@dawcore/transport`, `@dawcore/midi`.

A tempo was any finite number above 0. It is now a number from 1 to 1000, the same rule everywhere (core's `isValidTempo()`, and `tempoProblem()` for the reason). `engine.setTempo()` and `new EditorEngine({ bpm })` throw a `RangeError` for one out of range, as they did for 0. So do the new `arrangement.setMusicalTime()` and `createClipFromBeats()`. The native transport throws an `Error`. A tempo out of range in a MIDI file is left out, with a warning, and the rest of the file loads.

**Find:** where a tempo comes from a user or from saved data:

```bash
grep -rnwE "setTempo|setMusicalTime|createClipFromBeats|bpm|tempo" src
```

**Replace with:** nothing for tempos in that range. Give a tempo field its limits, and check a number before you set it. Set it when the field is left, not at each key: on the way to 120 a user types 1 and 12, and both are tempos.

```tsx
import { isValidTempo } from '@waveform-playlist/core';

<input
  type="number"
  min={1}
  max={1000}
  defaultValue={120}
  onBlur={(event) => {
    const bpm = Number(event.target.value);
    if (isValidTempo(bpm)) engine.setTempo(bpm);
  }}
/>;
```

## Audio clips stay where they are when the tempo changes

**Packages:** `@waveform-playlist/engine`, `@waveform-playlist/browser`, `@waveform-playlist/core`.

`engine.setTempo()` moved every clip, so that it stayed on its beat. Audio clips now keep their place in seconds, and the bar lines move past them. MIDI clips still stay on their beats, as the loop, the selection and the cursor do. The new field `timebase` of a track says which: `'seconds'` or `'beats'`. An audio track without one takes the engine's new option `audioTimebase`, which is `'seconds'` (`'beats'` under a provider with [`timelineAxis={beatsAxis}`](/docs/react/guides/beats-and-bars#even-time-or-even-bars)); a MIDI track is always `'beats'`, and the arrangement refuses one with `'seconds'` (a `TypeError`).

On a track placed by beats only the beats count: `updateTrack` with a clip whose `start` changed and whose `startBeat` did not leaves the clip where it was, with a warning in development. In v18 such a clip went to the new `start`, and back to its beat at the next tempo change. This applies to every MIDI clip, also in an app that never changes the tempo. On a track placed by seconds, `start` places the clip and the `startBeat` beside it is worked out, also when you give another. `moveClip(clipId, delta)`, which moves a clip by `delta` seconds, works on both.

**Find:** tempo changes, clips placed in beats, and tracks given back with changed clips:

```bash
grep -rnE --exclude-dir=node_modules "\.setTempo\(|setMusicalTime\(|createClipFromBeats|startBeat|updateTrack\(|\.setTracks\(" src
```

**Replace with:** nothing, when the audio is to stay. For audio that is to follow the tempo, also clips made with `createClipFromBeats`, which keep their beat only on a track placed by beats:

```tsx
// Before
const track = createTrack({ name: 'Drum loop', clips });

// After
const track = createTrack({ name: 'Drum loop', timebase: 'beats', clips });
```

With an engine of your own, `new EditorEngine({ adapter, audioTimebase: 'beats' })` keeps all audio on its beats, as before.

For a clip placed by beats that gets another `start`, leave its beat out:

```tsx
// Before
arrangement.updateTrack(trackId, (track) => ({
  ...track,
  clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, start: 9 } : clip)),
}));

// After
arrangement.updateTrack(trackId, (track) => ({
  ...track,
  clips: track.clips.map((clip) =>
    clip.id === clipId ? { ...clip, start: 9, startBeat: undefined } : clip
  ),
}));
```

## Tone.js's Transport runs at the tempos of the arrangement

**Packages:** `@waveform-playlist/playout`, `browser`.

While an engine plays the Tone.js adapter, `Tone.getTransport()` has the arrangement's tempos and its first time signature. What your app schedules on it in beats (`"4n"`, `"2:0:0"`, a `Tone.Loop`) is on the beats of the clips, through a seek, a loop and several tempos. In v18 the Transport stayed at 120 bpm, or at the `bpm` your app gave it. What follows from that:

- **A `bpm` your app writes is put back,** with a warning that names `arrangement.setMusicalTime()`. In v18 it changed your own parts, and moved the clips off their times. The first adapter replaces the one you set before it.
- **A place your app moves the Transport to during a play is put back too,** with a warning: `position`, `ticks`, `seconds`, a `stop()` with a `start()` right after it, and a `loop` of its own. In v18 what was scheduled on it moved, clips included. Call `engine.seek(time)`, `engine.setLoopRegion(start, end)` and `engine.setLoopEnabled(true)`, or `seekTo` and the loop controls of `WebAudioProvider` and `<daw-editor>`.
- **`Transport.timeSignature` is the arrangement's,** 4/4 when it has none.
- **`createToneAdapter({ ppqn: 960 })` sets `Transport.PPQ`** when nothing is on the Transport yet, so `"192i"`, a quarter note until now, is a fifth of one. Without the option the PPQ stays 192. `useToneAdapter` takes `ppqn` too.
- **A bounded play is heard to its end.** It stopped up to 0.1 s early.
- `Transport.position` and `Transport.ticks` are the song's. `Transport.seconds` is not, under several tempos: read `engine.getCurrentTime()`.

**Find:**

```bash
grep -rnE "getTransport\(\)|\bTransport\.|\.bpm\b|\.PPQ|timeSignature|[0-9}]i['\"\`]|createToneAdapter\(" src
```

**Replace with:** a tempo goes to the arrangement, and a compensation for the Transport's 120 bpm goes away:

```ts
// Before
Tone.getTransport().bpm.value = 90;
engine.setTempo(90);

// After
arrangement.setMusicalTime({ ...arrangement.musicalTime, tempos: [{ beat: 0, bpm: 90 }] });
```

Make your parts after the adapter, and count the ticks of a part (`"192i"`) in its `ppqn`: [Your own Tone.js parts beside the clips](/docs/framework-agnostic/engine#your-own-tonejs-parts-beside-the-clips).

## A `PlayoutAdapter` is told the tempo and is not asked for it

**Packages:** `@waveform-playlist/engine`, `playout`, `@dawcore/transport`.

`setTempo`, `setMeter`, `ticksToSeconds`, `secondsToTicks`, `secondsToTicksExact` and `previewTempo` are gone from the `PlayoutAdapter` interface, from the Tone.js adapter and from `NativePlayoutAdapter`, and so is `Transport.tickToTimeWithTempo()`. The engine converts with the arrangement's tempos.

An adapter of your own needs none of them: its clips and its loop come in seconds, and again when a tempo moves them. One that uses the tempo itself, for a metronome or for MIDI notes, has the new optional method `setMusicalTime(time)`, which hands it every tempo and time signature in beats. The notes of a clip are in beats: `timedNotes(clip, tempoOf(time))` of core gives their seconds. It is called before the tracks of a new engine and before each change, and with `null` when the engine lets go of the adapter.

**Find:** each name by itself. Calls on a `Transport` that no engine plays (`transport.setTempo()`, `setMeter()`) stay.

```bash
grep -rnw setTempo src
grep -rnw setMeter src
grep -rnw ticksToSeconds src
grep -rnw secondsToTicks src
grep -rnw secondsToTicksExact src
grep -rnw previewTempo src
grep -rnw tickToTimeWithTempo src
```

**Replace with:**

```ts
// Before
adapter.setTempo(140);
adapter.setMeter(3, 4);
const seconds = adapter.ticksToSeconds(3840);
const exact = adapter.secondsToTicksExact(seconds);
const tick = adapter.secondsToTicks(seconds);

// After
import { tempoOf } from '@waveform-playlist/core';

engine.setTempo(140);
arrangement.setMusicalTime({
  ...arrangement.musicalTime,
  meters: [{ beat: 0, numerator: 3, denominator: 4 }],
});
const tempo = tempoOf(arrangement.musicalTime);
const seconds = tempo.beatToSeconds(4); // tick 3840 at 960
const beat = tempo.secondsToBeat(seconds); // not rounded
```

`previewTempo(bpm, atTick)` and `tickToTimeWithTempo()`: `tempoOf()` with the tempos you want to try. In an adapter of your own:

```ts
// Before
setTempo(bpm: number, atTick?: number) {
  this.metronome.setTempo(bpm, atTick);
}

// After
setMusicalTime(time: MusicalTime | null) {
  if (time) this.metronome.setTempos(time.tempos); // { beat, bpm }, empty: 120 bpm
}
```

## `TempoMap` is imported from core

**Packages:** `@waveform-playlist/core`, `@dawcore/transport`.

`TempoMap` and the types `TempoEntry` and `SetTempoOptions` moved to `@waveform-playlist/core`. `@dawcore/transport` does not export them any more, and `TempoMapInternalToken`, which no public call takes, is gone. The ticks of core's `TempoMap` are plain numbers: where your code needs the transport's `Tick`, write `as Tick`, or use the transport's own `timeToTick()`.

**Find:**

```bash
grep -rnwE "TempoMap|TempoEntry|SetTempoOptions|TempoMapInternalToken" src
```

**Replace with:**

```ts
// Before
import { TempoMap, type SetTempoOptions } from '@dawcore/transport';

// After
import { TempoMap, type SetTempoOptions } from '@waveform-playlist/core';
```

## `TempoInterpolation` is imported from core

**Packages:** `@waveform-playlist/core`, `@dawcore/transport`.

The type moved to `@waveform-playlist/core`, with the new `TempoChange` and `MusicalTime`. `@dawcore/transport` does not export it any more.

**Find:**

```bash
grep -rnw TempoInterpolation src
```

**Replace with:**

```ts
// Before
import type { TempoInterpolation } from '@dawcore/transport';

// After
import type { TempoInterpolation } from '@waveform-playlist/core';
```

## `@waveform-playlist/playout` needs `@waveform-playlist/engine` 16

**Package:** `@waveform-playlist/playout`.

The optional peer range on the engine admits 16 only; it admitted 14 and 15. Engine 15 does not read what the adapter now offers: the `outputLatency` and `roundTripLatency` you give `createToneAdapter()`, the end of a running play that moves, and the MIDI tracks of an export. It ignores them without a word.

**Find:** an app that installs the engine itself (`@waveform-playlist/browser` brings its own):

```bash
grep -rn --include=package.json --exclude-dir=node_modules '"@waveform-playlist/engine"' .
```

**Replace with:** the same install for both:

```bash
npm install @waveform-playlist/playout@^15.0.0 @waveform-playlist/engine@^16.0.0
```

## An undo after a tempo change brings clips back to their beats

**Packages:** `@waveform-playlist/engine`, `browser`.

A tempo change is not an undo step, unless you ask for one ([above](#an-undo-can-wait-until-playback-stops)). An undo, a redo or an aborted transaction after one now puts each clip that is [placed by beats](#audio-clips-stay-where-they-are-when-the-tempo-changes) (MIDI, and audio on a track with `timebase: 'beats'`) on the beat it had, at the tempo there is. Move such a clip away from 2 s at 120 bpm, set 140 bpm and undo: the clip is at about 1.71 s. In v18 it was drawn at 2 s; the native transport played it at 1.71 s, the Tone.js adapter at 2 s. `<daw-editor>` does the same.

**Find:**

```bash
grep -rnwE "undo|redo|abortTransaction" src
```

**Replace with:** code of yours that corrects the clips after such an undo goes. For any other there is nothing to replace.

## A split at the playhead during playback is where the playhead is drawn

**Packages:** `@waveform-playlist/browser`.

`splitClipAtPlayhead()` and the S shortcut (`clipSplitting`) split where the playhead is drawn and heard. In v18 they split at the engine's own position, which runs ahead of it during playback: by about 0.1 s with the Tone.js adapter. At rest nothing changes.

**Find:** code that moves the split back by that time:

```bash
grep -rnE "splitClipAtPlayhead|splitClipAt|lookAhead" src
```

**Replace with:** `splitClipAtPlayhead()` alone. To split at a time of your own, call `splitClipAt(clipId, time)`.

## While nothing plays, `engine.getCurrentTime()` is the engine's own position

**Packages:** `@waveform-playlist/engine`.

At rest `engine.getCurrentTime()` returns where the next `play()` begins. In v18 it read the adapter's transport also at rest, which can be somewhere else: with Tone.js, which has one transport for the page, where another editor plays. `useEngineRefs().getPlaybackTime()` returns the engine's position, so it changes in the same way. `engine.pause()` while nothing plays no longer moves the engine there. During playback nothing changes, and neither does `usePlaybackRefs().currentTimeRef`.

While an app plays the adapter's own transport (`adapter.transport.play()` of the native adapter, `getTransport().start()` of Tone.js), nothing plays for the engine: both give the engine's position, not where that transport is.

**Find:** reads of the position, and code that moves, plays or pauses the adapter's own transport:

```bash
grep -rnE "getCurrentTime\(|getPlaybackTime|[tT]ransport(\(\))?[^ ]?\.(seek|play|pause|start|seconds|position)" src
```

**Replace with:** `engine.seek(time)`, which moves the engine and its adapter, and `engine.play()` and `engine.pause()`. Code that goes on playing the transport itself reads its position there: `adapter.transport.getCurrentTime()` of the native adapter, `getTransport().seconds` of Tone.js.

```ts
// Before
adapter.transport.seek(5);
engine.getCurrentTime(); // 5, but engine.play() began where the engine was

// After
engine.seek(5);
engine.getCurrentTime(); // 5, and engine.play() begins there
```

## The time readout and the playing annotation follow what is heard

**Packages:** `@waveform-playlist/browser`.

Under `WebAudioProvider`, `<AudioPosition />` shows the position that is heard, and `playingAnnotationId` changes when it gets to the annotation, as the playhead is drawn. In v18 both followed the engine's own position, which with the Tone.js adapter is about 0.1 s plus the output latency ahead of the sound during playback. Paused and stopped, the readout is as before. Nothing changes under `MediaElementProvider`.

A readout, a meter or a highlight of your own that follows `usePlaybackRefs().currentTimeRef`, `useEngineRefs().getPlaybackTime()` or the `time` of a frame callback still works as in v18 during playback, so with Tone.js it now runs about 0.1 s plus the output latency ahead of the two.

**Find:**

```bash
grep -rnE "currentTimeRef|getPlaybackTime|registerFrameCallback|getLookAhead" src
```

**Replace with:** `visualTimeRef`, or the callback's `visualTime`, wherever the position is shown:

```tsx
// Before
registerFrameCallback('readout', ({ time }) => {
  element.textContent = time.toFixed(2);
});

// After
registerFrameCallback('readout', ({ visualTime }) => {
  element.textContent = visualTime.toFixed(2);
});
```

Keep `currentTimeRef` for the position you give to `play()` or `seekTo()`. Code that takes only the 0.1 s (`getLookAhead()`) off `currentTimeRef` itself is ahead of the playhead by the output latency: show `visualTimeRef`, or take `getOutputLatency()` off as well, which is right except at a loop's wrap. Take neither off `visualTimeRef`.

## `MediaElementProvider`: new audio clears the selection

**Packages:** `@waveform-playlist/browser`.

When the track's `source` or `waveformData` changes, `selectionStart` and `selectionEnd` go to 0, as the cursor already did. In v18 the range stayed, so it could lie outside the new audio, and Play played that range of the new audio. The same audio in a new player (another `name`, fades, the pitch setting) keeps the selection.

**Find:** a `setSelection` near a change of the `track` prop:

```bash
grep -rnE "MediaElementProvider|setSelection" src
```

**Replace with:** nothing to change when the range belongs to the audio. To keep a range for the next audio (two encodings of one recording, for example), set it in an effect of a component below the provider that runs for the new audio:

```tsx
function KeepRange({ source, start, end }: { source: string; start: number; end: number }) {
  const { setSelection } = usePlaybackControls();
  useEffect(() => {
    if (end > start) setSelection(start, end);
  }, [setSelection, source, start, end]);
  return null;
}
```

## An annotation edge drag ends when your app changes the times of the dragged annotation

**Packages:** `@waveform-playlist/browser`.

When your app changes `start`, `end`, `startBeat` or `endBeat` of the annotation whose edge is being dragged, the drag ends there. Your app's times stay, and a neighbour the drag had moved goes back to where it was, or, without `preview`, stays where the drag had it when your app's times cover that place. (With `preview` the store still has the neighbour there, and refuses times over it with its `TypeError`, as in v18.) In v18 the drag went on: the next move or the release wrote the drag's times over your app's, and without `preview` Escape wrote the times from the start of the drag. A change to another annotation or to a text does not end a drag, and neither does what the store's `beforeChange` makes of a move.

Under `WebAudioProvider` an engine that leaves during the drag (a new `createAdapter`, the provider unmounting) cancels it, and the edges go back, as with Escape. In v18 a new engine left the drag running, and without `preview` an unmount left the moves in the store.

`<daw-editor>` does the same.

**Find:** code that writes the times of annotations while the user may drag one (a live feed, a timer): `grep -rnE "annotationStore|useAnnotationDragHandlers" src`

**Replace with:** nothing to change. To keep a drag going, leave the times of the dragged annotation alone until the release; to limit where an edge can go, use the store's `beforeChange`.

## A zoom, `editable` switched off, or a hidden view cancels an annotation edge drag

**Packages:** `@waveform-playlist/browser`.

When the zoom changes or the `editable` option is switched off while the edge of an annotation is dragged, or the edge is let go while the page hides its box (`display: none`), the drag is cancelled, as with Escape: every edge it moved goes back, a linked neighbour's too, and the release stores nothing. In v18 the edge jumped away from the pointer at the next move after a zoom, a drag went on in a hidden view and with `editable` off, and all three were stored. A held clip does the same.

**Find:** code that zooms or switches editing off while the pointer may be down (a shortcut, a timer, a resize): `grep -rnE "zoomIn|zoomOut|samplesPerPixel|setAnnotationsEditable|annotationList" src`

**Replace with:** nothing to change. Where the drag must go on, wait for its release first.

## The drag data of an annotation edge has no `annotationIndex`

**Packages:** `@waveform-playlist/annotations` (`AnnotationBox`), `@waveform-playlist/browser` (`useAnnotationDragHandlers`).

The data of an edge handle that `AnnotationBox` registers with @dnd-kit is `{ annotationId, edge }`. In v18 it had the annotation's place in the list too, `annotationIndex`, which could be another annotation's by the time of the drag. `useAnnotationDragHandlers` goes by `annotationId` alone, so a handle of your own needs it in its data. The `annotationIndex` prop of `AnnotationBox` stays.

**Find:** a drag handler of yours that reads it. The search also finds the prop and the option of core's `updateAnnotationBoundaries`, which stay:

```bash
grep -rnw "annotationIndex" src
```

**Replace with:** a lookup by `annotationId`:

```tsx
// Before
const { annotationIndex, edge } = event.operation.source.data;
const annotation = annotationStore.getAnnotations()[annotationIndex];

// After
const { annotationId, edge } = event.operation.source.data;
const annotation = annotationStore.getAnnotations().find((a) => a.id === annotationId);
```

## `useAnnotationDragHandlers`: a neighbour your app changes during the drag

**Packages:** `@waveform-playlist/browser`.

In v18 an edge drag let go of a neighbour it had moved as soon as your app changed either of its times. Now it lets go of the changed one only:

- When your app sets the `end` of a neighbour whose `start` the drag carries, the `start` stays the drag's and the release lands. In v18 the release could be refused with a warning, because the two annotations overlapped. This holds for the built-in boxes too.
- Without `preview`, Escape puts such a `start` back, and puts a neighbour your app had moved before the drag reached it back where your app put it. In v18 the first stayed where the drag had it, and the second went to where it was at the start of the drag.
- When your app gives a neighbour the drag has moved a new id with the store's `rename`, the drag goes on with it. In v18 the release changed nothing in the built-in boxes (the edge went back to where it was), and without `preview` Escape left the neighbour's edge moved.
- Without `preview`, a `rename` of the dragged annotation cancels the drag, and the edges go back, as with Escape. In v18 the drag ended with the edges moved. With `preview` they were back in v18 too.
- Without `preview`, when your app removes the dragged annotation, the hook gets another `store` or its component unmounts, a neighbour the drag had moved goes back to where it was, in one write of the store just after that. In v18 it stayed where the drag had it. With `preview` it was back in v18 too.

**Find:** `grep -rnE "useAnnotationDragHandlers|annotationStore" src`

**Replace with:** nothing to change.

## The time inputs keep the focus on Enter, and text that is not a time

**Packages:** `@waveform-playlist/ui-components` (`TimeInput`, `SelectionTimeInputs`), `@waveform-playlist/browser` (`SelectionTimeInputs`).

- **Enter** takes the time and the focus stays in the input; before, the input lost it. As before, that Enter does not submit a form around the input.
- **Escape** puts back the time the input had; before, it did nothing. An Escape with nothing to put back is left to the page, for example to close a dialog.
- **Text that is not a time** stays, with `aria-invalid` and a message after the input, until the user changes it, or the value or the format changes. Before, the old time came back and nothing said why.
- **`onChange` and `onSelectionChange`** are no longer called for an edit that ends on the text that was shown, or on a time that `value` already is. Where `format` rounds, a `1` can stand for 1.4: typing the `1` again changes nothing now, and `1.0` sets exactly 1, as before.
- The inputs have `autoComplete="off"` and `spellCheck={false}`: the browser offers no earlier times, and does not mark a time as misspelt.

Each input is now in a `<span>` of its own, with its label and, under it, the space of the message. The space is always there, as high as the message needs, so that nothing on the page moves when it appears. In a row, use `align-items: baseline` instead of `center` to keep the inputs level with the buttons beside them.

`className` stays on the input, and the `<span>` is the item of your flex or grid container. CSS for the input needs a change when it reaches it as a direct child (`.toolbar > input`), gives it a width in percent, or places it as an item (`flex: 1`, `align-self`, `order`, `grid-column`): put such rules on the `<span>`, for example `.toolbar > span`.

Give the message your own words with the new prop `notATime`; the default is `Not a time. Write it like 00:01:23.500`, with the example in the format of the input.

**Find:**

```bash
grep -rnwE "TimeInput|SelectionTimeInputs" src
```

**Replace with:** nothing, unless your app is translated, your CSS places the inputs, or your code or tests wait for the input to lose focus after Enter, or for the old text after a bad one:

```tsx
// Before
<SelectionTimeInputs />

// After
<SelectionTimeInputs notATime={t('notATime')} />
```

## Under `mono`, a take's live preview draws the mix of its channels

**Packages:** `@waveform-playlist/browser`.

With `mono` set, the live recording preview of a stereo take draws one row, the mix of its channels (core's new `mixPeaksToMono`), as the take is drawn once recording stops. In v18 it drew the take's first (left) channel, so the waveform changed shape when the take became a clip. `<daw-editor mono>` draws its preview the same way.

**Find:** tests that check a recording preview's peaks with `mono` (the first line), and snapshot files with `mono` in them (the second):

```bash
grep -rlE --null --include='*.test.*' --include='*.spec.*' "recordingState|useIntegratedRecording|useRecordingSession|WaveformRecordingPreview" src | xargs -0 grep -lw mono
grep -rlw mono --include='*.snap' src
```

**Replace with:** nothing to change in the app; a test that expected the first channel expects the mix.

## The shortcuts of an editor go before the annotation keys of that editor only

**Packages:** `@waveform-playlist/core`, `browser`, `annotations`.

The app's own shortcuts (`additionalShortcuts`) and Stop while playing or recording go before the keys of a focused annotation box or list row. In v18 that held for every annotation on the page; now it holds for the annotations under the same provider as the `<KeyboardShortcuts>` or `usePlaybackShortcuts()`. With one provider, nothing changes for `<AnnotationList>` and the boxes drawn under it. With several:

- one editor plays and focus is on a selected annotation of another: Escape deselects the annotation and the first editor goes on playing; the next Escape stops it. In v18 the first Escape stopped the playing editor and the annotation stayed selected;
- a shortcut of one editor on a key that a focused annotation of another uses (an arrow, Enter) does not run; in v18 it ran in place of the annotation key.

The shortcuts still listen on the whole window for every other key press. A shortcut that should go before the annotation keys of several providers therefore stays in one `<KeyboardShortcuts>` (under two providers it runs twice), and each other provider reserves its key:

```tsx
import { useEffect } from 'react';
import { matchesKeyBinding, registerShortcutsFirst } from '@waveform-playlist/core';
import { KeyboardShortcuts, usePlaybackRefs } from '@waveform-playlist/browser';

const shortcut = { key: 'ArrowDown', action: nextScene };

// Under the first provider
<KeyboardShortcuts additionalShortcuts={[shortcut]} />;

// Under each other provider: its annotations leave the key alone
function ReserveShortcut() {
  const { currentTimeRef } = usePlaybackRefs();
  useEffect(
    () => registerShortcutsFirst(currentTimeRef, (event) => matchesKeyBinding(event, shortcut)),
    [currentTimeRef]
  );
  return null;
}
```

Core's two functions take the editor as a new first argument, so a call written for v18 must change, and `takenBeforeAnnotationKeys` is now `takenByShortcutsFirst`. The editor is the provider's `usePlaybackRefs().currentTimeRef`, or a `<daw-editor>` element. With `null` nothing is registered, and nothing goes first. TypeScript reports each old call. In plain JavaScript an old `registerShortcutsFirst(takes)` throws nothing and has no effect: the check is never asked. The import of the old name fails.

Also with one provider, three uses change:

- a widget of your own built with `useAnnotationKeyboardControls` outside any provider asks no shortcuts: list their combinations in its `reservedBindings`;
- `<AnnotationText>` used on its own no longer asks core by itself whether a shortcut takes F2: give it `takesKeyFirst`, as `<AnnotationList>` does;
- a component of your own given as `AnnotationText` to `AnnotationIntegrationContext` gets `takesKeyFirst` as a prop: one that picks the props it hands to `<AnnotationText>` passes this one on too.

**Find:**

```bash
grep -rnwE "registerShortcutsFirst|takenBeforeAnnotationKeys|AnnotationText|useAnnotationKeyboardControls" src
```

**Replace with:**

```tsx
// Before
useEffect(() => registerShortcutsFirst((event) => event.key === 'F2'), []);
const taken = takenBeforeAnnotationKeys(event);
<AnnotationText annotations={annotations} store={store} />;

// After
const { currentTimeRef } = usePlaybackRefs();
useEffect(
  () => registerShortcutsFirst(currentTimeRef, (event) => event.key === 'F2'),
  [currentTimeRef]
);
const taken = takenByShortcutsFirst(currentTimeRef, event);
<AnnotationText
  annotations={annotations}
  store={store}
  takesKeyFirst={(event) => takenByShortcutsFirst(currentTimeRef, event)}
/>;
```

## A seek moves a play that is still waiting; a selection needs two finite times; a drag without a release changes nothing; Ctrl+click on a Mac plays no annotation

**Packages:** `@waveform-playlist/browser`, `annotations`. `<daw-editor>` does the same in each case.

- **`seekTo` and `setSelection` while a play waits** (the first play, for the audio context; any play, for an engine being rebuilt), under `WebAudioProvider`: the play starts at the new place. After a `seekTo` it has no end; a new range is played to its end. Before, the cursor moved and the audio started at the old place (a play waiting for an engine was already moved by `setSelection`, and by `seekTo` when playback was running as the rebuild began).
- **`setSelection(start, end)`**, under both providers, is ignored with a warning unless both times are finite numbers. Before, a `NaN` was ignored with no warning, `WebAudioProvider` stored an infinite time, and `MediaElementProvider` held one at an end of the audio. A number given as text (an input's `value`) was converted; now it is ignored: pass `Number(value)`.
- **A click on the waveform while stopped** whose release is a few pixels from the press (under 0.1 s) is a click where it was pressed: the cursor goes there and no range stays selected. Before, the cursor went to the left one of the two places, and a range under 0.1 s could stay highlighted.
- **A selection drag while a play waits** moves that play with its release, not with each move. Before, a play that started during the drag (an engine rebuilt meanwhile, or the player of `MediaElementProvider` arriving) played the range drawn so far.
- **A selection drag that ends without a release** (the window loses the focus, the release never reaches the page, the view is removed) changes nothing, under both providers: the selection, the cursor and a paused or waiting play are as they were before the press. Before, while stopped, the range drawn so far stayed the selection, with the cursor at its start.
- **Ctrl+click on an annotation box or on a row of the annotation list** on a Mac opens the context menu and plays nothing. Before, it also selected and played the annotation in Safari and Firefox.

**Find:**

```bash
grep -rnE "setSelection\(|seekTo\(" src
```

**Replace with:** the end of the audio for an infinite end: `setSelection(3, duration)`. `Number(value)` for a time read from an input. A `seekTo` that followed a `play()` and was meant for the cursor alone goes before the `play()`.

## A play that waits is shown: `useIsPlaying()` has `isStarting`

**Packages:** `@waveform-playlist/browser`.

`IsPlayingContextValue` has a new required field, `isStarting` (#1341): a play was asked for and waits, for the audio context (the first play of a page), for a new engine or for the media player. `isPlaying` is false meanwhile, unless the waiting play took the place of one that ran. While a play waits:

- **`<PlayPauseButton>` says Pause and cancels it, `<StopButton>` is available,** and Space and Escape cancel it too, as `pause()` and `stop()` do. Before, the button went on saying Play and Stop was unavailable.
- **The cursor is at the play's start at once:** `play(3)` shows 3. Before, it showed the old place until the audio began.

**Find:** a value you build for the context, and controls of your own that read `isPlaying`:

```bash
grep -rnE "IsPlayingContextValue|useIsPlaying" src
```

**Replace with:** the field in a value you build, and `isPlaying || isStarting` where a control must treat a waiting play as playback:

```tsx
// Before
const value: IsPlayingContextValue = { isPlaying: false, canPlay: true };

const { isPlaying } = useIsPlaying();
<button onClick={() => (isPlaying ? pause() : play())}>{isPlaying ? 'Pause' : 'Play'}</button>;

// After
const value: IsPlayingContextValue = { isPlaying: false, isStarting: false, canPlay: true };

const { isPlaying, isStarting } = useIsPlaying();
const pauses = isPlaying || isStarting;
<button onClick={() => (pauses ? pause() : play())}>{pauses ? 'Pause' : 'Play'}</button>;
```

## `setCurrentTime` is removed: call `seekTo`

**Packages:** `@waveform-playlist/browser`.

`setCurrentTime(time)` of `useEditorControls()` is gone (#1341). It wrote the cursor and left the playback where it was, so the two disagreed. `seekTo(time)` of `usePlaybackControls()` moves both, also before there is an engine.

**Find:**

```bash
grep -rnE "setCurrentTime" src
```

A `setCurrentTime` that is the setter of your own `useState` is not this one.

**Replace with:**

```tsx
// Before
const { setCurrentTime } = useEditorControls();
setCurrentTime(12);

// After
const { seekTo } = usePlaybackControls();
seekTo(12);
```

While stopped or paused both put the cursor there. After `seekTo` a Stop also leaves it there; after `setCurrentTime` it went back to the start of the last play. During playback `seekTo` moves the playback too: it goes on from there.

## Play, pause, stop and seek do the same under both providers and in `<daw-editor>`

**Packages:** `@waveform-playlist/browser`, `media-element-playout`.

The two providers and `<daw-editor>` now run on one play state (#1341). What an app can notice:

- **`useCurrentTime().currentTime` is where the running play started:** 8 after `play(8)`. Before, a play did not change it.
- **A Stop, a Pause, a `seekTo` or a `setSelection` the engine throws on** ends the playback, and the error goes to `onPlayRefused`. Before, a Stop or a Pause threw to the caller and `isPlaying` stayed true. Under `WebAudioProvider` a `seekTo` or a `setSelection` refused during playback already went to `onPlayRefused`; at rest it now does too.
- **A Play after a later engine, or any media player, could not be built** calls `onPlayRefused` and moves the cursor to the time asked for. Before, it did nothing.
- **The promise of `play()`** resolves when no play waits any more: it has started, was cancelled or was refused, or the provider is unmounted or hidden. A play that takes its place is waited for too. Before, it resolved at once while there was no engine or player. It still never rejects.
- **A pause of a paused annotation play that was being resumed** keeps the annotation's end: the next Play still stops there.
- **`play(3, 0)` while stopped** moves the cursor to 3 and plays nothing.
- **A time that is not finite** given to `play` or `seekTo` is ignored with a warning in the console. Before, it was ignored without one. A play may still have an infinite duration: it has no end. Under `MediaElementProvider` `seekTo(Infinity)` still goes to the end of the audio, and `seekTo(-Infinity)`, which went to 0, is ignored.
- **A Play from rest no longer calls the adapter's `stop()` first.** Only an adapter of your own, or a fake one in a test, can see this.
- **`MediaElementProvider` follows a pause and a play made on the audio element itself,** by a media key or by your code on the element: `isPlaying`, the buttons, the cursor and the screen reader messages are as after `pause()` and `play()`. Before, after such a pause the Play/Pause button went on saying "Pause", and a play after the provider's own pause was heard with the button on "Play" and the playhead still. A paused play of an annotation carried on this way keeps the annotation's end, and one inside the selection stops at the selection's end, as with the Play button; from outside the selection it plays on from where the audio is. If the context of the `audioContext` prop is suspended, such a play waits until it has been resumed (before, the audio ran on unheard); a refusal goes to `onPlayRefused`. `<daw-player>` does the same. A `load()` or a new `src` your code gives the element ends what played or was paused, as a new `track.source` does: stopped, at 0, and a screen reader is not told; before, the button went on saying "Pause". The speed shown is the one the element plays at, also when your code sets it on the element (a `load()` puts it back to 1). Code of yours that called `pause()` or `play()` of the provider for this can go.
- **Under `MediaElementProvider`** a selection drag while stopped seeks the audio element once, at the release, and a `timeupdate` of the element while nothing plays no longer moves `currentTimeRef`.

**Find:**

```bash
grep -rnE "(play|pause|stop|seekTo|setSelection)\(|onPlayRefused|currentTime|mediaSession" src
```

**Replace with:** nothing for most apps. Move a `catch` around `stop()` or `pause()` to `onPlayRefused`. Under `MediaElementProvider` a `seekTo()` or a `setSelection()` starts no play: only one made while a play waits, or while the context of the `audioContext` prop is suspended, can be followed by a refusal there. A component that took `currentTime` for the place of the last pause, stop or seek keeps that place itself.

## The clip methods take a clip id, and no track id

**Packages:** `@waveform-playlist/engine`, `browser`.

A clip id is unique across the tracks of an arrangement, so the clip methods find a clip by its id alone, on whichever track holds it. The track id argument is gone from the arrangement's `removeClip`, `moveClip`, `trimClip`, `splitClip`, `getClipBounds` and `constrainTrimDelta`, from the same methods of `EditorEngine` except `removeClip` (which `EditorEngine` does not have), and from `useClipSplitting().splitClipAt`. `addClip(trackId, clip, options?)` keeps its track id: it names where the new clip goes.

| Before                                                            | After                                                    |
| ----------------------------------------------------------------- | -------------------------------------------------------- |
| `arrangement.removeClip(trackId, clipId, options?)`               | `arrangement.removeClip(clipId, options?)`               |
| `moveClip(trackId, clipId, delta)`                                | `moveClip(clipId, delta)`                                |
| `trimClip(trackId, clipId, boundary, delta)`                      | `trimClip(clipId, boundary, delta)`                      |
| `splitClip(trackId, clipId, at)`                                  | `splitClip(clipId, at)`                                  |
| `getClipBounds(trackId, clipId)`                                  | `getClipBounds(clipId)`                                  |
| `constrainTrimDelta(trackId, clipId, boundary, delta)`            | `constrainTrimDelta(clipId, boundary, delta)`            |
| `engine.moveClip(trackId, clipId, delta, skipAdapter?)`           | `engine.moveClip(clipId, delta, skipAdapter?)`           |
| `engine.trimClip(trackId, clipId, boundary, delta, skipAdapter?)` | `engine.trimClip(clipId, boundary, delta, skipAdapter?)` |
| `useClipSplitting().splitClipAt(trackId, clipId, splitTime)`      | `splitClipAt(clipId, splitTime)`                         |

An id no track holds changes nothing, as an unknown track id or clip id did: `moveClip`, `trimClip` and `splitClip` warn (the warning names the clip id), `moveClip` and `constrainTrimDelta` return 0, `getClipBounds` returns `null`, `removeClip` does nothing and `splitClipAt` returns `false`.

Called with the old arguments, TypeScript reports each call. In plain JavaScript, `moveClip`, `trimClip` and `splitClip` throw a `TypeError` and change nothing: the clip id lands where the number goes (`moveClip: delta must be a finite number, got the string "…"`). `removeClip`, `getClipBounds`, `constrainTrimDelta` and `splitClipAt` read the track id as the clip id and change nothing, with no warning: `removeClip` does nothing, `getClipBounds` returns `null`, `constrainTrimDelta` returns 0 and `splitClipAt` returns `false`.

`removeClip(clipId, { undoable: false })` also takes the clip out of every saved state on every track: a clip removed for good after a move to another track no longer comes back through Undo or Redo.

**Find:**

```bash
grep -rnwE "removeClip|moveClip|trimClip|splitClip|getClipBounds|constrainTrimDelta|splitClipAt" src
```

**Replace with:** drop the track id, the first argument.

```typescript
// Before
arrangement.moveClip(track.id, clip.id, 0.5);
arrangement.removeClip(track.id, clip.id, { undoable: false });
const { splitClipAt } = useClipSplitting();
splitClipAt(track.id, clip.id, 2);

// After
arrangement.moveClip(clip.id, 0.5);
arrangement.removeClip(clip.id, { undoable: false });
const { splitClipAt } = useClipSplitting();
splitClipAt(clip.id, 2);
```

## The timeline's scroll area is a region named `Timeline`, and a Tab stop while it has something to scroll

**Packages:** `@waveform-playlist/browser`, `ui-components`.

Each view's scroll area (the element with `data-scroll-container`, in `<Waveform />`, `<WaveformEditor />`, `<MediaElementWaveform />` and a hand-built `WaveformFrame`) is now `role="region"`, named by the new `<WaveformViewOptions timelineLabel>` (`WaveformFrame`'s `timelineLabel` prop; `Timeline` when it is not given, empty or blank). It has `tabindex="0"` while its content is wider than it, and `tabindex="-1"` while everything fits. Tab reaches it in every browser; the arrow keys scroll it, checked in Chromium and Firefox. In Chromium (on a view whose timeline holds focusable content, such as clip headers or annotation boxes) and in WebKit (in our runs) it is one more Tab stop, before that content; Firefox already stopped on an overflowing area. The browser draws its own focus ring on it.

A region is a landmark: on a page with several views, each needs its own name, or a screen reader's list of landmarks shows several `Timeline` regions (axe reports `landmark-unique`).

**Find:** pages with more than one view, and tests that count Tab stops or read the landmarks:

```bash
grep -rnE "<(Waveform|WaveformEditor|MediaElementWaveform|WaveformFrame|WaveformRoot|MediaElementWaveformRoot)([ />]|$)|getByRole\(['\"]region|keyboard\.press\(['\"](Shift\+)?Tab|\.tab\(\)" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --exclude-dir=node_modules .
```

**Replace with:** a `<WaveformViewOptions timelineLabel>` around each view of such a page, and, in tests that run in Chromium (on a view whose timeline holds focusable content) or in WebKit, one more Tab stop in the counts.

```tsx
// Before: two views under one provider, both named Timeline
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <Waveform />
  <WaveformViewOptions waveHeight={40}>
    <WaveformRoot>
      <WaveformTracks />
      <WaveformPlayhead />
    </WaveformRoot>
  </WaveformViewOptions>
</WebAudioProvider>

// After
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <WaveformViewOptions timelineLabel="Editor">
    <Waveform />
  </WaveformViewOptions>
  <WaveformViewOptions waveHeight={40} timelineLabel="Overview">
    <WaveformRoot>
      <WaveformTracks />
      <WaveformPlayhead />
    </WaveformRoot>
  </WaveformViewOptions>
</WebAudioProvider>
```

## The providers announce what happened to a screen reader; remove live regions of your own for it

**Packages:** `@waveform-playlist/browser`, `core`, `engine`, `recording`.

`WebAudioProvider` and `MediaElementProvider` now hold two live regions and say what happened that is not where the focus is: an edit that is an undo step, an undo and a redo, audio that has loaded or could not be loaded, Pause, Stop, the end of a play that had an end, a finished or failed export, a recorded take and a recording that failed. A live region your app has for one of these is now read besides it.

Two elements with `aria-live` are in the page, hidden from sight, in a `<div data-announcements>` where the provider is.

**Find:** live regions of your own, and tests that look for one:

```bash
grep -rnE "aria-live|[rR]ole" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --exclude-dir=node_modules . | grep -E "aria-live|alert|status"
```

**Replace with:** the text without the live region, where the provider announces the same. Keep the live region for a message of `useRecording` or `useMicrophoneAccess` used by themselves, for `onPlayRefused` and `onAdapterError`, and for your app's own.

```tsx
// Before: useIntegratedRecording's error, or ExportWavButton's onExportError
{
  error && <p role="alert">{error.message}</p>;
}

// After: shown here, announced by the provider
{
  error && <p>{error.message}</p>;
}
```

To say it in another language, in other words or not at all, give the provider `announcementText`; for a message of your own use `useAnnounce()`:

```tsx
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  announcementText={{ exportFinished: () => 'Export fertig', paused: () => '' }}
>
```

Every message: [Screen Reader Announcements](/docs/react/guides/screen-readers).

## A take that captured nothing sets `error`; the message of a lost microphone is shorter

**Package:** `@waveform-playlist/recording`.

- A take that is stopped before any audio arrived sets the `error` of `useIntegratedRecording` and `useRecording` to `No audio data captured`. In v18 it was dropped with a console warning only, and `stopRecording()` of `useRecording` still resolves `null`. The next start clears it. When the microphone went away during that take, `error` says so instead.
- The error of a microphone that is unplugged, or whose permission is revoked, is `The microphone was disconnected or its permission was revoked.`, and `startRecording()` with such a stream says `The microphone stream has ended (the device was disconnected or its permission revoked).` Both ended in `Request microphone access again.` in v18. The first is read out by a screen reader now, in the words `<daw-editor>` uses.

**Find:**

```bash
grep -rnE "Request microphone access again|useIntegratedRecording|useRecording\b" src
```

**Replace with:** nothing where the code shows `error.message`. If the user should do something about a lost microphone, say it beside the button that does it:

```tsx
{
  error && !stream && <p>Press "Enable microphone" to record again.</p>;
}
```

## The multitrack view is a group named `Audio editor`

**Packages:** `@waveform-playlist/browser`, `ui-components`.

The outermost element of `<Waveform />`, `<WaveformEditor />` and `<WaveformRoot>` is now a `role="group"` named by their new `aria-label` prop (default `Audio editor`, core's `DEFAULT_EDITOR_LABEL`) or by the element their `aria-labelledby` points at, around the track controls and the timeline's region. `<MediaElementWaveform />` is no group. A hand-built `WaveformFrame` takes the same two props and is a group only with one of them. The canvases of waveforms, piano rolls and spectrograms, and the icons beside the volume slider and in the track menu's button, are hidden from assistive technology, which announced each as an unnamed canvas or image. `<daw-editor>` does the same.

**Find:** pages with more than one multitrack view, tests that look for a group or an image by its role, and CSS or selectors on `[role="group"]`:

```bash
grep -rnE "<(Waveform|WaveformEditor|WaveformFrame|WaveformRoot)([ />]|$)|ByRole\(['\"](group|img|image)|\[role=['\"]?group" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.css' --exclude-dir=node_modules .
```

**Replace with:** a name of its own for each view of such a page; in a test, the group's name (`getByRole('group', { name: 'Vocals' })`). A selector for the tracks' groups, such as `[role="group"]:has(…)`, now also matches the view around them: take the innermost, `[role="group"] [role="group"]`.

```tsx
<Waveform aria-label="Podcast" />
```

## `LoopButton` is a toggle labelled `Loop`

**Packages:** `@waveform-playlist/browser`, `ui-components`.

`<LoopButton />` said its state in its text, `Loop On` or `Loop Off`, which also reads as what a press does. The text is now always `Loop`, `aria-pressed` holds the state, and the button is filled while looping is on and outlined while it is off (in forced colours, the system's highlight while on). `children` replace the text. The tooltips `Enable loop` and `Disable loop` are gone.

A `BaseControlButton` of yours with `aria-pressed` gets the same look: outlined while `aria-pressed` is `false`. The outlined state swaps two theme colours: `buttonBackground` is the colour of its word and frame, and `buttonText` its background. A theme whose `buttonBackground` is a gradient cannot colour a word with it.

A class of yours that sets a background and a word colour wins at rest in both states, which then differ by the frame alone (2 px in the word's colour, while the button is off): give the state that is on, or off, colours of its own (`.my-loop[aria-pressed='true']`). Under the pointer the library's hover colours show, the background in both states and the word too while the button is off, and while the button is unavailable its dimmed colours: a class that colours those as well needs rules of more weight (`.my-loop.my-loop:hover:not([aria-disabled='true'])`). In forced colours the button that is on keeps the system's highlight (its grey while unavailable), whatever your class sets.

**Find:** text queries for the old labels, loop buttons of your own that copied them, and `BaseControlButton` with `aria-pressed`:

```bash
grep -rnE "Loop (On|Off)|(Enable|Disable) loop|LoopButton|BaseControlButton" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --exclude-dir=node_modules .
```

**Replace with:** a query by name and state in a test, and the constant label with `aria-pressed` on a button of your own. With a gradient in `buttonBackground`, give the button a class that sets its `color` and `background` while `aria-pressed` is `false`, or use a plain colour in the theme.

```tsx
// Before
await page.getByRole('button', { name: 'Loop Off' }).click();
<button onClick={toggleLoop}>{isLoopEnabled ? 'Loop On' : 'Loop Off'}</button>;

// After
await page.getByRole('button', { name: 'Loop', exact: true, pressed: false }).click();
<button onClick={toggleLoop} aria-pressed={isLoopEnabled}>
  Loop
</button>;
```

## In forced colours your own colours no longer hide the state of a control

**Packages:** `@waveform-playlist/browser`, `ui-components`, `annotations`.

In forced colours (a high-contrast theme, `forced-colors: active`) some controls draw their state in system colours: a pressed Mute, Solo or Loop is a `Highlight` fill, an unavailable button has `GrayText` text, and a select and the sliders draw themselves. A class of yours that coloured such a control won over that: your colours showed on a pressed Mute or Solo, a select or a slider, and an unavailable button looked like an available one. The library's forced colours for these states are now `!important`, the 2 px focus ring of those that draw one included. What tells no state stays yours: a border on a slider, a `background-image` on a button that is not pressed, your own content in an unavailable button (an icon). Outside forced colours nothing changes: your class wins as before.

**Find:** CSS and styled components of yours that colour these controls:

```bash
grep -rnE "forced-colors|aria-(pressed|disabled)|slider-thumb|range-(thumb|track)|styled\((Base(Button|ControlButton|Select|SelectSmall|Slider)|Button|Slider)\)" --include='*.css' --include='*.scss' --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --exclude-dir=node_modules .
```

**Replace with:** nothing. A rule of your own inside `@media (forced-colors: active)` needs `!important` and more weight than the library's (`.my-mute.my-mute.my-mute[aria-pressed='true']`): use system colours there.

## An annotation's edge handles are 24 px wide, and a click on one selects the annotation

**Packages:** `@waveform-playlist/annotations`, `browser`.

The pointer target at each end of an editable annotation box is 24 px wide (WCAG 2.5.8; it was 8 px). In a box under 72 px wide the handles shrink so that 24 px stay between them, to 8 px at 40 px; under 40 px the part between them shrinks too, and under 16 px each handle is half the box. The look is unchanged: the bar and the background under the pointer are drawn in the 8 px at the box's edge. Since the handles lie over more of the box, a click on one that drags nothing is a click on the box: it selects and plays the annotation, and `AnnotationBox` calls `onClick`. It did nothing before. `<daw-editor>` does the same.

**Find:** boxes of your own around `AnnotationBox`, and tests that press a handle:

```bash
grep -rnE "\bAnnotationBox\b|data-edge|annotation-boundary-(start|end)" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --exclude-dir=node_modules .
```

**Replace with:** nothing, unless your `onClick` does more than select: it now also runs for a click on an edge.

## Clips are a list with a selected clip: the header is no longer a button

**Packages:** `@waveform-playlist/browser`, `ui-components`.

While clips can be dragged (`ClipInteractionProvider`, or `ClipInteractionOptions enabled`), the clips of a view are one list for the keyboard and for a screen reader (#1113): the tracks area is a `listbox` named `Clips`, each track a `group`, each clip an `option` named after the clip and its times. In v18 each clip's header was a button that did nothing, and a clip could be moved and trimmed only by a drag. The [Editing Clips guide](/docs/react/guides/editing-clips) has the keys and the panel. What your app can observe:

- **One Tab stop for all the clips**, on the clip's box (`[data-clip-option]`), not one on each header. The arrow keys go from clip to clip. A press on a header or a trim handle gives the focus to the clip's box.
- **A click on a clip selects the clip** and its track, and draws a line around it in the new theme key `selectedClipIndicatorColor` (left out: `selectedTrackIndicatorColor`; `transparent` for none). `useSelectedClipId()` reads it, `useEditorControls().setSelectedClipId` sets it.
- **`<WaveformEditor>` draws the panel `<ClipControls />` below the tracks** while clips can be dragged. A view of your own places it.
- **Keys that act on a focused clip:** the arrows, Home, End, `[` `]` `{` `}`, Delete, Backspace, and Escape while an edit key is held. `additionalShortcuts` of `<KeyboardShortcuts>` go first, and so does its Escape for Stop while playing or recording; `shortcuts` on `ClipInteractionProvider` gives an action another key. A key the clip uses does not reach an `onKeyDown` around the view, or a listener of yours on `document` or `window`. A listener in the capture phase gets it first, before `defaultPrevented` is set, and so does one added with `addEventListener` to an element around the view: let it leave alone a key whose target is a clip (`event.target.closest('[data-clip-option]')`).
- **ui-components' `ClipHeader` has no role and no Tab stop.** A view you build on ui-components' `Clip` directly passes the new `option` prop (`{ label, isSelected, tabIndex }`) and handles the focus and the keys, or takes `<WaveformTracks>`, which does.
- **The header's text starts 10 px from the clip's edge** (it was 8 px), and the library's buttons have an edge in forced colours.

**Find:** tests and CSS that find a clip by its button or count Tab stops, a panel of your own for the clip, and listeners for the keys above:

```bash
grep -rnE "WaveformEditor|<Clip\b|ClipHeader|ClipInteraction(Provider|Options)|data-clip-id|data-clip-container|ByRole\(.button|\.tab\(|\.keyboard\(|keyboard\.press\(|[kK]ey[dD]own" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.css' --exclude-dir=node_modules .
```

**Replace with:** `getByRole('option', { name: /^Kick/ })` for the clip, and one Tab stop for all clips. To keep `<WaveformEditor>`'s view without the panel, write its composition yourself; your view then needs another way to move and trim that is not a drag:

```tsx
// Before: a view of your own, with a drag as the only way to edit
<ClipInteractionProvider snap="smart">
  <WaveformRoot>…</WaveformRoot>
</ClipInteractionProvider>

// After
<ClipInteractionProvider snap="smart">
  <WaveformRoot>…</WaveformRoot>
  <ClipControls />
</ClipInteractionProvider>
```

## Clip parts carry no dnd-kit attributes, and the trim handles are for the pointer only

**Packages:** `@waveform-playlist/browser`, `ui-components`.

`ClipInteractionProvider` and `<WaveformAnnotationBoxes>` leave dnd-kit's `Accessibility` plugin out of their drag providers, the clip parts and the track reorder grip register with dnd-kit only under a `DragDropProvider` (with none, they registered with dnd-kit's default manager, which keeps every plugin), and the clip parts write their own attributes (#1112). No sensor drags with the keyboard, and the plugin described keyboard dragging on every part.

| Part                                         | Before                                                                                                                                                                                                                                        | Now                                                                                                                                                                           |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A clip's draggable header (`[data-clip-id]`) | `role="button"`, `tabindex="0"`, `aria-roledescription="draggable"`, `aria-pressed="false"`, `aria-grabbed`, `aria-disabled="false"`, `aria-describedby` (instructions)                                                                       | `role="none"`, `tabindex="-1"`, `aria-hidden="true"`, empty `aria-roledescription` and `aria-describedby`: for the pointer only. The clip's box is what has the focus (above) |
| A trim handle (`[data-boundary-edge]`)       | a Tab stop and a nameless `button`, with the same dnd-kit attributes; a press focused it                                                                                                                                                      | the same as the header                                                                                                                                                        |
| The clip container (`[data-clip-container]`) | `tabindex="-1"`; and `role="button"`, `aria-disabled="true"`, `aria-roledescription="draggable"`, … when its header did not drag (clip interaction off), it had no header, or it was drawn while loading; a press on such a header focused it | an `option` while clips can be dragged (above); else no role, no `tabindex` and no dnd-kit attribute. A press on a header that does not drag is the timeline's (below)        |
| The track reorder grip                       | `aria-roledescription="draggable"`, `aria-pressed`, `aria-grabbed`, `aria-describedby`                                                                                                                                                        | a native `button` named `Drag to reorder track <name>`, with none of them                                                                                                     |

A clip header that does not drag is part of the timeline, as on `<daw-editor>`. With clip interaction off, or on a clip still loading, a click on it moves the playhead and selects the track, a drag from it draws a selection, and focus goes to the timeline, as for a press on the clip body; it did none of these and focused the clip, because the check for "this press starts a drag" read dnd-kit's attributes, which the clip's container had in those cases. On the take being recorded, a click on its header moves the playhead and selects the track, and focus goes to the timeline; it reached no handler and focused the clip. A custom view on ui-components' `WaveformFrame` gets this through its `onTracksMouseDown` and `onTracksClick`: a press that starts on such a header reaches them, with the tracks area as `currentTarget`.

**Find:** tests, CSS and markup that select the parts by dnd-kit's attributes or by `role="button"`, tests that count Tab stops or buttons, and a `DragDropProvider` of your own:

```bash
grep -rnE "aria-roledescription|aria-grabbed|aria-pressed|aria-describedby|DragDropProvider|role=.button.|keyboard\.press\(.(Shift\+)?Tab.\)|\.tab\(|getAllByRole\(.button." --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.mjs' --include='*.cjs' --include='*.css' --include='*.scss' --include='*.html' --exclude-dir=node_modules .
```

**Replace with:** the data attributes (`[data-clip-id]:not([data-boundary-edge])` for the draggable header, `[data-boundary-edge]` for a trim handle, `[data-clip-container]`), and in a test that counts Tab stops, one stop for all the clips instead of three for each. With your own `DragDropProvider`, leave the plugin out as the [custom drag setup guide](/docs/react/guides/custom-drag-setup) does; it otherwise still puts its attributes on the parts:

```tsx
import { Accessibility } from '@dnd-kit/dom';

// Before
<DragDropProvider sensors={sensors} onDragStart={onDragStart} /* … */>

// After
<DragDropProvider
  sensors={sensors}
  plugins={(defaults) => defaults.filter((plugin) => plugin !== Accessibility)}
  onDragStart={onDragStart} /* … */
>
```

## A fade whose `type` is not a fade curve type is refused

**Packages:** `@waveform-playlist/engine`, `media-element-playout`, `browser`.

A clip's `fadeIn` or `fadeOut` whose `type` is not one of `linear`, `logarithmic`, `sCurve` and `exponential` (core's new `FADE_TYPES`) is refused, as a fade whose `duration` is not a number is. Before, any value entered (`'bogus'`, `''`, a misspelt `'scurve'`) and the fade played linear. The arrangement (`useCreateArrangement`, and `setTracks`, `addTrack`, `addClip` and `updateTrack` on it) throws a `TypeError` for a loaded clip with one, `Track "A", clip "c1": fadeOut.type must be one of linear, logarithmic, sCurve, exponential, got the string "scurve"`, before anything changes; a loading clip with one stays a loading clip when its audio arrives, with that reason. A `type` that is `undefined` or `null` is not given, and plays the default curve ([the next entry](#a-fade-with-no-type-plays-logarithmic-as-it-is-drawn)). `MediaElementProvider` (its `MediaElementTrack`) does not play such a fade, with a warning (`media element track "Track": fadeIn.type must be one of linear, logarithmic, sCurve, exponential, got the string "bogus" — the fade is not played`), where it played it linear; a fade whose `duration` is not a finite number of 0 or more is not played either, now with a warning too (`fadeIn.duration must be a finite number >= 0, got NaN — the fade is not played`), where it was dropped silently. Its view does not draw such a fade: in v18 it drew one whose `type` was not a curve type, or whose `duration` was a numeric string (one whose `duration` was `NaN`, below 0 or `Infinity` drew nothing then either). Core's `fadeProblem(fade, label)` is the rule all of these use: call it to check a fade before you pass it. TypeScript already refused these values (`FadeType`); this reaches fades built from JSON or plain JavaScript.

**Find:** fades built from data a user or a file gives (an object literal, a shorthand property, JSON):

```bash
grep -rnwE "fade(In|Out)" src
```

**Replace with:** a type checked with core's `isFadeType` before the fade is built.

```ts
import { isFadeType } from '@waveform-playlist/core';

// Before
const fadeIn = { duration: saved.fadeInSeconds, type: saved.fadeInCurve };

// After
const fadeIn = {
  duration: saved.fadeInSeconds,
  ...(isFadeType(saved.fadeInCurve) && { type: saved.fadeInCurve }),
};
```

## A fade with no `type` plays logarithmic, as it is drawn

**Packages:** `@waveform-playlist/core`, `playout`, `media-element-playout`, `browser`.

A clip fade whose `type` is `undefined` or `null` now plays and exports with a logarithmic curve, the curve the waveform view draws for it. In v18 it was drawn logarithmic and played and exported linear. The default is one constant, core's new `DEFAULT_FADE_TYPE` (`'logarithmic'`), read by the Tone.js adapter (`useToneAdapter`), `MediaElementProvider`, `useExportWav`, `<daw-editor>` and the view's `FadeOverlay`. Core's own functions follow it: `scheduleClipFades` and `scheduleLiveClipFades` schedule an untyped fade with it, `applyFadeIn` and `applyFadeOut` default their `type` to it, and `generateCurve` falls back to it for a value that is not a curve type (all were linear). A fade with a `type` sounds as before, but for its ends: core's logarithmic and sCurve curves (`logarithmicCurve`, `sCurveCurve`, `generateCurve`) now put their points at `i / (length - 1)`, so a fade-in ends at exactly the clip's gain and a fade-out at exactly 0 (a logarithmic fade-in ended 0.0003 dB low), far below hearing. `exponentialCurve` and `generateCurve('exponential')`, which no player used, now return the ramp an exponential fade plays, from 0.001 to 1, instead of `exp(2x - 1) / e` (which started at 0.135). The view now draws every type with core's new `fadeGainAt`, the curve the players schedule: a logarithmic fade's drawing moves by up to 1.1% of its height, and an exponential one is drawn as the played ramp from 0.001 rather than as `x²`, at the clip's gain (the tracks part passes it to `Clip`'s new `gain` prop; a hand-built view passes it to `Clip` or `FadeOverlay`), since the ramp starts at 0.001 whatever the gain and is a line at a gain at or below 0.001.

**Find:** fades without a `type`. The first command lists one-line literals with no `type` on the line; a line that holds a typed and an untyped fade, a literal over several lines, a fade built in code and the `applyFade*` calls with three arguments come from the second, broad command, read by hand:

```bash
grep -rnE "fade(In|Out)\??: *\{[^}]*\}" src | grep -vw type
grep -rnwE "fade(In|Out)|applyFade(In|Out)|generateCurve" src
```

**Replace with:** nothing, to take the new sound (it matches the drawing); or `type: 'linear'` to keep the old one, which the view then draws linear too.

```ts
// Before: played linear, drawn logarithmic
const clip = createClipFromSeconds({ audioBuffer, start: 0, fadeIn: { duration: 0.5 } });
applyFadeOut(gain.gain, start, 1);

// After: keeps the linear sound
const clip = createClipFromSeconds({
  audioBuffer,
  start: 0,
  fadeIn: { duration: 0.5, type: 'linear' },
});
applyFadeOut(gain.gain, start, 1, 'linear');
```

## A WAV export has two channels, also when every track is mono

**Packages:** `@waveform-playlist/browser`, `core`.

`exportWav()` and `<ExportWavButton>` now write two channels unless you ask for one with the new `channels` option, for the mix and for one track (`trackId`). In v18 the file had one channel when every audible track was mono (the mono pan law and mono clips). One channel is the mix of both sides, (left + right) / 2, so the built-in Tremolo on a centred mono track came out as a fixed gain and a panned track lost its place. The file of an all-mono project is now twice as large. A centred mono track has the same level as before on each side, and a panned one has the level of live playback. An export that had two channels does not change.

A `channels` that is not `1` or `2` rejects the export with a `TypeError`.

**Find:** exports of mono tracks whose file is uploaded, measured or read by code that expects one channel:

```bash
grep -rnE "\bexportWav\b|useExportWav|ExportWavButton" src
```

**Replace with:** nothing, to take the stereo file; or `channels: 1` for a file of one channel. It mixes stereo tracks down too.

```tsx
// Before: one channel when every audible track is mono
await exportWav(tracks, trackStates, { filename: 'voice' });
<ExportWavButton filename="voice" />;

// After: one channel, whatever the tracks are
await exportWav(tracks, trackStates, { filename: 'voice', channels: 1 });
<ExportWavButton filename="voice" channels={1} />;
```

`trackChannelCount` and its type `TrackChannelSource`, which only this export's old rule read, are removed from `@waveform-playlist/core`.

**Find:**

```bash
grep -rnwE "trackChannelCount|TrackChannelSource" src
```

**Replace with:** the count from the clips' buffers.

```ts
// Before
const channels = trackChannelCount(track);

// After
const channels = Math.max(1, ...track.clips.map((clip) => clip.audioBuffer?.numberOfChannels ?? 1));
```

## A WAV export runs on until its effects are quiet, and ends with the last clip without them

**Package:** `@waveform-playlist/browser`.

A file made by `exportWav()` or `<ExportWavButton>` ended 0.1 s after the last clip, and cut off a reverb or delay that was still ringing. Now:

- **With an effect that is heard** (on the master chain or on an audible track, and not bypassed) the file runs on until the output is quiet, about -90 dBFS, at most 60 s after the last clip. An effect that still sounds then ends there, with a 10 ms fade. The export renders 60 s more than the content and cuts off what is not needed: most of the time of a short project's export, and more memory for a long one.
- **Without effects** the file ends exactly at the end of the last clip, or of the last MIDI note still fading out. The 0.1 s of silence is gone.
- **One track's file** (`trackId`) is as long as the mix, tail included. To know that length its export also renders the tracks of the mix that can ring on, so it takes longer. `createOfflineTrackEffects` is called for every track in every export; v18 called it only for the tracks it rendered.
- **A new `duration`** (`exportWav()`'s options, a prop of `<ExportWavButton>`) is the file's length exactly. To export every track, export the mix first and pass its `duration` for each: equal lengths, and the mix is measured once ([One File per Track](./api/hooks.md#one-file-per-track)).
- **The chains of the effects hooks** are rendered as they are when the export starts. In v18 an export that waited for another one read them when its own render began.
- **Tone's `Reverb` is in every export** through the functions of `useDynamicEffects()` and `useTrackDynamicEffects()`. It makes its impulse response asynchronously, and the export of a short project started without it, so the file had no reverb. An `effectsFunction` of your own still has to wait for it: `await reverb.ready`.
- `ExportResult.duration` is the length of `audioBuffer`, the tail included.
- **Tracks without any clip** reject with `No clips to export`. Before, the file was 0.1 s of silence. `<ExportWavButton>` is available while the first clips load, so a press then goes to `onExportError`. With a `duration` they are exported, as silence.
- **The type `WamEffectInstance`** (`@waveform-playlist/browser/tone`) has the new member `captureForExport()`, which gives the plugin with the settings it has now. `createWamEffectInstance()` sets it; code that builds the object itself adds it.

**Find:** code that works out an exported file's length from the timeline:

```bash
grep -rnE "\bexportWav\b|useExportWav|ExportWavButton|duration \+ 0?\.1" src
```

**Replace with:** the length the export returns. `<ExportWavButton>`'s `onExportComplete` gets only the file: call `useExportWav()` from a button of your own to have the length.

```tsx
// Before
const seconds = duration + 0.1;

// After
const { duration: seconds } = await exportWav(tracks, trackStates, options);
```

## WAV export renders MIDI tracks

**Packages:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`), `@waveform-playlist/engine`, `@waveform-playlist/playout`.

`exportWav()` and `<ExportWavButton>` left MIDI tracks out of the file. They now render them, with the voices that play them: the SoundFont given to `useToneAdapter({ soundFontCache })`, else the built-in synths. The file ends when the last note has faded out, which can be after the last clip. The playout adapter makes the audio, through the new optional `prepareMidiRender(track)` of the engine's `PlayoutAdapter`. The Tone.js adapter has it; `NativePlayoutAdapter` plays no MIDI and has none. With an adapter that has none, and where there is no adapter (`useExportWav()` outside `WebAudioProvider`, or inside `MediaElementProvider`), MIDI tracks are still left out, now with a warning in the console for each.

**Find:** exports, and adapters of your own that play MIDI:

```bash
grep -rnE "\bexportWav\b|useExportWav|ExportWavButton|PlayoutAdapter\b" src
```

**Replace with:** nothing, on the Tone.js adapter. To export without the MIDI tracks, mute them for the export:

```tsx
// Before
await exportWav(tracks, trackStates);

// After: the file has no MIDI
const withoutMidi = trackStates.map((state, i) =>
  tracks[i].kind === 'midi' ? { ...state, muted: true } : state
);
await exportWav(tracks, withoutMidi);
```

A muted track still counts for the length of the file, as every track does. Do not leave the MIDI tracks out of `tracks` instead: the file would then end with the last audio clip, and a session with MIDI alone would be refused with "No tracks to export".

An adapter of your own renders MIDI once it has [`prepareMidiRender()`](/docs/framework-agnostic/engine#playoutadapter).

## Fades are drawn with a line along the curve, and at the lengths they play

**Packages:** `@waveform-playlist/ui-components` (through `<WaveformFades />` in `@waveform-playlist/browser`).

Each fade drawn by `<WaveformFades />` now has a 1 px line along its curve, beside the see-through fill, also outside forced colours: the fill alone is under 3:1 against the waveform it covers. The line is the theme's new optional `fadeCurveColor`, and without it the theme's `clipBoundaryColor` (new in this release too: the trim handle's line, black in `defaultTheme` and `#b44709` in `darkTheme`). A clip whose fades together run longer than the clip draws them shortened in proportion, the lengths the players play; in v18 the two overlays overlapped. `FadeOverlay` draws a fade-out's path left to right as shown, with no CSS mirror (`transform: scaleX(-1)`).

**Find:** a custom theme (its `fadeOverlayColor`), and CSS or tests that read the fade's `<svg>` transform or its path data.

```bash
grep -rnwE "fadeOverlayColor|scaleX|data-fade-curve|data-fade-area" src
```

**Replace with:** nothing, to take the line in the trim handle's colour; or `fadeCurveColor` for a line of its own colour, 3:1 against what a clip draws below the curve (the waveform, its played part, the piano roll).

```ts
// Before: the fade had no line outside forced colours
const theme = { ...darkTheme, fadeOverlayColor: 'rgba(255, 136, 0, 0.4)' };

// After: the fades get a line of their own colour
const theme = {
  ...darkTheme,
  fadeOverlayColor: 'rgba(255, 136, 0, 0.4)',
  fadeCurveColor: '#ffcc00',
};
```

## The track controls are 24 px targets, and their rows have no margin

**Packages:** `@waveform-playlist/ui-components`, `browser`.

Each control of a track is a pointer target of at least 24 × 24 CSS px (WCAG 2.5.8; core's `MIN_TARGET_SIZE`):

| Control                                                  | Before                    | Now                 |
| -------------------------------------------------------- | ------------------------- | ------------------- |
| `Button` (`<TrackMuteButton />`, `<TrackSoloButton />`)  | 22 px high                | 24 px high or more  |
| `CloseButton` (`<TrackRemoveButton>`)                    | 20 × 16 px                | 24 × 24 px          |
| `TrackMenu`'s button (`<TrackMenuButton />`)             | 24 × 20 px                | 24 × 24 px          |
| `ReorderRail` (`<TrackReorderGrip />`)                   | 16 × 52 px, three buttons | 24 × 72 px, 24 each |
| `Slider` (`<TrackVolumeSlider />`, `<TrackPanSlider />`) | an input 5 px high        | an input 24 px high |

The slider still draws a 5 px line; its thumb is 14 px with its ring (12 px with no ring in v18). The line is the input's track pseudo-element, and the input itself is transparent. `ButtonGroup` and `SliderWrapper` have no bottom margin (they had 0.3rem and 0.2rem) and take no height from the page's `line-height`. `SliderWrapper` and `Header` set `box-sizing: border-box`, so on a page without that rule the slider icons and the L and R no longer touch the panel's edges: the sliders are 124 px wide in a 200 px panel, where they were 148 px and their row stuck out of the panel by about 15 px on each side. The browser's focus ring of the sliders, the remove button, the track menu's button and the reorder buttons is drawn inside the control (core's `INSET_FOCUS_RING_OFFSET`), and a move button under the pointer changes the colour of its arrow, not its fill. Beside a `<TrackReorderGrip />` the panel keeps 24 px free on both sides (it was 18), so its sliders are 9 px shorter in a 200 px column; in a column under 148 px the left side gives way. The reorder buttons need a track 72 px high to be drawn whole (52 px before).

**Find:** a panel of your own built from these parts, CSS for them, and screenshots or tests that read their sizes:

```bash
grep -rnwE "ButtonGroup|SliderWrapper|Slider|ReorderRail|CloseButton|TrackMenu|TrackMenuButton|TrackMuteButton|TrackSoloButton|TrackVolumeSlider|TrackPanSlider|TrackReorderGrip|TrackRemoveButton" src
```

**Replace with:** in a panel of your own, add the space you want between the rows (`<ButtonGroup style={{ marginBottom: '0.3rem' }}>`), check that the rows fit the track's height, and give `ReorderRail` 24 × 72 px. A `background` you set on the slider's input colours its whole 24 px box: theme the line with `sliderTrackColor`. The default panel is in the next entry.

## A track is 100 px high by default, and the default panel leaves out a slider that does not fit

**Packages:** `@waveform-playlist/core`, `ui-components`, `browser`.

`waveHeight`, the height of one channel, is 100 px when you give none (core's `DEFAULT_WAVE_HEIGHT`). It was 80. This holds for both providers and for ui-components' `Channel` and `WaveformViewInfoContext`.

The default panel (`<DefaultTrackControls />`, which `<WaveformTrackControls />` draws without children) is a row with the name, the buttons and the two sliders, and needs a track 98 px high for all of it. In v18 a lower track squeezed the row with the name, then cut the panel at the bottom. Now the panel leaves out what has no room, at the same heights as `<daw-editor>` (core's `trackSliderMinHeights`), and the name and the buttons stay whole:

| Height of the track | The default panel draws               |
| ------------------- | ------------------------------------- |
| 98 px or more       | the name, the buttons, volume and pan |
| 74 to 97 px         | the name, the buttons and volume      |
| 50 to 73 px         | the name and the buttons              |

The height of a track is `waveHeight` times its channels, plus 24 px with `<WaveformClipHeaders />`. Buttons that grow with the page's text size need more. The children of `<DefaultTrackControls>` need their own height as well: at 100 px a child takes the place of the pan slider. A slider that has the focus, or is being dragged, stays until that ends. A slider that is left out is not in the page: the track's volume and pan keep their values, and the mixer actions still change them.

The panel is as high as its track, so an app that sets a lower height, or adds a control of its own, sizes or designs its controls for that height, with [a panel of its own](/docs/react/guides/track-management#composing-a-panel-from-the-pieces).

**Find:** a view that gives no height, a lower one, a layout that counts 80 px, and a child in the default panel:

```bash
grep -rnE "<(Waveform|WaveformEditor|MediaElementWaveform|WaveformRoot|MediaElementWaveformRoot|Channel)\b|waveHeight|DEFAULT_WAVE_HEIGHT|WaveformViewInfo|<DefaultTrackControls>" src
```

**Replace with:** nothing to take the new height. To keep the old one, give it; the default panel then draws no pan slider for a mono track without clip headers:

```tsx
<WaveformViewOptions waveHeight={80}>
  <WaveformEditor />
</WaveformViewOptions>
```

With a child in the default panel, add the child's height (`waveHeight={124}` for a button 24 px high) to keep both sliders. A panel you compose from the pieces leaves nothing out: give its tracks the height its rows need.

## A clip header is 24 px high, and a row with headers is 2 px higher

**Packages:** `@waveform-playlist/core`, `ui-components`, `browser`.

The header of a clip moves the clip, so it is a pointer target: 24 px high, its 1 px line included (WCAG 2.5.8). It was 22 px. ui-components' `CLIP_HEADER_HEIGHT` keeps its name and has the new value, core's `DEFAULT_CLIP_HEADER_HEIGHT`, which `<daw-editor>` uses too. The waveform keeps its height, so each row of a view with `<WaveformClipHeaders />` is 2 px higher, its controls with it. On a page without a `box-sizing: border-box` rule the line was drawn below the 22 px and moved the waveform down 1 px, out of its row; it no longer does. Under a timescale the track controls were drawn 1 px lower than their rows; they now start with them, and the whole view is 1 px less high.

**Find:** a view with headers, the constant, and layouts, tests or screenshots that count 22 px:

```bash
grep -rnE "WaveformClipHeaders|CLIP_HEADER_HEIGHT|hasClipHeaders|showHeader" src
```

**Replace with:** nothing to take the new height. In a height of your own (a container as high as the rows) use the constant, or 24 for 22. For rows as high as before, take 2 px from `waveHeight`.

## The built-in themes have new colours, and a trim handle draws a solid line

**Packages:** `@waveform-playlist/ui-components`, `browser`.

A clip's trim handle was a see-through white, invisible on `defaultTheme`. It draws a solid line now, 2 px under the pointer and 4 px while dragged, in the new optional theme key `clipBoundaryColor`. The colours below changed so that this line, and a slider's track, are 3:1 against what is next to them (the piano roll's are in the next entry):

| Key                                 | Theme          | v18                      | Now                      |
| ----------------------------------- | -------------- | ------------------------ | ------------------------ |
| `selectedWaveFillColor`             | `defaultTheme` | `#00b4d8`                | `#00a1c1`                |
| `sliderTrackColor`                  | `defaultTheme` | `#ddd`                   | `#767676`                |
| `waveOutlineColor`                  | `darkTheme`    | `#c49a6c`                | `#ffb15e`                |
| `waveFillColor`                     | `darkTheme`    | `#1a1612`                | `#000000`                |
| `waveProgressColor`                 | `darkTheme`    | `rgba(100, 70, 40, 0.6)` | `rgba(100, 70, 40, 0.4)` |
| `selectedWaveOutlineColor`          | `darkTheme`    | `#e8c090`                | `#ffdca8`                |
| `selectedWaveFillColor`             | `darkTheme`    | `#241c14`                | `#000000`                |
| `selectedTrackBackground`           | `darkTheme`    | `#e8c090`                | `#ffdca8`                |
| `clipHeaderBackgroundColor`         | `darkTheme`    | `rgba(20, 16, 12, 0.85)` | `#14100c`                |
| `selectedClipHeaderBackgroundColor` | `darkTheme`    | `#3a2c20`                | `#24180e`                |
| `sliderTrackColor`                  | `darkTheme`    | `#555`                   | `#808080`                |

A pressed Mute and Solo and the remove button take their colours from the new optional keys `muteButtonColor`, `soloButtonColor`, `pressedButtonTextColor` and `removeButtonHoverColor`. In `darkTheme` a pressed Mute is `#d08070` and a pressed Solo `#63c75f`, both with dark text; they were `#dc3545` and `#128293` with white text, which a theme without the keys keeps.

**Find:** the themes, and screenshots that hold these colours:

```bash
grep -rnE "darkTheme|defaultTheme|WaveformTheme|theme=" src
```

**Replace with:** nothing, to take the new colours; to keep an old one, set its key to the v18 value. A dark theme of your own that does not start from `darkTheme` sets `clipBoundaryColor`, or the line is `defaultTheme`'s black: a colour 3:1 against both the waveform's colours ([Theming](/docs/react/guides/theming)).

```ts
// Before
const theme: Partial<WaveformTheme> = {
  waveOutlineColor: '#101418',
  waveFillColor: '#cfe3f7',
};

// After
const theme: Partial<WaveformTheme> = {
  waveOutlineColor: '#101418',
  waveFillColor: '#cfe3f7',
  clipBoundaryColor: '#3f78b5',
};
```

## A selected MIDI clip changes its background, not its notes: `pianoRollSelectedNoteColor` is removed

**Packages:** `@waveform-playlist/ui-components`, `browser`.

A MIDI clip on the selected track was drawn with notes of another colour (`pianoRollSelectedNoteColor`) on the same background. Its notes now keep `pianoRollNoteColor`, and its background changes to the new optional `pianoRollSelectedBackgroundColor`, as a selected waveform's does; the row beside the clip takes it too. The theme key `pianoRollSelectedNoteColor` and the prop `selectedNoteColor` of `PianoRollChannel` are removed; `PianoRollChannel` takes `selectedBackgroundColor`. In `defaultTheme` the notes are darker, `#276565` (v18: `#2a7070` on a dark `#1a1a2e`; the light theme's piano roll is now light, `#f4f4f8`).

**Find:**

```bash
grep -rnwE "pianoRollSelectedNoteColor|selectedNoteColor|pianoRollNoteColor|pianoRollBackgroundColor" src
```

**Replace with:** remove `pianoRollSelectedNoteColor`, and give the selected background. Without it a theme gets `defaultTheme`'s light blue, so a custom dark theme sets it. Keep the notes at least 3:1 against both backgrounds.

```ts
// Before
const theme = {
  ...myDarkColours,
  pianoRollNoteColor: '#c49a6c',
  pianoRollSelectedNoteColor: '#e8c090',
  pianoRollBackgroundColor: '#0d0d14',
};

// After
const theme = {
  ...myDarkColours,
  pianoRollNoteColor: '#c49a6c',
  pianoRollBackgroundColor: '#0d0d14',
  pianoRollSelectedBackgroundColor: '#2b1a08',
};
```

## The selected track has a mark, and its controls are a named group

**Packages:** `@waveform-playlist/browser`, `ui-components` (the theme key), `core` (the widths).

The selected track was shown by a tint only, which is under 3:1 against an unselected track and disappears in forced colours. It now also has a bar at the start of its controls and a line above and below the whole track, in the theme's new optional `selectedTrackIndicatorColor`, drawn over the content (nothing moves, and it takes no pointer events). `MediaElementWaveform` draws none. Each track's slot in the controls column is a `role="group"` named after the track, and the selected one has `aria-current="true"`. `<daw-editor>` does the same.

**Find:** a custom theme; CSS of your own that marks the selected row; tests that look for `aria-current` or for a group by its role.

```bash
grep -rnE "data-selected|aria-current|selectedTrack(Controls)?Background|role[:=] ?.?group|ByRole\(.group" src
```

**Replace with:** in a custom dark theme, set the mark (without it the mark is `defaultTheme`'s dark blue). For a mark of your own, set it to `transparent`. A selector such as `[aria-current="true"]` for the playing annotation now also finds the selected track: scope it to the annotation's box or row.

```ts
const theme = {
  ...myDarkColours,
  selectedTrackIndicatorColor: '#c4530f', // 3:1 against your selected track's colours
};
```

## Focus, or a click on any control, selects the track

**Packages:** `@waveform-playlist/browser`.

A track became the selected one by a click in its slot of the controls column, except on a control that stops its click. It now also does when focus enters a control there (`Tab`, `Shift+Tab`, `element.focus()`), so a keyboard user can select a track, and a click on any control selects, as a new value of a slider does. `<daw-editor>` does the same. What follows from it:

- Tabbing through the controls moves the selection from track to track, and with it what your app and the shortcuts do with the selected track: the track a split (`S`) cuts, and the track your recorder takes from `useSelectedTrackId()`.
- A press on the remove button, the menu button, the grip, a move button or an unavailable Mute selects the track. In v18 these did not. A press on the remove button selects the track and then removes it, so nothing is selected afterwards.
- `event.stopPropagation()` in the click handler of a control of your own no longer keeps the click from selecting the track. There is no other way to opt a control out.
- One use of a control selects once: when a press gives the control focus (Chromium), at its release in a browser that does not focus a pressed button (Safari), or at the first new value of a slider moved by a finger, which gives neither.

**Find:** what your app does when the selected track changes, and controls of your own in a track's panel that stop their click to keep the selection.

```bash
grep -rnE "useSelectedTrackId|setSelectedTrackId|stopPropagation" src
```

**Replace with:** remove a `stopPropagation()` that was there for the selection only. A control that must leave the selection alone goes outside the track's panel (with `useMixer()` and the id setters of `useEditorControls()`, for a mixer).

```tsx
// Before
<button onClick={(e) => { e.stopPropagation(); openNotes(); }}>Notes</button>

// After: the click selects the track and opens its notes
<button onClick={openNotes}>Notes</button>
```

## A scroll that starts on a slider leaves its value; a tap sets it at the release

**Packages:** `@waveform-playlist/ui-components` (`BaseSlider`, `Slider`, `MasterVolumeControl`), `browser` (the track sliders and `<MasterVolumeControl />`), `core`.

On a touch screen, a vertical scroll that starts on a slider scrolls the page and leaves the value as it was: `onChange` is not called, no undo step is made and the track is not selected. In v18 the value jumped to where the finger landed. A tap calls `onChange` at the release, and a horizontal drag from its first 10 px on; both called it as soon as the finger landed. The mouse, a pen and the keyboard are as before. `<daw-editor>`'s sliders do the same.

**Find:** tests that touch a slider, and range inputs of your own that are not ui-components' sliders:

```bash
grep -rnE "type['\"]? *[=:,] *\{?[\"']?range|touchscreen|touchStart" src
```

**Replace with:** nothing to change for the library's sliders. A range input of your own gets the same with core's `followSliderTouch`:

```tsx
import { SLIDER_TOUCH_ACTION, followSliderTouch } from '@waveform-playlist/core';

// Before
<input type="range" value={volume} onChange={onChange} />;

// After
<input
  type="range"
  value={volume}
  onChange={onChange}
  style={{ touchAction: SLIDER_TOUCH_ACTION }}
  onPointerDown={(e) => followSliderTouch(e.currentTarget, e.nativeEvent)}
/>;
```

## A dragged clip or track keeps the focus

**Packages:** `@waveform-playlist/ui-components` (`Clip`), `browser`.

A press on a clip's header or on a track's reorder grip can give it the focus. In v18 the focus was on `<body>` after the drop, or after an Escape that cancelled the drag: always for a clip, and for a track once it had been dragged past another one. It now stays on the clip or the grip, unless your app moved it during the drag.

**Find:** code that puts the focus back after a drag:

```bash
grep -rn "onDragEnd" src
```

**Replace with:** remove a `focus()` call that was there for that only.

## The focus moves to the next track when its track is removed, and to the button when a track menu closes

**Packages:** `@waveform-playlist/browser` (`<WaveformTrackControls>`, `<TrackRemoveButton />`), `@waveform-playlist/ui-components` (`CloseButton`, `TrackMenu`).

In v18 the keyboard focus fell to `<body>` in both cases. Now:

- When a track is removed while something in its panel has the focus (the remove button, a button of your own, an Undo or a Redo), the focus goes to the same control of the next track, else of the previous one, else to the timeline. No track is selected by it, and a focus elsewhere on the page is left alone. See [Track Management](/docs/react/guides/track-management#a-remove-button-and-a-reorder-grip).
- One press of Enter on `<TrackRemoveButton />` or `CloseButton` is one click, however long the key is held.
- A track menu that closes on Escape or after a choice in it gives the focus back to its button. The settings dialog gives it back there too. A press outside the menu leaves it with what was pressed. An Enter held on the menu's button opens the menu once.

`<daw-editor>` does the first two as well.

**Find:** code that moves the focus itself after a removal or a choice in the menu:

```bash
grep -rnE "TrackRemoveButton|CloseButton|TrackMenu|removeTrack\(|\.focus\(" src
```

**Replace with:** remove a `focus()` call that was there for that only. One you keep has the last word when it runs after the render that removed the track (in an effect, for example).

## An edit the playout adapter throws on is reported through `onAdapterError`, and the library's own edits no longer throw it

**Packages:** `@waveform-playlist/browser` (new prop `onAdapterError` of `WebAudioProvider`), `engine` (new event `adaptererror`), `recording`, `spectrogram`.

The arrangement makes a change before the playout adapter hears of it, so an adapter that throws leaves the change made. `WebAudioProvider` now calls `onAdapterError?: (error: Error) => void`, once for each such change, and logs the error; it does so also for audio that arrives after its clip was added, which was only logged.

The library's own edits no longer throw the adapter's error:

- a dropped clip move or trim, and the undo, redo and split shortcuts: the error was uncaught;
- the mixer setters, `undo()` and `redo()` of `useEditorControls()`, the track controls, and the spectrogram settings: they return as for a change that worked;
- `splitClipAt()` and `splitClipAtPlayhead()` of `useClipSplitting()` return `true`. A split the arrangement refuses, which they threw, is a console warning and `false`;
- the take's mute: the error was thrown from the effect of `useRecordingSession()` (now removed, see [Pause and Stop end a running take](#pause-and-stop-end-a-running-take-userecordingsession-and-setrecordingactive-are-removed)), and without an error boundary React unmounted the whole tree. Now the tree stays, and the take goes on;
- a recorded take is saved and `useIntegratedRecording()`'s `error` stays `null`. It said that the take could not be saved, while the take was on its track.

An `arrangement` method your app calls itself still throws the error, after `onAdapterError`. A change the arrangement refuses still throws, with no `onAdapterError`, from the mixer setters too.

The exported type `EngineEvents` has the new member `adaptererror: (error: unknown) => void`. Listening with `engine.on()` needs no change; code that builds a value of the whole type adds it.

**Find:** a `try` around one of those hook functions, or a `window` error handler, that was there for the adapter's error:

```bash
grep -rnwE "splitClipAt|splitClipAtPlayhead|setTrackVolume|setTrackMute|setTrackSolo|setTrackPan|setTrackPanLaw|setTrackRenderMode|setTrackSpectrogramConfig|setRecordingActive|useRecordingSession|useIntegratedRecording|undo|redo" src
grep -rnE "addEventListener\(['\"]error|onerror" src
```

**Replace with:**

```tsx
// Before
const { undo } = useEditorControls();
try {
  undo();
} catch (error) {
  showProblem('The sound may be out of step with the tracks');
}

// After
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  onAdapterError={() => showProblem('The sound may be out of step with the tracks')}
>
```

## `ClipInteractionOptions` is imported from the main entry

**Package:** `@waveform-playlist/browser`.

`ClipInteractionOptions` and its type `ClipInteractionOptionsProps` moved from `@waveform-playlist/browser/web-audio` to `@waveform-playlist/browser`: its `snap` and `touchOptimized` also work under `MediaElementProvider`, for the selection, the click that seeks and the annotation edges ([the next entry](#a-press-on-the-timeline-and-the-start-of-a-drag-do-the-same-as-in-daw-editor)). `ClipInteractionProvider` and `useClipInteractionEnabled` stay in `/web-audio`.

**Find:**

```bash
grep -rnw "ClipInteractionOptions\|ClipInteractionOptionsProps" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --exclude-dir=node_modules .
```

**Replace with:**

```tsx
// Before
import { ClipInteractionOptions, WaveformEditor } from '@waveform-playlist/browser/web-audio';

// After
import { ClipInteractionOptions } from '@waveform-playlist/browser';
import { WaveformEditor } from '@waveform-playlist/browser/web-audio';
```

## A press on the timeline and the start of a drag do the same as in `<daw-editor>`

**Packages:** `@waveform-playlist/browser`, `ui-components`, `annotations`.

- **The track is selected by the release**, of a click or of a selection drag: the track whose row was pressed. Before, the press selected it at once, so a press that ended without a release (the window lost the focus) left it selected.
- **A drag starts once the pointer has moved more than 3 px** (`DRAG_THRESHOLD` of `@waveform-playlist/core`): a clip move or trim, an annotation's edge, a track's grip and a selection. Before, a clip, an edge and a grip started past 1 px, and a selection at the first move, so a click with a small slip on a zoomed-out view left a range. For a clip, a trim handle and an annotation's edge only the distance along the timeline counts; before, moving straight down picked the clip up.
- **`snap` applies to a drawn selection, a click that seeks and an annotation's edge too**, not only to clip moves and trims. An annotation's edge lands on the grid line itself, the others on the nearest sample. A musical value counts [the beats of the song](#beatsandbarsprovider-has-no-bpm-and-no-timesignature). It is read from the `ClipInteractionProvider` or `ClipInteractionOptions` above the view; under `MediaElementProvider`, from `ClipInteractionOptions` (`ClipInteractionProvider` needs `WebAudioProvider`). `useAnnotationDragHandlers` reads it by itself, so the edges of a row of boxes you draw yourself snap as well.
- **A press on the ruler seeks, and a drag there draws a selection**, under both providers, as one below it; it selects no track. Before, the ruler took no press. With a loop region drawn on the ruler (`<WaveformLoopRegion />` and looping on) the ruler's presses stay the loop's: a drag draws a new region and a click beside the region clears it. Only the main button does so now: a right press on the region or a marker changed the loop.
- **With `touchOptimized`, a swipe that starts on a clip header, a trim handle, an annotation's edge or a track's grip scrolls**, until the finger has held for 250 ms. The item then moves once the finger has moved more than 3 px, as with a mouse; before, with the first pixel. Before, those parts had `touch-action: none` with the option too, and a swipe on them did nothing. `ClipHeader`, `ReorderRail` (ui-components) and `AnnotationBox` (annotations) take `touchOptimized` for it.
- **A pointer that is where it pressed moves nothing**, also after a drag out and back. A clip, a trim handle or an annotation's edge off the snap grid that was picked up and held jumped to the grid.
- **Only the main button presses and drags.** Its release ends a clip, trim, annotation edge or grip drag while the right button is held; the drag went on to the right button's release. Pressed while another button is held, it starts no selection.
- **A finger that holds a clip and lifts without moving it does not move the cursor.** The mouse press that the browser sends after the lift sought there.
- **The browser taking the pointer away (`pointercancel`) cancels a selection drag**, as the window losing the focus does.

**Find:**

```bash
grep -rnE "useDragSensors|mouseDistance|<ClipInteraction(Provider|Options)|useAnnotationDragHandlers|mouse\.down|mouseDown|<(ClipHeader|ReorderRail|AnnotationBox)\b" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --exclude-dir=node_modules .
```

**Replace with:** nothing for most apps. A test that presses and then reads the selected track releases first, and one that drags by 2 or 3 px moves further. In a drag setup of your own:

- `useDragSensors({ mouseDistance: 1 })` keeps the old distance.
- Put `snap` on your `ClipInteractionOptions` as well as in the modifier and the trim handler, or clips snap and selections do not.
- A `ClipHeader`, `ReorderRail` or `AnnotationBox` you render yourself takes `touchOptimized` when its sensors have it.

To snap clips and not selections, put the value on the provider and switch it off around the view:

```tsx
// Before
<ClipInteractionProvider snap="beat">
  <Waveform />
</ClipInteractionProvider>

// After: clips snap, selections, seek clicks and annotation edges do not
<ClipInteractionProvider snap="beat">
  <ClipInteractionOptions snap="off">
    <Waveform />
  </ClipInteractionOptions>
</ClipInteractionProvider>
```

## The playhead has a black or white edge, and is drawn on whole screen pixels

**Packages:** `@waveform-playlist/ui-components`, `browser`, `core`.

The playhead was hard to see on parts of both built-in themes (2.46:1 on `darkTheme`'s background, 1.17:1 on `defaultTheme`'s waveform), and WCAG 1.4.11 asks for 3:1. The line keeps its colour and width, and has a 1 px edge on each side, black or white, whichever contrasts more with `playheadColor`; both built-in themes get black. The optional theme key `playheadEdgeColor` sets another edge. The exported `Playhead` and `PlayheadWithMarker` have the edge too, and `PlayheadProps` has an optional `edgeColor`, the theme's key. A transparent `playheadColor` has no edge, and a gradient gets none by itself: set `playheadEdgeColor` with it. In forced colours the line is as before. A browser without CSS relative colours (`color(from …)`) draws the line without an edge.

The line is also drawn on the nearest whole screen pixel, at most half of one from its exact place: between two pixels it was spread over both, at about half its contrast. Its width is a whole number of screen pixels too. The times and `PlayheadProps.position` are exact as before.

With the built-in colours some shades of a spectrogram, and small parts of a waveform under a selection, are still under 3:1. [Theming](/docs/react/guides/theming) says which line colours are 3:1 or more on every background.

**Find:** a theme with a playhead colour, a custom playhead, and a test that reads the line's `transform` or compares screenshots:

```bash
grep -rnE "playheadColor|renderPlayhead|data-playhead|PlayheadWithMarker|<Playhead" src
```

**Replace with:** nothing, to take the edge. To draw the line alone, as before:

```tsx
<WebAudioProvider theme={{ playheadEdgeColor: 'transparent' }} arrangement={arrangement}>
```

A custom playhead of your own draws an edge when it wants one, with `edgeColor` from its props: [Custom Playhead Example](/docs/react/api/components#custom-playhead-example) says how, in a CSS rule and inline.

## Track and clip ids have types, and generated ids a new shape

**Packages:** `@waveform-playlist/core`, `engine`, `browser`, `media-element-playout`, `playout`, `recording`, `spectrogram`, `ui-components`.

`ClipTrack.id` is core's `TrackId` and a clip's `id` its `ClipId`, and every public function, hook and prop that takes or gives such an id says which. Any string can be either, so your own ids and handlers typed `(id: string) => …` compile as before. A clip's id used as a track's, or a track's as a clip's, no longer compiles: passed to a function, assigned to the same variable, or looked up in an array or a `Set` of the other kind. An id in a plain `string` is not checked, and `trackId === clipId` still compiles.

Generated ids are a prefix and a UUIDv7: `track_01a2a920-…`, `clip_01a2a920-…`. (The tail that a take cuts off a clip is still named after that clip, `<id>-carve-…`, and the MIDI half of a track split by kind after its track, `<id>-midi`.) In v18 they were the time and a random part (core), `track-<time>` (`MediaElementTrack`) and `clip-<time>` (a recorded take); of the last two, a second id made in the same millisecond was the same as the first. Ids you saved keep working. `createTrackId()`, `createClipId()` and `createAnnotationId()` of `@waveform-playlist/core` give you new ones; unlike `crypto.randomUUID()` they also work on a page served over plain HTTP. An id needs the global `crypto`: every browser has it, and so does Node 20, for tracks made on a server.

**Find:** the type error `Type '"clip"' is not assignable to type '"track"'` (or the reverse) from `tsc`; and code that reads the shape of a generated id:

```bash
grep -rnE "(\b[iI]|I)[dD]\)?\??\.(slice|substring|substr|startsWith|match|split|replace|at|length)\b|['\"\`^](track|clip)-" src
```

**Replace with:** pass the id of the right thing. Where one variable or list holds both kinds on purpose, type it `string`. Treat a generated id as opaque; for a short form to show, take its end (`id.slice(-8)`), since the start holds the kind and the time.

```ts
// Before
const selected = [track.id]; // TrackId[]
if (selected.includes(clip.id)) highlight(clip);

// After: the list holds ids of both kinds
const selected: string[] = [track.id];
if (selected.includes(clip.id)) highlight(clip);
```

## A held Enter runs an annotation's action once

**Packages:** `@waveform-playlist/annotations` (`AnnotationText`'s `controls`), `@waveform-playlist/browser` (`AnnotationList`'s `actions`), `@waveform-playlist/core` (the type).

An Enter held on a button of a row pressed it again at every repeat of the key: holding it on a split button split the annotation again and again. Now one press runs the action once. An action that is a step, whose button people hold to go on, needs the new field `repeats: true`. The other buttons of the packages that did harm this way (Play/Pause, Mute, Solo, the loop buttons, the exports and downloads, Clear All) press once too, and need no change.

**Find:** the actions of your lists. Look for the ones that move a time a little:

```bash
grep -rnwE 'AnnotationAction|AnnotationList|AnnotationText' src
```

**Replace with:**

```ts
// Before
const longer: AnnotationAction = { text: '+', title: 'Longer', action: (a) => (a.end += 0.01) };

// After: a held Enter goes on
const longer: AnnotationAction = {
  text: '+',
  title: 'Longer',
  action: (a) => (a.end += 0.01),
  repeats: true,
};
```

## A drag ends where the pointer is let go

**Packages:** `@waveform-playlist/browser`.

The release of a drag is one last move, with its snap and limits: a clip, a clip's edge and an annotation's edge end at its position, as a selection did already, and a track is moved there before dnd-kit gives it its place. (A track dragged past another in one or two jumps with no pause can still go back, as before; seen in Playwright's Firefox, and in its WebKit also in a slower drag.) In v18 the pointer's way since the last frame was lost, so a fast drag ended too early, and one let go before its start was drawn was lost whole. A release more than 3 px from the press with no move before it is a drag now; up to 3 px it is a click, as before. Escape and a `pointercancel` take no position. A `DragDropProvider` of your own has the same with the sensors of `useDragSensors`.

A clip drag also ends at once, as with Escape, when an `Activity` hides the `ClipInteractionProvider` around it. Before, it lasted until the provider was shown again, with the grabbing cursor over the page.

**Find:** tests that dispatch a `pointerup` themselves: `grep -rnE "pointerup|pointerUp" src test e2e`

**Replace with:** the position of the release, which is 0, 0 when it is left out:

```tsx
// Before
fireEvent.pointerUp(handle, { pointerId: 1 });

// After
fireEvent.pointerUp(handle, { pointerId: 1, clientX: 160, clientY: 40 });
```

## A trimmed spectrogram keeps its picture until the new one is drawn; a zoom cancels a clip drag

**Packages:** `@waveform-playlist/browser`, `core`, `spectrogram`, `ui-components`.

- A spectrogram clip went blank for a moment at each move of a held edge. Now the picture stays, in its place in the audio, until the new one is drawn. For this `SpectrogramCanvasRegistration` has a new optional field, `onDrawn`, which `SpectrogramProvider` calls once the canvas is drawn for the first time. While a clip is trimmed, `SpectrogramChannel` therefore has the canvases of two pictures in it, the old one without a registration.
- A zoom while a clip is moved or trimmed by the pointer cancels the drag, as Escape does, also when the clip is let go before the new zoom is drawn: nothing is stored, and there is no undo step. Before, the clip jumped, and the release stored something else than what was shown.
- Switching clip editing off (`enabled` of `ClipInteractionOptions`) while a clip is held by the pointer cancels the drag in the same way, and so does removing or hiding its view. Before, the drag went on and the release moved or trimmed the clip.

**Find:** a spectrogram integration of your own (a value for `SpectrogramIntegrationContext`, or an `onCanvasRegister` for `SpectrogramChannel`):

```bash
grep -rnE "registerSpectrogramCanvas|onCanvasRegister" src
```

**Replace with:** the same, and call `onDrawn` when the canvas is drawn. Without the call everything is still drawn, but during a trim the old picture is held for up to 1.5 seconds at each step:

```tsx
// Before
registerSpectrogramCanvas: ({ canvasId, canvas }) => draw(canvasId, canvas),

// After
registerSpectrogramCanvas: ({ canvasId, canvas, onDrawn }) => draw(canvasId, canvas).then(onDrawn),
```

## From v17 to v18

The changes in v18.0.0. They are breaking in `@waveform-playlist/annotations`, `browser`, `core`, `engine`, `media-element-playout`, `playout`, `recording`, `ui-components` and `webaudio-peaks`; upgrade all `@waveform-playlist/*` packages together, to the versions of v18: `annotations` 15, `browser` 18, `core` 14, `engine` 15, `media-element-playout` 14, `playout` 14, `recording` 15, `spectrogram` 16, `ui-components` 16 and `webaudio-peaks` 13 (`worklets` stays 13). `spectrogram` 16 has no breaking change of its own: its major is its peer on `browser` 18.

## Rename first: the snap value is `snap`, a value of core's `SnapTo`

**Packages:** `@waveform-playlist/browser`, `ui-components`, `core`.

Apply this entry and the next two (a rename and a move) before the others of this part: the entries below use the new names and the new imports, in their **Find** patterns and in their "Before" code too.

One value now decides whether a clip move or trim snaps, and to what: `snap` on `ClipInteractionProvider` (or `ClipInteractionOptions`), a value of core's `SnapTo` or a function of your own. `BeatsAndBarsProvider` keeps the tempo, the meter and the scale mode, and no longer takes the snap value.

| Before                                                                       | After                                                                                        |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `BeatsAndBarsSnapTo` (`ui-components`)                                       | `SnapTo` (`@waveform-playlist/core`)                                                         |
| `<BeatsAndBarsProvider snapTo="beat">` with `<ClipInteractionProvider snap>` | `<BeatsAndBarsProvider>` with `<ClipInteractionProvider snap="beat">` (`"bar"` the same way) |
| `<ClipInteractionProvider snap>` with no beats grid                          | `<ClipInteractionProvider snap="smart">`                                                     |
| `snap={false}`                                                               | `snap="off"`, or leave it out                                                                |
| `useBeatsAndBars().snapTo`                                                   | your app's own snap value: the provider no longer has it                                     |

What a leftover does: a `snapTo` prop on `BeatsAndBarsProvider` is ignored, and `useBeatsAndBars().snapTo` reads `undefined`. A boolean `snap` (from JavaScript, where TypeScript does not stop it) is not a `SnapTo`: clips do not snap, with a development warning and silently in production. So code left as it was stops snapping.

**Find:**

```bash
grep -rnwE 'BeatsAndBarsSnapTo|snapTo|snap' src
```

`snap` also finds your own words; the lines to change are the `snap` props of `ClipInteractionProvider` and `ClipInteractionOptions` and the `snapTo` of `BeatsAndBarsProvider`.

**Replace with:**

```tsx
// Before
import { BeatsAndBarsProvider, type BeatsAndBarsSnapTo } from '@waveform-playlist/ui-components';

const [snapTo, setSnapTo] = useState<BeatsAndBarsSnapTo>('beat');
<BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]} snapTo={snapTo}>
  <ClipInteractionProvider snap={snapTo !== 'off'}>
    <WaveformEditor />
  </ClipInteractionProvider>
</BeatsAndBarsProvider>;

// After
import type { SnapTo } from '@waveform-playlist/core';
import { BeatsAndBarsProvider } from '@waveform-playlist/ui-components';

const [snap, setSnap] = useState<SnapTo>('beat');
<BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]}>
  <ClipInteractionProvider snap={snap}>
    <WaveformEditor />
  </ClipInteractionProvider>
</BeatsAndBarsProvider>;
```

Before, `snapTo="off"` with `snap` snapped to the timescale grid; the entry on snap values below says what to write for that.

## Rename first: `Clip`, `ClipHeader` and `ClipHeaderPresentational` take `name`, not `trackName`

**Packages:** `@waveform-playlist/ui-components`.

The header's text is the prop `name`. The browser package passes the clip's name, else its track's, else the untitled word (the entry [A clip header shows the clip's name, then its track's, then `Untitled`](#a-clip-header-shows-the-clips-name-then-its-tracks-then-untitled)). Left as `trackName` in plain JavaScript, the prop is ignored and the header is blank.

**Find:**

```bash
grep -rnE '<(Clip|ClipHeader|ClipHeaderPresentational)\b' src
```

**Replace with:**

```tsx
// Before
<Clip clipId="c1" trackIndex={0} clipIndex={0} trackName="Vocals" /* … */ />

// After
<Clip clipId="c1" trackIndex={0} clipIndex={0} name="Vocals" /* … */ />
```

## Move first: each provider's names are imported from its own entry

**Packages:** `@waveform-playlist/browser`.

`@waveform-playlist/browser` now exports only what works under both providers. Each provider, and everything that works under that provider alone, is imported from an entry of its own. An app then reaches only the engine its provider uses: an app with `MediaElementProvider` builds without `@waveform-playlist/playout` or `tone` installed, under esbuild, webpack and `tsc` with `skipLibCheck: false`. `@waveform-playlist/browser/tone` is unchanged.

| Entry                                      | What moved there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@waveform-playlist/browser/web-audio`     | `WebAudioProvider`, `WebAudioProviderProps`, `TrackState`; `useArrangement`, `useEditorControls`, `useEngineRefs`, `useTimeline`, `useMixer`, `useTrackReorderPreview`, `useLoop`, `useSelectedTrackId`, `useUndoRedo` and their `…ContextValue` types, `TrackDragPreview`; `useCreateArrangement`, `useArrangementTracks`, `useArrangementSources`, `UseCreateArrangementOptions`; `useClipDragHandlers`, `useClipSplitting`, `UseClipSplittingResult`; `ClipInteractionProvider`, `ClipInteractionOptions`, `useClipInteractionEnabled` and their props types; `LoopButton`, `SetLoopRegionButton`, `ZoomInButton`, `ZoomOutButton`, `MasterVolumeControl`; `Waveform`, `WaveformEditor`, `WaveformRoot`, `WaveformLoopRegion`, `WaveformTrackControls`, `WaveformRecordingPreview` and their props types, `WaveformRecordingState`; `DefaultTrackControls`, `TrackName`, `TrackMuteButton`, `TrackSoloButton`, `TrackVolumeSlider`, `TrackPanSlider`, `TrackMenuButton`, `TrackReorderGrip`, `TrackRemoveButton`, `useTrack`, `useTrackReorderHandle` and their types; `useRecordingSession`, `RecordingSessionOptions`; `SpectrogramIntegrationContext`, `useSpectrogramIntegration`, `SpectrogramIntegration` |
| `@waveform-playlist/browser/media-element` | `MediaElementProvider`, `MediaElementProviderProps`, `MediaElementTrackConfig`; `usePlaybackRate`, `useMediaElementTrack`, `PlaybackRateContextValue`, `MediaElementTrackContextValue`; `PlaybackRateSelect`; `MediaElementWaveform`, `MediaElementWaveformRoot` and their props types                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

Everything else stays in `@waveform-playlist/browser`: the context hooks of both providers (`useIsPlaying`, `useCurrentTime`, `useSelection`, `useActiveAnnotation`, `useAnnotations`, `useAnnotationOptions`, `usePlaybackControls`, `usePlaybackRefs`, `useAudioSettings`, `useDisplaySettings`, `useZoom`), the shared controls (`PlayPauseButton`, `StopButton`, …), the view parts (`WaveformTimescale`, `WaveformTracks`, …), `KeyboardShortcuts`, the annotation store hooks, the snap and drag helpers, and the peaks loaders.

What a leftover does: TypeScript stops at the import (`Module '"@waveform-playlist/browser"' has no exported member 'WebAudioProvider'`). A bundler stops too (esbuild: `No matching export`), or, in plain JavaScript under some bundlers, the name is `undefined` and React throws "Element type is invalid" when it renders it.

**Find:**

```bash
grep -rnwE "ClipInteractionOptions|ClipInteractionOptionsProps|ClipInteractionProvider|ClipInteractionProviderProps|DefaultTrackControls|DefaultTrackControlsProps|EditorControlsContextValue|EngineRefsContextValue|LoopButton|LoopContextValue|MasterVolumeControl|MixerContextValue|RecordingSessionOptions|SelectedTrackIdContextValue|SetLoopRegionButton|SpectrogramIntegration|SpectrogramIntegrationContext|TimelineContextValue|TrackContextValue|TrackDragPreview|TrackMenuButton|TrackMuteButton|TrackName|TrackPanSlider|TrackRemoveButton|TrackRemoveButtonProps|TrackReorderGrip|TrackReorderHandle|TrackReorderPreviewContextValue|TrackSoloButton|TrackState|TrackVolumeSlider|UndoRedoContextValue|UseClipSplittingResult|UseCreateArrangementOptions|Waveform|WaveformEditor|WaveformEditorProps|WaveformLoopRegion|WaveformProps|WaveformRecordingPreview|WaveformRecordingPreviewProps|WaveformRecordingState|WaveformRoot|WaveformRootProps|WaveformTrackControls|WaveformTrackControlsProps|WebAudioProvider|WebAudioProviderProps|ZoomInButton|ZoomOutButton|useArrangement|useArrangementSources|useArrangementTracks|useClipDragHandlers|useClipInteractionEnabled|useClipSplitting|useCreateArrangement|useEditorControls|useEngineRefs|useLoop|useMixer|useRecordingSession|useSelectedTrackId|useSpectrogramIntegration|useTimeline|useTrack|useTrackReorderHandle|useTrackReorderPreview|useUndoRedo|MediaElementProvider|MediaElementProviderProps|MediaElementTrackConfig|MediaElementTrackContextValue|MediaElementWaveform|MediaElementWaveformProps|MediaElementWaveformRoot|MediaElementWaveformRootProps|PlaybackRateContextValue|PlaybackRateSelect|useMediaElementTrack|usePlaybackRate" src
```

Change the hits that are in an import from `@waveform-playlist/browser`; a name of the table that you import, as a type too, goes to its entry.

**Replace with:**

```tsx
// Before
import {
  WebAudioProvider,
  Waveform,
  PlayPauseButton,
  StopButton,
  useCreateArrangement,
} from '@waveform-playlist/browser';

// After
import { PlayPauseButton, StopButton } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
```

```tsx
// Before
import {
  MediaElementProvider,
  MediaElementWaveform,
  PlayPauseButton,
} from '@waveform-playlist/browser';

// After
import { PlayPauseButton } from '@waveform-playlist/browser';
import {
  MediaElementProvider,
  MediaElementWaveform,
} from '@waveform-playlist/browser/media-element';
```

`<ExportWavButton />` and the other parts of `@waveform-playlist/browser/tone` now work inside a `WebAudioProvider`: in v17 they threw `useTimeline must be used within WebAudioProvider`, because that entry held a second copy of the provider's contexts.

## `WebAudioProvider` loads no engine: `createAdapter` is required, and the Tone.js engine is `useToneAdapter`

**Packages:** `@waveform-playlist/browser`.

`WebAudioProvider` no longer has a default engine. It builds each engine with its `createAdapter` prop, which is now required and may return a promise. For the Tone.js engine (the default before), pass `useToneAdapter()` from the new entry `@waveform-playlist/browser/tone-adapter`. Its function imports `@waveform-playlist/playout` and `tone` when the provider builds an engine, not when the app loads: an app that does not render the provider never loads Tone.js. `@waveform-playlist/playout` and `tone` stay optional peers, required for `useToneAdapter`, as for the default engine before.

The provider's `effects`, `trackEffects` and `soundFontCache` props are removed: they are options of `useToneAdapter`, which makes the Tone.js adapter with them (as `createToneAdapter` does for `<daw-editor>`). They do what they did:

- `effects`: a new function builds a new engine, as before. `useToneAdapter` returns a new function then.
- `trackEffects`: read when a track's audio graph is built, the latest function; a new function builds nothing.
- `soundFontCache`: a new cache is given to the live adapter, without a new engine.

`sampleRate` stays on the provider with one meaning: the rate the view uses before the first engine exists (pre-computed peaks are drawn at once when it matches their rate). It is read when the provider mounts; a later change is not followed until a new `arrangement` object remounts it. It no longer asks Tone.js for a rate: pass `sampleRate` to `useToneAdapter` for that (`configureGlobalContext`, as the provider did).

What a leftover does: without `createAdapter`, TypeScript stops (`Property 'createAdapter' is missing`); in plain JavaScript the provider reports a `TypeError` through `onError` when it builds the engine (its message says the prop is needed and links this page) and stays in its loading state. A leftover `effects`, `trackEffects` or `soundFontCache` prop is a TypeScript error, and in plain JavaScript it is ignored: no effects, no SoundFont (MIDI plays on the synth).

**Find:**

```bash
grep -rnE "<WebAudioProvider\b|\b(effects|trackEffects|soundFontCache)=" src
```

Each `WebAudioProvider` without `createAdapter`, and each of the three props on it.

**Replace with:**

```tsx
// Before
import { WebAudioProvider } from '@waveform-playlist/browser/web-audio';

<WebAudioProvider
  arrangement={arrangement}
  sampleRate={48000}
  effects={masterEffects}
  trackEffects={getTrackEffectsFunction}
  soundFontCache={soundFontCache}
>

// After
import { WebAudioProvider } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

const createAdapter = useToneAdapter({
  effects: masterEffects,
  trackEffects: getTrackEffectsFunction,
  soundFontCache,
  sampleRate: 48000,
});

<WebAudioProvider arrangement={arrangement} sampleRate={48000} createAdapter={createAdapter}>
```

Keep `sampleRate` on the provider when you draw pre-computed peaks at that rate; pass it to `useToneAdapter` when you asked Tone.js for it.

A `createAdapter` of your own that returns an adapter with `setSoundFontCache` was given the provider's `soundFontCache` before, after each build and on each change. The provider no longer has the prop, so give the cache to your adapter yourself: in the function, and with `adapter.setSoundFontCache(cache)` when it changes.

## `createAdapter`: a new function builds a new engine

**Packages:** `@waveform-playlist/browser`.

`WebAudioProvider` builds a new engine when `createAdapter` is a new function, as `<daw-editor>` does for a new `adapter`; before, the function was read only when an engine was built for another reason. An arrow written inline in the JSX is a new function on every render, so each render disposes the engine and builds another, and playback stops. In development the provider warns when the function is new on three renders in a row of the component that renders the provider; with `useToneAdapter`, an inline `effects` function does the same.

**Find:**

```bash
grep -rn "createAdapter=" src
```

Each `createAdapter={() => …}` written inline, and each one made in the component body without `useCallback`.

**Replace with:** `useToneAdapter()` for the Tone.js engine, or a function made once:

```tsx
// Before
<WebAudioProvider arrangement={arrangement} createAdapter={() => new MyAdapter(options)}>

// After: a function that reads nothing of the component, at module level
const createAdapter = () => new MyAdapter(options);
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>

// After: one that reads the component's values, with useCallback (a new value builds a new engine)
const createAdapter = useCallback(() => new MyAdapter({ gain }), [gain]);
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
```

## `calculateViewportBounds`, `getVisibleChunkIndices` and `shouldUpdateViewport` are imported from `@waveform-playlist/core`

**Packages:** `@waveform-playlist/engine` (removed there), `@waveform-playlist/core` (added there).

The viewport arithmetic both editors use is in core, and the engine no longer exports it. `calculateViewportBounds` and `shouldUpdateViewport` behave as before. `getVisibleChunkIndices` takes an optional fifth argument, `originX` (the content's left edge in the scroll container, 0 by default), and computes the chunks from the range instead of visiting every chunk of the width. It returns no chunks when an argument is not a finite number: the engine's returned every chunk for a `visibleStart` of `-Infinity` and a `visibleEnd` of `Infinity` (and for `NaN`), and did not return for a `totalWidth` of `Infinity`.

**Find:**

```bash
grep -rnwE 'calculateViewportBounds|getVisibleChunkIndices|shouldUpdateViewport' src
```

(and keep the hits in imports from `@waveform-playlist/engine`, and the calls that pass `-Infinity`, `Infinity` or `NaN` as a bound.)

**Replace with:**

```ts
// Before
import {
  calculateViewportBounds,
  getVisibleChunkIndices,
  shouldUpdateViewport,
} from '@waveform-playlist/engine';
const all = getVisibleChunkIndices(totalWidth, 1000, -Infinity, Infinity);

// After
import {
  calculateViewportBounds,
  getVisibleChunkIndices,
  shouldUpdateViewport,
} from '@waveform-playlist/core';
const all = getVisibleChunkIndices(totalWidth, 1000, 0, totalWidth);
```

## `WaveformDrawMode` is imported from `@waveform-playlist/core`

**Packages:** `@waveform-playlist/ui-components` (removed there), `@waveform-playlist/core` (added there).

The waveform bar drawing of both editors is in core (`barStep`, `aggregatePeaks`, `calculateBarRects`, `addBarToPath`), and so is the type of its draw mode. The type is the same, `'inverted' | 'normal'`, and the theme's `waveformDrawMode` key takes the same values.

**Find:**

```bash
grep -rnw 'WaveformDrawMode' src
```

**Replace with:**

```ts
// Before
import type { WaveformDrawMode } from '@waveform-playlist/ui-components';

// After
import type { WaveformDrawMode } from '@waveform-playlist/core';
```

## `DEFAULT_WAVE_HEIGHT`, `DEFAULT_BAR_WIDTH` and `DEFAULT_BAR_GAP` are imported from `@waveform-playlist/core`

**Packages:** `@waveform-playlist/ui-components` (removed there), `@waveform-playlist/core` (added there).

The defaults both editors draw with are in core, next to the rules for what can be drawn (`drawnPixels`, `isValidBarWidth`, `isValidBarGap`) and the annotation row's default, `DEFAULT_ANNOTATION_LANE_HEIGHT`. The values are the same: 80, 1, 0.

**Find:**

```bash
grep -rnwE 'DEFAULT_WAVE_HEIGHT|DEFAULT_BAR_WIDTH|DEFAULT_BAR_GAP' src
```

**Replace with:**

```ts
// Before
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/ui-components';

// After
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
```

## `getScaleInfo` is removed: the time ruler's steps are core's `timeRulerSteps`

**Package:** `@waveform-playlist/ui-components`.

`getScaleInfo(samplesPerPixel)` returned the old timescale's steps in milliseconds, `{ marker, bigStep, smallStep }`, chosen by the samples per pixel alone. The timescale now draws core's time ruler, whose steps depend on the pixels per second (`sampleRate / samplesPerPixel`) and are fractions of a second: `timeRulerSteps(pixelsPerSecond, sampleRate)` returns `{ major, minor, minorMinor, digits }`, each step `{ num, den }` (`num / den` seconds, never under one sample at `sampleRate`), or `null` for a zoom or rate that is not a finite number above 0. `minorMinor` is the smallest step the ruler draws, the one `snap="smart"` uses in the time scale; `major` and `minor` are the labelled ones. The values are not the old ones (at 48000 Hz and 1024 samples per pixel `smallStep` was 200 ms; `minorMinor` is 1 s).

A grid built from `smallStep` as a whole number of samples (`Math.round(smallStep / 1000 * sampleRate)`) drifts away from the ruler's ticks wherever a step is not a whole number of samples (1/200 s at 44100 Hz is 220.5 samples). Snap with core's `snapSampleToStep(samplePos, step, sampleRate)`, which goes through the tick's index and lands where the ruler draws the tick.

**Find:**

```bash
grep -rnw getScaleInfo src
```

**Replace with:**

```ts
// Before
import { getScaleInfo } from '@waveform-playlist/ui-components';
const gridSamples = Math.round((getScaleInfo(samplesPerPixel).smallStep / 1000) * sampleRate);
const snap = (samplePos: number) => Math.round(samplePos / gridSamples) * gridSamples;

// After
import { snapSampleToStep, timeRulerSteps } from '@waveform-playlist/core';
const step = timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)?.minorMinor;
const snap = (samplePos: number) =>
  step ? snapSampleToStep(samplePos, step, sampleRate) : samplePos;
```

`step.num / step.den` is the step in seconds, where code needs the number itself.

## `SnapTo` has more values

**Package:** `@waveform-playlist/core`.

`SnapTo` gains `'smart'`, `'1/64'`, `'1/128'`, `'1/32T'`, `'1/64T'` and the time values `'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'` and `'sample'`. Code that names every value, such as an exhaustive `switch`, a `Record<SnapTo, …>` or a table of labels, stops compiling until it has the new ones. `SNAP_TO_VALUES` lists every value, and `isSnapTo(value)` tells a `SnapTo` from anything else.

**Find:**

```bash
grep -rnwE 'SnapTo' src
```

**Replace with:** the new cases, or a list built from `SNAP_TO_VALUES`:

```ts
// Before
const labels: Record<SnapTo, string> = { off: 'Off', bar: 'Bar', beat: 'Beat' /* … */ };

// After
import { SNAP_TO_VALUES, type SnapTo } from '@waveform-playlist/core';

const labels: Record<SnapTo, string> = {
  off: 'Off',
  smart: 'Smart',
  bar: 'Bar',
  beat: 'Beat',
  // … every value of SNAP_TO_VALUES, the time values included
  second: 'Second',
  sample: 'Sample',
};
// A select's options in the library's order
const options = SNAP_TO_VALUES.map((value) => ({ value, label: labels[value] }));
```

## `SnapToGridModifier` takes a `snap` function

**Package:** `@waveform-playlist/browser`.

`SnapToGridModifier.configure()` takes `{ snap, samplesPerPixel }`: `snap` gets an absolute timeline position in samples of the view and returns the snapped position. The options `mode`, `gridSamples` and the beats options (`snapTo`, `bpm`, `timeSignature`, `sampleRate`) are removed. `useSnapFunction(value)` returns the snap function `ClipInteractionProvider` builds for a snap value (the zoom, the sample rate and the `BeatsAndBarsProvider` above are read for you), or `undefined` for no snap; it works under either provider. The same function can be the `snapSamplePosition` of `useClipDragHandlers`, so moves and trims snap alike. Its identity changes only when one of its inputs does, so the `modifiers` array you hand to `DragDropProvider` is not rebuilt on every render; a function of your own needs `useMemo` or `useCallback` for that.

**Find:**

```bash
grep -rnE "SnapToGridModifier|gridSamples|mode: *['\"](beats|timescale)['\"]" src
```

**Replace with:**

```tsx
// Before
SnapToGridModifier.configure({
  mode: 'beats',
  snapTo,
  bpm,
  timeSignature,
  samplesPerPixel,
  sampleRate,
});
SnapToGridModifier.configure({ mode: 'timescale', gridSamples, samplesPerPixel });

// After
import { useSnapFunction } from '@waveform-playlist/browser';

const beatsSnap = useSnapFunction('beat'); // or 'bar', '1/16' …: needs a BeatsAndBarsProvider above
const timescaleSnap = useSnapFunction('smart'); // the ruler's smallest step
const modifiers = useMemo(
  () => (beatsSnap ? [SnapToGridModifier.configure({ snap: beatsSnap, samplesPerPixel })] : []),
  [beatsSnap, samplesPerPixel]
);
```

A `gridSamples` you computed for a grid of your own becomes `(samplePos) => Math.round(samplePos / gridSamples) * gridSamples`. Core's `snapSampleToStep(samplePos, step, sampleRate)` and `snapSampleToBeats(samplePos, { snapTo, bpm, sampleRate, meterEntries, ppqn? })` help compose one.

## `snap` is a snap value or your own function, inherited like `touchOptimized`

**Package:** `@waveform-playlist/browser`.

`snap` is an option of `ClipInteractionOptions` as well as of `ClipInteractionProvider`, of type `SnapTo | SnapFunction` (`SnapTo` from `@waveform-playlist/core`; `SnapFunction` is exported), and it is inherited the way `touchOptimized` is. Left out of a `ClipInteractionProvider`, or `null`, it is the value of the nearest `ClipInteractionOptions` or `ClipInteractionProvider` above (`'off'` at the top); before, it was `false`. So a `ClipInteractionProvider` nested in one that snaps now snaps, and a `<ClipInteractionOptions snap="smart">` above a provider turns snapping on.

- `'off'`: no snap, also under a snapping provider.
- `'smart'`: the smallest step the ruler on screen draws at the zoom: the time ruler's (the next entry), or the beats ruler's under a `BeatsAndBarsProvider` in beats mode. No snap where the ruler draws no step.
- A musical value (`'bar'`, `'beat'`, `'1/2'`, `'1/4'`, `'1/8'`, `'1/16'`, `'1/32'`, `'1/64'`, `'1/128'`, and the triplets `'1/2T'` to `'1/64T'`): the beats grid of the `BeatsAndBarsProvider` above, in either of its scale modes, `'temporal'` included. Without a `BeatsAndBarsProvider` above the `ClipInteractionProvider` it does not snap, with a development warning.
- A time value (`'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'`, `'sample'`): that step, whatever the ruler shows; `'sample'` rounds to the nearest whole sample.
- A function: your own snap, for clip moves and trims alike. It gets an absolute timeline position in samples of the view and returns the snapped one. Keep its identity stable (`useMemo`, `useCallback`): the drag modifiers are rebuilt when it changes.
- Anything else, a boolean included: no snap, with a development warning (silent in production).

What each setup did with `snap`, and what to write now:

| Before (v17)                                                                       | Now                                                                                                      |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `snap`, no `BeatsAndBarsProvider`: the timescale grid                              | `snap="smart"`                                                                                           |
| `snap` under `BeatsAndBarsProvider snapTo="beat"` or `"bar"` in beats mode         | `snap="beat"` or `snap="bar"`                                                                            |
| `snap` under `BeatsAndBarsProvider snapTo="off"` in beats mode: the timescale grid | a time value for a fixed step (`snap="decisecond"` …); `snap="smart"` there gives the beats ruler's step |
| `snap` under `BeatsAndBarsProvider` in `'temporal'` mode: the timescale grid       | `snap="smart"`; `snap="beat"` now snaps to the beats there                                               |
| `snap={false}`, or left out                                                        | `snap="off"`, or left out                                                                                |
| a provider nested in one with `snap`, without `snap`: no snap                      | it inherits the outer value: write `snap="off"` on it                                                    |

**Find:**

```bash
grep -rnwE 'ClipInteractionProvider|ClipInteractionOptions' src
```

(and keep the providers inside another `ClipInteractionProvider` or a `ClipInteractionOptions`.)

**Replace with:** each `snap` as the table says, and a nested provider that must not snap says so:

```tsx
// Before
<ClipInteractionProvider snap>
  <WaveformEditor />
  <ClipInteractionProvider>
    <WaveformEditor />
  </ClipInteractionProvider>
</ClipInteractionProvider>

// After
<ClipInteractionProvider snap="smart">
  <WaveformEditor />
  <ClipInteractionProvider snap="off">
    <WaveformEditor />
  </ClipInteractionProvider>
</ClipInteractionProvider>
```

## `'smart'` in the time scale is the ruler's smallest step

**Package:** `@waveform-playlist/browser`.

With `snap="smart"` and no beats ruler, a clip move or trim snaps to the smallest tick step the ruler draws at the current zoom (the `minorMinor` of core's `timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)`). The steps are larger than the timescale grid of a v17 `snap` without a beats grid, and they depend on the sample rate too:

| Samples per pixel (48000 Hz) | Step before | Step now |
| ---------------------------- | ----------- | -------- |
| 256, 512                     | 0.1 s       | 0.5 s    |
| 1024                         | 0.2 s       | 1 s      |
| 2048, 4096                   | 0.5 s       | 5 s      |
| 8192                         | 1 s         | 5 s      |

The snapped position is the tick's own sample, the sample a clip at the tick's time starts at (core's `snapSampleToStep`; `Math.round(k * num * sampleRate / den)` at the common rates). The step is never under one sample: zoomed in further, the ruler and the snap keep the finest step of one sample or more.

**Find:** `snap="smart"` on `ClipInteractionProvider` and `ClipInteractionOptions` (written by the rename entry), and tests that expect a clip at a multiple of the old step.

**Replace with:** nothing for the ruler's step. For a fixed step, a time value:

```tsx
// A grid of 0.1 s, at any zoom
<ClipInteractionProvider snap="decisecond">{/* … */}</ClipInteractionProvider>
```

## `TimeScale` takes the width and the ticks of one chunk; `PrecomputedTickData` is removed

**Package:** `@waveform-playlist/ui-components`.

This affects you only if you render `TimeScale` or `StyledTimeScale` yourself (`SmartScale`, `WaveformTimescale` and the compositions do it for you). The timescale no longer takes the ticks and labels of the whole timeline: `tickData` (`{ widthX, canvasInfo, timeMarkersWithPositions }`, the removed `PrecomputedTickData`) is replaced by three props, and it asks for the ticks of the chunks that are visible.

- `widthX`: the width of the whole timescale in pixels.
- `chunkTicks(chunkIndex)`: the ticks of chunk `chunkIndex`, the pixels `[chunkIndex * 1000, min(widthX, (chunkIndex + 1) * 1000))` (`MAX_CANVAS_WIDTH` of core is 1000), as `RulerTick` (`{ pixel, type }`, `type` a core `TickType`). A tick's height comes from its `type`: `'major'` as high as the timescale, `'minor'` half, `'minorMinor'` a quarter, where `canvasInfo` mapped each pixel to a height. A new function redraws every chunk on screen: keep its identity while the ticks are unchanged.
- `renderChunkLabels(chunkIndex)`: the label elements of chunk `chunkIndex`, positioned by you (absolutely, in the timescale's coordinates; what reaches above or below the timescale's height is cut, as it was inside `WaveformFrame`). They are inside the timescale's `aria-hidden` wrapper: make them decorative, never focusable.

**Find:**

```bash
grep -rnwE 'PrecomputedTickData|tickData|canvasInfo|timeMarkersWithPositions|TimeScale|StyledTimeScale' src
```

**Replace with:**

```tsx
// Before
import { StyledTimeScale, type PrecomputedTickData } from '@waveform-playlist/ui-components';
const tickData: PrecomputedTickData = {
  widthX,
  canvasInfo, // Map<pixel, tick height>
  timeMarkersWithPositions, // [{ pix, element }]
};
<StyledTimeScale tickData={tickData} />;

// After
import { MAX_CANVAS_WIDTH, computeTimeTicks } from '@waveform-playlist/core';
import { StyledTimeScale } from '@waveform-playlist/ui-components';
const chunkTicks = useMemo(
  () => (chunkIndex: number) =>
    computeTimeTicks({
      samplesPerPixel,
      sampleRate,
      width: widthX,
      startPixel: chunkIndex * MAX_CANVAS_WIDTH,
      endPixel: Math.min(widthX, (chunkIndex + 1) * MAX_CANVAS_WIDTH),
    }),
  [samplesPerPixel, sampleRate, widthX]
);
const renderChunkLabels = useCallback(
  (chunkIndex: number) =>
    chunkTicks(chunkIndex).map(({ pixel, label }) =>
      label === undefined ? null : (
        <span key={pixel} style={{ position: 'absolute', left: pixel + 2 }}>
          {label}
        </span>
      )
    ),
  [chunkTicks]
);
<StyledTimeScale widthX={widthX} chunkTicks={chunkTicks} renderChunkLabels={renderChunkLabels} />;
```

`computeMusicalTicks` (with `pixelOf`) gives the beats ruler's ticks the same way. `SmartScale` is the timescale with both rulers and their labels already wired.

## A view with no `ScrollViewportProvider` draws the first 2.5 window widths

**Package:** `@waveform-playlist/ui-components`.

This affects you only if you draw `Channel`, `SmartChannel`, `SpectrogramChannel`, `PianoRollChannel`, `TimeScale` or `SmartScale` outside a `WaveformFrame` (which renders a `ScrollViewportProvider` around its scroll area), or call `useVisibleChunkIndices` yourself. Without a `ScrollViewportProvider` above, `useVisibleChunkIndices` returned every chunk, so everything was drawn; it now returns the chunks of core's `initialVisibleRange()`, the first 2.5 window widths from pixel 0 (`window.innerWidth` × 2.5). Past that, nothing is drawn. A server render, and the render that hydrates it, use the first 2.5 × 1024 px, with or without a provider (before, every chunk).

**Find:**

```bash
grep -rnwE 'Channel|SmartChannel|SpectrogramChannel|PianoRollChannel|TimeScale|StyledTimeScale|SmartScale|useVisibleChunkIndices' src
```

(and keep the hits with no `WaveformFrame` or `ScrollViewportProvider` above them.)

**Replace with:** a `ScrollViewportProvider` around the element that scrolls, given that element. Put it around the element, not inside it: the provider measures it when it mounts, and from inside, the element's ref is not attached yet at that point.

```tsx
// Before
<div ref={scrollRef} style={{ overflowX: 'auto' }}>
  <SmartScale durationMs={durationMs} />
  {channels}
</div>;

// After
import { ScrollViewportProvider } from '@waveform-playlist/ui-components';
<ScrollViewportProvider containerRef={scrollRef}>
  <div ref={scrollRef} style={{ overflowX: 'auto' }}>
    <SmartScale durationMs={durationMs} />
    {channels}
  </div>
</ScrollViewportProvider>;
```

## `computeMusicalTicks`: new tiers and labels, whole pixels, `zoomLevel` and `coarseQuarterNoteStep` removed

**Package:** `@waveform-playlist/core`.

This affects you if you call `computeMusicalTicks`, or read the types and constant below.

- `MusicalTickData` no longer has `zoomLevel` or `coarseQuarterNoteStep`, and the `ZoomLevel` type and `MIN_PIXELS_PER_UNIT` constant are removed. The tiers come from the new `beatRulerSteps(pixelsPerBeat, numerator)`, per meter segment, which returns `{ stepBeats, minorEvery, majorEvery, labelBeats }` (or `null`): from 1/32 of a beat when zoomed in to a tick every few bars when zoomed out, the ticks of one segment 12 px or more apart. `minor` is no longer always a beat: zoomed in, a half, a quarter or an eighth of a beat. The new `beat` field of a tick (0-based within its meter segment, present when the tick is on a beat) says which ticks are beats.
- A tick's `pixel` is a whole pixel, `Math.round(tick / ticksPerPixel)`; it was the fraction `tick / ticksPerPixel`. The new `pixelOf` option sets the rule: it must stay within one pixel of `tick / ticksPerPixel` and never decrease.
- A tick is returned when `startPixel <= pixel < endPixel`; one on `endPixel` was returned too.
- Labels never overlap: a bar label is on every `k`-th major tick, 48 px and its own width apart, and a beat label (`bar.beat`) from 48 px a beat (it was 60), where it fits. The new `labelCharWidth` option is the width of one label character (7 px by default).
- An empty `meterEntries` draws 4/4 from tick 0. It drew nothing.
- A `ticksPerPixel` that is not a finite number above 0, a `ppqn` that `isValidPpqn` refuses (a whole number from 1 to 2^53 - 1), or a bound that is not a finite number, gives no ticks.

**Find:**

```bash
grep -rnwE 'computeMusicalTicks|MusicalTickData|zoomLevel|coarseQuarterNoteStep|ZoomLevel|MIN_PIXELS_PER_UNIT' src
```

**Replace with:**

```ts
// Before
const { ticks, zoomLevel, coarseQuarterNoteStep } = computeMusicalTicks({
  meterEntries,
  ticksPerPixel,
  startPixel,
  endPixel,
  ppqn,
});

// After
import { beatRulerSteps, computeMusicalTicks, ticksPerBeat } from '@waveform-playlist/core';
const { ticks } = computeMusicalTicks({ meterEntries, ticksPerPixel, startPixel, endPixel, ppqn });
// The tiers of this zoom, in place of zoomLevel (for one meter: its numerator and the pixels of its beat)
const steps = beatRulerSteps(
  ticksPerBeat([numerator, denominator], ppqn) / ticksPerPixel,
  numerator
);
// A tick on a beat has `beat`, its 0-based beat in its meter segment
const onBeat = ticks.filter((t) => t.beat !== undefined);
```

Code that compared a tick's `pixel` with a fraction, or added two ranges' results together, reads whole pixels now and gets each tick once.

## Core's snaps and beats ruler give no grid for a `ppqn` that is not a whole number from 1 to 2^53 − 1

**Package:** `@waveform-playlist/core`.

This affects you if you call `snapToTicks`, `snapTickToGrid` or `ticksToBarBeat` with a `ppqn` of your own. They judge it with `isValidPpqn`, the rule of the engine, the transport, dawcore and the Tone.js adapter, and a `ppqn` it refuses (`0`, a negative or fractional number, `NaN`, an infinity, a whole number above 2^53 − 1) gives no grid: `snapToTicks` returns 0, `snapTickToGrid` returns the tick unchanged, and `ticksToBarBeat` returns `{ bar: 1, beat: 1 }`. Before, a fractional `ppqn` (`1.5`) and a whole one above 2^53 − 1 gave a grid at that `ppqn` (at `2 ** 53`, `snapTickToGrid` moved a tick to 0); `NaN` gave `NaN` (`snapToTicks`, `snapTickToGrid`, and both fields of `ticksToBarBeat`), and an infinite `ppqn` gave `NaN` from `snapTickToGrid`; `snapToTicks` also returned a negative or infinite size for a negative or infinite `ppqn`. The new `snapTick`, `snapTickLine` and `snapSampleToBeats` follow the same rule, as `computeMusicalTicks` does (the entry above), and so does `snapSample` with a musical value or `'smart'` in beats mode (a time value does not use the `ppqn`).

**Find:**

```bash
grep -rnwE 'snapToTicks|snapTickToGrid|ticksToBarBeat' src
```

**Replace with:** a whole number of ticks per quarter note (`isValidPpqn` tells you whether a value from outside your code is one):

```ts
// Before
const line = snapTickToGrid(tick, 'beat', meterEntries, 480.5);

// After
const line = snapTickToGrid(tick, 'beat', meterEntries, 480);
```

## The rulers draw new ticks and labels

**Packages:** `@waveform-playlist/ui-components` (`SmartScale`, drawn by `WaveformTimescale`), `@waveform-playlist/browser`.

Nothing to replace in code that only renders the timescale; what changes is on screen and in tests that read it.

- **Time ruler.** The steps depend on the pixels per second, from the finest step of one sample or more at the sample rate (50 µs at 44.1 and 48 kHz, 10 µs at 192 kHz; zoomed in further that step is kept) to days, and each minorMinor step is 22 px or more long (ticks sit on whole samples, so zoomed in past one sample per pixel, at a step that is not a whole number of samples such as 10 µs at 192 kHz, two ticks can be drawn up to one sample closer). Labels are `m:ss` below an hour and `h:mm:ss` from an hour, with decimals when the minor step has a fraction (`0:02.5`, `1:02:05.5`), on the major ticks and, where they fit, on the minor ones. Before, `m:ss` on the major ticks only, with minutes counting on past an hour (`75:00`). A tick is drawn at the pixel of its sample, the pixel a clip starting at that time is drawn at: at 1 sample per pixel or more within 1 px of its exact position (0 or 1 px right at a whole number of samples per pixel) where a step is not a whole number of samples (1/200 s at 44100 Hz is 220.5 samples), and zoomed in further within half a sample of it (up to about a thousandth of a sample more at rates that do not divide the clip-time grid).
- **Beats ruler.** Core's tiers, from 1/32 of a beat to a tick every few bars, restarting at each bar line. Bar labels are thinned so drawn labels stay 48 px and their own width apart; beat labels (`bar.beat`) appear from 48 px a beat where they fit. Before, a beat label from 30 px a beat, and the bar number alone on a bar's first beat (which it still is).
- **Drawing.** Major ticks are as high as the timescale, minor ticks half, minorMinor ticks a quarter (before: full, half, a fifth). Labels sit 2 px right of their tick (4 px before), at the top; a major label is bold. Beats labels are in `timeColor` (they inherited the text colour). Minor and minorMinor ticks are drawn in the new optional theme key `timeMinorTickColor`, else `timeColor` at 60 % opacity; minor labels in `timeMinorLabelColor`, else `timeColor` at 75 %.
- **Accessibility.** The timescale and its labels, what `renderTick` returns included, are `aria-hidden`: a screen reader's virtual cursor no longer reads them. What `renderTick` returns must not be focusable or interactive (no buttons, links or `tabIndex`).
- **Label spacing follows the font.** A label character counts as 0.625 × the labels' font size (0.75rem at the page's root font size), so with enlarged text fewer labels are drawn. `SmartScale` follows the root font size, also when only the text size changes (the browser's default or minimum font size, text-only zoom). A server render, and the render that hydrates it, assume 16 px; right after hydration a page whose root font size is not 16 px draws its labels again for its own size, so the set of labels can change then, major labels included: how many major ticks are skipped between two labels depends on the label width too. `SmartScale` and `WaveformTimescale` take a new `labelCharWidth` prop for labels that `renderTick` draws in another size.

**Find:** tests and screenshots that look for a ruler label by its text (`'0:05'`, `'2.3'`), count the ruler's labels, or read their colour; `renderTick` returning something focusable; `timeColor` in your theme (for the two new keys):

```bash
grep -rnE "renderTick|timeColor" src
```

**Replace with:** the new label text in tests (core's `computeTimeTicks` and `computeMusicalTicks` say which ticks carry which label at a zoom), and, for solid colours instead of the faded defaults, the two theme keys:

```tsx
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  theme={{ timeMinorTickColor: '#555', timeMinorLabelColor: '#333' }}
>
  <WaveformEditor />
</WebAudioProvider>
```

## `useIsPlaying()` has `canPlay`, and `<PlayPauseButton />` is unavailable before the first ready

**Packages:** `@waveform-playlist/browser` (`IsPlayingContextValue`, `PlayPauseButton`).

`IsPlayingContextValue` has a new required field, `canPlay`: a press of Play would play (#1203). Under `WebAudioProvider` it is the arrangement's own `canPlay` (the entry "The arrangement owns its first ready"): `false` until the first ready, when `play()` does nothing (as before), and `true` from then on, also for a provider mounted again on an arrangement that was ready; under `MediaElementProvider` it is always `true`. `<PlayPauseButton />` was never unavailable, and a press during the first load did nothing without a sign: it now carries `aria-disabled="true"` until the first ready (it keeps focus, a press does nothing and its click stops at it), as `<daw-play-pause-button>` does before `<daw-editor>`'s `daw-ready`.

**Find:** code that builds the value (a test's mock of `useIsPlaying`, a context value of your own) and uses of the button:

```bash
grep -rnE 'IsPlayingContextValue|useIsPlaying|PlayPauseButton' src
```

**Replace with:** add `canPlay` where you build the value:

```tsx
// Before
const value: IsPlayingContextValue = { isPlaying: false };

// After
const value: IsPlayingContextValue = { isPlaying: false, canPlay: true };
```

A test that clicks Play waits for it to be available (Playwright's `click()` does), or for `useTimeline().isReady`. A button of your own can read `canPlay`: `<button aria-disabled={!canPlay || undefined}>`.

## `onReady` comes once for each arrangement

**Packages:** `@waveform-playlist/browser` (`WebAudioProvider`'s `onReady`, the `webaudio-provider:ready` event, `useTimeline().isReady`).

Ready is now the arrangement's first ready (`arrangement.canPlay`, the next entry), and the provider announces it once per mount for each arrangement it plays (#1203), as `<daw-editor>` fires `daw-ready` once for each. Before, `onReady` and the event came once per mount, and after a change of its `arrangement` prop the provider was ready again as soon as the new engine was attached, whatever was loading. Now:

- a change of `arrangement` to one that has not had its first ready makes the provider not ready (Play does nothing, `isReady` is `false`) until it has, and `onReady` is called then;
- a change back to an arrangement this mount announced calls nothing;
- a mount on an arrangement that was ready already is ready, and calls `onReady`, as soon as its engine is attached, also while a source added later is still loading (before, a new mount waited for every source to settle).

**Find:** an `onReady` that runs once-only work, and code that swaps the `arrangement` prop:

```bash
grep -rnE 'onReady|webaudio-provider:ready|isReady|arrangement=\{' src
```

**Replace with:** guard once-only work yourself, and wait for `isReady` after a swap:

```tsx
// Before
<WebAudioProvider arrangement={arrangement} onReady={() => startTour()} />;

// After: onReady is called again for each new arrangement
const toured = useRef(false);
<WebAudioProvider
  arrangement={arrangement}
  onReady={() => {
    if (toured.current) return;
    toured.current = true;
    startTour();
  }}
/>;
```

## The arrangement owns its first ready: `canPlay` and `holdFirstReady()`

**Packages:** `@waveform-playlist/engine` (`Arrangement`, `ArrangementSourcesValue`).

The first ready is now a fact of the arrangement (#1203): `arrangement.canPlay` is `false` until the first time an engine is attached, no source is pending and no hold is open, and `true` from then on, never `false` again. It is announced in the `sources` value, which has the new required field `canPlay` (`useArrangementSources(arrangement).canPlay`). `arrangement.holdFirstReady()` returns a function that releases the hold: an app that creates the arrangement and then fetches its tracks keeps the first ready back with it, where before the provider became ready on the empty arrangement. `useIsPlaying().canPlay`, `<daw-editor>`'s `canPlay` and the recording refusal all read it. The new `takeRefusal(arrangement, trackId)` is the rule a recorded take starts by (the entry after this one).

**Find:** code that builds the sources value or an arrangement of its own (a test's mock), and apps that add their first tracks after an `await`:

```bash
grep -rnE 'ArrangementSourcesValue|: Arrangement = \{|as (unknown as )?Arrangement\b|implements Arrangement\b|useCreateArrangement' src
```

**Replace with:** add the new members where you build them, and hold the first ready while tracks are on their way:

```tsx
// Before
const sources: ArrangementSourcesValue = {
  sources: new Map(),
  pendingCount: 0,
  failedCount: 0,
  isLoading: false,
};

// After
const sources: ArrangementSourcesValue = {
  sources: new Map(),
  pendingCount: 0,
  failedCount: 0,
  isLoading: false,
  canPlay: true,
};

// An app that fetches its project after creating the arrangement:
const arrangement = useCreateArrangement();
useEffect(() => {
  const release = arrangement.holdFirstReady();
  fetchProject()
    .then((tracks) => arrangement.setTracks(tracks))
    .catch(reportError)
    .finally(release);
}, [arrangement]);
```

## Recording waits for the first ready

**Packages:** `@waveform-playlist/recording` (`useIntegratedRecording`).

`startRecording()` before the playlist's first ready resolves `false` and sets the hook's `error` (`Cannot start recording: the playlist is not ready yet. …`), recording nothing (#1203); before, the take started and recorded without playback (`play()` already did nothing before the first ready). The rule is engine's `takeRefusal`, which `<daw-editor>` uses too. A nameless track is now named "Untitled" in the hook's refusals, where its id was named before.

**Find:** a record button that is available during the first load, and code that matches a refusal by the track's id:

```bash
grep -rnE 'startRecording|Cannot start recording' src
```

**Replace with:** show the button as unavailable until the first ready:

```tsx
// Before
<button onClick={startRecording}>Record</button>;

// After
const { canPlay } = useIsPlaying();
<button
  aria-disabled={!canPlay || undefined}
  onClick={canPlay ? () => startRecording() : undefined}
>
  Record
</button>;
```

## A recorded take is named `Recording`, or the `clipName` given to `startRecording`

**Packages:** `@waveform-playlist/recording` (`useIntegratedRecording`), `@waveform-playlist/browser` (`<WaveformRecordingPreview>`).

A take is saved as a clip named `Recording`, where it was named `Recording` and the time it stopped in the user's locale (`Recording 10:23:45 AM`); the live preview's header reads `Recording…` (one ellipsis character), where it read `Recording...`. `startRecording({ clipName })` names the take, and `recordingClipName` passed on as `recordingState.clipName` puts that name in the preview's header. `<daw-editor>` names its takes the same way (#1179).

`startRecording` now takes an options object, so TypeScript no longer accepts it as a click handler: `onClick={startRecording}` fails with `TS2322` (`Type 'MouseEvent<…>' has no properties in common with type 'StartRecordingOptions'`). Call it from an arrow function: `onClick={() => startRecording()}`. At run time a click event passed to it names nothing, as before.

`UseIntegratedRecordingReturn` has the new required field `recordingClipName`: code that builds it (a test's mock of `useIntegratedRecording`) adds `recordingClipName: null`.

**Find:** code that reads a take's clip name, tests that look for the old words, and `startRecording` passed as a handler:

```bash
grep -rnE 'Recording( |\.\.\.)|startRecording([^A-Za-z]|$)' src
```

**Replace with:** an arrow function for a handler, and a name of your own where the time mattered:

```tsx
// Before
<button onClick={startRecording}>Record</button>; // clip named "Recording 10:23:45 AM"

// After: the name is given when the take starts, so the time is the start's
// (it was the time the take stopped)
<button onClick={() => startRecording({ clipName: `Recording ${new Date().toLocaleTimeString()}` })}>
  Record
</button>;
// and in the preview
recordingState={{ ..., clipName: recordingClipName }}
```

## A loading clip dims its body only

**Packages:** `@waveform-playlist/ui-components` (`Clip`), `@waveform-playlist/browser`.

A `Clip` drawn with `isPlaceholder` (a clip whose audio is still loading) dims its body, the channels, by the theme key `placeholderClipOpacity` (0.5 by default). Its header keeps full opacity: before, the whole clip container was dimmed, header included, and the clip's name fell to about 2.5:1 in the light theme and 2.8:1 in the dark one, under the 4.5:1 that WCAG 1.4.3 asks for text. The value of `placeholderClipOpacity` means the same; only the part it applies to changed. The clip container no longer has an `opacity` of its own.

**Find:** styles or tests that read the opacity of the placeholder's container, or that restyle it:

```bash
grep -rnE "data-clip-placeholder|placeholderClipOpacity" src
```

**Replace with:** the body is the container's last child (`[data-clip-placeholder='true'] > :last-child`: a placeholder has no trim handles); a test reads its opacity there. To dim the whole clip again, header included, set the opacity on the container and `placeholderClipOpacity: 1` in the theme, since the two multiply (the header's name is then under 4.5:1 again). Write your own `placeholderClipOpacity` in the CSS if your theme set one, 0.5 otherwise:

```tsx
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  theme={{ placeholderClipOpacity: 1 }}
>
  <WaveformEditor />
</WebAudioProvider>
```

```css
[data-clip-placeholder='true'] {
  opacity: 0.5;
}
```

## Default colours under WCAG AA contrast are darker

**Packages:** `@waveform-playlist/ui-components`, `@waveform-playlist/spectrogram` (the settings dialog's primary button, which falls back to the light `buttonBackground`).

Nothing to replace in code that uses the built-in themes; what changes is on screen, in screenshots and in tests that read these colours. Each pair at rest now meets WCAG 2.2 AA: text 4.5:1 (1.4.3), a thumb or a pressed fill 3:1 against what is next to it (1.4.11). The pressed Solo's hover fill is 2.4:1 on the dark theme's surface, while the pointer is on it.

| Where                                                          | Before                          | Now                                                                                                                                                                         |
| -------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| light `buttonBackground` (Play, Zoom, Loop, Export…)           | `#0091ff`, white text 3.2:1     | `#0070e0`, 4.8:1                                                                                                                                                            |
| light `buttonBorder`, `buttonHoverBackground`                  | `#0081e6`                       | `#005bb5`, white text 6.6:1                                                                                                                                                 |
| light `sliderThumbColor` (track volume and pan, master volume) | `#daa520`, 1.6:1 on the track   | `#946800`, 3.6:1 on the track                                                                                                                                               |
| `inputPlaceholder`, light / dark                               | `#999` 2.8:1 / `#777` 3.1:1     | `#767676` 4.5:1 / `#999` 4.8:1                                                                                                                                              |
| pressed Solo (`TrackControls` `Button`, `info` variant), hover | `#17a2b8` 3.0:1, `#138496`      | `#128293` 4.5:1, `#0f6f7f`                                                                                                                                                  |
| `BaseSelect` arrow                                             | `#666`, 2.4:1 on the dark input | the theme's `inputText` (a `var()` value too; the select's text colour with no theme; `CanvasText` in forced colours, where a focused select now has a `Highlight` outline) |
| `SegmentedVUMeter` labels with no `labelColor`                 | `#888`, 3.5:1 on white          | the theme's `textColorMuted` (`#666` alone)                                                                                                                                 |
| `BaseControlButton` with no theme colour                       | `#007bff`, hover `#0056b3`      | `#0070e0`, hover `#005bb5`                                                                                                                                                  |

**Find:** themes built on the light default that kept its button colours, screenshots, and tests that look for the old values:

```bash
grep -rniE "0091ff|0081e6|daa520|17a2b8|138496|007bff|0056b3" src
```

A `SegmentedVUMeter` given no `labelColor` takes the theme's `textColorMuted`; with no theme at all its labels are `#666`, a colour for a light page (2.9:1 on `#1e1e1e`, where `#888` was 4.7:1): on a dark page without a theme, pass `labelColor`.

**Replace with:** nothing for the built-in look. To keep an old colour, set the key in your theme; check its contrast first:

```tsx
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  theme={{ buttonBackground: '#0091ff' }}
>
  <WaveformEditor />
</WebAudioProvider>
```

## The waveform bars step by whole pixels, and a bar whose peaks share a sign stays on its side

**Packages:** `@waveform-playlist/ui-components` (`Channel`, drawn by `WaveformTracks`), `@waveform-playlist/browser`.

Nothing to replace in code. What changes is on screen, and in tests that read the canvas calls.

- **A fractional `barWidth + barGap` is rounded up to whole pixels, and is at least 1.** That sum is the distance from one bar to the next. `<WaveformViewOptions barWidth={1.5}>` now draws a 1.5 px bar every 2 px, and `barWidth={1.25}` a 1.25 px bar every 2 px. With a `barGap` of 0 or more the step is never below the bar, so bars never overlap. Before, the bars were 1.5 px apart, and a bar at a fractional position read its peaks from the middle of a min/max pair: it took a max as its min, or got no peak and was not drawn. The bar keeps its `barWidth`. The same rule applies in `<daw-waveform>`.
- **A bar covers its peaks' real range.** When you zoom in on low-frequency audio, a bar's min and max can both be positive (or both negative). That bar was drawn mirrored across the centre line, from −|min| to +|max|. It now stays on its side of the line. Bars that cross the centre line are drawn exactly as before.

**Find:** a fractional `barWidth` or `barGap`, and tests or screenshots that check the x positions or heights of the bars:

```bash
grep -rnE 'barWidth|barGap' src
```

**Replace with:** a whole `barWidth + barGap` keeps the bars where they were. For tests, core's `barStep(barWidth, barGap)` and `calculateBarRects` give the step and the rectangles the editors draw.

## A negative `barGap` is 0, sizes are whole pixels, and the annotation row is 32 px, as in `<daw-editor>`

**Packages:** `@waveform-playlist/browser` (`<WaveformViewOptions>`, `<WaveformAnnotationBoxes>`, `<WaveformTimescale>`), `@waveform-playlist/annotations` (`AnnotationBoxesWrapper`), `@waveform-playlist/ui-components` (`WaveformViewInfoContext`).

The two editors draw with one set of rules from core (`drawnPixels`, `isValidBarWidth`, `isValidBarGap`) and one set of defaults. A value that cannot be drawn is replaced by its default, with one development warning per message, as before.

| Option                                                                                                                       | Before                                                                                                                                         | After                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `barGap` below 0                                                                                                             | drawn as given when `barWidth + barGap` stayed at 1 or more (`barWidth={3} barGap={-1.5}`: the bars overlapped), else raised to `1 - barWidth` | 0                                                                                                                             |
| `barWidth + barGap` under 1 with a gap of 0 or more (`barWidth={0.5}`)                                                       | the gap raised to `1 - barWidth` (0.5)                                                                                                         | the gap kept; the bars still step one pixel (core's `barStep`)                                                                |
| `waveHeight` with a fraction                                                                                                 | drawn as given (80.9, or 0.5)                                                                                                                  | cut to whole pixels: 80.9 draws 80; below 1 once cut (0.5), or above 2147483647, draws 80                                     |
| `Infinity` for `waveHeight`, `barWidth`, `barGap`, `progressBarWidth`, `<WaveformTimescale height>`                          | used                                                                                                                                           | the default (80, 1, 0, 1, 30)                                                                                                 |
| `<WaveformAnnotationBoxes>` without `height`, and `AnnotationBoxesWrapper` without `height`                                  | 30 px                                                                                                                                          | 32 px (core's `DEFAULT_ANNOTATION_LANE_HEIGHT`)                                                                               |
| `<WaveformAnnotationBoxes height>` with a fraction                                                                           | drawn as given                                                                                                                                 | cut to whole pixels; below 1 once cut, or above 2147483647, draws 32                                                          |
| `<WaveformTimescale height>` with a fraction                                                                                 | drawn as given (44.8, or 0.5)                                                                                                                  | cut to whole pixels: 44.8 draws 44; below 1 once cut (0.5), or above 2147483647, draws 30 (core's `DEFAULT_TIMESCALE_HEIGHT`) |
| `useWaveformViewInfo().timeScaleHeight` with no root above (a `TimeScale` or `SmartScale` of ui-components drawn on its own) | 15                                                                                                                                             | 30, the strip's height in both editors (core's `DEFAULT_TIMESCALE_HEIGHT`)                                                    |

The ready-made views (`<Waveform />`, `<WaveformEditor />`, `<MediaElementWaveform />`) draw the 32 px row too.

**Find:**

```bash
grep -rnE 'barGap|barWidth|waveHeight|progressBarWidth|WaveformAnnotationBoxes|AnnotationBoxesWrapper|WaveformTimescale|TimeScale|SmartScale|timeScaleHeight|useWaveformViewInfo|<Waveform[ />]|WaveformEditor|MediaElementWaveform' src
```

**Replace with:** a `barGap` of 0 or more, and whole pixels for the heights. To keep the 30 px annotation row, write it:

```tsx
// Before
<WaveformAnnotationBoxes />

// After
<WaveformAnnotationBoxes height={30} />
```

Tests or screenshots that measure the annotation row, the timescale strip of a fractional `height`, a `TimeScale` drawn without a root, or the track rows of a fractional `waveHeight`, take the new heights.

## The playhead is 1 px wide by default, as in `<daw-editor>`

**Packages:** `@waveform-playlist/browser` (`<WaveformViewOptions progressBarWidth>`), `@waveform-playlist/ui-components` (`WaveformViewInfoContext`'s fallback).

Without `progressBarWidth`, the playhead line was as wide as a bar and its gap (`barWidth + barGap`, at least 1): `barWidth={3} barGap={1}` drew a 4 px playhead. It is now 1 px whatever the bars are, as `<daw-playhead>` draws it; both editors read core's `DEFAULT_PLAYHEAD_WIDTH` (#1164). A `progressBarWidth` that cannot be drawn is replaced by 1 too, with one development warning: 0, a negative number, `NaN` and text that is not a number were replaced by the bar and its gap, and `Infinity`, which was used as given, is now refused like them. A width you give is drawn as before. `useWaveformViewInfo().progressBarWidth` with no root above is 1, as it was with the default bars.

**Find:**

```bash
grep -rnE 'barWidth|barGap|progressBarWidth' src
```

**Replace with:** to keep a playhead as wide as the bars, give the width:

```tsx
// Before
<WaveformViewOptions barWidth={3} barGap={1}>

// After
<WaveformViewOptions barWidth={3} barGap={1} progressBarWidth={4}>
```

Tests or screenshots that measure the playhead of a view with wider bars take the 1 px line.

## A size given as text is read as `<daw-editor>` reads it, and a part drawn alone starts at 1024 samples per pixel

**Packages:** `@waveform-playlist/browser` (`<WaveformViewOptions>`, `<WaveformTimescale>`, `<WaveformAnnotationBoxes>`, both providers), `@waveform-playlist/ui-components` (`WaveformViewInfoContext`), `@waveform-playlist/webaudio-peaks`.

A size given as text, from plain JavaScript, is read by HTML's rules, as `<daw-editor>` reads its attributes and properties (core's `numberUnder`). A height takes the integer rules of `<canvas height>`: the leading digits, so `'40px'` is 40, `'64.9'` is 64 and `'1e2'` is 1. The other sizes take the float rules: `'1.5px'` is 1.5 and `'1e2'` is 100. Text that does not start with a number the option takes is replaced by the default, with a warning. The default zoom is one value in core, `DEFAULT_SAMPLES_PER_PIXEL` (1024), also where no provider is above.

In v17 some of this text was kept as text. The view then joined it where it adds sizes: `barWidth: '2'` gave a default playhead of `'2' + 0`, 20 px, and `<WaveformTimescale height="40">` a gap of `'40' + 1` above the tracks.

| Value                                                                                                                                        | v17                                                                                                                       | Now                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `waveHeight`, `barWidth` or `progressBarWidth` as the text of a number (`'40'`, `'1e2'`)                                                     | kept as text                                                                                                              | the number: `'40'` is 40; `waveHeight: '1e2'` is **1**, `barWidth: '1e2'` is 100 |
| the same options as other text (`'40px'`, `'wide'`)                                                                                          | the default, with a warning                                                                                               | `'40px'` is 40; `'wide'` is the default, with a warning                          |
| `barGap` as text                                                                                                                             | kept as text, unchecked (`'wide'` became `1 - barWidth` through the step check, with its warning: 0 with the default bar) | `'2'` and `'2px'` are 2, `'0'` is 0; `'wide'` is 0, with a warning               |
| `<WaveformTimescale height>` as the text of a number (`'40'`)                                                                                | kept as text                                                                                                              | 40                                                                               |
| `<WaveformTimescale height>` as other text (`'40px'`)                                                                                        | 30, with a warning                                                                                                        | 40 (`'wide'`: 30, with a warning)                                                |
| `<WaveformAnnotationBoxes height>` as text (`'48'`, `'48px'`)                                                                                | the default, with a warning                                                                                               | 48                                                                               |
| `samplesPerPixel` (either provider) or `playbackRate` (`MediaElementProvider`) as text (`'512'`, `'1.5'`)                                    | 1024 or 1, with a warning                                                                                                 | 512, 1.5, no warning                                                             |
| `useWaveformViewInfo().samplesPerPixel` with no root above (ui-components' `SmartScale`, or `SmartChannel` drawing a piano roll, on its own) | 1000                                                                                                                      | 1024, the zoom both editors start at: `SmartScale` draws about 2% narrower       |
| `extractPeaksFromBuffer(source)` (webaudio-peaks) without `samplesPerPixel`                                                                  | one peak per 1000 samples                                                                                                 | one peak per 1024 samples                                                        |

**Find:**

```bash
grep -rnE "(waveHeight|barWidth|barGap|progressBarWidth|samplesPerPixel|playbackRate|height) *[=:] *\{? *['\"\`]|SmartScale|SmartChannel|useWaveformViewInfo|webaudio-peaks" src
```

**Replace with:** a number, which TypeScript asks for anyway, keeps the size you meant. A part of ui-components drawn on its own keeps the old scale with a context of its own, and `extractPeaksFromBuffer` keeps its old peaks with the argument written out:

```tsx
<WaveformViewInfoContext value={{ ...useWaveformViewInfo(), samplesPerPixel: 1000 }}>
  <SmartScale durationMs={30000} />
</WaveformViewInfoContext>;

extractPeaksFromBuffer(source, 1000);
```

## An empty view has a tracks area 200 px tall: `<WaveformViewOptions emptyTracksHeight>`

**Packages:** `@waveform-playlist/browser` (`<Waveform />`, `<WaveformEditor />` and `<WaveformTracks>` under `WebAudioProvider`).

A view with no track drew no tracks area: `<WaveformTracks>` was 0 px tall until the first track arrived. It is now `emptyTracksHeight` pixels tall while there is no track (200 by default, core's `DEFAULT_EMPTY_TRACKS_HEIGHT`), as `<daw-editor>`'s scroll area keeps a `min-height` of 200 px, whether or not the view draws the new timeline grid (`<WaveformGrid />` covers that area when it is there). A page that sized or positioned something below an empty view, or a screenshot of one, sees the view 200 px taller. The tracks area also carries a new attribute, `data-waveform-tracks` (and the grid's box, when the view draws `<WaveformGrid />`, `data-waveform-grid`). The MediaElement view always has its one row and does not change.

**Find:**

```bash
grep -rnwE --exclude-dir=node_modules 'Waveform|WaveformEditor|WaveformTracks|WaveformViewOptions' src
```

and, in tests and screenshots, the height of a view before its tracks load.

**Replace with:** nothing to keep the new area; for the old look, `emptyTracksHeight={0}`:

```tsx
// Before
<WaveformViewOptions waveHeight={100}>
  <Waveform />
</WaveformViewOptions>

// After: an empty view with no tracks area, as before
<WaveformViewOptions waveHeight={100} emptyTracksHeight={0}>
  <Waveform />
</WaveformViewOptions>
```

## The audio element decides the playback rate: nothing is clamped

**Packages:** `@waveform-playlist/browser` (`MediaElementProvider`'s `playbackRate` prop, `usePlaybackRate()`), `@waveform-playlist/media-element-playout` (`MediaElementTrack`, `MediaElementPlayout`).

A rate is handed to the audio element, which decides which rates it plays (`HTMLMediaElement.playbackRate`). `setPlaybackRate` from `usePlaybackRate()` reads its input as the prop does (any finite number, text by HTML's float rules); what is not a number keeps the speed, with a warning, as `<daw-player>`'s `setPlaybackRate()` does. In our runs (Playwright's headless Chromium, Firefox and WebKit) Chromium took 0 and 0.0625 to 16, Firefox 0 and every number above 0, and WebKit negative rates too. A rate the element refuses keeps the rate that plays, with a console warning, `[waveform-playlist] The audio element refuses playbackRate 20 (…) — it stays at 1.5`, and `usePlaybackRate().playbackRate` and `MediaElementPlayout.playbackRate` report the rate that plays.

| Value                                                                      | v17                                                                                                                                                                          | Now                                                                                                      |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `setPlaybackRate(3)` from `usePlaybackRate()`                              | 2 (clamped to 0.5–2)                                                                                                                                                         | 3                                                                                                        |
| `setPlaybackRate(20)`                                                      | 2                                                                                                                                                                            | 20 where the element takes it; otherwise the speed stays, with a warning                                 |
| `setPlaybackRate(Infinity)`                                                | 2                                                                                                                                                                            | not a finite number: the speed stays, with a warning                                                     |
| `setPlaybackRate` given text, `null` or `undefined` from plain JavaScript  | numeric text played as its number (`'1.5'`), other text (`'1.5px'`, `'abc'`) and `undefined` ignored with no warning, `null` played at 0.5                                   | text by HTML's float rules (`'1.5px'` is 1.5); what is not a number keeps the speed, with a warning      |
| the `playbackRate` prop at `0` or below                                    | 1, with a warning                                                                                                                                                            | handed to the element: `0` holds the media where it is; a negative rate plays where the element takes it |
| the prop at a rate the element refuses (`32` or `0.05` in Chromium)        | handed to the element unchecked: building the player threw `NotSupportedError`, the provider reported it through `onError`, and there was no player (`isReady` stayed false) | the rate the element had (1), with a warning                                                             |
| `setPlaybackRate(8)` of `MediaElementTrack` or `MediaElementPlayout`       | 4 (clamped to 0.25–4)                                                                                                                                                        | 8                                                                                                        |
| `setPlaybackRate(NaN)` of `MediaElementTrack` or `MediaElementPlayout`     | threw `TypeError` (the element refused it), and `playbackRate` read `NaN`                                                                                                    | the rate that plays is kept, with a warning                                                              |
| `MediaElementPlayout.play(when, offset, duration)` at a rate of 0 or below | a stop after `duration / rate` (at once)                                                                                                                                     | no stop: the end is never reached going forward                                                          |

**Find:**

```bash
grep -rnE "setPlaybackRate|playbackRate" src
```

**Replace with:** the rate you mean. To keep v17's range, clamp before handing it on: `setPlaybackRate(Math.min(2, Math.max(0.5, rate)))`.

## Error messages name a refused string as a string

**Packages:** `@waveform-playlist/engine`, `core`, `@waveform-playlist/browser` (`setMasterVolume`, the `samplesPerPixel` and `playbackRate` props, the view parts' warnings), `@dawcore/midi` (`loadMidiTracks`), `@dawcore/transport`.

A message that refuses a value names it with core's `shownValue`: a number as itself, a string as a string, `null` and `undefined` as themselves, an array by its parts, anything else by its type. A numeric string read as the number it holds looked like a valid number being refused. Which values are refused, and the error classes, are unchanged.

| Call                                                               | Before                                         | After                                                       |
| ------------------------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------------- |
| `arrangement.reorderTrack('a', '0')`                               | `toIndex must be an integer, got 0`            | `toIndex must be an integer, got the string "0"`            |
| `setMasterVolume('0.5')`                                           | `volume must be a finite number >= 0, got 0.5` | `volume must be a finite number >= 0, got the string "0.5"` |
| `<MediaElementProvider samplesPerPixel="wide">` (plain JavaScript) | `samplesPerPixel "wide" is invalid`            | `samplesPerPixel the string "wide" is invalid`              |
| an object (`reorderTrack('a', {})`)                                | `got [object Object]`                          | `got a value of type object`                                |

**Find:** code or tests that match the text of these messages:

```bash
grep -rnE "must be (an integer|a finite|a positive|a whole|>|above|between|.mono. or)|is invalid|got (\[object Object\]|[^ '\"\`/)]+)['\"\`/]" src
```

**Replace with:** the new text, or a match on the start of the message (the rule), which is unchanged:

```ts
// Before
expect(() => arrangement.reorderTrack('a', '0')).toThrow('got 0');

// After
expect(() => arrangement.reorderTrack('a', '0')).toThrow('toIndex must be an integer');
```

## `BeatsAndBarsProvider` checks its tempo and meter, and its value has `hasTempo`

**Packages:** `@waveform-playlist/ui-components`, `@waveform-playlist/browser`, `core`.

`BeatsAndBarsProvider` checks `bpm` and `timeSignature` with core's rules: `bpm` a finite number above 0 (`isValidTempo`), `timeSignature` a whole number of beats from 1 to 32 over a power of 2 up to 32 (`meterProblem`). A value that breaks them is no tempo: the beats timescale draws no ticks, a musical snap value and `'smart'` in beats mode do not snap, and a development warning names the prop. Before, any value was used: `[4, 6]` or `[33, 4]` drew a beats ruler for a meter that does not exist and snapped clips to its grid, and a `bpm` of 0 or a denominator of 0 made the beats snap return `NaN`.

`useBeatsAndBars()` has a new required field, `hasTempo: boolean`, `false` for no tempo. `bpm` and `timeSignature` are still what you passed. Code that builds a `BeatsAndBarsContextValue` itself (a test, a mock of `useBeatsAndBars`) no longer compiles without it.

**Find:**

```bash
grep -rnE "BeatsAndBarsContextValue|useBeatsAndBars|ticksPerBar:" --exclude-dir=node_modules .
```

**Replace with:** `hasTempo` in the values you build, and a check of it where you draw beats yourself:

```tsx
import { useBeatsAndBars, type BeatsAndBarsContextValue } from '@waveform-playlist/ui-components';

// Before
const beats: BeatsAndBarsContextValue = {
  bpm: 120,
  timeSignature: [4, 4],
  scaleMode: 'beats',
  ticksPerBeat: 192,
  ticksPerBar: 768,
};

// After
const beats: BeatsAndBarsContextValue = {
  bpm: 120,
  timeSignature: [4, 4],
  scaleMode: 'beats',
  ticksPerBeat: 192,
  ticksPerBar: 768,
  hasTempo: true,
};

const context = useBeatsAndBars();
if (context?.hasTempo) {
  // draw your beat lines
}
```

## A peaks file that stops arriving fails after 30 seconds

**Packages:** `@waveform-playlist/browser`, `core`.

`loadWaveformData`, `loadPeaksFromWaveformData` and `getWaveformDataMetadata` read the file with core's `fetchArrayBuffer`. A request that receives no data for 30 seconds (no response yet, or no new bytes) rejects with an `Error` whose `name` is `'TimeoutError'`; before, it waited for ever and the app's "Loading…" stayed. A download that keeps arriving is never cut off. `WaveformDataLoadOptions` has `stallTimeout` beside `signal`: the time in milliseconds, `Infinity` for the old wait.

The other rejections changed too:

- A response that is not ok rejects with `Failed to fetch <url>: <status> <statusText>`, the status alone when the text is empty (HTTP/2). It was `Failed to fetch waveform data: <statusText>`, which was often `Failed to fetch waveform data: ` with nothing after it.
- A network failure or a refused cross-origin request rejects with an `Error` whose message is `Failed to fetch <url>`, not with `fetch`'s bare `TypeError`: a test of `err instanceof TypeError` no longer matches it.
- The URL in a message has no query string, fragment, user name or password.
- A JSON peaks file that parses to something other than an object (an array, `null`) rejects with an `Error` naming the file.
- `fetch` receives a signal of the loader's own that follows yours. A `fetch` mock that compares the signal it receives with yours no longer finds it; check that it aborts when yours does.

**Find:**

```bash
grep -rnE "loadWaveformData|loadPeaksFromWaveformData|getWaveformDataMetadata|Failed to fetch waveform data" --exclude-dir=node_modules .
```

**Replace with:** a `catch` that shows the error, where your code had only a loading state, and a check of the name where a stall needs its own message:

```tsx
import { loadWaveformData } from '@waveform-playlist/browser';

// Before
loadWaveformData('/peaks/song.dat').then(setPeaks);

// After
loadWaveformData('/peaks/song.dat')
  .then(setPeaks)
  .catch((err: unknown) => {
    const stalled = err instanceof Error && err.name === 'TimeoutError';
    setError(stalled ? 'The peaks file stopped arriving.' : String(err));
  });

// The old wait, if a slow server needs it (not counted in the two peaks files fetched at once)
loadWaveformData('/peaks/song.dat', { stallTimeout: Infinity });
```

## `SoundFontCache.load` takes an options object, and a SoundFont that stops arriving fails

**Package:** `@waveform-playlist/playout`.

`SoundFontCache.load(url, signal)` is now `load(url, { signal, stallTimeout })`; a signal passed as the second argument rejects with a `TypeError` that names the new shape (as it does in `fromUrl`, and in every call of the library that takes its signal in an options object). Both it and `SoundFontCache.fromUrl(url, { context, signal, stallTimeout })` read the file with core's `fetchArrayBuffer`: no data for 30 seconds rejects with an `Error` whose `name` is `'TimeoutError'`, and the font loaded before stays loaded. `stallTimeout` sets the time in milliseconds, `Infinity` for the old wait. A response that is not ok rejects with `Failed to fetch <url>: <status> <statusText>`; it was `Failed to fetch SoundFont <url>: …`. A file that does not parse still rejects with `Failed to parse SoundFont <url>: …`. Both name the URL without its query string, fragment or credentials. A network failure or a refused cross-origin request rejects with an `Error` whose message is `Failed to fetch <url>`, not with `fetch`'s bare `TypeError` (`err instanceof TypeError` no longer matches it).

**Find:** the files that name `SoundFontCache` or the old message, then each `.load(` call on a cache in them (or on a cache they hand to other code):

```bash
grep -rnwE --exclude-dir=node_modules "SoundFontCache|Failed to fetch SoundFont" .
```

**Replace with:**

```ts
import { SoundFontCache } from '@waveform-playlist/playout';

// Before
await cache.load('/soundfonts/piano.sf2', controller.signal);

// After
await cache.load('/soundfonts/piano.sf2', { signal: controller.signal });
```

`fromUrl` already took an options object and needs no change.

## `parseMidiUrl` takes the signal in its options

**Package:** `@dawcore/midi`.

`parseMidiUrl(url, options, signal)` is now `parseMidiUrl(url, { flatten, signal, stallTimeout })` (`ParseMidiUrlOptions`). A third argument no longer compiles in TypeScript, and in plain JavaScript it is ignored: the call loads, and the signal does not abort it. A signal passed where the options go, `parseMidiUrl(url, signal)`, rejects with a `TypeError` that names the new shape. The fetch is core's `fetchArrayBuffer`: no data for 30 seconds rejects with an `Error` whose `name` is `'TimeoutError'`, and `stallTimeout` sets the time (`Infinity` for no limit). `loadMidiTracks` takes `stallTimeout` too. A response that is not ok rejects with `Failed to fetch <url>: <status>`, the URL without its query string or credentials; it was `Failed to fetch MIDI file <url>: <status>`. A network failure or a refused cross-origin request rejects with an `Error` whose message is `Failed to fetch <url>`, not with `fetch`'s bare `TypeError` (`err instanceof TypeError` no longer matches it).

**Find:**

```bash
grep -rnwE --exclude-dir=node_modules "parseMidiUrl|Failed to fetch MIDI file" .
```

**Replace with:**

```ts
import { parseMidiUrl } from '@dawcore/midi';

// Before
const midi = await parseMidiUrl('/song.mid', { flatten: true }, controller.signal);

// After
const midi = await parseMidiUrl('/song.mid', { flatten: true, signal: controller.signal });
```

## `createToneAdapter` throws for a `ppqn` that is not a whole number from 1 to 2^53 − 1

**Packages:** `@waveform-playlist/playout`.

`createToneAdapter({ ppqn })` throws an `Error` for a `ppqn` that is not a whole number from 1 to 2^53 − 1 (`0`, `1.5`, `NaN`, `2 ** 53`, the string `"960"`), before it builds anything, with the rule and the text of `@dawcore/transport`'s `Transport`: `[waveform-playlist] createToneAdapter: ppqn must be a whole number from 1 to 2^53 - 1, got 1.5`. `null` and leaving it out give 192, as before. Before (`@waveform-playlist/playout` 13 with `@waveform-playlist/engine` 14), the adapter kept any value, and the engine, which the provider builds with no `ppqn` of its own, did this with it:

- A whole number above 2^53 − 1 (`2 ** 53`): the engine took it too, so the two agreed.
- A string of digits (`"480"`, from plain JavaScript): the engine takes only a number from an adapter, so it ignored the string with a warning and used 960, while the adapter's arithmetic read the string as the number. The two counted in different ticks unless the string was `"960"`. It now throws: pass the number.
- `0`, a negative or fractional number, `NaN`, an infinity, or any other string: the engine ignored it with a warning and used 960, while the adapter converted ticks at the value it kept.

`useToneAdapter`'s adapter passes no `ppqn` and is not affected. In a `createAdapter` function of your own the throw reaches `WebAudioProvider`'s `onError`, and the provider stays in its loading state, as for any function that throws.

**Find:**

```bash
grep -rn --exclude-dir=node_modules ppqn .
```

It finds a call that prettier wrapped over several lines and options built in a variable; inspect each match that reaches `createToneAdapter`.

**Replace with:** a whole number of ticks per quarter note, or no `ppqn` for 192:

```tsx
// Before
// At module level: one function for the life of the page
const createAdapter = () => createToneAdapter({ ppqn: 480.5 });

// After
// At module level: one function for the life of the page
const createAdapter = () => createToneAdapter({ ppqn: 480 });
```

In plain JavaScript, a string of digits becomes the number it names:

```js
// Before
createToneAdapter({ ppqn: '480' });

// After
createToneAdapter({ ppqn: 480 });
```

## `engine.setTempo` throws for a `bpm` that cannot be played

**Packages:** `@waveform-playlist/engine`.

`engine.setTempo(bpm, atTick?)` used to warn in the console and change nothing for a `bpm` that is not a finite number above 0. It now throws before anything changes, as `setTempo` already did for its `atTick` and as `new EditorEngine({ bpm })` already did for a `bpm` it is given (the constructor takes `undefined` and `null` as the default, 120): a `TypeError` for a value that is not a finite number (`NaN`, an infinity, a numeric string, `undefined`, `null`), a `RangeError` for 0 or less, with the message `[waveform-playlist] setTempo: bpm must be …`. The `bpm` is checked first, before `atTick`, also on a disposed engine. The rule is core's `isValidTempo`. `WebAudioProvider` does not call `setTempo`, so only code that uses the engine directly is affected.

**Find:**

```bash
grep -rnw setTempo src
```

It also finds calls of `Transport.setTempo` from `@dawcore/transport` and of an adapter's `setTempo`, which this entry does not change.

**Replace with:** a check before the call:

```ts
// Before
engine.setTempo(Number(input.value));

// After
import { isValidTempo } from '@waveform-playlist/core';

const bpm = Number(input.value);
if (isValidTempo(bpm)) engine.setTempo(bpm);
```

## `arrangement.updateTrack` refuses a `removedClips` id that another track holds

**Packages:** `@waveform-playlist/engine`.

`arrangement.updateTrack(trackId, track, { removedClips })` lists the ids in `removedClips` in the change as clips the update removed. It used to refuse an id only when the updated track still held it: an id that another track holds was accepted, and the change then listed that track's live clip as removed (`<daw-editor>` reported it with `daw-clip-error`). It now throws an `Error` for an id that any track still holds (`[waveform-playlist] updateTrack: removedClips names clip "…", which track "…" still holds`), before anything changes, in every form of the call, also one that changes nothing: a function given a track id that no track has, and a function that returns the track it was given. Neither editor's own takes pass such an id: core's `withTake`, which both use, gives a split clip's tail an id no clip holds.

**Find:**

```bash
grep -rn removedClips src
```

It also finds reads of a change's `removedClips` (`arrangement.subscribe`), which this entry does not change.

**Replace with:** leave out the ids that another track holds, which this update does not remove:

```ts
// Before
arrangement.updateTrack('a', nextTrack, { removedClips: ids });

// After
const elsewhere = new Set(
  arrangement
    .getTracks()
    .filter((t) => t.id !== 'a')
    .flatMap((t) => t.clips.map((c) => c.id))
);
arrangement.updateTrack('a', nextTrack, {
  removedClips: ids.filter((id) => !elsewhere.has(id)),
});
```

## Tracks, clips and what they hold are read-only types

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/browser`, `@waveform-playlist/playout`, `@waveform-playlist/ui-components`.

The tracks and clips the arrangement and the engine hand out are shared with the undo history. Since v17 the tracks arrays (`getState().tracks`, `arrangement.getTracks()`) are typed read-only and, outside production builds, a write to a track or a clip throws; but TypeScript still accepted `track.clips.push(clip)`, `track.name = 'x'` or `clip.start = 3`, and a write into a fade or a note changed the undo history silently in every build. The types now refuse all of these:

- Every field of `ClipTrack`, `AudioClip` and `LoadingClip` is `readonly`, and so are their arrays: `ClipTrack.clips` and `ArrangementTrack.clips` (`readonly AudioClip[]`, `readonly (AudioClip | LoadingClip)[]`) and `AudioClip.midiNotes` (`readonly MidiNoteData[]`).
- So is what they point to: every field of `Fade`, `MidiNoteData` and `SpectrogramConfig`, and a custom colour map (`ColorMapValue` is `ColorMapName | readonly ColorMapEntry[]`, each entry a `readonly` tuple).
- Where notes are handed on, they are read-only too: browser's `ClipPeaks.midiNotes`, playout's `MidiClipInfo.notes`, and ui-components' `PianoRollChannelProps.midiNotes` and `SmartChannelProps.midiNotes`.
- The inputs take read-only arrays, so a value read from a track can be passed straight back: `createTrack({ clips })`, `createClipFromSeconds({ midiNotes })` and `createClipFromTicks({ midiNotes })`.

Only the types change. Plain JavaScript behaves as before: the development freeze is unchanged, and it still does not freeze fades, notes or the spectrogram config.

**Find:** TypeScript reports each place. A write to a field is `TS2540` (`Cannot assign to 'name' because it is a read-only property`), an array method that writes is `TS2339` (`Property 'push' does not exist on type 'readonly AudioClip[]'`), a `delete` is `TS2704`, and a read-only array passed to a mutable type is `TS2345` for an argument (`Argument of type 'readonly MidiNoteData[]' is not assignable to parameter of type 'MidiNoteData[]'`), `TS4104` for an assignment, also as a property of an object literal (`The type 'readonly AudioClip[]' is 'readonly' and cannot be assigned to the mutable type 'AudioClip[]'`), and `TS2322` or `TS2345` when an object holding it, such as a whole track, goes where a type with a mutable array is expected. A cast of an object that lacks a required field and holds a mutable array, such as `{ id, name, clips } as ClipTrack` with `clips: AudioClip[]`, can now be `TS2352` (`neither type sufficiently overlaps`): the cast compiled only because a `ClipTrack` could be written into the object's own type. To list the casts:

```bash
grep -rnE "as (ClipTrack|AudioClip|LoadingClip|ArrangementTrack)\b" src
```

**Replace with:** build a new object with a spread. A track the arrangement or the engine holds is changed through it ([`getState().tracks` is read-only](#getstatetracks-is-read-only) shows how):

```ts
// Before
const track = createTrack({ name: 'Bass' });
track.clips.push(clip);
clip.fadeIn = { duration: 0.5 };

// After
const track = createTrack({
  name: 'Bass',
  clips: [{ ...clip, fadeIn: { duration: 0.5 } }],
});
```

```ts
// Before
delete clip.startTick;

// After
const { startTick: _startTick, ...withoutTick } = clip;
```

```ts
// Before
const clips: AudioClip[] = track.clips;
function lastNote(notes: MidiNoteData[]) {}
lastNote(clip.midiNotes ?? []);

// After
const clips: readonly AudioClip[] = track.clips;
function lastNote(notes: readonly MidiNoteData[]) {}
lastNote(clip.midiNotes ?? []);
// or, for an array of your own to sort or splice:
const mine = [...track.clips];
```

```ts
// Before
const track = { id: 't', name: 't', clips } as ClipTrack;

// After: give every required field, and let the compiler check it
const track = {
  id: 't',
  name: 't',
  kind: 'audio',
  clips,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
} satisfies ClipTrack;
```

## The annotation store refuses a time below 0 or at 2^22 seconds and past

**Packages:** `@waveform-playlist/core` (`createAnnotationStore`, `updateAnnotationsIfValid`, `annotationEntryProblem`, `AnnotationProblem`), and so the `annotationStore` of both providers.

An annotation's `start` and `end` are now from 0 to less than 2^22 seconds (4,194,304 s, about 48 days; core's `CLIP_TIME_LIMIT_SECONDS`), the limit of a clip's times, judged on the clip-time grid as a clip's times are; a `startTick` or `endTick` that is given is 0 or more. The store throws a `TypeError` for a list with a time outside that, from the initial list, `set`, what `update`'s function returns and what `beforeChange` returns, and keeps its value:

```text
[waveform-playlist] Invalid annotations: annotation "a" has a start of -1; an annotation's times must be from 0 to less than 4194304 seconds (2^22, about 48 days).
```

Before, the store took such a list (a `start` of -1, an `end` of 2^22 or of 1e300, a `startTick` of -5), and the list printed a negative time as `0:00.000`. The built-in edits (an edge drag, the boundary keys) stop a start at 0, and now stop an end at the last time below 2^22 s, where under the multitrack view a drag and the boundary keys of `<KeyboardShortcuts annotations>` took an end past it and the store held it (core's `updateAnnotationBoundaries` takes the limit as a new option, `endLimit`); an `AnnotationList` action of yours that moves a time out of range is refused with a warning, as one that makes two annotations overlap is. `updateAnnotationsIfValid` returns the new problem `{ rule: 'outOfRange', annotation, field }` for such a list, and `annotationEntryProblem` for such an annotation, where `field` (type `AnnotationTimeField`) is `'start'`, `'end'`, `'startTick'` or `'endTick'`. A time that is not a finite number is still the store's shape check (`needs numeric start and end`), as before.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "createAnnotationStore|useCreateAnnotationStore|annotationStore|AnnotationProblem|\.rule\b" .
```

It finds where your annotations reach a store, and a `switch` or a `Record` over `problem.rule`. TypeScript reports a `Record<AnnotationProblem['rule'], …>` without the new key, and a `switch` that must return a value in every case; it does not report a `switch` without a `default` that runs only for its effects, so look at each.

**Replace with:** check the times where you load them, with core's `isAnnotationTime`, or with the `firstAnnotationProblem` check of the annotations guide; and give `'outOfRange'` its case:

```ts
// Before
store.set(loaded);

// After
import { isAnnotationTime, type AnnotationData } from '@waveform-playlist/core';
const inRange = (a: AnnotationData) =>
  isAnnotationTime(a.start) &&
  isAnnotationTime(a.end) &&
  (a.startTick ?? 0) >= 0 &&
  (a.endTick ?? 0) >= 0;
store.set(loaded.filter(inRange));
```

```ts
// Before
const labels: Record<AnnotationProblem['rule'], string> = {
  endsBeforeStart: 'ends before it starts',
  mixed: 'mixed kinds',
  overlap: 'overlaps another',
};

// After
const labels: Record<AnnotationProblem['rule'], string> = {
  outOfRange: 'a time out of range',
  endsBeforeStart: 'ends before it starts',
  mixed: 'mixed kinds',
  overlap: 'overlaps another',
};
```

## The annotation list prints `h:mm:ss.mmm` from an hour

**Packages:** `@waveform-playlist/annotations` (`AnnotationText`, and the `formatTime` a custom row gets).

The list's times are core's new `formatAnnotationTime`, the time ruler's formatter at three digits (`formatRulerTime(seconds, 3)`), which `<daw-annotation-list>` uses too. Below an hour a time prints as before (`m:ss.mmm`). From an hour it prints `h:mm:ss.mmm`, with hours that keep counting: `3725.25` is `1:02:05.250` (it was `62:05.250`). The milliseconds are rounded from the time in seconds, so a time written with exactly half a millisecond in decimal can round the other way: `0.0075` is `0:00.008` (it was `0:00.007`). A negative, `NaN` or infinite time is still `0:00.000`.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "formatTime|AnnotationText|AnnotationList" .
```

It finds a custom row that prints with `formatTime` and tests that read the list's text; check each for a time of an hour or more.

**Replace with:** the new text, where your code or a test expects the old one:

```ts
// Before
expect(row).toHaveTextContent('62:05.250');

// After
expect(row).toHaveTextContent('1:02:05.250');
```

## The track controls are named with their track, and the sliders speak their value

**Packages:** `@waveform-playlist/browser` (`TrackMuteButton`, `TrackSoloButton`, `TrackVolumeSlider`, `TrackPanSlider`, `TrackRemoveButton`, `TrackReorderGrip`, `AudioPosition`), `@waveform-playlist/ui-components` (`ReorderRail`, `CloseButton`).

Every track's controls had the same names, so a screen reader's list of controls showed twelve "Mute" buttons for twelve tracks, and a voice-control user could not say which one to press. Each control is now named with its track, after the word it shows, as `<daw-editor>`'s track controls are (WCAG 2.4.6, 2.5.3). The visible words do not change.

| Control                                      | Name before                                                 | Name after                                                                       | Spoken value after                                                                                           |
| -------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `<TrackMuteButton />`, `<TrackSoloButton />` | `Mute`, `Solo` (the text)                                   | `Mute, Vocals`, `Solo, Vocals`                                                   |                                                                                                              |
| `<TrackVolumeSlider />`                      | `Volume`                                                    | `Volume, Vocals`                                                                 | `75%` (was the raw `0.75`)                                                                                   |
| `<TrackPanSlider />`                         | `Pan`                                                       | `Pan, Vocals`                                                                    | `Left 30`, `Centre`, `Right 30` (was `-0.3`); the `L` and `R` beside it are hidden from assistive technology |
| `<TrackRemoveButton>`                        | `Remove track` (its `title` only)                           | `Remove track Vocals`, as its name and its `title`                               |                                                                                                              |
| `<TrackReorderGrip />`                       | `Move track up`, `Drag to reorder track`, `Move track down` | `Move track up Vocals`, `Drag to reorder track Vocals`, `Move track down Vocals` |                                                                                                              |
| `<AudioPosition />`                          | `Audio position` on an element with no role                 | the same name on a `timer` (`role="timer"`, not live)                            |                                                                                                              |

Every word can be supplied by the app: `children` (the visible word) and `label` on the two buttons, `label` and `formatValueText` on the sliders, `label` on `<TrackRemoveButton>`, `moveUpLabel`, `moveDownLabel` and `dragLabel` on `<TrackReorderGrip />`, and `aria-label` on `<AudioPosition />` (see [Track Controls](/docs/react/api/components#track-controls)). In ui-components, `ReorderRail` takes `moveUpLabel`, `moveDownLabel` and `gripLabel`, and `CloseButton` takes `aria-label` (its default is the `title` when one is given, as the name was before, else `Remove track`; the `title` defaults to the name), all with the old English words as defaults.

**Find:** tests and selectors that name a control by its old, exact name:

```bash
grep -rnE --exclude-dir=node_modules "(name|aria-label|title)[:=] ?['\"](Mute|Solo|Volume|Pan|Remove track|Move track (up|down)|Drag to reorder track)['\"]|(AccessibleName|ByLabelText|ByTitle)\\(['\"](Mute|Solo|Volume|Pan|Remove track|Move track (up|down)|Drag to reorder track)['\"]" .
```

Testing Library compares the whole name by default, so `getByRole('button', { name: 'Mute' })`, `getByLabelText('Volume')` and `getByTitle('Remove track')` stop matching, as do `toHaveAccessibleName('Mute')` and an `[aria-label="Volume"]` selector. A Playwright `getByRole` without `exact` matches a part of the name and keeps working; with `exact: true` it does not.

**Replace with:** the name with the track, or a pattern for the start of it:

```ts
// Before
page.getByRole('slider', { name: 'Volume', exact: true });
document.querySelector('input[aria-label="Volume"]');

// After
page.getByRole('slider', { name: 'Volume, Vocals', exact: true });
document.querySelector('input[aria-label^="Volume, "]');
```

```ts
// Before (Testing Library)
screen.getByRole('button', { name: 'Mute' });

// After
screen.getByRole('button', { name: 'Mute, Vocals' });
screen.getAllByRole('button', { name: /^Mute, / });
```

## A track with an empty name is `Untitled`, not `Track N`

**Packages:** `@waveform-playlist/browser` (`useTrack().name`, `<TrackName />` and the names of the pieces).

A track whose name is empty was shown as `Track N`, N its position from 1, a name that changed when the track moved, and one of only spaces was shown blank. Both are now `Untitled`, as in `<daw-editor>`, and the pieces speak it (`Mute, Untitled`). `<WaveformViewOptions untitledTrack>` gives the word for another language; the clip headers use it too. A track named in its config is not affected.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "Track [0-9]+|useTrack\(\)" .
```

**Replace with:** a name for each track where its position should be its name, or `Untitled` where a test expects the fallback:

```ts
// Before
expect(useTrack().name).toBe('Track 2');

// After
expect(useTrack().name).toBe('Untitled');
```

## A clip header shows the clip's name, then its track's, then `Untitled`

**Packages:** `@waveform-playlist/browser` (`<WaveformClipHeaders />`, `<WaveformEditor />`).

A clip header showed its track's name for every clip, and nothing for a track with an empty name. It now shows the clip's `name`, else its track's name, else the untitled word, as `<daw-editor clip-headers>` does. A name that is empty or only whitespace counts as none, and a name is trimmed. The word is `<WaveformViewOptions untitledTrack>` (default `Untitled`), the one the track controls use too.

| Clip and track                                   | Before   | After        |
| ------------------------------------------------ | -------- | ------------ |
| clip named `Take 2` on track `Vocals`            | `Vocals` | `Take 2`     |
| unnamed clip on track `Vocals`                   | `Vocals` | `Vocals`     |
| unnamed clip on a track with an empty name       | blank    | `Untitled`   |
| `MediaElementProvider`, a `track` with no `name` | `Track`  | `Untitled`   |
| a split half of the clip `Vocals`                | `Vocals` | `Vocals (1)` |

`audioTrack()` and `loadMidiTracks` give a track's clip the track's name, so its header reads the same when it loads, with two changes after it: a split names the halves after the clip, `Vocals (1)` and `Vocals (2)`, and each header now shows that (it showed `Vocals` on both); and a track renamed with `arrangement.updateTrack` keeps its clip's old name in the header (it followed the track). `<daw-editor>` draws both the same way. A clip with a `name` of its own (`createClipFromSeconds({ name })`, a clip object you build) shows that name, and so does a take recorded with `useIntegratedRecording`, which is named `Recording`, or the `clipName` given to `startRecording` (#1179). A `name` that is empty, only whitespace or, from plain JavaScript, not a string counts as none, and the header shows the track's name.

**Find:**

```bash
grep -rnwE 'WaveformClipHeaders|WaveformEditor' src
```

and, in the tests of a view that has clip headers, a header looked up by its track's name.

**Replace with:** a clip `name` where the header should show something else, or the clip's name in the test:

```ts
// Before
expect(screen.getByTitle('Vocals')).toBeTruthy(); // the header of the clip "Take 2"

// After
expect(screen.getByTitle('Take 2')).toBeTruthy();
```

## The annotation keys belong to the boxes and the list: `<KeyboardShortcuts>` loses `annotations` and `annotationShortcuts`

**Packages:** `@waveform-playlist/browser` (`KeyboardShortcuts`, `WaveformAnnotationBoxes`, `AnnotationList`, the providers' `annotationList` prop).

The annotation keys acted on the whole page once `<KeyboardShortcuts annotations />` was mounted: an arrow key moved the selection wherever focus was, and Escape deselected the annotation. Now the row of boxes (`<WaveformAnnotationBoxes />`, a `listbox`) and the list (`<AnnotationList />`, a `grid`) each take focus and handle the keys themselves, always, under either provider, and only while focus is in one of them. The keys are the same: the arrow keys, Home and End move the selection, and focus with it; Enter plays the focused annotation; Escape deselects; `[` `]` `Shift+[` `Shift+]` move the selected annotation's edges (while `editable` is on, see [the entry below](#the-boundary-keys-move-an-edge-only-while-editable-is-on)). Each widget is one Tab stop, on the selected annotation, else the one selected last, else the first. In the list, F2 moves focus into a row's fields and buttons, and Escape (or Enter in a text field) brings it back to the row. `<WaveformAnnotationBoxes>` and `<AnnotationList>` take an `aria-label` (default `'Annotations'`), as in `<daw-editor>`.

| Before                                                                | After                                                                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `<KeyboardShortcuts annotations />`                                   | nothing: the keys are on in the boxes and the list                                                      |
| `<KeyboardShortcuts annotationShortcuts={map} />`                     | `annotationList={{ shortcuts: map }}` on the provider (read back as `useAnnotationOptions().shortcuts`) |
| Escape with focus anywhere, stopped, an annotation selected: deselect | Escape on the page is Stop only; it deselects while focus is in the boxes or the list                   |
| an arrow key with focus anywhere: select the next annotation          | the arrow keys act in the boxes and the list only; `Tab` to them first                                  |

While `<KeyboardShortcuts>` is mounted, its `additionalShortcuts` and (with `playback`) Stop while playing still go before the annotation keys (so do the keys of `usePlaybackShortcuts()` used on its own): in the boxes or the list, the first Escape of a playing editor stops it and keeps the selection, the next one deselects. `<KeyboardShortcuts>` and `usePlaybackShortcuts()` now work under `MediaElementProvider` too (they threw there): the playback keys and `additionalShortcuts` act, `clipSplitting` and `undo` do nothing.

What a leftover does: `annotations` or `annotationShortcuts` on `<KeyboardShortcuts>` is a TypeScript error; from JavaScript the prop is ignored, so a remap given there no longer applies and the default keys act in the widgets.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules -A10 "<KeyboardShortcuts" src | grep -E "[[:space:]]annotations([[:space:]=/>]|$)|annotationShortcuts"
grep -rnw --exclude-dir=node_modules annotationShortcuts src
```

The first command prints the `annotations` prop of a `<KeyboardShortcuts>` written over several lines too (it reads the ten lines after the tag, so it can also print a line of yours there that holds the word); the second finds a remap held in a variable.

**Replace with:**

```tsx
// Before
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} annotationStore={annotationStore}>
  <AnnotationProvider>
    <KeyboardShortcuts
      playback
      annotations
      annotationShortcuts={{ moveStartEarlier: { key: ',' } }}
    />
    <Waveform />
  </AnnotationProvider>
</WebAudioProvider>

// After
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  annotationStore={annotationStore}
  annotationList={{ editable: true, shortcuts: { moveStartEarlier: { key: ',' } } }}
>
  <AnnotationProvider>
    <KeyboardShortcuts playback />
    <Waveform />
  </AnnotationProvider>
</WebAudioProvider>
```

The "After" adds `editable: true`, because the old keys moved the edges without it (the next entry). A row of boxes of your own that relied on `<KeyboardShortcuts annotations>` for its keys now calls [`useAnnotationKeyboardControls`](/docs/react/guides/annotations#useannotationkeyboardcontrols) itself (the entry after next). Tests that pressed an annotation key on `document.body` or the window focus a box or a row first:

```ts
// Before
await page.keyboard.press('ArrowRight');

// After
await page.getByRole('option').first().focus(); // a box; a list row is getByRole('gridcell')
await page.keyboard.press('ArrowRight');
```

## The boundary keys move an edge only while `editable` is on

**Packages:** `@waveform-playlist/browser`.

`[` `]` `Shift+[` `Shift+]` moved the selected annotation's edges whether or not the provider's `editable` option was on, while the edge drag needed it. Now the keys need it too, as `<daw-annotation-track>`'s do: with `editable` off they do nothing (and are not prevented, so they reach the page). `useAnnotationKeyboardControls` takes the option as `editable`, default `false`.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules -A10 "<KeyboardShortcuts" src | grep -E "[[:space:]]annotations([[:space:]=/>]|$)"
grep -rnwE --exclude-dir=node_modules "useAnnotationKeyboardControls|annotationList|setAnnotationsEditable|EditableCheckbox" src
```

The first command finds the apps whose users moved edges with the keys of `<KeyboardShortcuts annotations>`, the second a hook of your own and where `editable` is set. Check that `editable` is on where your users move edges with the keys.

**Replace with:**

```tsx
// Before
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} annotationStore={annotationStore}>

// After
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  annotationStore={annotationStore}
  annotationList={{ editable: true }}
>
```

`editable` also shows the edge handles and makes the list's text and ids editable; with `<EditableCheckbox />` the user turns it on.

## `useAnnotationKeyboardControls` installs no listener; `onPlay` gets the annotation; `enabled` and `continuousPlay` are removed

**Packages:** `@waveform-playlist/browser`.

The hook listened on the window. Now it is the key handler of a widget: it returns `onKeyDown` (one identity for the hook's life) and `onFocus`, to give to the element that holds the items (with `onFocus`, focus moves to the next annotation, else the previous, when the focused one is removed), and `tabStopId`, the annotation whose item takes `tabIndex={0}` (`-1` for the others); each item carries its id in `data-annotation-id`, and a navigation key moves focus to the item it selects. The options change:

| Before                                                                         | After                                                                                              |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `enabled` (default `true`: listen on the window)                               | removed: nothing listens until you attach `onKeyDown`                                              |
| `continuousPlay`                                                               | removed: `onPlay` gets the annotation, and the provider's `playAnnotation` applies continuous play |
| `onPlay(startTime, duration?)`, the duration left out with `continuousPlay` on | `onPlay(annotation)`                                                                               |
| (none: the boundary keys always moved the edges)                               | `editable` (default `false`): the boundary keys need it                                            |

The returned `moveStartBoundary`, `moveEndBoundary`, `select…`, `clearSelection`, `scrollToAnnotation`, `playActiveAnnotation` and `shortcuts` stay. Enter calls `onPlay` with the focused annotation (the Tab stop), not only the selected one; without `onPlay` it selects it.

What a leftover does: `enabled` and `continuousPlay` are TypeScript errors (ignored from JavaScript), and an old two-argument `onPlay` receives the annotation object as its first argument. Without `onKeyDown` attached no key does anything.

**Find:**

```bash
grep -rnwE --exclude-dir=node_modules "useAnnotationKeyboardControls" src
```

**Replace with:**

```tsx
// Before
const { annotationStore, setActiveAnnotationId, play } = usePlaybackControls();
const { linkEndpoints, continuousPlay } = useAnnotationOptions();
const { activeAnnotationId } = useActiveAnnotation();
useAnnotationKeyboardControls({
  store: annotationStore,
  activeAnnotationId,
  onActiveAnnotationChange: setActiveAnnotationId,
  duration: Infinity,
  linkEndpoints,
  continuousPlay,
  onPlay: (start, duration) => play(start, duration),
});
return <div>{/* your boxes */}</div>;

// After
const { annotationStore, setActiveAnnotationId, playAnnotation } = usePlaybackControls();
const { annotations } = useAnnotations();
const { editable, linkEndpoints, shortcuts } = useAnnotationOptions();
const { activeAnnotationId } = useActiveAnnotation();
const { onKeyDown, onFocus, tabStopId } = useAnnotationKeyboardControls({
  store: annotationStore,
  activeAnnotationId,
  onActiveAnnotationChange: setActiveAnnotationId,
  duration: Infinity,
  linkEndpoints,
  editable,
  shortcuts,
  onPlay: playAnnotation,
});
return (
  <div role="listbox" aria-label="Annotations" onKeyDown={onKeyDown} onFocus={onFocus}>
    {annotations.map((a) => (
      <div
        key={a.id}
        role="option"
        data-annotation-id={a.id}
        aria-selected={a.id === activeAnnotationId}
        tabIndex={a.id === tabStopId ? 0 : -1}
      >
        {a.lines.join(' ')}
      </div>
    ))}
  </div>
);
```

The two halves differ in what Enter plays: `play(start, duration)` was a plain play of a range, which leaves the selection alone; `playAnnotation(annotation)` selects the annotation and plays it as a click on it does (with continuous play off it ends at the annotation's end, and the cursor returns to its start). For the old behaviour, pass `onPlay: (annotation) => play(annotation.start, continuousPlay ? undefined : annotation.end - annotation.start)`. A component that called the hook with `enabled: false` only to read the returned `shortcuts` drops `enabled`.

## The annotation list is a grid and the boxes are a listbox: selectors, tests and custom rows

**Packages:** `@waveform-playlist/annotations` (`AnnotationText`, `AnnotationBox`, `AnnotationBoxesWrapper`), `@waveform-playlist/browser` (`AnnotationList`, `WaveformAnnotationBoxes`, the annotation integration), `@waveform-playlist/core` (`RenderAnnotationItemProps`).

The markup changes so a screen reader announces the two widgets and their items:

| Element                                            | Before                                                                                   | After                                                                                                                                                                               |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The list (`AnnotationText`)                        | a `<div>` whose children are the rows                                                    | `role="grid"`, named by `aria-label` (default `Annotations`); each child is a `<div role="row">`                                                                                    |
| A default row                                      | the row's element, a child of the list, with `aria-current="true"` while it plays        | the same element inside the `row`, now `role="gridcell"` with `aria-selected`, `data-annotation-id`, a roving `tabIndex` and the `aria-current`                                     |
| A custom row (`children` / `renderAnnotationItem`) | your element inside a `<div aria-current>`                                               | your element inside a `<div role="gridcell" aria-selected data-annotation-id tabIndex aria-current>`, inside a `<div role="row">`                                                   |
| A row's fields and action buttons                  | in the Tab order                                                                         | `tabIndex={-1}` until F2 moves focus into the row                                                                                                                                   |
| The focus ring of a row                            | the active colour, 2 px outside the row                                                  | the theme's `textColor`, 2 px inside the row (the list scrolls and clipped a ring outside it); `Highlight` in forced colours                                                        |
| A box (`AnnotationBox`)                            | a `<div>` with `aria-current` while it plays                                             | `role="option"` with `aria-selected`, `aria-label` (its label and its time range, `Intro 0:01.000–0:03.500`), `data-annotation-id`, a roving `tabIndex` and an outline when focused |
| A box's edge handles                               | dnd-kit made each one a `button` and a Tab stop, with `aria-roledescription="draggable"` | not focusable, `role="none"`, `aria-hidden="true"`, no `aria-roledescription`; `data-edge="start"` or `data-edge="end"`, as in `<daw-editor>`                                       |
| The row of boxes (`AnnotationBoxesWrapper`)        | a `<div>`                                                                                | the element holding the boxes is `role="listbox"`, `aria-orientation="horizontal"`, named by `aria-label`                                                                           |

A custom row gets `fieldTabIndex` (`-1`, or `0` once F2 has moved focus into the row): give it to each of its buttons, fields and links, or they stay Tab stops of their own. `RenderAnnotationItemProps.fieldTabIndex` is a required field, so code that builds the object (a test that calls your row function) adds it.

A custom annotation integration (an object given to `AnnotationIntegrationContext`) receives new props and must apply them for the keys to work: `tabIndex` and `accessibleName` on a box (with `role="option"`, `aria-selected={isActive}` and `data-annotation-id={annotationId}` on the element that takes focus), `widgetProps` on the boxes' wrapper (spread onto the element that holds the boxes), `gridProps` and `tabStopId` on the list. `AnnotationBox`, `AnnotationBoxesWrapper` and `AnnotationText` of `@waveform-playlist/annotations` take the same props. `useAnnotationOptions()`'s `AnnotationOptionsContextValue` has the required `shortcuts` (`AnnotationShortcutMap | null`): a mock value of it adds `shortcuts: null`.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "aria-current|RenderAnnotationItemProps|AnnotationOptionsContextValue|AnnotationIntegrationContext|renderAnnotationItem" .
grep -rnE --exclude-dir=node_modules -A2 "<AnnotationList" src | grep -E "\{\s*\(|=>"
```

It finds styles and tests that read `aria-current` on a list row, custom rows, and the types that gained a field. Look also at CSS of yours that selects a row as a direct child of the list (`> div`), and at tests that count the buttons of the lane or find the handles by `[aria-roledescription="draggable"]` (the handles are no longer buttons; select them by `[data-edge]`).

**Replace with:**

```css
/* Before */
.transcript > div[aria-current='true'] {
  font-weight: bold;
}

/* After */
.transcript [role='gridcell'][aria-current='true'] {
  font-weight: bold;
}
```

```tsx
// Before
const renderRow = ({ annotation, onClick }: RenderAnnotationItemProps) => (
  <div>
    {annotation.lines.join(' ')}
    <button onClick={onClick}>Play</button>
  </div>
);

// After
const renderRow = ({ annotation, onClick, fieldTabIndex }: RenderAnnotationItemProps) => (
  <div>
    {annotation.lines.join(' ')}
    <button tabIndex={fieldTabIndex} onClick={onClick}>
      Play
    </button>
  </div>
);
```

## `AnnotationListOptions` and `AnnotationEventMap` are removed from `@waveform-playlist/core`

**Packages:** `@waveform-playlist/core`.

Nothing in the library read the two types. The providers' `annotationList` prop has its own type, `AnnotationListProp` of `@waveform-playlist/browser` (`isContinuousPlay` where `AnnotationListOptions` had it, and `shortcuts`). There is no event map: the annotations change through the store (`subscribe`), and the selection through `useActiveAnnotation()` and `setActiveAnnotationId`.

**Find:**

```bash
grep -rnwE --exclude-dir=node_modules "AnnotationListOptions|AnnotationEventMap" .
```

**Replace with:**

```ts
// Before
import type { AnnotationListOptions } from '@waveform-playlist/core';
const options: AnnotationListOptions = { editable: true, isContinuousPlay: false };

// After
import type { AnnotationListProp } from '@waveform-playlist/browser';
const options: AnnotationListProp = { editable: true, isContinuousPlay: false };
```

## The sample rate assumed without one is 48000

**Packages:** `@waveform-playlist/ui-components`, `@waveform-playlist/media-element-playout`.

Where no sample rate is given or known, the rate assumed is core's `DEFAULT_SAMPLE_RATE`, 48000, the rate the rest of the library already assumed: ui-components' `Clip` when its `sampleRate` prop is left out (it sizes the fade overlays), and `MediaElementPlayout.sampleRate` for a track without peaks. Both assumed 44100.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "<Clip\b|MediaElementPlayout|\.sampleRate|44100" src
```

**Replace with:** pass the rate where it matters: `<Clip sampleRate={44100} … />`, or give the media-element track its peaks, whose `sample_rate` the player reports.

## At most two peaks files are fetched at once

**Packages:** `@waveform-playlist/browser`.

`loadWaveformData`, `loadPeaksFromWaveformData` and `getWaveformDataMetadata` fetch at most two peaks files at once on the page (#1151), as `<daw-editor>` does. A call beyond that waits for one to end; its stall limit starts when its own fetch does, so waiting does not count against it. Before, every call fetched at once.

**Find:**

```bash
grep -rnE --exclude-dir=node_modules "loadWaveformData|loadPeaksFromWaveformData|getWaveformDataMetadata" src
```

**Replace with:** nothing for most apps. A call that must not wait passes `stallTimeout: Infinity` in its options: it neither waits nor takes a place, and has no stall limit.

## From v16 to v17

The changes between v16 and v17. Each package is versioned independently: v16 and v17 are the release numbers, and each package has its own version in them. Upgrade all `@waveform-playlist/*` packages together, to these versions:

| Package                                    | v16    | v17                                                                                 |
| ------------------------------------------ | ------ | ----------------------------------------------------------------------------------- |
| `@waveform-playlist/browser`               | 16.0.1 | 17.0.0                                                                              |
| `@waveform-playlist/core`                  | 12.6.2 | 13.0.0                                                                              |
| `@waveform-playlist/engine`                | 13.6.1 | 14.0.0                                                                              |
| `@waveform-playlist/playout`               | 12.5.5 | 13.0.0                                                                              |
| `@waveform-playlist/media-element-playout` | 12.3.3 | 13.0.0                                                                              |
| `@waveform-playlist/ui-components`         | 14.0.1 | 15.0.0                                                                              |
| `@waveform-playlist/annotations`           | 13.0.1 | 14.0.0                                                                              |
| `@waveform-playlist/recording`             | 13.0.6 | 14.0.0                                                                              |
| `@waveform-playlist/spectrogram`           | 14.0.1 | 15.0.0                                                                              |
| `@waveform-playlist/webaudio-peaks`        | 12.0.3 | 12.0.4                                                                              |
| `@waveform-playlist/worklets`              | 13.0.0 | 13.0.1                                                                              |
| `@waveform-playlist/midi`                  | 13.0.4 | removed: [`@dawcore/midi`](#waveform-playlistmidi-is-replaced-by-dawcoremidi) 0.0.6 |

## Rename first: "Playlist" is dropped from the names

**Packages:** `@waveform-playlist/browser`, `ui-components`, `engine`, `core`; `@dawcore/components` (it constructs `EditorEngine`, so it needs the engine of this release).

Apply this entry before any other. **The rest of this page uses the new names**, in its **Find** patterns and in its "Before" code too, so they match your code once it is renamed. The package names (`@waveform-playlist/*`) do not change.

**Find:** each name in the left column as a whole word, in TypeScript and JavaScript, in tests and in your own docs. `-w` makes `grep` match whole words only, so `MediaElementPlaylistProps` (a different name, removed with its component: see [the view is composed from parts](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed)) does not match `PlaylistProps`:

```bash
grep -rnwE 'WaveformPlaylistProvider(Props)?|MediaElementPlaylistProvider(Props)?|Playlist|PlaylistProps|PlaylistErrorBoundary(Props)?|PlaylistInfoContext|usePlaylistInfo|WaveformPlaylistTheme|PlaylistEngine(Options)?|PlaylistConfig' src
```

`Playlist` on its own is the frame component of `ui-components`; the same pattern also finds the words "Waveform Playlist" in your text, which do not change.

**Replace with:**

| Package       | Old name                                                            | New name                                                                                                                 |
| ------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| browser       | `WaveformPlaylistProvider`, `WaveformPlaylistProviderProps`         | `WebAudioProvider`, `WebAudioProviderProps`                                                                              |
| browser       | `MediaElementPlaylistProvider`, `MediaElementPlaylistProviderProps` | `MediaElementProvider`, `MediaElementProviderProps`                                                                      |
| ui-components | `Playlist`, `PlaylistProps`                                         | `WaveformFrame`, `WaveformFrameProps`                                                                                    |
| ui-components | `PlaylistErrorBoundary`, `PlaylistErrorBoundaryProps`               | `WaveformErrorBoundary`, `WaveformErrorBoundaryProps`                                                                    |
| ui-components | `PlaylistInfoContext`, `usePlaylistInfo()`                          | `WaveformViewInfoContext`, `useWaveformViewInfo()`                                                                       |
| ui-components | `WaveformPlaylistTheme`                                             | `WaveformTheme`                                                                                                          |
| engine        | `PlaylistEngine`, `PlaylistEngineOptions`                           | `EditorEngine`, `EditorEngineOptions` (also the type of `<daw-editor>`'s `engine` and of what its `ready()` resolves to) |
| core          | `PlaylistConfig`                                                    | nothing: it was never read by any package. Delete the import and the object                                              |

TypeScript reports each old name at its import. Without TypeScript, an old name imports nothing, and what follows depends on your bundler, so search for the names either way.

Three names are strings. A selector that no longer matches and a listener that never runs fail silently. TypeScript reports `playlistBackgroundColor` in an object literal given as `theme`, and in an object that has no other theme key; a theme object with other keys, built elsewhere and passed in, and plain JavaScript get no error, and the key is ignored.

**Find:** `data-playlist-state` (CSS selectors, `querySelector`, Playwright's `waitForSelector`), `waveform-playlist:ready` (`addEventListener`) and `playlistBackgroundColor` (theme objects).

**Replace with:**

| Old                                                                | New                                                                                                                                                 |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[data-playlist-state="ready"]`, `[data-playlist-state="loading"]` | `[data-waveform-state="ready"]`, `[data-waveform-state="loading"]` (same element, same values)                                                      |
| `window.addEventListener('waveform-playlist:ready', …)`            | `window.addEventListener('webaudio-provider:ready', …)` (same `detail: { trackCount, duration }`; it is sent by `WebAudioProvider` only, as before) |
| theme key `playlistBackgroundColor`                                | `tracksBackgroundColor` (the background of the tracks area; without it, `waveOutlineColor` is used, as before)                                      |

```css
/* Before */
[data-playlist-state='loading'] {
  pointer-events: none;
}
/* After */
[data-waveform-state='loading'] {
  pointer-events: none;
}
```

## Rename first: clip times are seconds

**Packages:** `@waveform-playlist/core`, `engine`, `browser`, `ui-components`, `playout`, `recording`, `spectrogram`; `@dawcore/components`, `@dawcore/transport`, `@dawcore/midi`.

Apply this entry second, after the "Playlist" renames. **The rest of this page uses the new names**, in its **Find** patterns and in its "Before" code too.

A clip held sample counts and the sample rate they were counted at. A clip built on a 48 kHz machine meant something else on a 44.1 kHz one, and each reader divided by a rate of its own choice. A clip now holds **seconds** and no rate: `start`, `duration`, `offset` and `sourceDuration`. `startTick` is unchanged.

**Find:** each name as a whole word, in TypeScript and JavaScript, in tests, and in saved projects (JSON):

```bash
grep -rnwE 'startSample|durationSamples|offsetSamples|sourceDurationSamples|deltaSamples|atSample|createClip|startTime|clipStartTime|clipEndTime|clipOffsetTime|clipDurationTime|minDurationSamples|createTimeline|Timeline|fadeInDurationSamples|fadeOutDurationSamples|clipsOverlap|sortClipsByTime|findGaps|getClipsInRange|getClipsAtSample|Gap|CreateClipOptions' src
```

Two things have no name to search for. A clip's `sampleRate` (too many other things are called `sampleRate`): read each `.sampleRate` on a clip. And a call that passes a sample count as a number:

```bash
grep -rnE '(moveClip|trimClip|splitClip|constrainTrimDelta|carveClipRange|getClipBounds|constrainClipDrag|constrainBoundaryTrim|canSplitAt)\(' src
```

The pattern also finds names that stay: `startSample`, `durationSamples` and `offsetSamples` on the view's records (`ClipPeaks`, the `Clip` component's props, the drag data, `recordingState.startSample`) and as the results of `clipTimelineSamples` and `clipSourceSamples`, all described below; and `startTime` as the parameter of `play(startTime?)`, in `waveformData.slice({ startTime, endTime })` and in the options of `<daw-editor>`'s `loadMidi()` and `exportAudio()`.

**Replace with:**

| Old                                                                                                                                                                                                                                                      | New                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clip.startSample`                                                                                                                                                                                                                                       | `clip.start` (seconds)                                                                                                                                                              |
| `clip.durationSamples`                                                                                                                                                                                                                                   | `clip.duration` (seconds)                                                                                                                                                           |
| `clip.offsetSamples`                                                                                                                                                                                                                                     | `clip.offset` (seconds)                                                                                                                                                             |
| `clip.sourceDurationSamples`                                                                                                                                                                                                                             | `clip.sourceDuration` (seconds)                                                                                                                                                     |
| `clip.sampleRate`                                                                                                                                                                                                                                        | removed. The rate of the clip's audio is `clip.audioBuffer.sampleRate`; the rate of a view is `useAudioSettings().sampleRate`                                                       |
| `createClip({ startSample, durationSamples, offsetSamples, sourceDurationSamples, sampleRate, … })`                                                                                                                                                      | `createClipFromSeconds({ start, duration, offset, sourceDuration, … })`; `createClip` is removed                                                                                    |
| `createClipFromSeconds({ startTime, sampleRate, … })`                                                                                                                                                                                                    | `createClipFromSeconds({ start, … })`; no `sampleRate`                                                                                                                              |
| `createClipFromTicks({ durationSamples, offsetSamples, sourceDurationSamples, sampleRate, … })`                                                                                                                                                          | `createClipFromTicks({ duration, offset, sourceDuration, … })`, in seconds                                                                                                          |
| `clipStartTime(clip)`, `clipEndTime(clip)`, `clipOffsetTime(clip)`, `clipDurationTime(clip)`                                                                                                                                                             | removed: `clip.start`, `clip.start + clip.duration`, `clip.offset`, `clip.duration`                                                                                                 |
| `engine.moveClip(trackId, clipId, deltaSamples)`, `engine.trimClip(trackId, clipId, boundary, deltaSamples)`, `engine.constrainTrimDelta(…, deltaSamples)`                                                                                               | the same calls with a delta in seconds; `moveClip` returns seconds                                                                                                                  |
| `engine.splitClip(trackId, clipId, atSample)`                                                                                                                                                                                                            | `splitClip(trackId, clipId, at)`, a time on the timeline in seconds                                                                                                                 |
| `engine.getClipBounds()` → `{ startSample, durationSamples, offsetSamples, sourceDurationSamples }`                                                                                                                                                      | `{ start, duration, offset, sourceDuration }`, seconds                                                                                                                              |
| `constrainClipDrag(clip, deltaSamples, …)`, `constrainBoundaryTrim(clip, deltaSamples, boundary, sortedClips, clipIndex, minDurationSamples)`, `canSplitAt(clip, sample, minDurationSamples)`, `splitClip(clip, splitSample)` (engine's pure operations) | the same functions in seconds; the minimum is `MIN_CLIP_DURATION_SECONDS` (0.1) from `@waveform-playlist/core`                                                                      |
| `carveClipRange(clips, rangeStart, rangeEnd)` with a range in samples                                                                                                                                                                                    | the range in seconds                                                                                                                                                                |
| `clipsOverlap(a, b)` (core)                                                                                                                                                                                                                              | removed: `clipTimeUnits(a.start) < clipEndUnits(b) && clipEndUnits(a) > clipTimeUnits(b.start)`; for a whole track, `findClipOverlap(clips)` from `@waveform-playlist/engine`       |
| `sortClipsByTime(clips)` (core)                                                                                                                                                                                                                          | removed: `[...clips].sort((a, b) => a.start - b.start)`                                                                                                                             |
| `getClipsInRange(track, startSample, endSample)`, `getClipsAtSample(track, sample)`, `findGaps(track)` and the type `Gap` (core)                                                                                                                         | removed, no replacement: filter `track.clips` on `clip.start` and `clip.start + clip.duration`, compared with `clipTimeUnits`                                                       |
| the type `CreateClipOptions` (core)                                                                                                                                                                                                                      | removed with `createClip`: `CreateClipOptionsSeconds`                                                                                                                               |
| `createTimeline(tracks, sampleRate)` and the type `Timeline` (core)                                                                                                                                                                                      | removed: no package read them. A timeline's length is the latest clip end, `Math.max(...clips.map((c) => c.start + c.duration))`; under the provider it is `useTimeline().duration` |
| `@dawcore/transport`'s `ClipEvent`: `startSample`, `offsetSamples`, `durationSamples`, `fadeInDurationSamples`, `fadeOutDurationSamples`                                                                                                                 | `start`, `offset`, `duration`, `fadeInDuration`, `fadeOutDuration`, seconds                                                                                                         |
| `<daw-editor>` events `daw-clip-move` and `daw-clip-trim`: `detail.deltaSamples`                                                                                                                                                                         | `detail.delta`, seconds                                                                                                                                                             |
| `<daw-editor>` event `daw-recording-complete`: `detail.startSample`, `detail.durationSamples`, `detail.offsetSamples`                                                                                                                                    | `detail.start`, `detail.duration`, `detail.offset`, seconds                                                                                                                         |
| `editor.startRecording(stream, { startSample })` (dawcore's `RecordingOptions`)                                                                                                                                                                          | `{ start }`, seconds (removed in `@dawcore/components` 0.0.41: call `seekTo()` first)                                                                                               |

```typescript
// Before
import { createClip, clipEndTime } from '@waveform-playlist/core';

const clip = createClip({
  audioBuffer,
  startSample: 2 * audioBuffer.sampleRate,
  durationSamples: 5 * audioBuffer.sampleRate,
});
const end = clipEndTime(clip);
engine.moveClip(trackId, clip.id, 0.5 * clip.sampleRate);

// After
import { createClipFromSeconds } from '@waveform-playlist/core';

const clip = createClipFromSeconds({ audioBuffer, start: 2, duration: 5 });
const end = clip.start + clip.duration;
engine.moveClip(trackId, clip.id, 0.5);
```

**A saved project** is converted once, with the rate it was saved at (the `sampleRate` each clip carried):

```typescript
const { startSample, durationSamples, offsetSamples, sourceDurationSamples, sampleRate, ...rest } =
  saved;
const clip = {
  ...rest,
  start: startSample / sampleRate,
  duration: durationSamples / sampleRate,
  offset: offsetSamples / sampleRate,
  sourceDuration: sourceDurationSamples / sampleRate,
};
```

### What a leftover old field does

TypeScript reports each old field. In plain JavaScript and in saved data:

- **A loaded clip in the old shape is refused:** one with an `audioBuffer` or `midiNotes`, or without a `src`. The arrangement (`createArrangement`, `useCreateArrangement`, `setTracks`, `addTrack`, `addClip`, `updateTrack`) throws a `TypeError` for a loaded clip without a `start` (`… start must be a finite number >= 0, got undefined`).
- **An old-shape clip that names a `src` and has no audio is refused too.** It is a loading clip, made from `start`, `offset` and `duration` in seconds when its audio arrives, so its sample fields would be dropped and it would load at 0 with its whole source. The same calls throw a `TypeError` for a loading clip that gives a value for `startSample`, `durationSamples`, `offsetSamples` or `sourceDurationSamples` (`… startSample is no longer a clip field; give start, offset and duration in seconds`); `undefined` and `null` are not given, and a leftover `sampleRate` is ignored. A loaded clip that has its times in seconds and still carries one of the four fields is refused with the same message: remove the old fields when converting. Convert saved clips before passing them in.
- **`createClipFromSeconds({ startTime: 4 })` builds a clip without a `start`,** which the arrangement then refuses the same way. A leftover `sampleRate` option of `createClipFromSeconds` and `createClipFromTicks` is ignored; a leftover `createClip` call throws (`createClip is not a function`).
- **`createClipFromTicks` with an old option name throws a `TypeError`:** `durationSamples`, `offsetSamples` and `sourceDurationSamples` are refused when they hold a value (`undefined` and `null` are not given) (`createClipFromTicks: durationSamples is no longer an option; pass duration, offset and sourceDuration in seconds`), since a clip built without them would be the whole buffer from offset 0.
- **A clip that names a `src` and has no audio is loaded from it, also when it has peaks.** A clip is still loading when it names a `src` and has neither an `audioBuffer` nor `midiNotes` (`isLoadingClip`; see [clips that name their audio](#useaudiotracks-and-usedynamictracks-are-removed-a-track-names-its-audio-with-audiotrack)): its peaks are drawn at once and its audio is fetched. For peaks that should stay without audio, leave `src` out.
- **A leftover `deltaSamples`-sized number passed to `moveClip`, `trimClip` or `splitClip` is read as seconds:** `moveClip(t, c, 24000)` asks for a move of 24,000 seconds, which stops at the next clip or moves the clip far to the right. Search every call.

### Comparing clip times: one grid

Seconds are doubles, and `0.1 + 0.2 !== 0.3`. Code that compared sample counts with `===`, `<` or `>` (do two clips touch, does one overlap another) compares **grid units** instead: whole numbers, 282,240,000 per second, which every common sample rate divides.

```typescript
// Before
const touching = a.startSample + a.durationSamples === b.startSample;

// After
import { clipEndUnits, clipTimeUnits } from '@waveform-playlist/core';

const touching = clipEndUnits(a) === clipTimeUnits(b.start);
```

The arrangement's moves, trims and splits compute in units and store the result, so clips that touch keep touching through any number of edits, at every sample rate. `findClipOverlap()` (engine) and the arrangement's overlap check use the same grid.

### Where a sample count is still needed

A sample count is derived at the rate of the thing being indexed, with two functions of `@waveform-playlist/core`:

```typescript
import { clipSourceSamples, clipTimelineSamples } from '@waveform-playlist/core';

// A position on a timeline counted at the view's or the engine's rate (pixels, scheduling)
const { startSample, durationSamples } = clipTimelineSamples(clip, sampleRate);

// A range of the clip's own audio, at the buffer's rate (reading channel data)
const { offsetSamples } = clipSourceSamples(clip, clip.audioBuffer.sampleRate);
```

Both round each end from its own time and subtract, so clips that touch in seconds touch in samples.

### The view's records keep sample counts, at a stated rate

`ClipPeaks` (the records of `useTimeline().peaksDataArray`), the props of `ui-components`' `Clip`, the drag data of a clip and `recordingState.startSample` keep their names. What they count in is now fixed:

| Field                                                                                                                                                                                                                                         | Counted in                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ClipPeaks.startSample`, `ClipPeaks.durationSamples`; `Clip`'s `startSample`, `durationSamples`; a clip draggable's `data.startSample`, `data.durationSamples`; `recordingState.startSample`; the argument and result of `snapSamplePosition` | samples of the view: the provider's rate, `useAudioSettings().sampleRate`                                                    |
| `ClipPeaks.sampleRate`                                                                                                                                                                                                                        | the rate of the clip's source: its `AudioBuffer`'s, else its own peaks', else the provider's. It was the clip's `sampleRate` |
| `ClipPeaks.offsetSamples`, and the new, optional `ClipPeaks.sourceSamples` (how much of the source the clip plays)                                                                                                                            | samples of the source, at `ClipPeaks.sampleRate`                                                                             |

For a clip whose audio is at the provider's rate (the usual case: `decodeAudioData` resamples to the context) nothing changes. For a buffer at another rate, `durationSamples` was a count of the buffer's samples and is now the clip's length on the view's timeline; the buffer's count is `sourceSamples`.

### `ClipCollisionModifier` needs `sampleRate`

A pixel is `samplesPerPixel / sampleRate` seconds, so the modifier of a [custom drag setup](/docs/react/guides/custom-drag-setup) takes the provider's rate. `ClipInteractionProvider` passes it itself.

**Find:** `ClipCollisionModifier.configure(`.

```tsx
// Before
ClipCollisionModifier.configure({ tracks, samplesPerPixel });

// After (`tracks` takes the arrangement's tracks: see the `useTimeline()` entry below)
const { sampleRate } = useAudioSettings();
ClipCollisionModifier.configure({
  tracks: () => arrangement.getTracks(),
  samplesPerPixel,
  sampleRate,
});
```

TypeScript reports the missing option. In plain JavaScript the modifier without a `sampleRate` leaves the drag unconstrained and warns once in the console; the move is still constrained when the clip is dropped.

### Clip times end at 2^22 seconds

A clip's `start`, its `offset`, its end (`start + duration`) and its end in the source (`offset + duration`) are less than 2^22 seconds, 4,194,304 s or about 48 days (`CLIP_TIME_LIMIT_SECONDS` from `@waveform-playlist/core`). Below that limit a clip's end, stored as its start and its duration in seconds, reads back as the exact grid unit an edit stored. Above about 7.98 million seconds the sum of two times in seconds can read back a unit off, so clips that touch could overlap.

- `createClipFromSeconds` and `createClipFromTicks` throw a `RangeError` for a time at or past the limit: `createClipFromSeconds: start must be less than 4194304 seconds (2^22, about 48 days), got 4194304`. The message begins with the name of the factory that was called, and names the `start`, the `offset`, `the end (start + duration)` or `the end in the source (offset + duration)`. A time less than half a grid unit below the limit is the limit's unit, and the message says so (`got 4194303.9999999995, which is 4194304 on the clip-time grid`). `audioTrack()` with an `audioBuffer` or `waveformData` throws the same error, beginning `audioTrack:`.
- The arrangement refuses such a loaded clip with the same message, beginning `[waveform-playlist] Track "…", clip "…": `.
- A loading clip whose times reach the limit when its audio arrives stays a loading clip, and its source is reported `failed` in `arrangement.sources`, with the same message after `clip "…": `.
- A move to the right and a right trim stop one grid unit before the limit, as they already stop at 0 and at a neighbour. A split or a left trim keeps the end in the source where it is, so its clips stay below the limit too.
- A tempo change that would move a clip with a `startTick` to the limit or past it throws a `RangeError` from the engine's `setTempo` before anything changes, naming the clip: `[waveform-playlist] setTempo(30): Track "…", clip "…": start must be less than …`. An adapter checks a tempo at a tick with its `previewTempo` (`NativePlayoutAdapter` has it); with an adapter that has `ticksToSeconds` and no `previewTempo`, a tempo at a tick is not checked. Without an adapter, or with one that has no `ticksToSeconds`, the engine has one tempo, and every tempo change is checked.

**Find:** times you compute: clip positions from a timecode, and offsets into long recordings. A real project does not reach the limit; a unit mix-up does. For example, milliseconds passed as seconds reach it after about 1.2 hours.

## Play and Pause are one button: `PlayPauseButton`

**Packages:** `@waveform-playlist/browser`.

Apply this entry before the ones below it: **the rest of this page uses `PlayPauseButton`**.

`PlayButton` and `PauseButton` are removed. `PlayPauseButton` is one button whose label names what a press does: "Play" while stopped or paused, "Pause" while playing (no `aria-pressed`). A press while not playing plays the highlighted selection (with the loop off), else from the cursor, as `PlayButton` did, with one difference: when the cursor is inside the selection (after a pause part-way through it), it plays from the cursor to the selection's end, where `PlayButton` started again at the selection's start. A press while playing pauses. Before, Play was disabled while playing and Pause while not playing, so a clicked button lost focus. Now the button is never unavailable and keeps focus: after a click, `Space` or `Enter` presses it again and toggles playback.

**Find:**

```bash
grep -rnwE 'PlayButton|PauseButton' src
```

**Replace with:** one `PlayPauseButton` where the pair was. Its labels are props, for translation:

```tsx
// Before
<PlayButton />
<PauseButton />
// After
<PlayPauseButton />
<PlayPauseButton playLabel="Lecture" pauseLabel="Pause" />
```

A test that finds the buttons by name finds "Pause" only while playing and "Play" only while stopped or paused: wait for the name to change instead of for one button to become disabled.

## Unavailable buttons use `aria-disabled`, and Stop is available while paused

**Packages:** `@waveform-playlist/browser`, `ui-components`, `annotations`, `core`.

A built-in button that is unavailable for now has `aria-disabled="true"` instead of `disabled`: `StopButton` while stopped, `SetLoopRegionButton` with no selection and no loop region, `ZoomInButton` / `ZoomOutButton` at their limit or with `disabled`, `ExportWavButton` while it exports or with no tracks, `DownloadAnnotationsButton` with `disabled` or with no annotations, and the move buttons of the reorder grip (`<TrackReorderGrip />`, and ui-components' `ReorderRail` with `upDisabled` / `downDisabled`) at the first and the last track. It keeps focus, a press does nothing, and its click stops at the button, as a disabled button's does (a listener a parent added for the capture phase still sees it). `Space` and `Enter` on it go to the keyboard shortcuts, so after clicking Stop, `Space` plays.

`StopButton` is now available while paused too; it is unavailable only while stopped. Before, it was disabled whenever playback was not running, so a paused playlist could not be stopped with it. A cursor move while paused (a click, Rewind, a skip, `seekTo`) moves where Stop returns the cursor: Stop then leaves it where it was moved, under both providers. Before (v16), `stop()` under `WebAudioProvider` after a pause (from code or the Escape shortcut: `StopButton` was disabled while paused) sent the cursor back to where the play began, after a click or a `seekTo` while paused too. Under `MediaElementProvider`, a pause is kept through a replacement of the player for the same audio (a new `name`, fade or `preservesPitch`); the replacement does not move where Stop returns (where the paused play began, or where the cursor was moved while paused), as an engine rebuild under `WebAudioProvider` does not.

**Find:** styles and tests that look for the `disabled` state of these buttons:

```bash
grep -rnE ":disabled|toBeDisabled|toBeEnabled|\.disabled\b|\[disabled\]" src
```

**Replace with:** in CSS, `[aria-disabled='true']`; keep hover styles off it with `:not([aria-disabled='true'])`:

```tsx
// Before
const MyStop = styled(StopButton)`
  &:disabled {
    opacity: 0.4;
  }
`;
// After
const MyStop = styled(StopButton)`
  &[aria-disabled='true'] {
    opacity: 0.4;
  }
`;
```

In tests: Playwright's `toBeDisabled()` counts `aria-disabled`, but its `click()` waits for the button to become enabled, so a test that clicks an unavailable button on purpose passes `{ force: true }`. `toBeDisabled()` of `@testing-library/jest-dom` checks only `disabled`: assert `toHaveAttribute('aria-disabled', 'true')`. A test that expected Stop to be disabled after a pause now expects it available.

A button of your own that uses `aria-disabled` can stop its clicks the same way with `stopUnavailableClicks` from `@waveform-playlist/ui-components`, as a ref: `<button aria-disabled={off || undefined} ref={stopUnavailableClicks}>`. React handles clicks at its root, so `event.stopPropagation()` in `onClick` does not stop a listener a page added to a parent element.

## `createClipFromSeconds` without a `duration` plays the rest of the source after `offset`

**Packages:** `@waveform-playlist/core`.

Without a `duration`, `createClipFromSeconds` and `createClipFromTicks` used to give the clip the whole source's length, `sourceDuration`, whatever the `offset`. With an `offset` above 0 the clip then ran `offset` seconds past the end of its audio and played silence there. Now the default is the rest of the source after `offset`, counted on the clip-time grid: the clip ends where the audio ends. A clip with an `offset` of 0, or with a `duration` that ends inside its source, is unchanged (a `duration` that runs past the source now throws: see the next entry). Without a `duration`, an `offset` at or past the end of the source leaves no length and throws a `RangeError`: `createClipFromSeconds: offset 12 is at or past the end of the source (10 s); give a duration, or an offset inside the source`. Before, that clip got the whole source's length and played only silence.

**Find:** every call, then check each for an `offset` and no `duration`, including options built in a variable:

```bash
grep -rnwE 'createClipFrom(Seconds|Ticks)' src
```

**Replace with:** nothing, if the clip should end with its audio. The old length cannot be kept: it ran past the end of the source, which the next entry refuses.

```typescript
// Before: duration 10, the last 2 s silent
createClipFromSeconds({ audioBuffer, start: 0, offset: 2 }); // a 10 s buffer

// After: duration 8, the rest of the audio
createClipFromSeconds({ audioBuffer, start: 0, offset: 2 });
```

## `createClipFromSeconds` refuses a `duration` that runs past the source

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/engine`.

A clip plays a part of its source. `createClipFromSeconds` and `createClipFromTicks` used to accept a `duration` whose end in the source (`offset + duration`) ran past the end of the source, and the engine took such a clip: it played silence past the end of its audio. Now both factories throw a `RangeError` for it: `createClipFromSeconds: the end in the source (offset + duration) is past the end of the source (10 s): offset 2 + duration 10; give a shorter duration, or none to play the rest of the source`. The arrangement refuses such a loaded clip built by hand with the same sentence (`[waveform-playlist] Track "…", clip "…": the end in the source …`); there the source's length is its buffer's duration when it has one, else its `sourceDuration`, else its waveform data's (see [a clip's source length is its buffer's](#a-clips-source-length-is-its-buffers)). Up to a sample at 44100 Hz past the end is accepted, so a `duration` computed in seconds as the source's length less the `offset` is taken. `audioTrack()` and a clip still loading (both new in this major) cut a `duration` that runs past the audio to it, with a console warning, instead of throwing.

**Find:** every call, then check each `duration` against the source's length less the `offset`, including options built in a variable:

```bash
grep -rnwE 'createClipFrom(Seconds|Ticks)' src
```

**Replace with:** a `duration` that fits, or none for the rest of the source:

```typescript
// Before: 10 s from a 10 s buffer at offset 2, the last 2 s silent
createClipFromSeconds({ audioBuffer, start: 0, offset: 2, duration: 10 });

// After: the rest of the audio, 8 s
createClipFromSeconds({ audioBuffer, start: 0, offset: 2 });
```

## A clip's source length is its buffer's

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/engine`.

A clip that has an `audioBuffer` has the buffer as its source. `createClipFromSeconds` always ignored a `sourceDuration` given beside a buffer, but a clip built by hand, or changed after the factory, could carry a `sourceDuration` that disagreed with its buffer, and the engine bounded a right trim by that number. Now the arrangement stores the buffer's duration as the `sourceDuration` of every clip it takes (core's `clipSourceDuration`: the buffer, else `sourceDuration`, else the peaks). A shorter length set by hand no longer limits a right trim: the edge reaches the end of the audio, and nothing replaces that limit. A longer one no longer lets a trim run into silence, and a clip whose end in the source runs past its buffer is refused (the entry above). That includes a clip made from `waveformData` alone and given its `audioBuffer` later: its `duration` defaulted to the peaks' length, which is usually some samples longer than the decoded audio, so it is now refused. Build it again with the buffer (`createClipFromSeconds({ audioBuffer, waveformData, start })`), or give the arrangement a loading clip (`audioTrack({ src, waveformData })`), which is fitted to the audio when it arrives.

**Find:** every `sourceDuration` your code sets, then check each one that sits beside an `audioBuffer`; and every place your code adds an `audioBuffer` to a clip that already exists:

```bash
grep -rnwE 'sourceDuration' src
grep -rnwE 'audioBuffer' src
```

**Replace with:** the clip's `duration` for how much of the audio it plays:

```typescript
// Before: a 3 s buffer; a right trim stopped at 2 s
const clip = {
  ...createClipFromSeconds({ audioBuffer, start: 0, duration: 2 }),
  sourceDuration: 2,
};

// After: the clip plays 2 s; a right trim can reach the end of the audio (3 s)
const clip = createClipFromSeconds({ audioBuffer, start: 0, duration: 2 });
```

## A MIDI clip takes no `audioBuffer`

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/engine`.

A MIDI clip plays its notes. A buffer it carried was played as audio by `NativePlayoutAdapter` (the Tone.js adapter played the notes and skipped the buffer), and the factory took the clip's source length from it. Now `createClipFromSeconds` and `createClipFromTicks` throw a `TypeError` for a clip given `midiNotes` and an `audioBuffer` (`createClipFromSeconds: a MIDI clip takes no audioBuffer; its notes are its source`), and the arrangement refuses such a loaded clip: on a `kind: 'midi'` track and in `addClip` with `[waveform-playlist] Track "…", clip "…": a MIDI clip takes no audioBuffer; its notes are its source`; on an audio track `setTracks`, `addTrack` and `updateTrack` refuse it first as a MIDI clip on an audio track. An `audioBuffer` of `null` is not given. To play a rendered MIDI part as audio, put its buffer in an audio clip on an audio track: it plays the same with both adapters.

**Find:** every clip with `midiNotes`, then check each for an `audioBuffer`:

```bash
grep -rnwE 'midiNotes' src
```

**Replace with:** the notes and the length of their source:

```typescript
// Before
createClipFromSeconds({ start: 0, midiNotes, audioBuffer });

// After
createClipFromSeconds({ start: 0, midiNotes, sourceDuration: 4 });
```

## React 19 is required

**Packages:** `@waveform-playlist/browser`, `ui-components`, `annotations`, `spectrogram`, `recording`. (`@waveform-playlist/midi` is no longer published, and its replacement `@dawcore/midi` has no `react` peer dependency: see [`@waveform-playlist/midi` is replaced by `@dawcore/midi`](#waveform-playlistmidi-is-replaced-by-dawcoremidi).)

The `react` (and, where declared, `react-dom`) peer dependency is now `^19.0.0` in every React package. Previously `browser` accepted `^18.2.0 || ^19.0.0`, `ui-components` accepted `>=17.0.0`, and the others accepted `^18.0.0` only, so the set could not be installed together on React 19 without peer warnings.

**Find:** `"react"` and `"react-dom"` in your `package.json`.

**Replace with:**

```json
{
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  },
  "devDependencies": {
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0"
  }
}
```

Then follow the [React 19 upgrade guide](https://react.dev/blog/2024/04/25/react-19-upgrade-guide) for your own code. Nothing in the Waveform Playlist API changes because of this requirement.

## styled-components 6 is required by `ui-components`

**Package:** `@waveform-playlist/ui-components`.

The `styled-components` peer is now `^6.0.0` (was `>=5.0.0`), matching every other package.

**Find:** `"styled-components"` in your `package.json` with a `5.x` range.

**Replace with:** `"styled-components": "^6.0.0"`, then follow the [styled-components v6 migration notes](https://styled-components.com/docs/faqs#what-do-i-need-to-do-to-migrate-to-v6).

## Install `@waveform-playlist/playout` yourself

**Package:** `@waveform-playlist/ui-components`, which every install of `@waveform-playlist/browser` brings in.

`ui-components` no longer depends on `@waveform-playlist/playout`. It never imported it, but because it was listed, every install of `@waveform-playlist/browser` also installed `playout` and its peer `tone`. A project that uses `WebAudioProvider`'s default Tone.js engine without listing `playout` in its own `package.json` (the stable README's install line, which names `@waveform-playlist/browser`, `tone` and `@dnd-kit/react`, is one) got the engine only that way, and now has none: the bundler cannot resolve `@waveform-playlist/playout`, or, when the build goes through, the provider reports "@waveform-playlist/playout (and its peer `tone`) is required for the default WebAudio engine" through `onError`.

Projects on `MediaElementProvider` or an adapter of their own (`createAdapter`) no longer install `playout` and `tone`. Their code needs no change, but browser's build still contains `import("@waveform-playlist/playout")`, and some tools follow it although the app never reaches it ([#892](https://github.com/naomiaro/waveform-playlist/issues/892)):

- esbuild (`--bundle`) stops with `Could not resolve "@waveform-playlist/playout"`. Mark it external, as below.
- webpack 5 builds and prints the warning `Module not found: Error: Can't resolve '@waveform-playlist/playout'`.
- Vite builds as before.
- TypeScript with `skipLibCheck: false` reports `Cannot find module '@waveform-playlist/playout'` from browser's type declarations. With `skipLibCheck: true` it does not.

**Find:** `@waveform-playlist/playout` in your `package.json`. If it is missing and the project renders `WebAudioProvider` without `createAdapter`, or imports from `@waveform-playlist/browser/tone` or `@waveform-playlist/playout`, add it.

**Replace with:**

```bash
npm install @waveform-playlist/playout tone
```

**Find (esbuild, without the Tone.js engine):** an esbuild build of a project that has no `@waveform-playlist/playout` in its `package.json`.

**Replace with:** `--external:@waveform-playlist/playout` on the command line, or `external: ['@waveform-playlist/playout']` in the build options. With an adapter of your own and no `@waveform-playlist/media-element-playout` installed, mark that one external too; esbuild asked for it before this change as well.

## Track effects are pre-fader inserts

**Packages:** `@waveform-playlist/playout`, `@waveform-playlist/browser`.

A track's effects now run before its volume, pan and mute: `clips → effects → volume → pan → mute → master`. Previously they ran last.

**What you will hear:** the volume fader no longer changes how hard a compressor, limiter or distortion on that track works. Mute and solo now silence effect tails too.

### Track effects functions

**Find:** every track effects function (a `TrackEffectsFunction` from `@waveform-playlist/playout`; how it reaches a track is covered [below](#track-effects-are-passed-to-the-provider-not-set-on-tracks)) and every `OfflineTrackEffectsFunction` passed to WAV export (`@waveform-playlist/browser`).

The arguments were `(graphEnd, masterGainNode, isOffline)`. They are now `(trackInput, faderInput, isOffline)`: the shape is the same, but the second argument is the input of the track's own fader, not the master bus.

**Replace with:** a chain that starts at the first argument and ends at the second.

```tsx
// Before: the chain ended at the master bus (or at the destination)
const effects: TrackEffectsFunction = (graphEnd, masterGainNode) => {
  const reverb = new Reverb(1.5);
  graphEnd.connect(reverb);
  reverb.connect(masterGainNode); // or reverb.toDestination()
  return () => reverb.dispose();
};

// After: the chain ends at the track's fader input
const effects: TrackEffectsFunction = (trackInput, faderInput) => {
  const reverb = new Reverb(1.5);
  trackInput.connect(reverb);
  reverb.connect(faderInput);
  return () => reverb.dispose();
};
```

A function that already connected its last node to the second argument needs no code change, only the rename. A function that called `toDestination()` or connected to the master output must be changed: that path now bypasses the track's volume, pan, mute and solo.

### Lower-level connection methods

**Find:** calls to `connectTrackOutput` / `disconnectTrackOutput` on a `TonePlayout` or on `adapter.transport` (from `createToneAdapter`), and calls to `connectEffects` on a `ToneTrack`. All are in `@waveform-playlist/playout`; `@waveform-playlist/browser` has no such methods.

**Replace with:**

- `connectTrackOutput(trackId, node)` → `connectTrackEffects(trackId, input, output)`, passing the first and last node of the chain. The track's output is returned into the track for you; do not connect the chain to the master yourself.
- `disconnectTrackOutput(trackId)` → `disconnectTrackEffects(trackId)`.
- `toneTrack.connectEffects(node)` → `toneTrack.connectEffects(input, output)`.

The [effects guide](./guides/effects.md#track-signal-chain-and-panning) describes the new signal chain.

## A track keeps the pan law of its first audio

**Packages:** `@waveform-playlist/core`, `engine`, `playout`, `browser`.

Every audio track now has a pan law of its own, `'mono'` or `'stereo'`. It is decided by the first decoded audio the track holds and then kept; it is a mixer value of the arrangement, beside `pan`. Previously the law was derived from the track's clips each time the track was built (the highest channel count among them): it changed when a change to the tracks rebuilt the engine, and the WAV export derived it again from the clips it was given.

**What you will hear:**

- A track of mono clips only, or of stereo clips only, sounds as before.
- A stereo clip added to a track of mono clips (a file dropped on it, a recorded take) no longer makes the mono clips 3 dB louder at centre. The stereo clip plays under the track's mono law: 3 dB lower at centre than on a stereo-law track, and a hard pan mutes one side instead of folding it in.
- Removing the last stereo clip from such a track no longer makes the mono clips 3 dB quieter.
- A track that was emptied keeps its law for the next audio it is given. So does a track id you reuse: `setTracks` or `updateTrack` with an id the arrangement already holds keeps that id's law, as it keeps its volume and pan. Use a new id for new material (the default: `audioTrack()` and `createTrack()` generate one), or set the law.
- A new track whose first clips are a mono file and a stereo file, both loading, takes the law of whichever finishes first. Previously it had the stereo law once both were in.

**Find:** nothing to search for in most apps. If you want a particular law on a track that mixes mono and stereo clips, say so (the built-in track controls have no pan-law control, so a person using your app can change it only through one you draw):

```tsx
// When the track is made
audioTrack({ src: '/audio/room.wav', panLaw: 'stereo' });

// Later (an undo step)
const { setTrackPanLaw } = useEditorControls();
setTrackPanLaw(trackId, 'stereo');
```

**Find:** code that builds a `TrackState` object (the items of `useMixer().trackStates`), for example in a test or a story.

**Replace with:** the same object with a `panLaw`:

```tsx
// Before
const state: TrackState = { name: 'Vocals', muted: false, soloed: false, volume: 1, pan: 0 };

// After
const state: TrackState = {
  name: 'Vocals',
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  panLaw: 'auto',
};
```

The states you pass to `exportWav(tracks, trackStates)` may leave `panLaw` out: a track is then exported with its own law.

**Find:** a `PlayoutAdapter` of your own.

**Replace with:** read the law from the track you are given, with `trackPanLaw(track)` from `@waveform-playlist/core` (`track.panLaw` when it is `'mono'` or `'stereo'`, else the law of the track's clips). Optionally add `setTrackPanLaw(trackId, panLaw)`; without it the engine sends the track again through `updateTrack` when only the law changed. An adapter that goes on deriving the law from the clips will disagree with the WAV export on a track that mixes mono and stereo clips.

**Find:** `channelCount` in the options of a `ToneTrack` you construct yourself, or of `TonePlayout.addTrack` (`@waveform-playlist/playout`). It set the channel count of the track's panner.

**Replace with:** `panLaw`. TypeScript reports a leftover `channelCount` in an object literal; in plain JavaScript it is ignored, and the track gets the mono law.

```tsx
// Before
playout.addTrack({ clips, track, channelCount: 2 });

// After
playout.addTrack({ clips, track, panLaw: 'stereo' }); // channelCount: 1 → panLaw: 'mono'
```

`createToneAdapter()` passes the law itself; only code that builds playout tracks directly is affected.

The [effects guide](./guides/effects.md#a-tracks-pan-law) describes the two laws.

## `PlayoutProvider`, `usePlayoutStatus` and `usePlayoutStatusUpdate` are removed

**Package:** `@waveform-playlist/ui-components`.

These three exports were a standalone playback-status context (`progress`, `isPlaying`, `selectionStart`, `selectionEnd` and their setters) left over from before the playlist providers existed. Nothing in Waveform Playlist read or wrote it, so it never reflected real playback.

**Find:** `PlayoutProvider`, `usePlayoutStatus` or `usePlayoutStatusUpdate` imported from `@waveform-playlist/ui-components`.

**Replace with:** the hooks of the provider you already render, from `@waveform-playlist/browser`. Delete the `<PlayoutProvider>` wrapper.

| Removed                                               | Under either provider                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `usePlayoutStatus().isPlaying`                        | `useIsPlaying().isPlaying`                                                                          |
| `usePlayoutStatus().progress`                         | `useCurrentTime().currentTime` (seconds), or `usePlaybackRefs().currentTimeRef` for per-frame reads |
| `usePlayoutStatus().selectionStart` / `.selectionEnd` | `useSelection().selectionStart` / `.selectionEnd`                                                   |
| `usePlayoutStatusUpdate().setIsPlaying(true / false)` | `usePlaybackControls().play()` / `.pause()`                                                         |
| `usePlayoutStatusUpdate().setProgress(t)`             | `usePlaybackControls().seekTo(t)`                                                                   |
| `usePlayoutStatusUpdate().setSelection(start, end)`   | `usePlaybackControls().setSelection(start, end)`                                                    |

```tsx
// Before
import { PlayoutProvider, usePlayoutStatus } from '@waveform-playlist/ui-components';

function Status() {
  const { isPlaying, selectionStart, selectionEnd } = usePlayoutStatus();
  // ...
}

// After
import { useIsPlaying, useSelection } from '@waveform-playlist/browser';

function Status() {
  const { isPlaying } = useIsPlaying();
  const { selectionStart, selectionEnd } = useSelection();
  // ...
}
```

If you used the context on its own, without a playlist provider, to hold your own state, replace it with a React context of your own; there is no drop-in export.

## `TimeInput` reports a change only after an edit

**Packages:** `@waveform-playlist/ui-components` (`TimeInput`, `SelectionTimeInputs`), `@waveform-playlist/browser` (`SelectionTimeInputs`).

`TimeInput` used to call `onChange` on every blur, with the displayed text parsed back to a number. Moving focus through the input without typing therefore rounded the value to the display format (a selection start of `1.23456` became `1.235`). `onChange` now fires on blur only if the text was edited. `SelectionTimeInputs` calls `onSelectionChange` under the same condition.

**Find:** `onChange` handlers on `<TimeInput>` and `onSelectionChange` handlers on `<SelectionTimeInputs>` that rely on being called when the input merely loses focus.

**Replace with:** an `onBlur` listener on a wrapping element if you need to know that focus left. No change is needed if the handler only stores the value.

## `parseTime` returns `null` for text that is not a time

**Packages:** `@waveform-playlist/ui-components` (`parseTime`, `formatTime`, `TimeInput`, `SelectionTimeInputs`), `@waveform-playlist/browser` (`useTimeFormat().parseTime`, `SelectionTimeInputs`).

`parseTime(text, format)` used to return `0` for text it could not read, and read only the start of a number (`'1.5abc'` was `1.5`, `'-5'` was `-5`). A `TimeInput` committed that `0`, so typing `1.5` or `1:30` in an `hh:mm:ss` field moved a selection edge to the start. Now:

- `parseTime` returns `number | null`. It is `null` for empty text, letters, a negative number, a number followed by anything else, a number too large to be finite, more than three `:` parts, minutes or seconds of 60 or more after a larger part (`00:75:00`), and decimals before the last part. Spaces around the text are ignored.
- The clock formats also read the shorter forms: `1.5` is 1.5 seconds, `1:30` is 90 seconds, `1:02:03.5` is the full form. The first part may be any size (`90` is 90 seconds, `120:00` is two hours). `seconds` and `thousandths` read a plain number only.
- `TimeInput` (and both `SelectionTimeInputs`) calls nothing for text that is not a time, and shows the value again.

`formatTime` changed at the same time, without a type change: a rounding that reaches the next second carries into the minutes and hours (`59.9996` in `hh:mm:ss.uuu` is `00:01:00.000`; it was `00:00:60.000`), hours no longer wrap at 24 (`90061` in `hh:mm:ss` is `25:01:01`; it was `01:01:01`), and a negative, `NaN` or infinite time prints as zero in the format (`0`, `0.000`, `00:00:00.000`). Every other non-negative value below 24 hours prints as before.

**Find:** `parseTime(` from `@waveform-playlist/ui-components`, `parseTime` from `useTimeFormat()`, and code that implements or annotates `TimeFormatControls` from `@waveform-playlist/browser` (its `parseTime` field); code that compares the result with `0` to detect bad input; code that relies on `formatTime` wrapping hours at 24.

**Replace with:** a check for `null`:

```tsx
// Before
const seconds = parseTime(text, format);
setSelection(seconds, selectionEnd);

// After
const seconds = parseTime(text, format);
if (seconds !== null) setSelection(seconds, selectionEnd);
```

## `renderTimestamp` is removed from `<Waveform>`

**Package:** `@waveform-playlist/browser`.

The deprecated `renderTimestamp` prop was typed as `(timeMs, pixelPosition) => ReactNode`, but it never received a time in milliseconds: it was given `parseFloat` of the formatted tick label, which is the minutes part (`"0:30"` → `0`, `"1:00"` → `1`), or the bar and beat read as a decimal number in beats mode (`"2.3"` gave `2.3`). It is removed; `renderTick` is the only label callback. It is an option of the timescale part, `<WaveformTimescale renderTick>`, in a composition of the view (see [the view is composed from parts](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed)).

**Find:** `renderTimestamp=` on `<Waveform>`.

**Replace with:** `renderTick`, which receives the formatted label and the same pixel position.

```tsx
// Before
<Waveform renderTimestamp={(timeMs, pixelPosition) => <MyLabel time={timeMs} />} />

// After: show the label as it is
<WaveformRoot>
  <WaveformTimescale renderTick={(label, pixelPosition) => <MyLabel text={label} />} />
  <WaveformTrackControls />
  <WaveformTracks />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
```

If the old callback really needs milliseconds, parse the label. In the temporal scale it is always `m:ss` on a whole second:

```tsx
function labelToMs(label: string): number {
  const [minutes, seconds] = label.split(':').map(Number);
  return (minutes * 60 + seconds) * 1000;
}

<WaveformTimescale renderTick={(label, pixelPosition) => <MyLabel time={labelToMs(label)} />} />;
```

Inside `BeatsAndBarsProvider` with `scaleMode="beats"` the label is bar and beat (`"2"`, `"2.3"`), not a time, and `labelToMs` does not apply.

## `interactiveClips` and `touchOptimized` are removed from `<Waveform>`; use `ClipInteractionOptions`

**Package:** `@waveform-playlist/browser`.

Whether clips can be dragged and trimmed, and whether their trim handles are widened for touch, now has one source: a context that each clip reads. `<Waveform>` and `<PlaylistVisualization>` no longer take `interactiveClips` or `touchOptimized`. Before, `ClipInteractionProvider` turned `interactiveClips` on but not the wide handles, so touch support needed the same flag in two places.

**If you use `ClipInteractionProvider`:**

**Find:** `interactiveClips` or `touchOptimized` on a `<Waveform>` or `<PlaylistVisualization>` inside a `ClipInteractionProvider`.

**Replace with:** it depends on where `touchOptimized` was. Check the provider before deleting anything:

- `interactiveClips` on the waveform: delete it.
- `touchOptimized` on the waveform AND on the provider: delete it from the waveform. The provider's flag now does both jobs (first example).
- `touchOptimized` on the waveform but NOT on the provider: do not just delete it, or the trim handles shrink from 24px to 8px. Use the second example.

```tsx
// Before
<ClipInteractionProvider touchOptimized>
  <Waveform showClipHeaders interactiveClips touchOptimized />
</ClipInteractionProvider>

// After (`<WaveformEditor />` is the view with clip headers and fades: see the view parts entry)
<ClipInteractionProvider touchOptimized>
  <WaveformEditor />
</ClipInteractionProvider>
```

**If `touchOptimized` was on the `<Waveform>` but not on the provider**, you had wide handles with the normal mouse-tuned sensors. Moving the flag to the provider would also add the 250ms touch-hold delay. To keep exactly what you had, set only the handle width:

```tsx
// Before
<ClipInteractionProvider>
  <Waveform showClipHeaders touchOptimized />
</ClipInteractionProvider>;

// After
import { ClipInteractionOptions, WaveformEditor } from '@waveform-playlist/browser';

<ClipInteractionProvider>
  <ClipInteractionOptions touchOptimized>
    <WaveformEditor />
  </ClipInteractionOptions>
</ClipInteractionProvider>;
```

**If you use your own `DragDropProvider`:**

**Find:** `interactiveClips` or `touchOptimized` on a `<Waveform>` or `<PlaylistVisualization>` that is not inside a `ClipInteractionProvider`.

**Replace with:** `ClipInteractionOptions` around it.

```tsx
// Before
<DragDropProvider sensors={sensors} /* … */>
  <Waveform showClipHeaders interactiveClips touchOptimized />
</DragDropProvider>;

// After
import { ClipInteractionOptions, WaveformEditor } from '@waveform-playlist/browser';

<DragDropProvider sensors={sensors} /* … */>
  <ClipInteractionOptions enabled touchOptimized>
    <WaveformEditor />
  </ClipInteractionOptions>
</DragDropProvider>;
```

Use `enabled` alone where you had `interactiveClips` alone.

**In plain JavaScript nothing reports a leftover prop.** `<Waveform interactiveClips>` and `<Waveform touchOptimized>` are ignored without a warning (TypeScript reports them). With your own `DragDropProvider` the visible result is clips that no longer drag and have no trim handles, so search for both names before you run the app.

**Behaviour that changes without a code change:**

- `<ClipInteractionProvider touchOptimized>` now also widens the trim handles, from 8px to 24px. If you set the flag on the provider only and want to keep the narrow handles, nest `<ClipInteractionOptions touchOptimized={false}>` inside the provider.
- A view used directly inside a `ClipInteractionProvider` has interactive clips, whatever root or composition it is (`<PlaylistVisualization>` did not pick that up from the provider before; it is replaced by the view's parts). To keep them static, nest `<ClipInteractionOptions enabled={false}>`.
- `<Waveform interactiveClips={false}>` inside a `ClipInteractionProvider` never switched interaction off (the provider's value won). `<ClipInteractionOptions enabled={false}>` does.
- A `ClipInteractionProvider` without `touchOptimized` now inherits it from a `ClipInteractionProvider` or `ClipInteractionOptions` above it. If you nest a plain provider inside `<ClipInteractionProvider touchOptimized>`, the inner one used to have mouse-tuned sensors and 8px handles; it now has the 250ms touch-hold sensors and 24px handles. Set `touchOptimized={false}` on the inner provider to keep what you had.
- A `ClipInteractionProvider` always makes the clips below it interactive, also inside `<ClipInteractionOptions enabled={false}>`. Put `<ClipInteractionOptions enabled={false}>` inside the provider to switch interaction off.
- `useClipInteractionEnabled()` used to mean "inside a `ClipInteractionProvider`". It now means "clips here can be dragged and trimmed": also true inside `<ClipInteractionOptions enabled>` with no provider, and false under `<ClipInteractionOptions enabled={false}>` inside one. Do not use it to detect the provider.

## `usePlaylistData()`, `usePlaylistState()` and `usePlaybackAnimation()` are replaced by one hook per group of fields

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/ui-components`, `@waveform-playlist/spectrogram`.

Four hooks are removed from `@waveform-playlist/browser`: `usePlaylistData()`, `usePlaylistState()`, `usePlaybackAnimation()` and `usePlaylistDataOptional()`. A context subscription is to the whole value, so a component that called `usePlaylistData()` for `sampleRate` also re-rendered on every step of a volume slider and on every pointer move of a trim, and one that called `usePlaybackAnimation()` for a ref re-rendered on play and stop. Each removed hook is replaced by hooks that return one group of fields that change together, so a component re-renders only for the group it reads.

`usePlaylistControls()` and the four MediaElement hooks (`useMediaElementAnimation()`, `useMediaElementState()`, `useMediaElementControls()`, `useMediaElementData()`) are removed too: [one set of hooks and controls for both providers](#one-set-of-hooks-and-controls-for-both-providers) says where their fields went.

### The new hooks

All of them are exported from `@waveform-playlist/browser`. The first group works under either provider; the second needs `WebAudioProvider`. Outside a provider a hook throws `<hook name> must be used within …`, naming the provider or providers that serve it; under the other kind of provider it throws `<hook name> needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it` (or the reverse).

| Hook                                       | Returns                                                                                                                                     | The component re-renders on                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useAudioSettings()` (either provider)     | `sampleRate`, `mono`                                                                                                                        | a provider prop change (and once when the real sample rate is known)                                                                              |
| `useDisplaySettings()` (either provider)   | `timeFormat`, `isAutomaticScroll`                                                                                                           | the user changing either setting                                                                                                                  |
| `useZoom()` (either provider)              | `samplesPerPixel`, `canZoomIn`, `canZoomOut`                                                                                                | a zoom                                                                                                                                            |
| `useIsPlaying()` (either provider)         | `isPlaying`                                                                                                                                 | play, pause, stop                                                                                                                                 |
| `useCurrentTime()` (either provider)       | `currentTime`                                                                                                                               | a seek, a pause, a stop, a selection whose start moves                                                                                            |
| `useSelection()` (either provider)         | `selectionStart`, `selectionEnd`                                                                                                            | every pointer move of a selection drag                                                                                                            |
| `useActiveAnnotation()` (either provider)  | `activeAnnotationId`, `playingAnnotationId`                                                                                                 | another annotation being selected; each annotation boundary during playback                                                                       |
| `usePlaybackRefs()` (either provider)      | `currentTimeRef`, `visualTimeRef`, `registerFrameCallback`, `unregisterFrameCallback`                                                       | never (the value keeps its identity)                                                                                                              |
| `useAnnotations()` (either provider)       | `annotations`                                                                                                                               | an annotation edit                                                                                                                                |
| `useAnnotationOptions()` (either provider) | `editable`, `linkEndpoints`, `continuousPlay`                                                                                               | one of the three being toggled                                                                                                                    |
| `useTimeline()`                            | `tracks`, `peaksDataArray`, `duration`, `isReady`                                                                                           | every clip operation (a trim once, on release), a zoom (`peaksDataArray` is computed per zoom level), audio or peaks arriving, `isReady` changing |
| `useMixer()`                               | `trackStates`, `masterVolume`                                                                                                               | every mute, solo, volume or pan change (each step of a slider drag); tracks added, removed, renamed or reordered                                  |
| `useTrackReorderPreview()`                 | `trackDragPreview`                                                                                                                          | every drag-over of a track reorder                                                                                                                |
| `useLoop()`                                | `isLoopEnabled`, `loopStart`, `loopEnd`                                                                                                     | a loop change                                                                                                                                     |
| `useSelectedTrackId()`                     | `selectedTrackId`                                                                                                                           | another track being selected                                                                                                                      |
| `useUndoRedo()`                            | `canUndo`, `canRedo`                                                                                                                        | after an edit                                                                                                                                     |
| `useEngineRefs()`                          | `playoutRef`, `playbackStartTimeRef`, `audioStartPositionRef`, `getPlaybackTime`, `getAudioContextTime`, `getLookAhead`, `getOutputLatency` | never (the value keeps its identity)                                                                                                              |

The value types are exported too: `AudioSettingsContextValue`, `DisplaySettingsContextValue`, `ZoomContextValue`, `IsPlayingContextValue`, `CurrentTimeContextValue`, `SelectionContextValue`, `ActiveAnnotationContextValue`, `PlaybackRefsContextValue`, `AnnotationsContextValue`, `AnnotationOptionsContextValue`, `TimelineContextValue`, `MixerContextValue`, `TrackReorderPreviewContextValue`, `LoopContextValue`, `SelectedTrackIdContextValue`, `UndoRedoContextValue` and `EngineRefsContextValue`. `ClipPeaks`, `TrackClipPeaks` and `TrackDragPreview` are exported as well, so every field of these values can be named.

`timeFormat` and `isAutomaticScroll`, the two settings a user toggles, have their own hook and are not part of `useAudioSettings()`: every clip's progress overlay and the view read `useAudioSettings()`, so a toggle there would re-render all of them.

### Where each field went

**Find:** `usePlaylistData`, `usePlaylistState`, `usePlaybackAnimation` and `usePlaylistDataOptional` (imports and calls).

**Replace with:** for each field the component reads, the place in the right-hand column. Call each hook once per component and destructure only the fields that component uses.

From `usePlaylistData()`:

| Field                                                                 | Now from                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sampleRate`                                                          | `useAudioSettings()`                                                                                                                                                                                                                                                       |
| `mono`                                                                | `useAudioSettings()`                                                                                                                                                                                                                                                       |
| `waveHeight`, `barWidth`, `barGap`, `roundedBars`, `progressBarWidth` | props of `<WaveformViewOptions>`; inside a root of the view, `useWaveformViewInfo()` from `@waveform-playlist/ui-components` (see [the view options entry](#the-options-that-only-affect-how-a-view-draws-are-waveformviewoptions-they-leave-the-providers))               |
| `timeScaleHeight`                                                     | the `height` of `<WaveformTimescale>` (30 px without one); inside a root, `useWaveformViewInfo().timeScaleHeight` (see [the view is composed from parts](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed)) |
| `controls`                                                            | removed: the column is the `<WaveformTrackControls width>` part (same entry)                                                                                                                                                                                               |
| `timeFormat`                                                          | `useDisplaySettings()`                                                                                                                                                                                                                                                     |
| `samplesPerPixel`, `canZoomIn`, `canZoomOut`                          | `useZoom()`                                                                                                                                                                                                                                                                |
| `tracks`, `peaksDataArray`, `duration`, `isReady`                     | `useTimeline()`                                                                                                                                                                                                                                                            |
| `onTracksChange`                                                      | removed: see [`WebAudioProvider` takes an `arrangement`](#webaudioprovider-takes-an-arrangement-tracks-ontrackschange-and-deferenginerebuild-are-removed)                                                                                                                  |
| `trackStates`, `masterVolume`                                         | `useMixer()`                                                                                                                                                                                                                                                               |
| `trackDragPreview`                                                    | `useTrackReorderPreview()`                                                                                                                                                                                                                                                 |
| `trackReorderEpoch`                                                   | removed: see [`trackReorderEpoch` and `bumpTrackReorderEpoch` are removed](#trackreorderepoch-and-bumptrackreorderepoch-are-removed-a-reorder-drag-keeps-the-track-panels-mounted)                                                                                         |
| `playoutRef`                                                          | `useEngineRefs()`                                                                                                                                                                                                                                                          |
| `isDraggingRef`                                                       | removed: see [`isDraggingRef` is removed](#isdraggingref-is-removed)                                                                                                                                                                                                       |
| `audioBuffers`                                                        | removed: see [its entry](#audiobuffers-is-removed-from-useplaylistdata)                                                                                                                                                                                                    |
| `minimumPlaylistHeight`                                               | removed: see [its entry](#formattime-is-removed-from-useplaylistcontrols-and-minimumplaylistheight-from-useplaylistdata)                                                                                                                                                   |

From `usePlaylistState()`:

| Field                                   | Now from                                                                                                                               |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `annotations`                           | `useAnnotations()`                                                                                                                     |
| `activeAnnotationId`                    | `useActiveAnnotation()` (see [its entry](#activeannotationid-moves-from-useplayliststate-to-useactiveannotation))                      |
| `selectionStart`, `selectionEnd`        | `useSelection()` (see [its entry](#selectionstart-and-selectionend-move-from-useplayliststate-to-useselection))                        |
| `annotationsEditable`                   | `useAnnotationOptions().editable`                                                                                                      |
| `linkEndpoints`, `continuousPlay`       | `useAnnotationOptions()`                                                                                                               |
| `isLoopEnabled`, `loopStart`, `loopEnd` | `useLoop()`                                                                                                                            |
| `selectedTrackId`                       | `useSelectedTrackId()`                                                                                                                 |
| `canUndo`, `canRedo`                    | `useUndoRedo()`                                                                                                                        |
| `isAutomaticScroll`                     | `useDisplaySettings()`                                                                                                                 |
| `indefinitePlayback`                    | removed: see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed) |
| `fillViewport`                          | removed: see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed) |

From `usePlaybackAnimation()`:

| Field                                                                                                                         | Now from                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `isPlaying`                                                                                                                   | `useIsPlaying()`                                                                                     |
| `currentTime`                                                                                                                 | `useCurrentTime()` (see [its entry](#currenttime-moves-from-useplaybackanimation-to-usecurrenttime)) |
| `currentTimeRef`, `visualTimeRef`, `registerFrameCallback`, `unregisterFrameCallback`                                         | `usePlaybackRefs()`                                                                                  |
| `playbackStartTimeRef`, `audioStartPositionRef`, `getPlaybackTime`, `getAudioContextTime`, `getLookAhead`, `getOutputLatency` | `useEngineRefs()`                                                                                    |

The setters (`setSelectedTrackId`, `setLoopEnabled`, `setMasterVolume`, `zoomIn`, `undo` and the rest) are on `useEditorControls()`, and `play`, `pause`, `stop`, `seekTo`, `setSelection` on `usePlaybackControls()`: see [one set of hooks and controls for both providers](#one-set-of-hooks-and-controls-for-both-providers).

`usePlaylistDataOptional()` has no public replacement. It existed so that `useAnnotationKeyboardControls` could run under either provider; the hook now reads `samplesPerPixel` and `sampleRate` from either provider itself (options that are passed still win). If your own component called `usePlaylistDataOptional()` to work with or without a provider, take the values it needs as props.

```tsx
// Before
import {
  usePlaylistData,
  usePlaylistState,
  usePlaybackAnimation,
  usePlaylistControls,
} from '@waveform-playlist/browser';

function Toolbar() {
  const { tracks, trackStates, sampleRate, samplesPerPixel, duration, masterVolume, playoutRef } =
    usePlaylistData();
  const { isLoopEnabled, selectedTrackId, canUndo, canRedo, annotations, isAutomaticScroll } =
    usePlaylistState();
  const { isPlaying, currentTimeRef, registerFrameCallback, unregisterFrameCallback } =
    usePlaybackAnimation();
  const { play, pause } = usePlaylistControls();
  // ...
}

// After
import {
  useAudioSettings,
  useDisplaySettings,
  useZoom,
  useTimeline,
  useMixer,
  useAnnotations,
  useLoop,
  useSelectedTrackId,
  useUndoRedo,
  useIsPlaying,
  usePlaybackRefs,
  useEngineRefs,
  usePlaybackControls,
} from '@waveform-playlist/browser';

function Toolbar() {
  const { sampleRate } = useAudioSettings();
  const { isAutomaticScroll } = useDisplaySettings();
  const { samplesPerPixel } = useZoom();
  const { tracks, duration } = useTimeline();
  const { trackStates, masterVolume } = useMixer();
  const { annotations } = useAnnotations();
  const { isLoopEnabled } = useLoop();
  const { selectedTrackId } = useSelectedTrackId();
  const { canUndo, canRedo } = useUndoRedo();
  const { isPlaying } = useIsPlaying();
  const { currentTimeRef, registerFrameCallback, unregisterFrameCallback } = usePlaybackRefs();
  const { playoutRef } = useEngineRefs();
  const { play, pause } = usePlaybackControls();
  // ...
}
```

The "After" above is the mechanical translation, and it re-renders as often as the "Before" did. To get the benefit, move each group into the component that shows it: a loop button calls `useLoop()`, a master volume slider calls `useMixer()`, and the toolbar that contains them calls neither.

### `selectionStart` and `selectionEnd` move from `usePlaylistState()` to `useSelection()`

The selection changes on every pointer move of a selection drag; nothing else in `usePlaylistState()` does. While it was part of that hook's value, every component that called `usePlaylistState()` for any field (an annotation list reading `annotations`, a loop button reading `isLoopEnabled`) re-rendered on every pointer move. It now has its own context and hook.

**Find:** `selectionStart` or `selectionEnd` destructured or read from `usePlaylistState()`.

**Replace with:** `useSelection()`, and the hooks of the table above for the other fields (`isLoopEnabled` on `useLoop()`):

```tsx
// Before
import { usePlaylistState } from '@waveform-playlist/browser';

const { selectionStart, selectionEnd, isLoopEnabled } = usePlaylistState();

// After
import { useLoop, useSelection } from '@waveform-playlist/browser';

const { selectionStart, selectionEnd } = useSelection();
const { isLoopEnabled } = useLoop();
```

`setSelection(start, end)` is on `usePlaybackControls()`. `useSelection()` works under either provider.

A component that calls `useSelection()` re-renders on every pointer move of a drag, so call it in the smallest component that shows the selection, not in a component that also renders a long list.

Fixed along the way: dragging a selection from right to left now selects the whole dragged range. Before, the range collapsed to the last pointer movement.

### `currentTime` moves from `usePlaybackAnimation()` to `useCurrentTime()`

`currentTime` is where the cursor rests: it changes on a seek, a pause, a stop and a selection whose start moves, and it does not advance during playback. While it was part of `usePlaybackAnimation()`, every component that called that hook for `isPlaying` or for a ref (a transport button, the whole playlist visualization, an app component that only wanted `currentTimeRef`) re-rendered on every seek and on every pointer move of a selection drag to the left. It now has its own context and hook.

**Find:** `currentTime` destructured or read from `usePlaybackAnimation()`.

**Replace with:** `useCurrentTime()`, and `useIsPlaying()` and `usePlaybackRefs()` for the other fields (the table above):

```tsx
// Before
import { usePlaybackAnimation } from '@waveform-playlist/browser';

const { currentTime, isPlaying } = usePlaybackAnimation();

// After
import { useCurrentTime, useIsPlaying } from '@waveform-playlist/browser';

const { currentTime } = useCurrentTime();
const { isPlaying } = useIsPlaying();
```

If the value is only needed inside an event handler or a callback, do not subscribe at all; read the ref when the handler runs (`usePlaybackRefs()` never re-renders the component that calls it):

```tsx
const { currentTimeRef } = usePlaybackRefs();
const addMarker = () => createMarkerAt(currentTimeRef.current);
```

**Also find (a search for `currentTime` misses it):** every component that called `usePlaybackAnimation()` and read `currentTimeRef.current` (or `visualTimeRef.current`) while rendering, or in an effect without a dependency array, to show the position while stopped. It used to be re-rendered by `usePlaybackAnimation()` on every seek; with the ref from `usePlaybackRefs()` it is not, so its display would stay at the old position after a seek, a pause-and-seek or a selection change. Search for `currentTimeRef.current` and `visualTimeRef.current` and check each use that is not inside an event handler or a frame callback.

**Replace with:** a `useCurrentTime()` call in that component, and use its value:

```tsx
// Before: re-rendered by usePlaybackAnimation() on a seek
const { isPlaying, currentTimeRef } = usePlaybackAnimation();
useEffect(() => {
  if (!isPlaying) label.current.textContent = format(currentTimeRef.current ?? 0);
});

// After
const { isPlaying } = useIsPlaying();
const { currentTime } = useCurrentTime();
useEffect(() => {
  if (!isPlaying) label.current.textContent = format(currentTime);
}, [isPlaying, currentTime]);
```

A custom `renderPlayhead` function needs no change: it is called again with the new `position` after a seek. `seekTo(t)` is on `usePlaybackControls()` and `setCurrentTime(t)` on `useEditorControls()`. `useCurrentTime()` works under either provider.

### `activeAnnotationId` moves from `usePlaylistState()` to `useActiveAnnotation()`

The value of `useActiveAnnotation()` changes at every annotation boundary during playback; nothing else in `usePlaylistState()` does. While `activeAnnotationId` was part of that hook's value, every component that called `usePlaylistState()` for any field re-rendered at each boundary. It now has its own context and hook.

**Find:** `activeAnnotationId` destructured or read from `usePlaylistState()`.

**Replace with:** `useActiveAnnotation()`. `annotations` is on `useAnnotations()`:

```tsx
// Before
import { usePlaylistState } from '@waveform-playlist/browser';

const { annotations, activeAnnotationId } = usePlaylistState();

// After
import { useAnnotations, useActiveAnnotation } from '@waveform-playlist/browser';

const { annotations } = useAnnotations();
const { activeAnnotationId } = useActiveAnnotation();
```

`setActiveAnnotationId(id)` is on `usePlaybackControls()`. `useActiveAnnotation()` works under either provider (under `MediaElementProvider` it replaces `useMediaElementState().activeAnnotationId`).

A component that calls `useActiveAnnotation()` re-renders at every annotation boundary during playback, so call it in a small component that shows the active annotation, not in the component that renders the whole page.

The hook's value has a second field, `playingAnnotationId`, and `activeAnnotationId` no longer follows playback: see [the annotation selection and the playing annotation are two values](#the-annotation-selection-and-the-playing-annotation-are-two-values).

### `audioBuffers` is removed from `usePlaylistData()`

`usePlaylistData().audioBuffers` was a flat list of every clip's `AudioBuffer`, filled in by an effect, so it lagged `tracks` by at least one render. Nothing in the library read it. The buffers are on the clips, and `tracks` is on `useTimeline()`.

**Find:** `audioBuffers` read from `usePlaylistData()`.

**Replace with:** the clips of `tracks`, which is current in every render:

```tsx
// Before
const { audioBuffers } = usePlaylistData();

// After
const { tracks } = useTimeline();
const audioBuffers = tracks.flatMap((track) =>
  track.clips.flatMap((clip) => (clip.audioBuffer ? [clip.audioBuffer] : []))
);
```

Two related values keep their names and types (on `useTimeline()`) but are derived from the tracks during render instead of being set by an effect:

- `duration` and `peaksDataArray` already match `tracks` in the render that has the new tracks. Code that waited a render for them (for example an effect that compared `peaksDataArray.length` with `tracks.length`) no longer needs to.
- `peaksDataArray` keeps the identity of everything that did not change: a clip's `peaks`, its entry, and its track's array. It is safe to use them as memo or effect dependencies.
- `<Waveform>` no longer renders the text "Loading waveform..." before the first peaks; clips render at once and their waveforms fill in.
- `<Waveform className="…">` (and `<WaveformRoot className="…">`) now sets the class on the playlist's outermost element (the one with `data-waveform-state`). Before, the class was only on the "Loading waveform..." placeholder and disappeared once the playlist rendered, so check that a class you pass there has the styles you want on the whole playlist.

### `formatTime` is removed from `usePlaylistControls()`, and `minimumPlaylistHeight` from `usePlaylistData()`

Nothing in the library read either field.

`usePlaylistControls().formatTime` formatted a time in the playlist's current time format. It was a new function after every `setTimeFormat`, which made the whole controls value change, so every component that called `usePlaylistControls()` rendered again. The controls that replace it (`usePlaybackControls()`, `useEditorControls()`: see [one set of hooks and controls for both providers](#one-set-of-hooks-and-controls-for-both-providers)) do not change with the time format or with `duration`.

**Find:** `formatTime` read from `usePlaylistControls()`.

**Replace with:** `formatTime` from `@waveform-playlist/ui-components` and the `timeFormat` from `useDisplaySettings()`:

```tsx
// Before
const { formatTime } = usePlaylistControls();
const label = formatTime(seconds);

// After
import { formatTime } from '@waveform-playlist/ui-components';

const { timeFormat } = useDisplaySettings();
const label = formatTime(seconds, timeFormat);
```

`useTimeFormat()` still returns `formatTime`: it is a separate hook with its own state. (Its `parseTime` now returns `number | null`: see [`parseTime` returns `null` for text that is not a time](#parsetime-returns-null-for-text-that-is-not-a-time).)

**Find:** `minimumPlaylistHeight` read from `usePlaylistData()`.

**Replace with:** the same sum, from the values that hold it now: the tracks from `useTimeline()`, and inside a root of the view the row height and the timescale height from `useWaveformViewInfo()` (`@waveform-playlist/ui-components`; `waveHeight` is set with `<WaveformViewOptions>`, see [the view options entry](#the-options-that-only-affect-how-a-view-draws-are-waveformviewoptions-they-leave-the-providers)):

```tsx
// Before
const { minimumPlaylistHeight } = usePlaylistData();

// After (in a component drawn inside a root)
import { useWaveformViewInfo } from '@waveform-playlist/ui-components';

const { tracks } = useTimeline();
const { waveHeight, timeScaleHeight } = useWaveformViewInfo();
const minimumPlaylistHeight = tracks.length * waveHeight + timeScaleHeight;
```

### What to check after the replacement

1. **A component re-renders only for the group it reads.** Code that relied on being re-rendered by an unrelated change stops updating, with no type error. The two usual cases: an effect without a dependency array that reads a ref (`currentTimeRef.current`, `visualTimeRef.current`), and `playoutRef.current` read while rendering. `usePlaybackRefs()` never causes a re-render (the component still renders when its parent does or when its own state changes). Search for `.current` reads from these refs that are not inside an event handler, an effect with dependencies or a frame callback, and add a call to the hook that carries the value the code needs: `useCurrentTime()` for the resting cursor position, `useIsPlaying()` for play, pause and stop, `useTimeline()` for `tracks`, `duration` and `isReady`.

   ```tsx
   // Before: usePlaybackAnimation() re-rendered this on play and stop
   const { currentTimeRef } = usePlaybackAnimation();
   useEffect(() => {
     label.current.textContent = format(currentTimeRef.current ?? 0);
   });

   // After: subscribe to what the label shows
   const { currentTime } = useCurrentTime();
   useEffect(() => {
     label.current.textContent = format(currentTime);
   }, [currentTime]);
   ```

   The same applies to render props. `renderPlayhead` is no longer called on a mixer, loop, undo, annotation, time-format or automatic-scroll change. It is still called when playback starts or stops, on a seek, a selection change, a view change, a zoom, a track selection and every timeline change (a clip operation, a pointer move of a trim, peaks arriving); the last two only while the component that renders `<Waveform>` re-renders with them, see "On screen" in [one playhead and one progress overlay for both providers](#one-playhead-and-one-progress-overlay-for-both-providers-playheadprops-has-six-props). A custom playhead that positioned itself from refs on each call must not rely on the calls that are gone.

   `playoutRef.current` is `null` until the engine is first built and during a rebuild. Read it in an event handler, or in an effect that depends on `isReady` from `useTimeline()`.

2. **In plain JavaScript a call to a removed hook fails loudly.** Under webpack or Rspack the missing import is `undefined` and the call throws at the first render. In native ES modules and the Vite dev server a missing named export fails earlier, when the module is linked ("does not provide an export named …"). Either way nothing fails silently, and TypeScript reports the import.

3. **Call `useTimeline()` and `useMixer()` in the smallest component that needs them.** The timeline value changes on every clip operation (a trim once, on release) and on a zoom (`peaksDataArray` is computed per zoom level), and also when audio or peaks arrive and when `isReady` changes. The mixer value changes on every mute, solo, volume or pan change (each step of a slider drag), and when tracks are added, removed, renamed or reordered. A page-level component that calls either re-renders its whole subtree that often. `useTrackReorderPreview()` changes on every drag-over of a track reorder, and the same advice applies.

4. **`trackDragPreview`** is in `useTrackReorderPreview()`, not in `usePlaylistData()`, and `trackReorderEpoch` is removed ([its entry](#trackreorderepoch-and-bumptrackreorderepoch-are-removed-a-reorder-drag-keeps-the-track-panels-mounted)). A custom track panel needs neither: `renderTrackControls` and `SortableTrackControls` are removed, and the slot around a panel is keyed by the part (see [track controls are composed from pieces](#track-controls-are-composed-from-pieces-bound-to-a-track-the-mixer-setters-take-a-track-id)).

5. **A small timing difference, nothing to migrate.** A `play()` called while a later engine is being built (an `effects` or `zoomLevels` change; a track change builds none) is queued. The playhead, the clip progress overlays and `AudioPosition` move to the queued start position when playback actually starts. Before, they jumped there when the rebuild finished, slightly earlier. If the build fails, playback shows stopped and the cursor stays where it was. (Before the playlist's first ready a `play()` does nothing at all: see [Ready comes once per mount](#ready-comes-once-per-mount-after-the-first-sources-play-does-nothing-before-it).)

### `WaveformViewInfoContext` has no `duration`; `SmartScale` takes `durationMs`

**Package:** `@waveform-playlist/ui-components`.

This affects you only if you render `WaveformViewInfoContext` or `<SmartScale>` yourself. The roots of the view (`<WaveformRoot>`, `<MediaElementWaveformRoot>` and the compositions built on them) do it for you and need no change.

The context value no longer has a `duration` field. Every channel and track reads `WaveformViewInfoContext`, and the displayed length changes when a clip operation moves the end of the audio past what is drawn, when the multitrack view's endless part moves a step (see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)), and in steps of 10 seconds while a trim is dragged past it. `<SmartScale>` now takes the length as a required prop, `durationMs`, in milliseconds (the unit the removed field had).

**Find:** `duration` in a value passed to `WaveformViewInfoContext.Provider`; `duration` read from `useWaveformViewInfo()` or `useContext(WaveformViewInfoContext)`; every `<SmartScale`.

**Replace with:** remove the field from the context value and pass the length to `SmartScale`:

```tsx
// Before
<WaveformViewInfoContext.Provider value={{ ...info, duration: durationSeconds * 1000 }}>
  <SmartScale />
</WaveformViewInfoContext.Provider>

// After
<WaveformViewInfoContext value={info}>
  <SmartScale durationMs={durationSeconds * 1000} />
</WaveformViewInfoContext>
```

In TypeScript both are compile errors (an unknown `duration` property, a missing `durationMs` prop). In plain JavaScript a `<SmartScale>` without `durationMs` renders the timescale with no ticks and no labels and throws nothing, so check every `<SmartScale` by hand. A component of your own that read `duration` from the context takes it as a prop instead.

### `SpectrogramProvider` needs the new `@waveform-playlist/browser`

**Package:** `@waveform-playlist/spectrogram`.

`SpectrogramProvider` reads the new hooks, so the new major of `@waveform-playlist/spectrogram` requires the new major of `@waveform-playlist/browser`. Its own API is unchanged. The pairing fails in both directions: an older `@waveform-playlist/spectrogram` calls `usePlaylistData()`, which the new `@waveform-playlist/browser` does not have. Upgrade the two together.

## Dragging an annotation edge: one change per drag in the MediaElement player, and Escape restores everything

**Package:** `@waveform-playlist/browser`.

Two behaviour changes, neither of them a type error:

1. **The MediaElement player** (`MediaElementWaveform`; `MediaElementPlaylist` is replaced by the view's parts, see [the view is composed from parts](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed)): while an annotation edge is dragged, `onAnnotationsChange` (and `onAnnotationUpdate`) used to be called on every pointer move. The annotations now change once, when the edge is released, in one write to the annotation store that replaces both callbacks ([the annotation store entry](#the-annotations-are-an-annotation-stores-annotationlistannotations-and-onannotationschange-are-removed)). During the drag the boxes and the annotation list follow a preview that does not go through the store.
2. **Escape during the drag** (both players, `useAnnotationDragHandlers`) restores every annotation the drag moved. Before, only the dragged annotation was restored.

**Find:** code that relies on `onAnnotationsChange` firing during a drag in the MediaElement player (for example to show the dragged time somewhere of your own).

**Replace with:** read the preview. `annotationPreview` is on `usePlaybackControls()`, under either provider:

```tsx
import {
  useAnnotations,
  usePlaybackControls,
  useAnnotationsWithPreview,
} from '@waveform-playlist/browser';

function DraggedTimes() {
  const { annotations } = useAnnotations();
  const { annotationPreview } = usePlaybackControls();
  // The previewed annotations while an edge is dragged, `annotations` otherwise.
  const shown = useAnnotationsWithPreview(annotations, annotationPreview);
  // ...
}
```

**For a row of boxes of your own:** if you call `useAnnotationDragHandlers` yourself, it takes the annotation store now and does nothing without one ([the annotation store entry](#useannotationdraghandlers-and-useannotationkeyboardcontrols-take-the-annotation-store)). The preview is optional: without it every move is written to the store. To get one write per drag and stop re-rendering your component on every move, pass both:

```tsx
// Before
const { setAnnotations } = usePlaylistControls();
const handlers = useAnnotationDragHandlers({
  annotations,
  onAnnotationsChange: setAnnotations,
  samplesPerPixel,
  duration,
  linkEndpoints,
});

// After
const { annotationStore, annotationPreview } = usePlaybackControls();
const { sampleRate } = useAudioSettings();
const { samplesPerPixel } = useZoom();
const { duration } = useTimeline();
const handlers = useAnnotationDragHandlers({
  store: annotationStore,
  preview: annotationPreview,
  samplesPerPixel,
  sampleRate,
  duration,
  linkEndpoints,
});
```

The built-in annotation boxes (`<WaveformAnnotationBoxes>`) and `<AnnotationList>` follow the preview by themselves. A custom annotation renderer needs `useAnnotationsWithPreview` to follow it.

## MediaElement player: the provider owns the selection and runs the one animation loop

**Package:** `@waveform-playlist/browser`.

`MediaElementProvider` now keeps the time selection that `MediaElementPlaylist` used to keep in its own state (`MediaElementPlaylist` is replaced by `<MediaElementWaveform />` and the view's parts: see [the view is composed from parts](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed); "the view" below is either), and its animation loop draws the playhead and the progress overlay, which used to run a `requestAnimationFrame` loop each. Seven things behave differently:

1. **The selection survives a remount of `MediaElementPlaylist`** (or `MediaElementWaveform`). Before, unmounting the component dropped the highlighted range. It is now kept for as long as the provider is mounted.
2. **Two `MediaElementPlaylist` under one provider show the same selection.** Before, each had its own. A press on either one while stopped (a click to seek, or the start of a drag) therefore clears the range highlighted in both; during playback the release does.
3. **A custom `renderPlayhead` is not called on each pointer move of a selection drag.** A move re-renders the highlighted range only; the rest of `MediaElementPlaylist` (timescale, waveform, annotation boxes, your playhead) renders on the press and on the release, not in between. Once the waveform is shown, the function is still called each time `MediaElementPlaylist` renders for another reason, among them: playback starting, pausing, stopping or ending, a seek, the press and the release of a click or drag, and the track's data arriving.
4. **Automatic scroll positions are whole pixels**, as under `WebAudioProvider`.
5. **When the provider replaces its player during playback, `isPlaying` becomes `false`.** The player is replaced when the track's `source`, `waveformData`, `name`, `fadeIn` or `fadeOut` changes, when the `audioContext`, `playbackRate` or `preservesPitch` prop changes, and when `onReady`, `onError` or `createPlayout` gets a new identity. The audio always stopped at that moment; `isPlaying` used to stay `true`, so a Play button stayed disabled and nothing played. Playback does not resume by itself.
6. **New audio starts at 0.** When the track's `source` or `waveformData` changes, playing or not, the cursor goes to 0 and the selected annotation is cleared (`activeAnnotationId`; the playing one, `playingAnnotationId`, too); before, both were kept, so the old position was applied to the new audio. When the player is replaced for the same audio (any other reason in item 5), both are kept, `currentTime` is brought up to the position playback had reached, and the next `play()` continues from there. `waveformData` is compared by identity, so pass the same object while the audio is the same. The selection is kept either way. To start new audio somewhere else (a saved position per file), call `seekTo` or `setActiveAnnotationId` from a `useEffect` keyed on the source in a component under the provider, or from `onReady`: both run after the reset. A `useLayoutEffect` runs before it and is overwritten.
7. **`seekTo` clamps to the length of the current track (`track.waveformData.duration`), not to the `duration` value.** `duration` is 0 until the first player is ready and stays at the previous file's length while the next one loads, so a `seekTo` made before the player was ready went to 0, and a position restored for a longer file was cut off at the old file's length. Both now go where they were asked to: the position is shown at once, the player is moved to it when it is ready, and `play()` starts there.

What a click, a drag and Play do is in the next entry (the cursor follows the start of a dragged range, and a range can be played).

**Find:** `onReady`, `onError` or `createPlayout` passed to `MediaElementProvider` as inline functions (`onReady={() => …}`), or a `track` built with inline `fadeIn` / `fadeOut` objects (`fadeIn: { duration: 1 }`), by a component that re-renders during playback: each render replaces the player, and playback now visibly stops. Also a `renderPlayhead` passed to `MediaElementWaveform` or `MediaElementPlaylist` that reads something of your own during a selection drag and relied on being called per pointer move; code that unmounts and remounts `MediaElementPlaylist` to clear the highlighted range.

**Replace with:** for the callbacks, a stable function (`useCallback`, or one defined outside the component); for the track, a `useMemo` or a constant, so the fade objects keep their identity. For the playhead, position from `visualTimeRef` of `usePlaybackRefs()` in your own effect or animation frame, as `PlayheadWithMarker` does; it does not need the call. To clear the range, call `usePlaybackControls().setSelection(t, t)` (a collapsed range; it also moves the cursor to `t`); `useSelection()` reads the range.

## MediaElement player: Stop, the ends of playback, seeking and the selection follow the multitrack player's rules

**Package:** `@waveform-playlist/browser`.

`MediaElementProvider` now plays, stops, seeks and selects the way `WebAudioProvider` does, so that one set of controls means the same thing under both. The actions are on `usePlaybackControls()` and `duration`, `isReady` and `playoutRef` on `useMediaElementTrack()` (they replace `useMediaElementControls()` and `useMediaElementData()`: see [one set of hooks and controls for both providers](#one-set-of-hooks-and-controls-for-both-providers)). One signature changes (`play`), one field is added (`isReady`), and the meaning of `duration`, `onReady` and `onError` changes.

| What                                                                                                               | Before                                                                                                                                                      | Now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stop()`                                                                                                           | cursor to 0                                                                                                                                                 | cursor back to where playback started                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The audio plays to its end                                                                                         | cursor to 0                                                                                                                                                 | cursor back to where playback started. The selected annotation stays selected, as it does on `stop()` (see [the annotation selection and the playing annotation are two values](#the-annotation-selection-and-the-playing-annotation-are-two-values))                                                                                                                                                                                                                                                                                                                                                |
| A play of an annotation (a click on it, `playAnnotation`) reaches the annotation's end with continuous play off    | the provider wrote no position: the playhead showed what the media element reported after rewinding (0 was observed) while `currentTime` kept its old value | cursor back to where playback started (the annotation's start when it was clicked), and `currentTime` agrees                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `play`                                                                                                             | `(startTime?) => void`                                                                                                                                      | `(startTime?, playDuration?) => Promise<void>`; with `playDuration` it stops by itself and returns the cursor to where the range began (the selection's start for the selection, below). The promise resolves as soon as the play has been handed to the player or queued, not when sound starts                                                                                                                                                                                                                                                                                                     |
| `play()` before the player exists                                                                                  | did nothing                                                                                                                                                 | queued: starts when the player arrives, also when it was called from a mount effect. `stop()`, `pause()`, new audio and a player that fails to arrive cancel it; a replacement of the player for the same audio keeps it. `isPlaying` stays `false` until the player has arrived and been started. The cursor ref (`currentTimeRef`) is at the queued start position from the moment of the call; the `currentTime` state follows when the play is cancelled or a seek is made (not when it starts: during playback only the ref advances), and the cursor stays there if the play is cancelled      |
| `seekTo(t)` during playback                                                                                        | moved the media element                                                                                                                                     | moves it to `t`, with the track's fades of that place; a range that was playing becomes an open-ended play                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| A drag on the waveform while stopped                                                                               | highlighted a range, the cursor stayed                                                                                                                      | highlights a range and moves the cursor to its start                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| A press on the waveform during playback                                                                            | playback moved on release                                                                                                                                   | still on the release; a drag made meanwhile can now select a range when automatic scroll is off (see [a press on the waveform during playback](#during-playback-a-press-on-the-waveform-waits-for-the-release-and-a-drag-selects-a-range))                                                                                                                                                                                                                                                                                                                                                           |
| `duration` (`useMediaElementData()`, now `useMediaElementTrack()`)                                                 | 0 until the player was created                                                                                                                              | the length from `track.waveformData`, from the first render                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The waveform                                                                                                       | "Loading waveform…" until the peaks effect ran                                                                                                              | drawn on the first render                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `onReady`                                                                                                          | called when the player object was created                                                                                                                   | called when the media element has loaded its metadata (it knows its length and can be played and seeked)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A source that cannot be loaded or decoded                                                                          | nothing                                                                                                                                                     | `onError` is called with an `Error` ("Media failed to load (code …)"; the provider does not add the URL to the message, because it may carry a token. The text after the code is the browser's own), and the player never becomes ready                                                                                                                                                                                                                                                                                                                                                              |
| A media error during playback (the network drops)                                                                  | `isPlaying` stayed `true` with no sound                                                                                                                     | playback ends where it was (`isPlaying` `false`, cursor kept) and `onError` is called                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The browser refuses to start playback (no user gesture, typically for a play from a mount effect or a queued play) | `isPlaying` stayed `true` with no sound                                                                                                                     | `isPlaying` goes back to `false`, cursor kept, and the new `onPlayRefused` prop is called with the browser's error ([A refused play is reported through `onPlayRefused`](#a-refused-play-is-reported-through-onplayrefused-play-no-longer-rejects)). Needs `@waveform-playlist/media-element-playout` from the same release (its new `playrejected` event). Not yet in one case with the `audioContext` prop: while that context is suspended the engine waits for it to resume, a browser may leave that pending when there was no user gesture, and `isPlaying` then stays `true` as before (#783) |
| `stop()` while already stopped                                                                                     | cursor to 0                                                                                                                                                 | the cursor does not move. While paused it returns to where playback started, or stays where the cursor was moved while paused (`seekTo`, a click). A pause is kept through a replacement of the player for the same audio (a new `name`, fade or `preservesPitch`); the replacement does not move where Stop returns (where the paused play began, or where the cursor was moved while paused)                                                                                                                                                                                                       |
| `createPlayout`                                                                                                    | any object with the playout's methods                                                                                                                       | must also implement `on()` and emit `loadedmetadata`; without `on()` the provider calls `onError`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**Where playback started** is the `startTime` of the last `play()`, or the cursor when it was called without one; for selection playback it is the start of the selection. A `seekTo` or a click on the waveform replaces it with the new position, during playback as well as while stopped or paused. Wherever playback comes to rest by itself (the end of a range, of an annotation or of the audio, an error, a replacement of the player during playback) is the new starting point too, so a `stop()` while stopped does not move the cursor. A `stop()` while a play is queued cancels it and leaves the cursor at that play's starting point (the start of the selection for a queued selection playback). To go back to the beginning, call `seekTo(0)`.

**Ranges.** A range that ends by itself returns the cursor to where it began, as under `WebAudioProvider`. No annotation cuts a range short, selected or not: only a play of an annotation ends at an annotation's end (see [the annotation selection and the playing annotation are two values](#the-annotation-selection-and-the-playing-annotation-are-two-values)). The annotation keyboard controls (`useAnnotationKeyboardControls` with `onPlay: play`) play a real range: their duration argument used to be ignored. Selection playback is one case of it with its own start: a `play(start, duration)` that starts inside the highlighted range and ends at its end stops there and returns the cursor to the START of the selection, also when it was resumed part-way after a pause, and continuous play has no effect on it. The shared Play button plays the selection this way. `play()` without a duration is open-ended from the cursor, selection or not.

**In a hidden tab** animation frames stop while the audio goes on. A range and an annotation are still ended there, from the media element's `timeupdate` event. Browsers fire it about four times a second of real time, so the stop can be late by that much (more audio at a higher playback rate). This path is covered by unit tests that fire the event with no animation frame; it has not been checked in a really hidden tab.

**`isReady` is not a condition for Play.** Some browsers do not load metadata before the first play (iOS on a cellular connection or in low-data mode may ignore `preload`; not verified here). There `isReady` and `onReady` come only after playback has been asked for. Do not disable a Play button on `isReady`: `play()` works before the player is ready. Other things to know: `onReady` is called again if your code calls `playoutRef.current.setSource()`; an effect keyed on `isReady` runs again each time the player is replaced; and an exception thrown inside `onReady` is caught and logged by the engine's event emitter (it used to reach `onError`).

**Find:**

- `stop()` (from `useMediaElementControls()`, now `usePlaybackControls()`) used as "rewind": code that reads `currentTime` or `currentTimeRef` after a stop and expects 0.
- An effect that lists `duration` (from `useMediaElementData()`, now `useMediaElementTrack()`) as a dependency in order to run again "when the player is ready", or a guard such as `duration === 0` / `duration > 0` used as "is it loaded".
- `onReady` used as "the player object exists" (for example to read `playoutRef.current` early). It is now later, and it is not called at all for a source that fails to load.
- A custom `createPlayout`.
- Code that awaits or ignores the return value of `play()`: it is a promise now, and a `try { play() } catch` no longer catches anything (use `.catch`).
- A Play button disabled on "not loaded yet".
- An `onError` handler that assumes the player could not be created (a message such as "init failed", or unmounting the player): it is now also called for media that fails to load, possibly in the middle of playback.

**Replace with:**

```tsx
// Before: Stop also rewound
<button onClick={() => stop()}>Stop</button>

// After: Stop returns to where playback started; rewinding is its own action
<button onClick={() => stop()}>Stop</button>
<button onClick={() => seekTo(0)}>Rewind</button>
```

```tsx
// Before: `duration` went from 0 to the length when the player was created
const { playoutRef, duration } = useMediaElementData();
useEffect(() => {
  const outputNode = playoutRef.current?.outputNode;
  if (!outputNode) return;
  // …wire it up
}, [playoutRef, duration]);

// After: `isReady` is the signal
const { playoutRef, isReady } = useMediaElementTrack();
useEffect(() => {
  const outputNode = playoutRef.current?.outputNode;
  if (!outputNode) return;
  // …wire it up
}, [playoutRef, isReady]);
```

```tsx
// Before: nothing told you that the file was missing
<MediaElementProvider track={track}>

// After: pass a stable onError to show it
const handleError = useCallback((error: Error) => setProblem(error.message), []);
<MediaElementProvider track={track} onError={handleError}>
```

A custom playout created from the package's own `MediaElementPlayout` class needs no change. One written from scratch needs `on(event, listener)`. The provider subscribes to four events: `loadedmetadata` must be emitted (without it the player is never ready); `timeupdate` (the position, used as the hidden-tab fallback), `error` and `playrejected` are optional to emit. `getTrack()` is no longer called.

## One set of hooks and controls for both providers

**Package:** `@waveform-playlist/browser` (and a new base component, `PlaybackRateSelect`, in `@waveform-playlist/ui-components`).

`WebAudioProvider` and `MediaElementProvider` now publish what they share through the same hooks, so a component written against `useIsPlaying()` or `usePlaybackControls()` works under either. The library's transport buttons, position display, time-format select, selection inputs and automatic-scroll checkbox are such components, and now work under `MediaElementProvider` too.

Five hooks are removed: `usePlaylistControls()`, `useMediaElementAnimation()`, `useMediaElementState()`, `useMediaElementControls()` and `useMediaElementData()`. A leftover call to a removed hook fails at import (the export is missing), not silently: under webpack or Rspack the import is `undefined` and the call throws at the first render; in native ES modules and the Vite dev server the module fails to link ("does not provide an export named …"). TypeScript reports the import.

The engine and its clock (`playoutRef`, `getPlaybackTime`, `getAudioContextTime`, `getLookAhead`, `getOutputLatency`, `playbackStartTimeRef`, `audioStartPositionRef`) are on `useEngineRefs()` (`WebAudioProvider` only), and `usePlaybackRefs()` has the four fields both providers have: `currentTimeRef`, `visualTimeRef`, `registerFrameCallback`, `unregisterFrameCallback` (see [one hook per group of fields](#useplaylistdata-useplayliststate-and-useplaybackanimation-are-replaced-by-one-hook-per-group-of-fields)). Under `MediaElementProvider` the player is `useMediaElementTrack().playoutRef`.

| Removed                      | Replace with                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `usePlaylistControls()`      | `usePlaybackControls()` (the actions both providers have) and `useEditorControls()` (the rest)                     |
| `useMediaElementAnimation()` | `useIsPlaying()`, `useCurrentTime()`, `usePlaybackRefs()`                                                          |
| `useMediaElementState()`     | `useAnnotations()`, `useAnnotationOptions()`, `useActiveAnnotation()`, `usePlaybackRate()`, `useDisplaySettings()` |
| `useMediaElementControls()`  | `usePlaybackControls()`, and `usePlaybackRate()` for `setPlaybackRate`                                             |
| `useMediaElementData()`      | `useMediaElementTrack()`, `useAudioSettings()`, `useZoom()`                                                        |

### The hooks after this change

All are exported from `@waveform-playlist/browser`.

Under either provider:

| Hook                     | Returns                                                                                                                                                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useIsPlaying()`         | `isPlaying`                                                                                                                                                                                                                                                                                                       |
| `useCurrentTime()`       | `currentTime` (where the cursor rests; it does not advance during playback)                                                                                                                                                                                                                                       |
| `useSelection()`         | `selectionStart`, `selectionEnd`                                                                                                                                                                                                                                                                                  |
| `useActiveAnnotation()`  | `activeAnnotationId`, `playingAnnotationId`                                                                                                                                                                                                                                                                       |
| `useAnnotations()`       | `annotations`                                                                                                                                                                                                                                                                                                     |
| `useAnnotationOptions()` | `editable`, `linkEndpoints`, `continuousPlay`                                                                                                                                                                                                                                                                     |
| `usePlaybackControls()`  | `play`, `pause`, `stop`, `seekTo`, `setSelection`, `setTimeFormat`, `setAutomaticScroll`, `getScrollContainers`, `registerScrollContainer`, `getViewNumber`, `setContinuousPlay`, `setAnnotationsEditable`, `setLinkEndpoints`, `annotationPreview`, `annotationStore`, `setActiveAnnotationId`, `playAnnotation` |
| `usePlaybackRefs()`      | `currentTimeRef`, `visualTimeRef`, `registerFrameCallback`, `unregisterFrameCallback`                                                                                                                                                                                                                             |
| `useAudioSettings()`     | `sampleRate`, `mono` (always `false` under `MediaElementProvider`)                                                                                                                                                                                                                                                |
| `useDisplaySettings()`   | `timeFormat`, `isAutomaticScroll`                                                                                                                                                                                                                                                                                 |
| `useZoom()`              | `samplesPerPixel`, `canZoomIn`, `canZoomOut` (the last two are always `false` under `MediaElementProvider`)                                                                                                                                                                                                       |

`WebAudioProvider` only:

| Hook                                                                                                            | Returns                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useArrangement()`                                                                                              | the arrangement the provider plays (see [`WebAudioProvider` takes an `arrangement`](#webaudioprovider-takes-an-arrangement-tracks-ontrackschange-and-deferenginerebuild-are-removed))                                                                                                                                              |
| `useEditorControls()`                                                                                           | `setCurrentTime`, `setTrackMute`, `setTrackSolo`, `setTrackVolume`, `setTrackPan`, `setTrackPanLaw`, `reorderTrack`, `setTrackDragPreview`, `setSelectedTrackId`, `zoomIn`, `zoomOut`, `setMasterVolume`, `setLoopEnabled`, `setLoopRegion`, `setLoopRegionFromSelection`, `clearLoopRegion`, `undo`, `redo`, `setRecordingActive` |
| `useEngineRefs()`                                                                                               | `playbackStartTimeRef`, `audioStartPositionRef`, `getPlaybackTime`, `getAudioContextTime`, `getLookAhead`, `getOutputLatency`, `playoutRef`                                                                                                                                                                                        |
| `useTimeline()`, `useMixer()`, `useTrackReorderPreview()`, `useLoop()`, `useSelectedTrackId()`, `useUndoRedo()` | see [one hook per group of fields](#useplaylistdata-useplayliststate-and-useplaybackanimation-are-replaced-by-one-hook-per-group-of-fields)                                                                                                                                                                                        |

`MediaElementProvider` only:

| Hook                     | Returns                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `usePlaybackRate()`      | `playbackRate`, `setPlaybackRate`                                                                            |
| `useMediaElementTrack()` | `duration`, `isReady`, `peaksDataArray`, `playoutRef` (the fades are on the clip in `peaksDataArray`, below) |

The values of `usePlaybackRefs()` and `useEngineRefs()` never change, so calling them never re-renders the component. The values of `usePlaybackControls()` and `useEditorControls()` change seldom: the first with the `annotationStore` prop (under `MediaElementProvider` also with the sample rate of the track's waveform data), the second with the values of the `zoomLevels` prop.

Type names: `PlaylistControlsContextValue`, `MediaElementAnimationContextValue`, `MediaElementStateContextValue`, `MediaElementControlsContextValue` and `MediaElementDataContextValue` are removed. The new value types are `PlaybackControlsContextValue`, `EditorControlsContextValue`, `AnnotationsContextValue`, `AnnotationOptionsContextValue`, `EngineRefsContextValue`, `PlaybackRefsContextValue`, `PlaybackRateContextValue` and `MediaElementTrackContextValue`.

### Where each field of the removed hooks went

**Find** (imports and calls; run each as a regular expression over your source):

- `\busePlaylistControls\b`
- `\buseMediaElement(Animation|State|Controls|Data)\b`
- `\b(PlaylistControls|MediaElement(Animation|State|Controls|Data))ContextValue\b`

**Replace with:** for each field the component reads, the hook in the right-hand column. Call each hook once per component and destructure only the fields that component uses.

From `usePlaylistControls()`:

| Field                        | Now from                                                                                                                                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `play`                       | `usePlaybackControls()`                                                                                                                                                                                                                |
| `pause`                      | `usePlaybackControls()`                                                                                                                                                                                                                |
| `stop`                       | `usePlaybackControls()`                                                                                                                                                                                                                |
| `seekTo`                     | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setSelection`               | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setTimeFormat`              | `usePlaybackControls()`                                                                                                                                                                                                                |
| `formatTime`                 | removed: see [its entry](#formattime-is-removed-from-useplaylistcontrols-and-minimumplaylistheight-from-useplaylistdata)                                                                                                               |
| `setAutomaticScroll`         | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setScrollContainer`         | removed: `usePlaybackControls().registerScrollContainer` ([the scroll entry](#every-view-under-a-provider-follows-playback-scrollcontainerref-and-setscrollcontainer-are-replaced-by-getscrollcontainers-and-registerscrollcontainer)) |
| `scrollContainerRef`         | removed: `usePlaybackControls().getScrollContainers()` ([the scroll entry](#every-view-under-a-provider-follows-playback-scrollcontainerref-and-setscrollcontainer-are-replaced-by-getscrollcontainers-and-registerscrollcontainer))   |
| `setContinuousPlay`          | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setAnnotations`             | removed: `usePlaybackControls().annotationStore` ([the annotation store](#setannotations-is-removed-write-through-the-annotation-store))                                                                                               |
| `setActiveAnnotationId`      | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setLinkEndpoints`           | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setAnnotationsEditable`     | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setCurrentTime`             | `useEditorControls()`                                                                                                                                                                                                                  |
| `setTrackMute`               | `useEditorControls()`                                                                                                                                                                                                                  |
| `setTrackSolo`               | `useEditorControls()`                                                                                                                                                                                                                  |
| `setTrackVolume`             | `useEditorControls()`                                                                                                                                                                                                                  |
| `setTrackPan`                | `useEditorControls()`                                                                                                                                                                                                                  |
| `reorderTrack`               | `useEditorControls()`                                                                                                                                                                                                                  |
| `bumpTrackReorderEpoch`      | removed: see [`trackReorderEpoch` and `bumpTrackReorderEpoch` are removed](#trackreorderepoch-and-bumptrackreorderepoch-are-removed-a-reorder-drag-keeps-the-track-panels-mounted)                                                     |
| `setTrackDragPreview`        | `useEditorControls()`                                                                                                                                                                                                                  |
| `setSelectedTrackId`         | `useEditorControls()`                                                                                                                                                                                                                  |
| `zoomIn`                     | `useEditorControls()`                                                                                                                                                                                                                  |
| `zoomOut`                    | `useEditorControls()`                                                                                                                                                                                                                  |
| `setMasterVolume`            | `useEditorControls()`                                                                                                                                                                                                                  |
| `setLoopEnabled`             | `useEditorControls()`                                                                                                                                                                                                                  |
| `setLoopRegion`              | `useEditorControls()`                                                                                                                                                                                                                  |
| `setLoopRegionFromSelection` | `useEditorControls()`                                                                                                                                                                                                                  |
| `clearLoopRegion`            | `useEditorControls()`                                                                                                                                                                                                                  |
| `undo`                       | `useEditorControls()`                                                                                                                                                                                                                  |
| `redo`                       | `useEditorControls()`                                                                                                                                                                                                                  |
| `setRecordingActive`         | `useEditorControls()`                                                                                                                                                                                                                  |

From `useMediaElementAnimation()`:

| Field            | Now from            |
| ---------------- | ------------------- |
| `isPlaying`      | `useIsPlaying()`    |
| `currentTime`    | `useCurrentTime()`  |
| `currentTimeRef` | `usePlaybackRefs()` |

From `useMediaElementState()`:

| Field                | Now from                 |
| -------------------- | ------------------------ |
| `annotations`        | `useAnnotations()`       |
| `continuousPlay`     | `useAnnotationOptions()` |
| `activeAnnotationId` | `useActiveAnnotation()`  |
| `playbackRate`       | `usePlaybackRate()`      |
| `isAutomaticScroll`  | `useDisplaySettings()`   |

From `useMediaElementControls()`:

| Field                   | Now from                                                                                                                                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `play`                  | `usePlaybackControls()`                                                                                                                                                                                                                |
| `pause`                 | `usePlaybackControls()`                                                                                                                                                                                                                |
| `stop`                  | `usePlaybackControls()`                                                                                                                                                                                                                |
| `seekTo`                | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setContinuousPlay`     | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setAnnotations`        | removed: `usePlaybackControls().annotationStore` ([the annotation store](#setannotations-is-removed-write-through-the-annotation-store))                                                                                               |
| `setActiveAnnotationId` | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setAutomaticScroll`    | `usePlaybackControls()`                                                                                                                                                                                                                |
| `setScrollContainer`    | removed: `usePlaybackControls().registerScrollContainer` ([the scroll entry](#every-view-under-a-provider-follows-playback-scrollcontainerref-and-setscrollcontainer-are-replaced-by-getscrollcontainers-and-registerscrollcontainer)) |
| `scrollContainerRef`    | removed: `usePlaybackControls().getScrollContainers()` ([the scroll entry](#every-view-under-a-provider-follows-playback-scrollcontainerref-and-setscrollcontainer-are-replaced-by-getscrollcontainers-and-registerscrollcontainer))   |
| `setPlaybackRate`       | `usePlaybackRate()`                                                                                                                                                                                                                    |

From `useMediaElementData()`:

| Field                                                                 | Now from                                                                                                                                                                                                 |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duration`                                                            | `useMediaElementTrack()`                                                                                                                                                                                 |
| `peaksDataArray`                                                      | `useMediaElementTrack()`                                                                                                                                                                                 |
| `fadeIn`                                                              | `useMediaElementTrack().peaksDataArray[0]?.[0]?.fadeIn` (below)                                                                                                                                          |
| `fadeOut`                                                             | `useMediaElementTrack().peaksDataArray[0]?.[0]?.fadeOut`                                                                                                                                                 |
| `playoutRef`                                                          | `useMediaElementTrack()`                                                                                                                                                                                 |
| `sampleRate`                                                          | `useAudioSettings()`                                                                                                                                                                                     |
| `waveHeight`, `barWidth`, `barGap`, `roundedBars`, `progressBarWidth` | props of `<WaveformViewOptions>`; inside a root, `useWaveformViewInfo()` (see [the view options entry](#the-options-that-only-affect-how-a-view-draws-are-waveformviewoptions-they-leave-the-providers)) |
| `timeScaleHeight`                                                     | the `height` of `<WaveformTimescale>`; inside a root, `useWaveformViewInfo().timeScaleHeight`                                                                                                            |
| `controls`                                                            | removed (this player has no controls column)                                                                                                                                                             |
| `samplesPerPixel`                                                     | `useZoom()`                                                                                                                                                                                              |

`useMediaElementTrack()` has no `fadeIn` or `fadeOut`: the track's fades are on its one clip in `peaksDataArray` (where v16 had none), equal in value to the `fadeIn` and `fadeOut` of the `track` you give the provider (not always the same objects: a fade written inline keeps the first object while its values stay the same).

```tsx
// Before
const { fadeIn, fadeOut } = useMediaElementData();

// After
const { peaksDataArray } = useMediaElementTrack();
const clip = peaksDataArray[0]?.[0]; // undefined when the peak data could not be read
const fadeIn = clip?.fadeIn;
const fadeOut = clip?.fadeOut;
```

New under `MediaElementProvider`, with no earlier equivalent: `useMediaElementTrack().isReady` (see [the previous entry](#mediaelement-player-stop-the-ends-of-playback-seeking-and-the-selection-follow-the-multitrack-players-rules)), `useSelection()`, `usePlaybackControls().setSelection`, `usePlaybackControls().setTimeFormat`, `useDisplaySettings().timeFormat`, and `visualTimeRef`, `registerFrameCallback` and `unregisterFrameCallback` on `usePlaybackRefs()`. There, `visualTimeRef` is the same ref as `currentTimeRef`.

**A toolbar under `WebAudioProvider`:**

```tsx
// Before
import { usePlaylistControls, usePlaybackAnimation } from '@waveform-playlist/browser';

function Toolbar() {
  const { isPlaying } = usePlaybackAnimation();
  const { play, pause, stop, zoomIn, zoomOut, undo, redo } = usePlaylistControls();
  // ...
}

// After
import { usePlaybackControls, useEditorControls, useIsPlaying } from '@waveform-playlist/browser';

function Toolbar() {
  const { isPlaying } = useIsPlaying();
  const { play, pause, stop } = usePlaybackControls();
  const { zoomIn, zoomOut, undo, redo } = useEditorControls();
  // ...
}
```

`useClipDragHandlers` takes neither ref any more, nor `tracks` and `onTracksChange`: see [`useClipDragHandlers` and `useClipSplitting` read the arrangement from the provider](#useclipdraghandlers-and-useclipsplitting-read-the-arrangement-from-the-provider).

**A hand-built transport under `MediaElementProvider`:** the library's buttons replace it. `AudioPosition` shows the position in the provider's time format and follows playback through the provider's animation loop, so the `requestAnimationFrame` loop goes too.

```tsx
// Before
import { useEffect, useRef } from 'react';
import {
  useMediaElementAnimation,
  useMediaElementState,
  useMediaElementControls,
} from '@waveform-playlist/browser';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function Controls() {
  const { isPlaying, currentTimeRef } = useMediaElementAnimation();
  const { playbackRate } = useMediaElementState();
  const { play, pause, stop, setPlaybackRate } = useMediaElementControls();

  const timeRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (timeRef.current) timeRef.current.textContent = format(currentTimeRef.current ?? 0);
      if (isPlaying) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, currentTimeRef]);

  return (
    <div>
      <button onClick={() => play()} disabled={isPlaying}>
        Play
      </button>
      <button onClick={() => pause()} disabled={!isPlaying}>
        Pause
      </button>
      <button onClick={() => stop()}>Stop</button>
      <span ref={timeRef} />
      {SPEEDS.map((rate) => (
        <button key={rate} disabled={playbackRate === rate} onClick={() => setPlaybackRate(rate)}>
          {rate}×
        </button>
      ))}
    </div>
  );
}

// After
import {
  PlayPauseButton,
  StopButton,
  AudioPosition,
  PlaybackRateSelect,
} from '@waveform-playlist/browser';

function Controls() {
  return (
    <div>
      <PlayPauseButton />
      <StopButton />
      <AudioPosition />
      <PlaybackRateSelect />
    </div>
  );
}
```

`PlaybackRateSelect` is new and works under `MediaElementProvider` only. It is a native `<select>` labelled "Playback speed"; `rates` (optional) lists the speeds to offer, by default 0.5, 0.75, 1, 1.25, 1.5 and 2. To keep your own buttons instead, read `usePlaybackRate()`:

```tsx
const { playbackRate, setPlaybackRate } = usePlaybackRate();
```

**A component that reads `useMediaElementData()`:**

```tsx
// Before
import { useMediaElementData } from '@waveform-playlist/browser';

function Info() {
  const { duration, playoutRef, sampleRate, samplesPerPixel } = useMediaElementData();
  // ...
}

// After
import { useMediaElementTrack, useAudioSettings, useZoom } from '@waveform-playlist/browser';

function Info() {
  const { duration, isReady, playoutRef } = useMediaElementTrack();
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  // ...
}
```

### Which controls work where

Under either provider: `PlayPauseButton`, `StopButton`, `RewindButton`, `FastForwardButton`, `SkipBackwardButton`, `SkipForwardButton`, `ClearAllButton`, `AudioPosition`, `TimeFormatSelect`, `SelectionTimeInputs`, `AutomaticScrollCheckbox`, `AnnotationList`, and the four annotation controls of `@waveform-playlist/annotations` (`ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox`, `DownloadAnnotationsButton`; see [One owner per exported name](#one-owner-per-exported-name-the-annotation-controls-move-to-the-annotations-package-re-exports-and-unused-exports-are-removed)).

`MediaElementProvider` only: `PlaybackRateSelect`.

`WebAudioProvider` only (they throw under `MediaElementProvider`): `LoopButton`, `SetLoopRegionButton`, `ZoomInButton`, `ZoomOutButton`, `MasterVolumeControl`, `KeyboardShortcuts`, and `ExportWavButton` from `@waveform-playlist/browser/tone`.

`MediaElementWaveform` keeps its name. `MediaElementPlaylist` and `MediaElementAnnotationList` are replaced: see [the view is composed from parts](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed) and [the annotation UI entry](#the-annotation-ui-is-two-parts-with-their-own-options-the-annotation-options-have-one-home-under-both-providers).

### Behaviour

- **`StopButton` works under both providers, and is unavailable only while stopped.** Before: no library Stop button worked under `MediaElementProvider`, and the hand-built Stop on the MediaElement example pages was always enabled. Now: it is available while playing and while paused, and unavailable (`aria-disabled="true"`) while stopped (see [the `aria-disabled` entry](#unavailable-buttons-use-aria-disabled-and-stop-is-available-while-paused)). After Pause the cursor stays at the pause point until Stop, which returns it to where playback started, or leaves it where a move while paused put it.
- **`RewindButton`, `FastForwardButton`, `SkipBackwardButton` and `SkipForwardButton` call only `seekTo`.** Before: each called `setCurrentTime(t)` and then, when playing, `play(t)`; Fast Forward and Skip Forward read `duration` from `useTimeline()` to clamp. Now: `seekTo(0)`, `seekTo(end of the audio)` (`useTimeline().duration` under `WebAudioProvider`, the track's `duration` under `MediaElementProvider`) and `seekTo(currentTimeRef.current ± skipAmount)`. `seekTo` holds the time at 0 or later (under `MediaElementProvider` also at the length of the audio; see the next item for `WebAudioProvider`) and, during playback, restarts playback at the new position.
- **The `0` shortcut is `seekTo(0)`.** Before: `rewindToStart` of `usePlaybackShortcuts()` (the `0` key of the hook and of `<KeyboardShortcuts playback>`) called `setCurrentTime(0)` and then, when playing, `play(0)`. Now: it calls `seekTo(0)`, as `RewindButton` does.
- **`seekTo` under `WebAudioProvider` keeps a position past the end of the audio.** Before: `seekTo(t)` clamped `t` to 0…the length of the timeline. `SkipBackwardButton` did not go through it: it called `setCurrentTime(Math.max(0, currentTimeRef.current - skipAmount))`, and `setCurrentTime` does not clamp. Now: the timeline has no end (see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)), so any finite `t` from 0 on is kept, past the end of the audio included, and a `t` that is not a finite number (`NaN`, `Infinity`, `-Infinity`, or `undefined` from plain JavaScript) changes nothing. So `seekTo` called from your code can put the cursor past the end, and Skip Backward from a position past the end lands `skipAmount` earlier (from 30 s over 10 s of audio, at 25 s with the default 5). `SkipForwardButton` changes too: before, it stopped at the end of the audio (`Math.min(duration, …)`); now each press moves the cursor on by `skipAmount`, past the end. `FastForwardButton` goes to the end of the audio and is never disabled.
- **`seekTo` under `WebAudioProvider` during playback, while the engine is being rebuilt.** Before: the cursor moved, and `play` was not called because there was no engine. Now: `seekTo` calls `play(t)` whenever playback is running, and `play` re-points the play that is waiting for the rebuilt engine to the new position. The re-pointed play is open-ended: if the waiting play was a selection or another range, its end is dropped, as for any `seekTo` during playback.
- **`PlayPauseButton` under `MediaElementProvider` plays a highlighted selection as a range.** Before: no library Play button worked there, and a hand-built one calling `play()` played open-ended from the cursor. Now: as under `WebAudioProvider`, with a selection highlighted the button plays it and stops at its end (resuming from the cursor when the cursor is inside the selection), and plays from the cursor otherwise. There is no loop under `MediaElementProvider`.
- **`setSelection` under `MediaElementProvider` orders and clamps its two times.** Before: `setSelection` was not public under this provider, and the provider stored the two times as it was given them (the drag on the waveform passed them ordered). Now: `usePlaybackControls().setSelection(a, b)` works there; the smaller time is the start, and both are clamped to 0…the length of the audio (the `duration` of the track's waveform data); a call with a time that is NaN (or, from plain JavaScript, a value that does not convert to a number, such as `undefined`) changes nothing. `SelectionTimeInputs` works under this provider now, and a typed time can be past the end or after the other one; after the call the highlight, the cursor and what Play plays are one range. Two consequences: `setSelection(5, 100)` on 30 s of audio stores 5 to 30, so a following `play(5, 95)` is not recognised as playing the selection (it plays to the end of the audio and rests there; `play(5, 25)` is the selection); and a selection that is kept while the track changes to shorter audio is not clamped again until the next call.
- **A replaced `MediaElementProvider` player keeps the speed the user chose.** The provider replaces its player when the track or certain props change. Before: every new player ran at the speed of the `playbackRate` prop, while `playbackRate` in the provider's state (what a speed select shows) kept the speed chosen with `setPlaybackRate`. Now the latest instruction wins, for the audio and for the state alike: a new player is set to the speed last chosen with `setPlaybackRate` (which `PlaybackRateSelect` calls), and a `playbackRate` prop that changes after mount replaces that choice (the state takes the prop's value) until the user chooses again. Before, a changed prop changed the audio's speed and left the state at the old value. The bundled engine is created at the prop's speed, as before, and is told a speed with `setPlaybackRate` only when the current one differs from that prop (after a choice of the user). **A custom `createPlayout` is now told the current speed on every new player** (before: the provider told a custom player a speed only after the user had chosen one, and the prop never reached it): a speed set inside your factory is replaced by the prop's (default 1), so pass the speed as the prop. The provider's `setPlaybackRate` clamps to 0.5–2, and ignores a value that does not convert to a number (`NaN`, or `undefined` from plain JavaScript); the provider does not clamp the prop, and plays a prop that is not a finite number above 0 at 1, with one console warning (`undefined` and `null` are 1 without a warning) (the bundled engine's own setter clamps to 0.25–4, its constructor does not; a custom `createPlayout` that returns the package's `MediaElementPlayout` is told the speed through that setter, so there a prop outside 0.25–4 plays clamped while `usePlaybackRate()` shows the prop). Two orderings to know: a prop change and a `setPlaybackRate` call in the same event handler leave the prop's speed, whichever came first; and a child that answers a prop change by setting a speed must do so in a `useEffect`, not a `useLayoutEffect` (a child's layout effect runs before the provider records the new prop, so its speed shows in the select but the new player gets the prop's).
- **Nested providers.** Before: the hooks of the two providers were different functions, so a `usePlaylist*` hook inside a `MediaElementProvider` that was itself inside a `WebAudioProvider` read the outer provider. Now: a shared hook reads the nearest provider, and a hook the nearest provider does not serve throws, for example: "useLoop needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it". The same holds the other way round for `usePlaybackRate()` and `useMediaElementTrack()`.
- **A shared hook outside any provider.** Before: "useIsPlaying must be used within WebAudioProvider". Now: "useIsPlaying must be used within WebAudioProvider or MediaElementProvider". A hook that only one provider serves names that provider.
- **`MediaElementProvider` has a time format.** Before: none. Now: `useDisplaySettings().timeFormat` and `usePlaybackControls().setTimeFormat`, default `'hh:mm:ss.uuu'`, read by `AudioPosition` and `TimeFormatSelect`.
- **`KeyboardShortcuts` and `usePlaybackShortcuts()` are `WebAudioProvider` only**, before and now: both throw under `MediaElementProvider`, also when that provider is nested inside a `WebAudioProvider` (before, the hook then drove the outer playlist) (now with "usePlaybackShortcuts needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it"). `usePlaybackShortcuts()` listens on the window, and what keys do for the single-track player is not decided ([#723](https://github.com/naomiaro/waveform-playlist/issues/723), [#730](https://github.com/naomiaro/waveform-playlist/issues/730)). `useKeyboardShortcuts()` reads no context, and `useAnnotationKeyboardControls()` does not throw there, so your own component can call either under `MediaElementProvider`.
- **`useAnnotationKeyboardControls()` under `MediaElementProvider` reads `samplesPerPixel` and `sampleRate` from the provider.** Before: under that provider the hook scrolled to the active annotation only when `scrollContainerRef`, `samplesPerPixel` and `sampleRate` were all passed as options. Now: with `getScrollContainers` (the option that replaces `scrollContainerRef`: [its entry](#useannotationkeyboardcontrols-scrollcontainerref-is-replaced-by-getscrollcontainers-and-a-navigation-key-scrolls-every-view)) and without the other two it reads them from the provider and scrolls into view the annotation an arrow key, Home or End selects (under either provider, the hook no longer scrolls when the selected annotation changes for another reason, such as a click). An option that is passed still wins. Inside nested providers it reads the nearest one.
- **`useClipDragHandlers()` and `useClipSplitting()` need `WebAudioProvider`**: they work on its arrangement and throw under `MediaElementProvider`.

### What to check after the replacement of the MediaElement hooks

A component re-renders only for the hooks it calls. The four removed hooks carried several groups of fields each, so a component moved to the new hooks can stop updating, with no type error. For the WebAudio hooks see [What to check after the replacement](#what-to-check-after-the-replacement) above.

1. **`currentTimeRef.current` read while rendering.** A component that read `{ isPlaying, currentTimeRef }` from `useMediaElementAnimation()` and printed `currentTimeRef.current` during render was re-rendered by every seek, every pause and every move of a leftward selection drag, because `currentTime` was in the same value. After moving to `useIsPlaying()` and `usePlaybackRefs()` it re-renders on play, pause and stop only. Add `useCurrentTime()` and show its `currentTime`, or use `<AudioPosition />`.

   ```tsx
   // Before: re-rendered on every seek, because currentTime was in the same value
   const { isPlaying, currentTimeRef } = useMediaElementAnimation();
   return <span>{format(currentTimeRef.current ?? 0)}</span>;

   // After: subscribe to what the label shows
   const { currentTime } = useCurrentTime();
   return <span>{format(currentTime)}</span>;
   ```

2. **A `useMediaElementState()` reader** no longer re-renders when the active annotation changes, unless it calls `useActiveAnnotation()`.
3. **A `useMediaElementData()` reader of the view fields** (`sampleRate` and `samplesPerPixel`, now on `useAudioSettings()` and `useZoom()`) no longer re-renders when the peaks or `duration` change, or when the player becomes ready. `useMediaElementTrack()` does.
4. **A `useMediaElementState()` reader of `continuousPlay`** reads `useAnnotationOptions()`, which re-renders when one of the three annotation options is toggled; `useAnnotations()` does not.
5. **A custom `renderPlayhead` under `MediaElementProvider`** is called on play, pause and stop and on a seek; while a range is highlighted and playback is stopped or paused it is not called, so then only play and a seek during playback call it.

## One playhead and one progress overlay for both providers; `PlayheadProps` has six props

The playhead, the played-portion overlay of a channel, the selection highlight and the wrapper that calls a custom `renderPlayhead` exist once and are rendered by both players (the multitrack view and the MediaElement view; `<PlaylistVisualization>` and `<MediaElementPlaylist>` of v16 are replaced by the view's parts, see [the view is composed from parts](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed)). The playhead is the `<WaveformPlayhead renderPlayhead>` part. None of these was a public export in v16; what changes for an app is the props a `renderPlayhead` function receives and the things listed under "On screen".

### `PlayheadProps`

A `renderPlayhead` function (and `Playhead`, `PlayheadWithMarker` from `@waveform-playlist/ui-components`) receives the same six props under either provider:

| Prop              | What it is                                                                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `position`        | pixels from the left edge, valid while not playing                                                                                                                                                                   |
| `color`           | the theme's `playheadColor`                                                                                                                                                                                          |
| `isPlaying`       |                                                                                                                                                                                                                      |
| `visualTimeRef`   | the time to draw the playhead at, in seconds. Always passed now (it was optional, and `MediaElementProvider` did not pass it). Under `MediaElementProvider` it is the same ref as `usePlaybackRefs().currentTimeRef` |
| `samplesPerPixel` |                                                                                                                                                                                                                      |
| `sampleRate`      |                                                                                                                                                                                                                      |

Six props are removed:

| Removed prop            | Replace with                                                                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `currentTimeRef`        | place the playhead from `visualTimeRef.current`; for the raw playback position, `usePlaybackRefs().currentTimeRef` (either provider). See [below](#currenttimeref-is-not-a-playhead-prop) |
| `getPlaybackTime`       | place the playhead from `visualTimeRef.current`; for the raw engine time, `useEngineRefs().getPlaybackTime` (`WebAudioProvider` only)                                                     |
| `getAudioContextTime`   | `useEngineRefs().getAudioContextTime` (`WebAudioProvider` only)                                                                                                                           |
| `playbackStartTimeRef`  | `useEngineRefs().playbackStartTimeRef` (`WebAudioProvider` only)                                                                                                                          |
| `audioStartPositionRef` | `useEngineRefs().audioStartPositionRef` (`WebAudioProvider` only)                                                                                                                         |
| `controlsOffset`        | delete it: it was always `0`                                                                                                                                                              |

Under `MediaElementProvider` the two start refs were placeholders that always held `0`, and the two functions were never passed.

**Find:** in every function or component passed as `renderPlayhead`, the names `currentTimeRef`, `getPlaybackTime`, `getAudioContextTime`, `playbackStartTimeRef`, `audioStartPositionRef` and `controlsOffset`.

**Replace with:**

```tsx
// Before
function MyPlayhead({
  isPlaying,
  currentTimeRef,
  getPlaybackTime,
  samplesPerPixel,
  sampleRate,
  controlsOffset = 0,
}) {
  // …in an animation frame while playing:
  const time = isPlaying && getPlaybackTime ? getPlaybackTime() : (currentTimeRef.current ?? 0);
  const x = (time * sampleRate) / samplesPerPixel + controlsOffset;
}

// After
function MyPlayhead({ isPlaying, visualTimeRef, samplesPerPixel, sampleRate }) {
  // …in an animation frame while isPlaying, and after each render while not:
  const x = (visualTimeRef.current * sampleRate) / samplesPerPixel;
}
```

The props object is a plain object: reading a removed prop gives `undefined`, with no error.

- **A playhead copied from the old `PlayheadWithMarker`** destructures all six removed props: it uses five of them only as a fallback for a missing `visualTimeRef`, and adds `controlsOffset`, which it defaults to `0`. `visualTimeRef` is now always passed, so in plain JavaScript such a copy keeps drawing at the right place; delete the dead branches. TypeScript reports each removed name.
- **A playhead that computes its position from `getPlaybackTime()` or from `getAudioContextTime()` and the two start refs** calls `undefined` ("getPlaybackTime is not a function"), reads a ref that is not there ("Cannot read properties of undefined (reading 'current')"), or, where it adds a `controlsOffset` without a default or uses `?.current` in arithmetic, draws at `NaN` pixels. Use `visualTimeRef`, which under `WebAudioProvider` is also what keeps the playhead in step with the progress fill (the raw engine time runs ahead of what is heard, by the output latency and the engine's look-ahead).
- A playhead that needs an engine value calls `useEngineRefs()` itself. The function passed as `renderPlayhead` is called inside a component of its own, so it may call hooks, as long as it calls the same hooks on every render; the simplest form is to return your own component, `(props) => <MyPlayhead {...props} />`. State held by a custom playhead is reset each time the playhead is hidden and shown again (see "On screen").
- **`PlayheadWithMarker` rendered by your own code** (not through `renderPlayhead`) must be given `visualTimeRef`. It used to fall back to the other props when it was missing; now it fails with "Cannot read properties of undefined (reading 'current')". `Playhead` reads only `position` and `color` and works without it. TypeScript reports the missing prop on both, and each removed one.

`PlayheadWithMarker` places itself from `visualTimeRef`, so `renderPlayhead={PlayheadWithMarker}` (now on the `<WaveformPlayhead>` part, under either provider) needs no change of its own.

### `currentTimeRef` is not a playhead prop

**Packages:** `@waveform-playlist/ui-components` (`PlayheadProps`), `@waveform-playlist/browser` (what `<WaveformPlayhead renderPlayhead>` passes).

`PlayheadProps.currentTimeRef`, the ref to the raw playback position, is removed: no built-in playhead reads it (in v16 `PlayheadWithMarker` fell back to it when `visualTimeRef` was missing, which was the case under `MediaElementProvider`; `visualTimeRef` is now always passed). Only the prop is removed. The ref of the same name that `usePlaybackRefs()` returns stays, and it is the same ref the prop held.

**Find:** `currentTimeRef` as a whole word, in the files that define a playhead (a function or component passed as `renderPlayhead`, or anything typed `PlayheadProps` or `RenderPlayheadFunction`). The search also finds reads of the hook's ref, which do not change: a hit is affected when the name comes from the playhead's props.

```bash
grep -rnw currentTimeRef src
```

**Replace with:** `visualTimeRef` for the position to draw. It is what the built-in playheads and the progress fill are drawn from: under `WebAudioProvider` the audible time while playing (the raw position runs ahead of it by the output latency and the engine's look-ahead), under `MediaElementProvider` the same ref as the hook's `currentTimeRef`.

```tsx
// Before
function MyPlayhead({ isPlaying, currentTimeRef, samplesPerPixel, sampleRate }: PlayheadProps) {
  // …in an animation frame while isPlaying, and after each render while not:
  const x = (currentTimeRef.current * sampleRate) / samplesPerPixel;
}

// After
function MyPlayhead({ isPlaying, visualTimeRef, samplesPerPixel, sampleRate }: PlayheadProps) {
  const x = (visualTimeRef.current * sampleRate) / samplesPerPixel;
}
```

For logic that needs the raw position, read the hook's ref in the playhead:

```tsx
import { usePlaybackRefs, WaveformPlayhead } from '@waveform-playlist/browser';
import type { PlayheadProps } from '@waveform-playlist/ui-components';

// After
function MyPlayhead({ isPlaying, visualTimeRef, samplesPerPixel, sampleRate }: PlayheadProps) {
  const { currentTimeRef } = usePlaybackRefs(); // raw position, seconds; either provider
  // …your logic with currentTimeRef.current, and the drawing from visualTimeRef
  return <div />;
}

// The function passed as renderPlayhead is called inside a component of its
// own; returning your own component keeps the hook call in it.
<WaveformPlayhead renderPlayhead={(props) => <MyPlayhead {...props} />} />;
```

The props object is a plain object, so in plain JavaScript a leftover `currentTimeRef.current` on the prop fails with "Cannot read properties of undefined (reading 'current')". TypeScript reports the name where the props are typed.

### On screen

- **`MediaElementProvider`: the resting playhead is hidden while a range is highlighted.** Before: the playhead line stayed visible on the left edge of the highlight. Now: with a range selected and playback stopped or paused there is no playhead (default or custom: `renderPlayhead` is not called); it is shown during playback, and again at rest once the selection is collapsed (a click). `WebAudioProvider` already did this. A custom playhead is unmounted while hidden, so its own state and effects start again when it returns. The default playhead's element, `[data-playhead]`, is absent in that state (your CSS or tests may look for it).
- **`MediaElementProvider`: the progress overlay is as wide as the clip.** Before: as wide as the waveform's peak data, which on the example pages was one pixel wider than the clip. Now: the clip's width, as under `WebAudioProvider`.
- **`WebAudioProvider`: two visualizations under one provider each animate their playhead.** Before: the default playheads of two `<Waveform>` / `<PlaylistVisualization>` under the same provider registered under one id, so only one of them moved during playback. Now: each has its own.
- **The library's playhead no longer uses the frame-callback id `'playhead'`.** Before: under `WebAudioProvider` a callback of your own registered as `registerFrameCallback('playhead', …)` and the default playhead replaced each other, because the registry keeps one callback per id. Now: the default playhead registers under a generated id, and yours is left alone.
- **`AudioPosition` no longer uses the frame-callback id `'audio-position'`** (either provider). Before: two `<AudioPosition />` under one provider replaced each other's callback, so one stood still during playback, and a callback of your own registered as `registerFrameCallback('audio-position', …)` and the readout replaced or removed each other. Now: each readout registers under a generated id.
- **`WebAudioProvider`: `getAnnotationBoxLabel` is called less often.** Before: for every annotation on every render of the view. Now: when the row of boxes itself renders, which is when the annotations change (also on each move of an edge drag), the active annotation, the editable, link-endpoints or continuous-play setting, the zoom, the view settings or the width of the timeline change, or when the function itself is a new one. It matters only for a label function that reads something else that changes; pass a new function when the labels should change.
- **`WebAudioProvider`: a custom `renderPlayhead` is called less often.** Before: on every render of the view, so also on every timeline change (a clip operation, each pointer move of a trim), track selection and reorder drag-over. Now: on play, pause and stop, a seek, a selection change, a zoom, a view-setting or theme change, and when the component that renders `<Waveform>` re-renders (and, as before, not while a range is highlighted at rest). Also gone: the extra call on the release of a click on the tracks (the press still moves the cursor, so it still calls it once), the calls on a spectrogram setting, a container resize with `fillViewport` and a step of the recording layout. If that component holds the tracks in its state (as in the examples), it re-renders with them and you will see no difference. A playhead that must follow something else should read it with the hook for it.
- **`WebAudioProvider`: the background of a selected track falls back to the unselected colour** when the theme's `selectedWaveFillColor` (or, in `'normal'` draw mode, `selectedWaveOutlineColor`) is explicitly `undefined` or empty. Before: no background colour. The bars drawn on the canvas do not fall back. Under `MediaElementProvider` this was already so. A theme that leaves the key out gets the default theme's value and is not affected.

### What renders when

- Under `MediaElementProvider`, a custom `renderPlayhead` is not called at all while a range is highlighted at rest, and one small extra component (the playhead overlay) renders per pointer move of a rightward selection drag and whenever the waveform shell renders (play, pause, stop, a click).
- Under `WebAudioProvider` the selection highlight no longer renders when the visualization around it does (play, pause); it renders when the selection, the zoom, the theme or a view setting (`useAudioSettings()`) changes.

## During playback, a press on the waveform waits for the release, and a drag selects a range

**Packages:** `@waveform-playlist/browser`. Both providers.

Nothing is committed while the mouse button is down during playback. In v16 a press under `WebAudioProvider` moved playback at once and the release moved it there a second time, a press under `MediaElementProvider` moved it on the release, and under both a drag made while playing selected nothing.

What the release does now depends on automatic scroll (the provider's `automaticScroll` prop, `setAutomaticScroll`, `<AutomaticScrollCheckbox />`):

| During playback                                    | Automatic scroll off                                                                                                                                                                                                                                                                         | Automatic scroll on                                                          |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Press                                              | nothing changes; under `WebAudioProvider` the track under the pointer is still selected                                                                                                                                                                                                      | the same                                                                     |
| Drag                                               | once it is at least 0.1 s long, the range is highlighted as it is drawn, in place of the current selection's highlight (only in the view being dragged, when two views share a provider); playback carries on undisturbed                                                                    | nothing is drawn                                                             |
| Release after a drag                               | the range becomes the selection and is played from its start to its end; playback stops there and the cursor returns to the start of the range. Under `WebAudioProvider` with looping on, playback carries on open-ended from the range's start instead (`MediaElementProvider` has no loop) | playback moves to where the press landed and carries on: the same as a click |
| Release after a click (a range shorter than 0.1 s) | playback moves to where the press landed and carries on                                                                                                                                                                                                                                      | the same                                                                     |
| The window loses focus before the release          | the drawn range is dropped; the selection and playback are untouched                                                                                                                                                                                                                         | nothing happens                                                              |

With automatic scroll on, the waveform scrolls to keep the playhead in sight, so the audio moves under a still pointer and the position under it at the release is not the one that was pressed. That is why no range can be drawn there.

While playback is stopped nothing changes: the selection follows the pointer on every move.

**Find:** nothing in code. Check anything that relies on the old timing:

- A test or a script that presses on the waveform during playback and expects playback to have moved before the release.
- `useSelection()` readers (`SelectionTimeInputs`, your own): during a drag made while playing, `selectionStart` / `selectionEnd` keep the OLD selection until the release. Only the highlight shows the range being drawn. `SetLoopRegionButton` (`WebAudioProvider`) acts on the old selection until then.
- A press during playback no longer changes `currentTime` or restarts playback. The release does both, once, through `setSelection`: the engine or the player is restarted, and the `play()` of `usePlaybackControls()` is not called.

Four things that follow from it:

- **A press made while playing whose release comes after playback has stopped** (it reached its end, or Stop was pressed) follows the stopped rules at the release. With the pointer less than 0.1 s from where it was pressed, it is a click at the pressed position: the cursor moves there and the selection collapses. Further away, the range from the press to the release becomes the selection and is not played.
- **Playback started (with the keyboard) under a drag that began while stopped** follows the playing rules at the release: the range is played, or, with automatic scroll on, playback moves to where the press landed and the range drawn so far is given up.
- **Automatic scroll switched on under a drag that has already drawn a range** withdraws the drawing at the next move; the release moves playback to where the press landed.
- **`useEngineRefs()`: `playbackStartTimeRef` and `audioStartPositionRef` are now also written by the restart `setSelection` does during playback.** `play()`, the resume after an engine rebuild and the continuous-play reschedule already wrote them (a loop wrap is not a restart and does not). Before, after `setSelection(start, end)` during playback (from `SelectionTimeInputs`, or your own code) they still described the play that had been replaced, and a readout computed from them kept counting from the old start. Nothing to change in your code.

**To let listeners select a range while a recording plays,** leave automatic scroll off, or give them `<AutomaticScrollCheckbox />` to switch it off.

## MediaElement player: the waveform is built from the parts of the multitrack view

**Packages:** `@waveform-playlist/browser`. `MediaElementProvider` only; nothing changes under `WebAudioProvider`.

The MediaElement waveform (`<MediaElementWaveform>`, or a composition on `<MediaElementWaveformRoot>`; `<MediaElementPlaylist>` and the show and render props are replaced by the view's parts, see [the next entry](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed)) is drawn by the same components as the multitrack view (one row of tracks, the timescale, the selection highlight, the playhead), so its markup and a few details follow the multitrack view.

| Case                                                                    | Before                                                                                                                                 | Now                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `className`                                                             | reached an element only when the peak data could not be read (see that row below)                                                      | is on the playlist's outermost element, as for `<Waveform>`                                                                                                                                                                                                                                                                                                                                                                                                         |
| `theme.tracksBackgroundColor`                                           | ignored; the background was always `waveOutlineColor`                                                                                  | used when set; `waveOutlineColor` otherwise                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `data-waveform-state`                                                   | absent                                                                                                                                 | on the outermost element, and always `"ready"`: the waveform is drawn from the first render and does not wait for the player. Whether the player has loaded its media is `useMediaElementTrack().isReady`, as before                                                                                                                                                                                                                                                |
| The track's row                                                         | the track's element was a direct child of the tracks container                                                                         | one `[data-track-row]` element with `data-track-id="media-element-track-0"`, `data-track-kind="audio"` and `data-selected="true"` (the one track is always drawn in the selected colours, as before), inside a positioning container: two more `div`s around the track. The row is positioned absolutely inside that container, which has the row's height                                                                                                          |
| Fades (`showFades`, now the `<WaveformFades />` part)                   | the fade-out curve was placed from the length of the peak data                                                                         | placed from the clip's width, so it ends where the clip ends: up to one pixel further left                                                                                                                                                                                                                                                                                                                                                                          |
| `useMediaElementTrack().peaksDataArray`                                 | the one clip had no fades                                                                                                              | the one clip carries the track's `fadeIn` / `fadeOut` (`peaksDataArray[0][0].fadeIn`). The array is a new one when the fades or the name change; the peaks inside (`peaksDataArray[0][0].peaks`) keep their identity then. The fades are compared by value (`duration`, `type`), so a fade written inline (`fadeIn: { duration: 1 }` in a `track` object that is built on every render) changes nothing while its values are the same                               |
| The provider's `controls` prop with `show: true`                        | an empty column of that width to the left of the waveform                                                                              | no column: there are no track controls for this player. The prop itself is removed ([the next entry](#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed))                                                                                                                                                                                                                                              |
| Peak data that cannot be read (the provider logs a warning)             | the text "Loading waveform..." in a `div`, for good                                                                                    | the track's row, empty: as long as the audio and one `waveHeight` tall, under the timescale when there is one. `useMediaElementTrack().peaksDataArray` is still `[]`                                                                                                                                                                                                                                                                                                |
| A custom `renderPlayhead`                                               | also called on every press and release on the waveform and when the player became ready                                                | called on play, pause and stop, a seek, a selection change, a view-setting, zoom or theme change, and when the component that renders the view re-renders (and, as before, not while a range is highlighted at rest)                                                                                                                                                                                                                                                |
| `getAnnotationBoxLabel` (now `getLabel` of `<WaveformAnnotationBoxes>`) | also called for every annotation on every press and release on the waveform, on play, pause and stop, and when the player became ready | called for every annotation each time the row of boxes itself renders: when the annotations (also each move of an edge drag), the selected or the playing annotation, the provider's annotation options (`editable`, `linkEndpoints`, `continuousPlay`) or annotation store, the view settings, the sample rate, the zoom, the theme, `touchOptimized` of the clip interaction options or the length of the timeline change, or when `getLabel` or `height` changes |

**Find:** nothing in code. Check:

- CSS or tests that reach the waveform by its position in the markup (a child or sibling selector from the scroll container down to the clip). Use the attributes: `[data-waveform-state]`, `[data-scroll-container]`, `[data-track-row]`, `[data-clip-container]`.
- A test can wait for `[data-waveform-state="ready"]` to know the view is mounted (when the peak data cannot be read it is `"ready"` over an empty row). It does not mean the player has loaded: use `useMediaElementTrack().isReady` or the provider's `onReady` for that. CSS for `[data-waveform-state="loading"]` never applies to this player.
- CSS or tests written for the multitrack view now match this player too. `[data-track-row]`, `[data-track-kind]` and `[data-selected="true"]` match its one row, always (a rule that highlights the selected row highlights it permanently); `[data-waveform-state]` and `[data-waveform-state="ready"]` match its root from the first render (never `"loading"`), so a count of playlists on a page with both kinds of player goes up; `[data-track-id="media-element-track-0"]` matches three elements (the row, the track, the clip), was two (the row and the track when the peak data cannot be read).
- When the peak data cannot be read, everything but the waveform is still there and works over the empty row: the annotation boxes, the selection highlight, the playhead, and a click or a drag on the row.
- A layout that relied on the empty controls column for a left margin: give the element around the waveform that margin.
- A `renderPlayhead` or `getAnnotationBoxLabel` that reads something that changes without any of the things listed: read it with the hook for it (the playhead function may call hooks), or pass a new function when it changes.

**What renders when:** inside another provider, the track's row now follows an outer `SpectrogramProvider` (it renders when that provider's value changes; nothing drawn differs). A press, a release, play, pause, stop and the player becoming ready no longer render the track, its clip and its channels. The frame around them renders, and the parts that follow that state themselves: the playhead and the progress overlay on play, pause and stop. Per pointer move of a selection drag nothing changes.

## The view is composed from parts; the show and render props and the providers' `timescale` and `controls` are removed

**Packages:** `@waveform-playlist/browser`. Both providers.

What the view draws is no longer switched by props on `<Waveform>` and on the provider. Each thing that is drawn is a component, a **part**, and it is drawn because you render it inside a **root**:

```tsx
import {
  WaveformRoot,
  WaveformTimescale,
  WaveformLoopRegion,
  WaveformTrackControls,
  WaveformTracks,
  WaveformClipHeaders,
  WaveformFades,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  AnnotationList,
} from '@waveform-playlist/browser';

<WaveformRoot className="my-playlist">
  <WaveformTimescale renderTick={renderTick} />
  <WaveformLoopRegion />
  <WaveformTrackControls width={180} />
  <WaveformTracks gainScaled>
    <WaveformClipHeaders />
    <WaveformFades />
  </WaveformTracks>
  <WaveformAnnotationBoxes />
  <WaveformSelection />
  <WaveformPlayhead renderPlayhead={renderPlayhead} />
</WaveformRoot>
<AnnotationList />
```

| Part                       | Draws                                                                                                                         | Options                                                                                                                                                                                                      | Provider                                                                                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WaveformRoot`             | the frame: the scrolling area, and the places the parts go to                                                                 | `className`                                                                                                                                                                                                  | `WebAudioProvider`                                                                                                                                                                                |
| `MediaElementWaveformRoot` | the same for the MediaElement player                                                                                          | `className`                                                                                                                                                                                                  | `MediaElementProvider`                                                                                                                                                                            |
| `WaveformTimescale`        | the time ruler, in a strip above the tracks                                                                                   | `renderTick`                                                                                                                                                                                                 | either                                                                                                                                                                                            |
| `WaveformLoopRegion`       | the draggable loop region, in the same strip                                                                                  | none                                                                                                                                                                                                         | `WebAudioProvider`                                                                                                                                                                                |
| `WaveformTrackControls`    | the column of track controls, left of the scrolling area                                                                      | `width` (pixels, default 200); children: the panel of one track (see [track controls are composed from pieces](#track-controls-are-composed-from-pieces-bound-to-a-track-the-mixer-setters-take-a-track-id)) | `WebAudioProvider`                                                                                                                                                                                |
| `WaveformTracks`           | the track rows with their clips                                                                                               | `gainScaled`; children: the three below                                                                                                                                                                      | either                                                                                                                                                                                            |
| `WaveformClipHeaders`      | a header on every clip; inside a `ClipInteractionProvider` it is what a clip is dragged by, and the trim handles come with it | none                                                                                                                                                                                                         | either (under the MediaElement provider the header shows the track's `name`, or "Track" without one; nothing there supports dragging the clip, so leave clip interaction off above that provider) |
| `WaveformFades`            | each clip's fade-in and fade-out curves                                                                                       | none                                                                                                                                                                                                         | either                                                                                                                                                                                            |
| `WaveformRecordingPreview` | the take being recorded, in its track                                                                                         | `recordingState`                                                                                                                                                                                             | `WebAudioProvider`                                                                                                                                                                                |
| `WaveformAnnotationBoxes`  | the row of annotation boxes, with the drag of their edges                                                                     | `getLabel`, `height` (see [the annotation UI entry](#the-annotation-ui-is-two-parts-with-their-own-options-the-annotation-options-have-one-home-under-both-providers))                                       | either                                                                                                                                                                                            |
| `WaveformSelection`        | the highlighted selection                                                                                                     | none                                                                                                                                                                                                         | either                                                                                                                                                                                            |
| `WaveformPlayhead`         | the playhead                                                                                                                  | `renderPlayhead`                                                                                                                                                                                             | either                                                                                                                                                                                            |

Three compositions are ready-made. They take `className` and nothing else:

| Component                  | Is                                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<Waveform />`             | timescale, loop region, track controls (200 px), tracks, annotation boxes, selection, playhead; the annotation text list below when there are annotations |
| `<WaveformEditor />`       | `<Waveform />` with `<WaveformClipHeaders />` and `<WaveformFades />` in its tracks                                                                       |
| `<MediaElementWaveform />` | timescale, the track, annotation boxes, selection, playhead; the annotation text list below when there are annotations                                    |

For anything else (a part left out, an option on a part, a narrower column, your own element among the parts) write the composition yourself. The children of a root that are not parts are drawn in the scrolling tracks area, in the order you wrote them.

### Removed

| Removed                                                                                                                                                            | Was on                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `showClipHeaders`, `showFades`, `gainScaledWaveforms`, `trackReordering`, `onRemoveTrack`, `recordingState`, `renderTrackControls`, `renderTick`, `renderPlayhead` | `<Waveform>`                                                  |
| `renderPlayhead`, `showFades`                                                                                                                                      | `<MediaElementWaveform>`                                      |
| `timescale`, `controls`                                                                                                                                            | `<WebAudioProvider>`, `<MediaElementProvider>`                |
| `timeScaleHeight`, `controls`                                                                                                                                      | the values of `usePlaylistData()` and `useMediaElementData()` |
| `PlaylistVisualization`, `PlaylistVisualizationProps`                                                                                                              | exports                                                       |
| `MediaElementPlaylist`, `MediaElementPlaylistProps`                                                                                                                | exports                                                       |

A removed prop that is still passed is ignored (TypeScript reports it; plain JavaScript does not): no headers and so no drag handles for a leftover `showClipHeaders`, no close button for `onRemoveTrack`, the default panel for `renderTrackControls`, no grip for `trackReordering`, no preview for `recordingState`, the default playhead for `renderPlayhead`. The hooks that replace those two have neither field: a read of `controls` moved to `useAudioSettings()` with `sampleRate` is `undefined`, so `controls.show` throws a `TypeError`.

### Find and replace

Decide per `<Waveform>` (or `<MediaElementWaveform>`) from the props it has and from the two props of the provider above it.

**1. The provider.** Delete `timescale` and `controls` from `<WebAudioProvider>` and `<MediaElementProvider>`, and remember what they were.

**2. `<Waveform>` with none of the removed props**, under a provider that had `timescale` and `controls={{ show: true, width: 200 }}`: keep `<Waveform />`.

**3. `<Waveform showClipHeaders />` and nothing else removed**, under the same provider: `<WaveformEditor />`. It also draws fade curves for clips that have a `fadeIn` or `fadeOut`, which `<Waveform showClipHeaders />` did not (`showFades` was off). To keep them undrawn, use step 4 with `<WaveformClipHeaders />` alone.

**4. Every other `<Waveform>`:** write the composition. Start from this, which is what `<Waveform />` renders:

```tsx
<WaveformRoot className={className}>
  <WaveformTimescale />
  <WaveformLoopRegion />
  <WaveformTrackControls />
  <WaveformTracks />
  <WaveformAnnotationBoxes getLabel={getAnnotationBoxLabel} />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
<AnnotationList
  height={annotationTextHeight}
  actions={annotationControls}
  scrollActivePosition={scrollActivePosition}
  scrollActiveContainer={scrollActiveContainer}
>
  {renderAnnotationItem}
</AnnotationList>
```

then apply each row that matches. The annotation props of v16's `<Waveform>` map as shown (`annotationListConfig` has no replacement: the provider's options are used); the details are in [the annotation UI entry](#the-annotation-ui-is-two-parts-with-their-own-options-the-annotation-options-have-one-home-under-both-providers). Without annotations both annotation elements draw nothing (the list writes one development warning when there is no `<AnnotationProvider>`), so they can stay or go.

| Was                                                            | Becomes                                                                                                                                                                     |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the provider had no `timescale`                                | delete `<WaveformTimescale />` and `<WaveformLoopRegion />`                                                                                                                 |
| the provider had no `controls`, or `controls.show` was `false` | delete `<WaveformTrackControls />`                                                                                                                                          |
| `controls={{ show: true, width: N }}`, N not 200               | `<WaveformTrackControls width={N} />`                                                                                                                                       |
| `renderTick={f}`                                               | `<WaveformTimescale renderTick={f} />`                                                                                                                                      |
| `renderTrackControls={f}`                                      | the panel as children of `<WaveformTrackControls>`: step 3 of [the next entry](#track-controls-are-composed-from-pieces-bound-to-a-track-the-mixer-setters-take-a-track-id) |
| `onRemoveTrack={f}`                                            | `<WaveformTrackControls><DefaultTrackControls /><TrackRemoveButton onRemove={f} /></WaveformTrackControls>`; `f` gets the track id (step 2 of the next entry)               |
| `trackReordering`                                              | `<WaveformTrackControls><DefaultTrackControls /><TrackReorderGrip /></WaveformTrackControls>` (step 1 of the next entry)                                                    |
| `gainScaledWaveforms`                                          | `<WaveformTracks gainScaled>`                                                                                                                                               |
| `showClipHeaders`                                              | `<WaveformClipHeaders />` as a child of `<WaveformTracks>`                                                                                                                  |
| `showFades`                                                    | `<WaveformFades />` as a child of `<WaveformTracks>`                                                                                                                        |
| `showClipHeaders={flag}` (a variable)                          | `<WaveformTracks>{flag ? <WaveformClipHeaders /> : null}</WaveformTracks>`                                                                                                  |
| `renderPlayhead={f}`                                           | `<WaveformPlayhead renderPlayhead={f} />`                                                                                                                                   |
| `recordingState={state}`                                       | `<WaveformTracks>{state ? <WaveformRecordingPreview recordingState={state} /> : null}</WaveformTracks>`, **and** `useRecordingSession` (below)                              |
| `<PlaylistVisualization …props />`                             | the same composition without `<AnnotationList>`                                                                                                                             |

**5. `<MediaElementWaveform>`** with neither removed prop, under a provider that had `timescale`: keep it. Otherwise write the composition, which is what `<MediaElementWaveform />` renders:

```tsx
<MediaElementWaveformRoot className={className}>
  <WaveformTimescale />
  <WaveformTracks />
  <WaveformAnnotationBoxes getLabel={getAnnotationBoxLabel} />
  <WaveformSelection />
  <WaveformPlayhead />
</MediaElementWaveformRoot>
<AnnotationList
  height={annotationTextHeight}
  scrollActivePosition={scrollActivePosition}
  scrollActiveContainer={scrollActiveContainer}
>
  {renderAnnotationItem}
</AnnotationList>
```

| Was                                               | Becomes                                                                                                                                                                                                                                                        |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the provider had no `timescale`                   | delete `<WaveformTimescale />`                                                                                                                                                                                                                                 |
| `showFades`                                       | `<WaveformTracks><WaveformFades /></WaveformTracks>`                                                                                                                                                                                                           |
| `renderPlayhead={f}`                              | `<WaveformPlayhead renderPlayhead={f} />`                                                                                                                                                                                                                      |
| `<MediaElementPlaylist …props />`                 | the same composition without `<AnnotationList>`                                                                                                                                                                                                                |
| `editable`, `linkEndpoints`, `onAnnotationUpdate` | the provider's `annotationList={{ …, editable, linkEndpoints }}` and `annotationStore` (see the annotation UI entry and [the annotation store entry](#the-annotations-are-an-annotation-stores-annotationlistannotations-and-onannotationschange-are-removed)) |

The same holds for the two annotation elements here.

**6. A recording.** The view used to tell the provider that a take was running: for as long as `recordingState.isRecording` was true, the provider muted what the take's track already held, and kept playback running past the end of the audio (it now always does: [the timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)). `<WaveformRecordingPreview>` only draws the take. Call the hook in the component that calls `useIntegratedRecording` (it must be under `WebAudioProvider`):

```tsx
import { useRecordingSession } from '@waveform-playlist/browser';

const { isRecording, recordingTrackId } = useIntegratedRecording(/* … */);
useRecordingSession({ isRecording, trackId: recordingTrackId });
```

Without it a punch-in plays the old audio of the take's track under the take. The type of the `recordingState` prop is exported as `WaveformRecordingState`.

**7. `controls` and `timeScaleHeight`.** Search for them next to `usePlaylistData()`, `useMediaElementData()` and `useAudioSettings()` (also a destructuring: `const { sampleRate, controls } = usePlaylistData()`), and replace each read. No hook has them now: a read moved to `useAudioSettings()` is `undefined`, so `controls.show` throws at the moment the code runs, which may be inside an effect or a handler and not on first render.

- The width of the controls column is the `width` you gave `<WaveformTrackControls>` (200 without one). Code that needs the number (scroll arithmetic, a layout beside the playlist) keeps it in a constant and passes the same constant to the part:

  ```tsx
  const TRACK_CONTROLS_WIDTH = 200;

  <WaveformTrackControls width={TRACK_CONTROLS_WIDTH} />;
  // was: const controlWidth = controls.show ? controls.width : 0;
  const controlWidth = TRACK_CONTROLS_WIDTH;
  ```

- The ruler's strip is 30 px tall when a root has a `<WaveformTimescale>` or a `<WaveformLoopRegion>`, and absent otherwise.

### Where a part must be

The root recognises a part by the type of the element, and so does `<WaveformTracks>` for its three children. Therefore:

- A part must be a child of its root, or of a fragment in it. A part **wrapped in your own component** is not recognised: a wrapped `<WaveformTimescale>` or `<WaveformTrackControls>` is drawn in the tracks area, a wrapped `<WaveformClipHeaders>` does nothing. Wrap the whole root in your component, not a part.
- `<WaveformClipHeaders>`, `<WaveformFades>` and `<WaveformRecordingPreview>` are children of `<WaveformTracks>` and draw nothing anywhere else. `<WaveformTracks>` renders no other child.
- One `<WaveformTracks>` per root, and it must be the root's own child (not wrapped): the root reads the clip headers from it for the row heights, and the recording preview for the length of the timeline during a take. Text among its children is dropped without a warning.
- `<WaveformTrackControls width>` must be a positive number: with `0`, a negative number or `NaN` no column is drawn. One `<WaveformTrackControls>` per root: a second one draws a second panel for every track in the same column.
- Each root throws under the other provider (`useEditorControls needs WebAudioProvider, …` for `<WaveformRoot>`, `useMediaElementTrack needs MediaElementProvider, …` for `<MediaElementWaveformRoot>`).
- `<WaveformLoopRegion>`, `<WaveformTrackControls>` and `<WaveformRecordingPreview>` need `WebAudioProvider` (`<WaveformAnnotationBoxes>` works under either). Under `MediaElementProvider` the loop region throws (`useLoop needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it`); the track controls draw nothing as a child of the root, and throw the same kind of message when they are wrapped in a component and so rendered among the tracks; the recording preview throws once a take runs into the player's track.
- `<WaveformTimescale>`, `<WaveformTracks>`, `<WaveformLoopRegion>`, `<WaveformTrackControls>` and `<WaveformAnnotationBoxes>` throw outside a root (`The timescale must be rendered inside the waveform root`). `<WaveformSelection>` and `<WaveformPlayhead>` draw wherever they are rendered under a provider; they are positioned for the tracks area.
- Switching a part on and off: write `{flag ? <Part /> : null}` (or `flag && <Part />`). The parts after it then keep their state. A list whose length changes (`parts.filter(Boolean)`) remounts the parts after the one that went, unless they have keys.
- Two roots under one provider both draw the playlist, each with its own playhead and selection drag; both follow playback, and a zoom keeps each anchored on its own ([the scroll entry](#every-view-under-a-provider-follows-playback-scrollcontainerref-and-setscrollcontainer-are-replaced-by-getscrollcontainers-and-registerscrollcontainer)).

In development a part that is not where it can work says so once in the console (`[waveform-playlist] <WaveformTimescale> is drawn among the tracks…`). It does not throw.

### What changes on screen

| Case                                                                                                                                                                                                                                                    | Before                                                                                                                        | Now                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<Waveform />` under a provider without `timescale`                                                                                                                                                                                                     | no ruler                                                                                                                      | a ruler (and the loop region in its strip while looping is on)                                                                                                                                                   |
| `<Waveform />` under a provider without `controls`, or with `show: false`                                                                                                                                                                               | no controls column                                                                                                            | a 200 px controls column                                                                                                                                                                                         |
| `<Waveform />` under a provider with `controls.width` other than 200                                                                                                                                                                                    | a column of that width                                                                                                        | 200 px                                                                                                                                                                                                           |
| `<MediaElementWaveform />` under a provider without `timescale`                                                                                                                                                                                         | no ruler                                                                                                                      | a ruler                                                                                                                                                                                                          |
| `<WaveformEditor />` where `<Waveform showClipHeaders />` was, with clips that have fades                                                                                                                                                               | no fade curves                                                                                                                | the fade curves are drawn                                                                                                                                                                                        |
| `useWaveformViewInfo()` of `@waveform-playlist/ui-components`, read inside a root: `controls` (removed in [the view options entry](#the-options-that-only-affect-how-a-view-draws-are-waveformviewoptions-they-leave-the-providers)), `timeScaleHeight` | what the provider's `controls` and `timescale` props said                                                                     | worked out from the parts: `{ show: true, width }` of the controls part, or `{ show: false, width: 0 }` without one or with a width that is not positive (always under the MediaElement provider), and 30 or 0   |
| A composition with `<WaveformLoopRegion />` and no `<WaveformTimescale />`                                                                                                                                                                              | (not possible)                                                                                                                | the 30 px strip is there for the loop region alone                                                                                                                                                               |
| `<WaveformTimescale>` switched off and on beside a `<WaveformLoopRegion>`                                                                                                                                                                               | (not possible)                                                                                                                | the loop region stays mounted                                                                                                                                                                                    |
| A take being recorded, without `useRecordingSession`                                                                                                                                                                                                    | the take's track was muted for the take, and playback ran past the end of the audio                                           | the take's track is not muted. Playback runs past the end of the audio with or without the hook ([the timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)) |
| A fade written inline on a MediaElement `track` that is built on every render                                                                                                                                                                           | the player was disposed and created again on every render of the provider's parent (playback stopped, the media loaded again) | compared by value: nothing happens while `duration` and `type` are the same                                                                                                                                      |
| A render of the component that renders `<Waveform />`, `<WaveformEditor />` or `<MediaElementWaveform />`                                                                                                                                               | rendered the tracks part (not its rows)                                                                                       | does not: the composition hands the root the same elements each time                                                                                                                                             |

### What to check after the replacement

- Every page that had no ruler or no controls column and still renders `<Waveform />` or `<MediaElementWaveform />`: it has them now.
- A recording: mute state of the take's track during a take.
- Code that wrapped `<Waveform>` to add its own props for the removed ones: it can render the composition directly.

## Track controls are composed from pieces bound to a track; the mixer setters take a track id

**Packages:** `@waveform-playlist/browser`. `WebAudioProvider` only.

The control panel of a track is no longer described by props of `<Waveform>` and `<PlaylistVisualization>` (`renderTrackControls`, `onRemoveTrack`, `trackReordering` in v16). The **children** of the part are the panel of ONE track. The part renders them once per track, each copy inside that track's context, and a component in the panel reads its track with `useTrack()`. The built-in pieces do that already and take no prop for the track:

```tsx
import {
  WaveformTrackControls,
  DefaultTrackControls,
  TrackRemoveButton,
  TrackReorderGrip,
} from '@waveform-playlist/browser';

// The default panel, with a remove button and a reorder grip
<WaveformTrackControls width={200}>
  <DefaultTrackControls />
  <TrackRemoveButton onRemove={removeTrack} />
  <TrackReorderGrip />
</WaveformTrackControls>;
```

`<WaveformTrackControls />` without children draws `<DefaultTrackControls />`. Its props are `width` and `children`.

At the same time the four mixer setters (on `useEditorControls()`; they were on `usePlaylistControls()`) take a track **id** where they took an index, and the mixer state (mute, solo, volume, pan) is kept by track id: it is the arrangement's mix (see [`WebAudioProvider` takes an `arrangement`](#webaudioprovider-takes-an-arrangement-tracks-ontrackschange-and-deferenginerebuild-are-removed)).

### New exports

| Export                                        | Is                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useTrack()`                                  | the track whose panel the calling component is part of: `id`, `kind`, `index`, `name`, `muted`, `soloed`, `volume`, `pan`, `renderMode`, `isSelected`, `isFirst`, `isLast`, `hasSpectrogram`, `isRecording`, and the actions `setMuted`, `setSoloed`, `setVolume`, `setPan`, `select`, `moveUp`, `moveDown`, `setRenderMode`, `openSpectrogramSettings`. Type: `TrackContextValue` |
| `<DefaultTrackControls>`                      | the default panel: name, track menu, mute, solo, volume, pan. Its `children` are drawn inside the panel, below the pan slider. Type: `DefaultTrackControlsProps`                                                                                                                                                                                                                   |
| `<TrackName />`                               | the track's name on one line                                                                                                                                                                                                                                                                                                                                                       |
| `<TrackMuteButton />`, `<TrackSoloButton />`  | the two toggle buttons                                                                                                                                                                                                                                                                                                                                                             |
| `<TrackVolumeSlider />`, `<TrackPanSlider />` | the two sliders (0 to 1, and -1 to 1)                                                                                                                                                                                                                                                                                                                                              |
| `<TrackMenuButton />`                         | the track menu (render mode, spectrogram settings); draws nothing without a `SpectrogramProvider` and nothing for a MIDI track                                                                                                                                                                                                                                                     |
| `<TrackRemoveButton onRemove>`                | a close button at the top left of the track's slot. Type: `TrackRemoveButtonProps`                                                                                                                                                                                                                                                                                                 |
| `<TrackReorderGrip />`                        | a drag grip with move-up and move-down buttons at the right edge of the slot                                                                                                                                                                                                                                                                                                       |
| `useTrackReorderHandle()`                     | `{ handleRef, isDragSource }` for a drag grip of your own. Type: `TrackReorderHandle`                                                                                                                                                                                                                                                                                              |

All of them work only among the children of `<WaveformTrackControls>`.

### Removed

| Removed                                                                                                                                     | Replacement                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `renderTrackControls` prop of `<Waveform>`                                                                                                  | the panel as children of `<WaveformTrackControls>`; a component in it calls `useTrack()`                                         |
| `onRemoveTrack` prop of `<Waveform>`                                                                                                        | `<TrackRemoveButton onRemove={f} />` among the children. `f` gets the track **id**, not the index                                |
| `trackReordering` prop of `<Waveform>`                                                                                                      | `<TrackReorderGrip />` among the children                                                                                        |
| `SortableTrackControls`, `SortableTrackControlsProps`, `SortableTrackControlsRenderProps`                                                   | `<TrackReorderGrip />`, or `useTrackReorderHandle()` for your own grip element                                                   |
| `setTrackMute(trackIndex, muted)`, `setTrackSolo(trackIndex, soloed)`, `setTrackVolume(trackIndex, volume)`, `setTrackPan(trackIndex, pan)` | the same names with a track id: `setTrackMute(trackId, muted)` and so on; inside a panel, `useTrack().setMuted(muted)` and so on |

Nothing throws for a removed name. A removed prop that is still passed in plain JavaScript is ignored: the default panel is drawn, with no remove button and no grip. A setter called with an index does nothing (see the behaviour table). An import of `SortableTrackControls` is `undefined` (or fails when the module is linked, in native ES modules). TypeScript reports all of them.

### Find and replace

**Find:** `renderTrackControls`, `onRemoveTrack`, `trackReordering`, `SortableTrackControls`, `setTrackMute(`, `setTrackSolo(`, `setTrackVolume(`, `setTrackPan(`, `trackStates`, `trackReorderEpoch`.

**1. `trackReordering`**

```tsx
// Before
<Waveform trackReordering />

// After (in a composition of the view: see the view entry above)
<WaveformTrackControls>
  <DefaultTrackControls />
  <TrackReorderGrip />
</WaveformTrackControls>
```

The move buttons work with no other setup. Dragging by the grip needs a `ClipInteractionProvider` above the view, as before.

**2. `onRemoveTrack`**

```tsx
// Before: the callback got the index
const removeTrack = useCallback((trackIndex: number) => {
  setTracks((prev) => prev.filter((_, i) => i !== trackIndex));
}, []);

<Waveform onRemoveTrack={removeTrack} />;

// After: the callback gets the id
const removeTrack = useCallback(
  (trackId: string) => arrangement.removeTrack(trackId),
  [arrangement]
);

<WaveformTrackControls>
  <DefaultTrackControls />
  <TrackRemoveButton onRemove={removeTrack} />
</WaveformTrackControls>;
```

**3. A `renderTrackControls` panel**

```tsx
// Before
import { Button, ButtonGroup, Controls, Header } from '@waveform-playlist/ui-components';

function MyTrackPanel({ trackIndex }: { trackIndex: number }) {
  const { trackStates } = usePlaylistData();
  const { setTrackMute, setTrackVolume } = usePlaylistControls();
  const state = trackStates[trackIndex];
  if (!state) return null;
  return (
    <Controls>
      <Header>{state.name || `Track ${trackIndex + 1}`}</Header>
      <ButtonGroup>
        <Button onClick={() => setTrackMute(trackIndex, !state.muted)}>
          {state.muted ? 'Unmute' : 'Mute'}
        </Button>
      </ButtonGroup>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={state.volume}
        onChange={(e) => setTrackVolume(trackIndex, parseFloat(e.target.value))}
      />
    </Controls>
  );
}

<Waveform renderTrackControls={(trackIndex) => <MyTrackPanel trackIndex={trackIndex} />} />;
```

```tsx
// After
import { WaveformTrackControls, useTrack } from '@waveform-playlist/browser';
import { Button, ButtonGroup, Controls, Header } from '@waveform-playlist/ui-components';

function MyTrackPanel() {
  const { name, muted, volume, isRecording, setMuted, setVolume } = useTrack();
  return (
    <Controls>
      <Header>{name}</Header>
      <ButtonGroup>
        <Button disabled={isRecording} onClick={() => setMuted(!muted)}>
          {muted ? 'Unmute' : 'Mute'}
        </Button>
      </ButtonGroup>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={volume}
        onChange={(e) => setVolume(parseFloat(e.target.value))}
      />
    </Controls>
  );
}

<WaveformTrackControls width={180}>
  <MyTrackPanel />
</WaveformTrackControls>;
```

`useTrack()` always returns a value: `name` is "Track N" (N is the position, from 1) for a track without a name (from v18 `Untitled`: see [A track with an empty name is `Untitled`, not `Track N`](#a-track-with-an-empty-name-is-untitled-not-track-n)). While a track's audio is still loading, its panel is drawn and works: the values are the arrangement's mix for the track and a value set then is kept, so a panel needs no loading case (the `if (!state) return null` of the "Before" goes). While a take is recorded onto the track, `isRecording` is true: the built-in mute button is unavailable then (`aria-disabled="true"`), and a mute control of your own can do the same. The props a panel took from the closure of `renderTrackControls` (a callback, a manager object) are props of the element among the children now; keep them stable (see the behaviour table).

Where the panel was the default one rebuilt by hand with one change, compose it from the pieces:

```tsx
import {
  WaveformTrackControls,
  TrackName,
  TrackMuteButton,
  TrackSoloButton,
  TrackVolumeSlider,
} from '@waveform-playlist/browser';
import { ButtonGroup, Controls, Header } from '@waveform-playlist/ui-components';

// The default panel without the pan slider
<WaveformTrackControls>
  <Controls>
    <Header style={{ justifyContent: 'center' }}>
      <TrackName />
    </Header>
    <ButtonGroup>
      <TrackMuteButton />
      <TrackSoloButton />
    </ButtonGroup>
    <TrackVolumeSlider />
  </Controls>
</WaveformTrackControls>;
```

**4. The default panel plus one control of your own**

```tsx
// Before: the whole default panel copied into renderTrackControls, with one more element

// After
function TrackColorDot() {
  const { id } = useTrack();
  return <span className="track-dot" data-track={id} />;
}

<WaveformTrackControls>
  <DefaultTrackControls>
    <TrackColorDot />
  </DefaultTrackControls>
</WaveformTrackControls>;
```

The children of `<DefaultTrackControls>` are drawn inside the panel, below the pan slider. An element written BESIDE `<DefaultTrackControls />` is outside the panel, and the panel fills the slot, so that element is below the visible area unless it positions itself (`position: absolute`), as `<TrackRemoveButton>` and `<TrackReorderGrip>` do.

**5. A mixer setter called outside a panel**

```tsx
// Before
const { setTrackMute, setTrackVolume } = usePlaylistControls();
setTrackMute(0, true);
tracks.forEach((_, i) => setTrackVolume(i, 0.8));

// After
const { tracks } = useTimeline();
const { setTrackMute, setTrackVolume } = useEditorControls();
setTrackMute(tracks[0].id, true);
tracks.forEach((track) => setTrackVolume(track.id, 0.8));
```

Replace every `setTrackMute(i, v)`, `setTrackSolo(i, v)`, `setTrackVolume(i, v)` and `setTrackPan(i, v)` with the id of that track, `tracks[i].id`, with `tracks` from `useTimeline()` (or `useArrangementTracks(arrangement)`). `useMixer().trackStates` stays an array in the order of `tracks`, so `trackStates[i]` still belongs to `tracks[i]`.

**6. `SortableTrackControls`**

```tsx
// Before
function MyPanel({ trackIndex }: { trackIndex: number }) {
  const { tracks, trackReorderEpoch } = usePlaylistData();
  const track = tracks[trackIndex];
  return (
    <SortableTrackControls
      key={`${track.id}-${trackReorderEpoch}`}
      trackId={track.id}
      index={trackIndex}
    >
      {({ ref, handleRef, isDragSource }) => (
        <div ref={ref} style={{ opacity: isDragSource ? 0.9 : 1 }}>
          <button ref={handleRef} aria-label="Drag to reorder">
            ⠿
          </button>
          {/* the rest of the panel */}
        </div>
      )}
    </SortableTrackControls>
  );
}

// After, with the built-in grip
<WaveformTrackControls>
  <MyPanel />
  <TrackReorderGrip />
</WaveformTrackControls>;

// After, with your own grip element
function MyGrip() {
  const { handleRef, isDragSource } = useTrackReorderHandle();
  return (
    <button
      ref={handleRef}
      aria-label="Drag to reorder"
      onClick={(e) => e.stopPropagation()}
      style={{ opacity: isDragSource ? 0.6 : 1 }}
    >
      ⠿
    </button>
  );
}

<WaveformTrackControls>
  <MyPanel />
  <MyGrip />
</WaveformTrackControls>;
```

There is no `ref` for the item any more: the element that moves is the slot the part draws around the panel, not an element of yours, and the part draws it lifted (opaque, with a shadow) while it is dragged. Delete the `key` with `trackReorderEpoch`: the part keys its slots itself, and it did so before as well, so that key was never needed (and `trackReorderEpoch` is removed: [its entry](#trackreorderepoch-and-bumptrackreorderepoch-are-removed-a-reorder-drag-keeps-the-track-panels-mounted)). Call `useTrackReorderHandle()` once per panel (so not together with `<TrackReorderGrip />`). In the example `MyGrip` is written beside `MyPanel`: when the panel fills the slot (`height: 100%`), a grip beside it is below the visible area unless it positions itself (`position: absolute`, as `<TrackReorderGrip />` does) or is rendered inside the panel. For move buttons of your own use `useTrack().moveUp()` and `.moveDown()` with `isFirst` and `isLast`. The `disabled` prop has no replacement: leave the grip out.

### Behaviour

| Case                                                                                                                | Before                                                                                                                                                                                                                                                                             | Now                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderTrackControls`, `onRemoveTrack` or `trackReordering` left on `<Waveform>` in plain JavaScript                | the custom panel, a close button, a grip                                                                                                                                                                                                                                           | ignored: the default panel, no remove button, no grip                                                                                                                                                                                                                                                                                                                                                       |
| `setTrackMute(0, true)` (an index; the same for the other three)                                                    | muted the first track                                                                                                                                                                                                                                                              | does nothing. In development each of the four setters warns once in the console (`[waveform-playlist] setTrackMute() takes a track id…`). A string that is no track's id is ignored without a warning                                                                                                                                                                                                       |
| A track is removed, or one is added in front of the others (the number of tracks changes and the provider rebuilds) | the panels showed every remaining track back at the `muted`, `soloed`, `volume` and `pan` of its `ClipTrack`, and the rebuilt engine took its values from the old list by position, so a track could sound with a neighbour's values (read from the code, not reproduced as audio) | the other tracks keep what the user set                                                                                                                                                                                                                                                                                                                                                                     |
| The list is replaced by one of the same length with other tracks, or the same tracks in another order               | state stayed at its position                                                                                                                                                                                                                                                       | a track keeps its mixer state for as long as its id is in `tracks`; a new id starts from the fields of its `ClipTrack`                                                                                                                                                                                                                                                                                      |
| `useMixer().trackStates` while tracks are loading                                                                   | filled by position: shorter than `tracks`                                                                                                                                                                                                                                          | one entry per track of the arrangement, in the order of `tracks`, from the moment the track enters it: `trackStates.length` equals `tracks.length`, and no entry is `undefined`                                                                                                                                                                                                                             |
| The identity of the `trackStates` array                                                                             | a new array with new state objects whenever the provider loaded `tracks` again                                                                                                                                                                                                     | the same array while no entry changed: a trim or another clip edit does not change it, and a mute changes the object of that track only                                                                                                                                                                                                                                                                     |
| A click in a panel of your own                                                                                      | selected nothing (only the default panel selected its track)                                                                                                                                                                                                                       | a click anywhere in a track's slot selects the track. `<TrackRemoveButton>`, the button of `<TrackMenuButton>` and the grip and buttons of `<TrackReorderGrip>` do not select. A render-mode choice in the open track menu selects the track, as it did in the default panel                                                                                                                                |
| The remove callback                                                                                                 | `onRemoveTrack(trackIndex)`                                                                                                                                                                                                                                                        | `onRemove(trackId)`                                                                                                                                                                                                                                                                                                                                                                                         |
| The element a reorder drag moves                                                                                    | the element you gave `ref` from `SortableTrackControls`                                                                                                                                                                                                                            | the slot the part draws; your grip only starts the drag                                                                                                                                                                                                                                                                                                                                                     |
| Children written inline                                                                                             | (the equivalent: an unstable `renderTrackControls` or `onRemoveTrack` rendered every panel on each render of your component)                                                                                                                                                       | the part compares the children with the previous ones (element types, keys and props, `children` recursively, `style` one level deep) and keeps the previous ones while they are equal, so inline children cost nothing while their props are stable. A function or an object written inline as a prop (other than `style`) makes every panel render on each render of the component that composes the view |
| `useTrack()` outside the children of `<WaveformTrackControls>`                                                      | (new)                                                                                                                                                                                                                                                                              | throws `useTrack must be used within <WaveformTrackControls>…`. For a mixer strip elsewhere on the page use `useMixer()` and the id setters of `useEditorControls()`. Under `MediaElementProvider` those two throw as well: it has one track and no mixer                                                                                                                                                   |
| A track whose audio is still loading                                                                                | the default panel's controls were disabled                                                                                                                                                                                                                                         | the panel works: the values are the arrangement's mix for the track, a value set then is kept, and every piece is enabled. While a take is recorded onto a track its mute button is unavailable, `aria-disabled="true"` (`useTrack().isRecording`)                                                                                                                                                          |
| `<DefaultTrackControls>`                                                                                            | drew the close button and the grip itself, from props of the part                                                                                                                                                                                                                  | has neither. `<TrackRemoveButton>` places itself at the top left of the slot and `<TrackReorderGrip>` at its right edge; the default panel makes room for the grip on both sides (CSS `:has()`)                                                                                                                                                                                                             |
| The size of a custom panel                                                                                          | the slot, as now                                                                                                                                                                                                                                                                   | the slot is as wide as the column (`width` of the part) and as tall as the track's row, with `overflow: hidden`. Fill it with `height: 100%`; do not compute the row height                                                                                                                                                                                                                                 |
| Selecting a track                                                                                                   | changed the background of the two slots concerned without rendering their default panels, and called `renderTrackControls` for every track                                                                                                                                         | renders the pieces of the two panels concerned (the one that stops being selected and the one that becomes selected): `isSelected` is in the value of `useTrack()`                                                                                                                                                                                                                                          |
| A mute, solo, volume or pan change                                                                                  | called `renderTrackControls` for every track                                                                                                                                                                                                                                       | renders the components of that track's panel that call `useTrack()`                                                                                                                                                                                                                                                                                                                                         |
| `exportWav` (`useExportWav`) while audio is still loading                                                           | failed with a `TypeError` (the track had no state)                                                                                                                                                                                                                                 | renders the loaded clips, each track with its mix from `trackStates`                                                                                                                                                                                                                                                                                                                                        |
| Children that are `false`, `0` or `''` (`{flag && <Panel />}` with a false flag)                                    | (new)                                                                                                                                                                                                                                                                              | empty panels. Only `null` and `undefined` mean "the default panel": write `{flag ? <Panel /> : undefined}`                                                                                                                                                                                                                                                                                                  |
| Two reorder handles in one panel (two `<TrackReorderGrip />`, or the grip and `useTrackReorderHandle()`)            | (new)                                                                                                                                                                                                                                                                              | both register the track as the same sortable item; a warning in the console in development. Render one                                                                                                                                                                                                                                                                                                      |
| `<TrackReorderGrip />` as a child of `<DefaultTrackControls>`, or alone inside an element of yours                  | (new)                                                                                                                                                                                                                                                                              | the default panel makes room for the grip only when the two are siblings; elsewhere the grip lies over the sliders                                                                                                                                                                                                                                                                                          |
| A browser without CSS `:has()`                                                                                      | the room for the grip was an inline style                                                                                                                                                                                                                                          | no room is made: the grip lies over the edges of the sliders                                                                                                                                                                                                                                                                                                                                                |
| `<TrackRemoveButton>` without `onRemove`, in plain JavaScript                                                       | (the close button was drawn only with `onRemoveTrack`)                                                                                                                                                                                                                             | the button is drawn and a click throws                                                                                                                                                                                                                                                                                                                                                                      |
| Markup of the default panel                                                                                         | the close button was inside the panel's `<header>`, the reorder rail inside the panel, and the panel handled the click that selects                                                                                                                                                | every slot has a `div` (`[data-track-controls]`) around the panel (before, only with `trackReordering`, and without the attribute); the remove button and the grip are siblings of the panel inside it; the slot handles the click. A selector such as `header button[title="Remove track"]` no longer matches                                                                                              |
| A reorder (`reorderTrack`, the move buttons, a drag)                                                                | the mixer states followed the provider's `tracks`                                                                                                                                                                                                                                  | an undo step of the arrangement; each track keeps its mix                                                                                                                                                                                                                                                                                                                                                   |
| A track given again (`arrangement.setTracks`, `updateTrack`) with other `muted`, `soloed`, `volume` or `pan` fields | the fields were applied (every state was re-created)                                                                                                                                                                                                                               | the mix of a known id stays: the fields are only the values a track enters with. Set them with the setters                                                                                                                                                                                                                                                                                                  |
| Tracks re-created with new ids on each change (`createTrack()` and `audioTrack()` make an id)                       | a list of the same length kept the mixer state by position                                                                                                                                                                                                                         | a new id starts from its own fields: keep the ids of tracks that are the same track                                                                                                                                                                                                                                                                                                                         |
| A track removed and added again while its removal can still be undone                                               | (by position)                                                                                                                                                                                                                                                                      | gets the mix it had                                                                                                                                                                                                                                                                                                                                                                                         |
| Two tracks with the same id                                                                                         | two states, by position                                                                                                                                                                                                                                                            | refused: the arrangement throws at the call that offered them                                                                                                                                                                                                                                                                                                                                               |

### `trackStates` is complete from the start

In v16 `trackStates` was filled by position while tracks loaded, so it could be shorter than `tracks`. It now has one entry per track from the moment the track enters the arrangement. Code that waited for `trackStates.length === tracks.length` to know that loading had finished is always true now: read `useArrangementSources(arrangement).isLoading` (or `pendingCount`) for the audio, or `useTimeline().isReady` for the first ready.

```tsx
// Before
const loadingDone = trackStates.length === tracks.length;

// After
const { isLoading } = useArrangementSources(useArrangement());
const loadingDone = !isLoading;
```

### New attributes

| Attribute                          | On                                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `data-track-controls="<track id>"` | the element inside each track's slot that holds the panel (a reorder drag moves the slot around it) |
| `data-track-name`                  | the element of `<TrackName />`                                                                      |
| `data-track-reorder-grip`          | the element around the grip and buttons of `<TrackReorderGrip />`                                   |

### What to check after the replacement

- Every remove callback: it gets an id. One that still filters by index (`i !== trackIndex`) removes nothing.
- Every call of the four setters outside a panel, in plain JavaScript: watch the console in development for the one-time warning.
- A saved session that restores mixer values by position: map positions to ids first (`tracks[i].id`).
- Removing a track with other tracks muted or turned down: they stay as they are.
- Tracks built again on every change: keep their ids, or the mixer starts over for them.
- CSS or test selectors that reached the remove button or the reorder rail through the panel's markup.
- A custom panel: click on its background and see the track become selected. A control of yours that must not select calls `event.stopPropagation()` in its click handler.

## `trackReorderEpoch` and `bumpTrackReorderEpoch` are removed; a reorder drag keeps the track panels mounted

**Package:** `@waveform-playlist/browser`. `WebAudioProvider` only.

A track-reorder drag no longer remounts the control panels when it ends. Until now `onDragEnd` bumped a counter, `trackReorderEpoch`, and the controls column keyed every panel with it, so each reorder drag mounted every panel again. That remount worked around dnd-kit moving a panel's element into the neighbouring slot during the drag. The slot itself is now what dnd-kit moves, which React can follow, so the counter and the call that bumped it are removed. React state inside a panel (`useState`, refs) now survives a reorder drag, as it already survived a reorder by the move buttons. Focus, though, is not kept: in Chromium, pressing the grip moves focus to it, and a drag that passes another track leaves focus on the page's body.

**Find:** `trackReorderEpoch`, `bumpTrackReorderEpoch`.

**Replace with:** nothing. Delete a `key` or a dependency built from `trackReorderEpoch`, and a call to `bumpTrackReorderEpoch()`.

```tsx
// Before (16.x)
const { trackReorderEpoch } = usePlaylistData();
const { reorderTrack, bumpTrackReorderEpoch } = usePlaylistControls();
// … in a drag integration of your own:
reorderTrack(trackId, toIndex);
bumpTrackReorderEpoch();
// … and a panel keyed with it:
<MyPanel key={`${track.id}-${trackReorderEpoch}`} />;

// After
const { reorderTrack } = useEditorControls();
reorderTrack(trackId, toIndex);
<MyPanel key={track.id} />;
```

From 16.x, the hooks in the "Before" code are removed too (`usePlaylistData()`: see [one hook per group of fields](#useplaylistdata-useplayliststate-and-useplaybackanimation-are-replaced-by-one-hook-per-group-of-fields); `usePlaylistControls()`: see [one set of hooks and controls for both providers](#one-set-of-hooks-and-controls-for-both-providers)), so the code fails there first. Read from this major's hooks, a leftover `useTrackReorderPreview().trackReorderEpoch` is `undefined` (a key such as `` `${id}-undefined` `` still works), and a leftover call of `bumpTrackReorderEpoch` from `useEditorControls()` throws a `TypeError` ("… is not a function"). TypeScript reports both.

While a track is dragged, dnd-kit's `popover` attribute, `data-dnd-dragging` and its `--dnd-*` inline styles are on the slot around `[data-track-controls]`, not on that element. The slot draws the lifted look (opaque, with a shadow) itself, and lands in its place as soon as the track is dropped, where it used to hang at the pointer for about a quarter of a second.

## The annotation UI is two parts with their own options; the annotation options have one home under both providers

**Packages:** `@waveform-playlist/browser` (major), `@waveform-playlist/annotations` and `@waveform-playlist/ui-components` (additions). Both providers.

It covers the annotation props of v16's `<Waveform>` and `<MediaElementWaveform>`, `PlaylistAnnotationList`, `MediaElementAnnotationList` (with their `controls`, `annotationListConfig` and `renderAnnotationItem` props) and `onAnnotationUpdate`. The view entry above lists the parts; this one says where the annotation options went.

The annotation options no longer sit on the ready-made views. There are two components, the same under `WebAudioProvider` and `MediaElementProvider`, and each takes its own options:

```tsx
import {
  WaveformRoot,
  WaveformTimescale,
  WaveformTracks,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  AnnotationList,
} from '@waveform-playlist/browser';
import type { AnnotationData } from '@waveform-playlist/core';

// Defined outside the component: a new function renders every box or row.
const boxLabel = (annotation: AnnotationData, index: number) => String(index + 1);

<WaveformRoot>
  <WaveformTimescale />
  <WaveformTracks />
  <WaveformAnnotationBoxes getLabel={boxLabel} height={30} />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>;

{
  /* anywhere under the provider: below the view, in a sidebar, more than once */
}
<AnnotationList height={300} actions={annotationActions} scrollActivePosition="center" />;
```

Whether annotations can be edited, whether a dragged edge takes its neighbour along, and whether playback runs on past the end of an annotation are **provider state under both providers**. They start from the provider's `annotationList` prop and follow it; `useAnnotationOptions()` reads them; three setters of `usePlaybackControls()` and the three checkboxes change them (the checkboxes are imported from `@waveform-playlist/annotations`: [One owner per exported name](#one-owner-per-exported-name-the-annotation-controls-move-to-the-annotations-package-re-exports-and-unused-exports-are-removed)).

The row of boxes wires the drag of its edges itself. `<Waveform />`, `<WaveformEditor />` and `<MediaElementWaveform />` take `className` only.

### New exports

| Export                                                              | Is                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<WaveformAnnotationBoxes>`                                         | the row of annotation boxes, a part of `WaveformRoot` and of `MediaElementWaveformRoot`. Props: `getLabel` (the label of a box; default: the annotation's id), `height` (pixels; default 30). It owns the `DragDropProvider` for its edges. It serves both providers. Type: `WaveformAnnotationBoxesProps`                                                                                                                                                         |
| `<AnnotationList>`                                                  | the annotation text list, anywhere under either provider. Props: `height` (pixels; without it at most 200), `actions` (buttons on each row while editable), `scrollActivePosition` (`'center'` by default, `'start'`, `'end'`, `'nearest'`, or `'none'` for a list that scrolls to neither the selected row nor the playing one), `scrollActiveContainer` (`'nearest'` by default, or `'all'`), and a function child that draws a row. Type: `AnnotationListProps` |
| `useAnnotationOptions()`                                            | `{ editable, linkEndpoints, continuousPlay }`. Both providers. Type: `AnnotationOptionsContextValue`                                                                                                                                                                                                                                                                                                                                                               |
| `usePlaybackControls().setAnnotationsEditable`, `.setLinkEndpoints` | next to `setContinuousPlay`, under both providers                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `usePlaybackControls().playAnnotation(annotation)`                  | what a click on a box or a list row does: the annotation becomes the selected one and plays from its start, to its end when continuous play is off. For a box or a row of your own. Both providers                                                                                                                                                                                                                                                                 |
| `AnnotationListProp`                                                | the type of the `annotationList` prop of both providers: `{ editable?, linkEndpoints?, isContinuousPlay? }` (the annotations are the provider's `annotationStore`: [the annotation store entry](#the-annotations-are-an-annotation-stores-annotationlistannotations-and-onannotationschange-are-removed))                                                                                                                                                          |
| theme key `annotationTextItemActiveColor`                           | the edge, tint and glow of the active row of the list, and the list's focus rings. Default `#ff9800` in both themes (the value that was fixed)                                                                                                                                                                                                                                                                                                                     |

### Removed

| Removed                                                                                                                                                          | Use                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<Waveform>` / `<WaveformEditor>` props `annotationTextHeight`, `annotationControls`, `renderAnnotationItem`, `scrollActivePosition`, `scrollActiveContainer`    | compose the view; `height`, `actions`, the function child and the two scroll props of `<AnnotationList>`                                                                                                           |
| `<Waveform>` / `<WaveformEditor>` / `<MediaElementWaveform>` prop `getAnnotationBoxLabel`                                                                        | `<WaveformAnnotationBoxes getLabel>`                                                                                                                                                                               |
| `annotationListConfig` (`<Waveform>`, `<WaveformEditor>`, the two list components)                                                                               | nothing: an action's fourth argument is always the provider's `{ linkEndpoints, continuousPlay }`                                                                                                                  |
| `<MediaElementWaveform>` props `annotationTextHeight`, `renderAnnotationItem`, `scrollActivePosition`, `scrollActiveContainer`                                   | compose the view; the props of `<AnnotationList>`                                                                                                                                                                  |
| `<MediaElementWaveform>` props `editable`, `linkEndpoints`                                                                                                       | `annotationList={{ …, editable, linkEndpoints }}` on the provider                                                                                                                                                  |
| `onAnnotationUpdate` on `<MediaElementWaveform>`, the two list components, and (deprecated, never called) on `WebAudioProvider`; the type `OnAnnotationUpdateFn` | the provider's `annotationStore`: every annotation change is written there ([the annotation store entry](#the-annotations-are-an-annotation-stores-annotationlistannotations-and-onannotationschange-are-removed)) |
| `PlaylistAnnotationList`, `MediaElementAnnotationList`, their props types                                                                                        | `AnnotationList` (`controls` is `actions`; `renderAnnotationItem` is the child; `editable` is the provider's)                                                                                                      |
| `annotationList.controls` on `WebAudioProvider` (declared, never read)                                                                                           | `<AnnotationList actions>`                                                                                                                                                                                         |

Removed names do not throw and have no shim. In plain JavaScript a leftover prop is ignored, a leftover field read is `undefined`, and a leftover call of a removed setter is a `TypeError`; TypeScript reports each of them.

### Find and replace

**Find:** `annotationTextHeight`, `annotationControls`, `renderAnnotationItem`, `scrollActivePosition`, `scrollActiveContainer`, `getAnnotationBoxLabel` on `<Waveform>`, `<WaveformEditor>` or `<MediaElementWaveform>`.

**Replace with:** the composition, with the options on the two parts.

```tsx
// Before
<Waveform
  annotationTextHeight={300}
  annotationControls={annotationActions}
  renderAnnotationItem={renderRow}
  getAnnotationBoxLabel={boxLabel}
  scrollActivePosition="start"
/>

// After
<WaveformRoot>
  <WaveformTimescale />
  <WaveformLoopRegion />
  <WaveformTrackControls />
  <WaveformTracks />
  <WaveformAnnotationBoxes getLabel={boxLabel} />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
<AnnotationList height={300} actions={annotationActions} scrollActivePosition="start">
  {renderRow}
</AnnotationList>
```

For `<WaveformEditor>`, `<WaveformTracks>` holds `<WaveformClipHeaders />` and `<WaveformFades />`. For `<MediaElementWaveform>` the root is `<MediaElementWaveformRoot>` and its parts are `<WaveformTimescale />`, `<WaveformTracks />`, `<WaveformAnnotationBoxes />`, `<WaveformSelection />`, `<WaveformPlayhead />`. A view that used none of these props needs no change.

**Find:** `annotationListConfig`.

**Replace with:** delete it. If it carried values other than the provider's, set the provider's options to them (`annotationList`, or the setters).

**Find:** `editable` or `linkEndpoints` on `<MediaElementWaveform>`; `editable` on `<MediaElementAnnotationList>`.

**Replace with:** the same values in the provider's `annotationList`. The provider follows the prop, so values kept in your own state keep working:

```tsx
// Before
<MediaElementProvider track={track} annotationList={{ annotations }}>
  <MediaElementWaveform editable={editable} linkEndpoints={linkEndpoints} />
</MediaElementProvider>;

// After (annotationStore from useCreateAnnotationStore: see the annotation store entry)
const annotationStore = useCreateAnnotationStore(() => initialAnnotations);
const annotationList = useMemo(() => ({ editable, linkEndpoints }), [editable, linkEndpoints]);
<MediaElementProvider
  track={track}
  annotationStore={annotationStore}
  annotationList={annotationList}
>
  <MediaElementWaveform />
</MediaElementProvider>;
```

Or drop your own state and render `<EditableCheckbox />` and `<LinkEndpointsCheckbox />`, which now work under `MediaElementProvider` (import them from `@waveform-playlist/annotations`: [One owner per exported name](#one-owner-per-exported-name-the-annotation-controls-move-to-the-annotations-package-re-exports-and-unused-exports-are-removed)).

**Find:** `onAnnotationUpdate`.

**Replace with:** the provider's `annotationStore`: every change (an edge drag, a text or id edit, an action button) is written to the store, and you read it there ([the annotation store entry](#the-annotations-are-an-annotation-stores-annotationlistannotations-and-onannotationschange-are-removed)).

**Find:** `PlaylistAnnotationList`, `MediaElementAnnotationList`.

**Replace with:** `AnnotationList`.

```tsx
// Before
<PlaylistAnnotationList controls={actions} height={200} renderAnnotationItem={renderRow} />

// After
<AnnotationList actions={actions} height={200}>
  {renderRow}
</AnnotationList>
```

A wrapper of yours that rendered the list only when there are annotations (`annotations.length > 0 ? <PlaylistAnnotationList /> : null`) can go: the list draws nothing without annotations.

**Find:** `annotationsEditable`, `linkEndpoints` and `continuousPlay` read from `usePlaylistState()`, and `setLinkEndpoints`, `setAnnotationsEditable`, `setContinuousPlay` from `usePlaylistControls()`.

**Replace with:**

```tsx
// Before
const { annotationsEditable, linkEndpoints, continuousPlay } = usePlaylistState();
const { setLinkEndpoints, setAnnotationsEditable, setContinuousPlay } = usePlaylistControls();

// After
const { editable, linkEndpoints, continuousPlay } = useAnnotationOptions();
const { setLinkEndpoints, setAnnotationsEditable, setContinuousPlay } = usePlaybackControls();
```

**Find:** `useAnnotationDragHandlers` together with a `DragDropProvider` of yours around the view (the wiring the annotation examples had).

**Replace with:** delete both, with the `useDragSensors` call that fed them. The row of boxes has its own `DragDropProvider`, and yours no longer receives the drag of an annotation edge. If the sensors were `useDragSensors({ touchOptimized: true })`, render `<ClipInteractionOptions touchOptimized>` above the view (a `ClipInteractionProvider touchOptimized` sets it too, and also makes the clips below it draggable):

```tsx
// Before
const sensors = useDragSensors({ touchOptimized: true });
const { onDragStart, onDragMove, onDragEnd } = useAnnotationDragHandlers({
  annotations,
  onAnnotationsChange: setAnnotations,
  samplesPerPixel,
  sampleRate,
  duration,
  linkEndpoints,
});
<DragDropProvider sensors={sensors} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} modifiers={[RestrictToHorizontalAxis]}>
  <Waveform />
</DragDropProvider>

// After
<ClipInteractionOptions touchOptimized>
  <Waveform />
</ClipInteractionOptions>
```

`useAnnotationDragHandlers` and `useAnnotationsWithPreview` stay exported, for a row of boxes of your own.

**Find:** `annotationList={{ … controls: … }}` on `WebAudioProvider`.

**Replace with:** `<AnnotationList actions={…}>`. The field was never read.

**Find:** CSS or tests of yours that use `#continuous-play`, `#link-endpoints` or `#editable-annotations`.

**Replace with:** the classes `continuous-play` and `link-endpoints` (unchanged), or a `className` you pass. The ids of the three checkboxes are generated now.

### Behaviour changes

| Case                                                                                                          | Before                                                                                                                                                                             | Now                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The annotation props left on `<Waveform>`, `<WaveformEditor>` or `<MediaElementWaveform>` in plain JavaScript | applied                                                                                                                                                                            | ignored: default boxes (label: the id; 30 px) and default list                                                                                                                                                                                                                                             |
| `editable` / `linkEndpoints` left on `<MediaElementWaveform>` in plain JavaScript                             | applied                                                                                                                                                                            | ignored: annotations are not editable until the provider's option says so                                                                                                                                                                                                                                  |
| `annotationList.editable`, `.linkEndpoints`, `.isContinuousPlay` change after mount                           | ignored: initial values                                                                                                                                                            | the option takes the new value (a field left out says `false`). Between two changes of the prop, a setter or a checkbox changes the option; the prop is not told, and its next change wins for the field that changed                                                                                      |
| `annotationList.editable` / `.linkEndpoints` on `MediaElementProvider`                                        | not accepted                                                                                                                                                                       | accepted                                                                                                                                                                                                                                                                                                   |
| `WebAudioProvider`, `editable` on, no drag wiring of your own                                                 | handles shown, an edge could not be dragged                                                                                                                                        | an edge can be dragged                                                                                                                                                                                                                                                                                     |
| Your own `DragDropProvider` + `useAnnotationDragHandlers` around the view                                     | moved the edges                                                                                                                                                                    | receives no annotation drag; the part's own wiring moves them. Harmless, and dead code                                                                                                                                                                                                                     |
| Touch drag of an edge                                                                                         | `MediaElementProvider`: dnd-kit's default sensors. `WebAudioProvider`: the sensors of your own wiring                                                                              | a pointer sensor that activates after 1 px; with `ClipInteractionOptions touchOptimized` above, a touch must be held 250 ms                                                                                                                                                                                |
| `useAnnotationOptions()`, `<LinkEndpointsCheckbox />`, `<EditableCheckbox />` under `MediaElementProvider`    | the two checkboxes threw (they read `usePlaylistState()`)                                                                                                                          | work                                                                                                                                                                                                                                                                                                       |
| The annotation list under `MediaElementProvider`, link endpoints                                              | an action always got `linkEndpoints: false` from the list used on its own; the composition's prop from `<MediaElementWaveform>`                                                    | the provider's value                                                                                                                                                                                                                                                                                       |
| An action's `continuousPlay` under `<MediaElementWaveform>`                                                   | always `false` (and no action could be given there)                                                                                                                                | the provider's value                                                                                                                                                                                                                                                                                       |
| A click on a row of the list                                                                                  | nothing; the `onClick` given to a custom row did nothing                                                                                                                           | the annotation becomes active and plays from its start, as a click on its box does. In the default row a click in a field that is being edited, or on an action button, does not                                                                                                                           |
| A click on a box                                                                                              | each provider's box part started playback its own way                                                                                                                              | the same two ways, through `usePlaybackControls().playAnnotation`: the composition changes nothing in how a clicked annotation plays, under either provider                                                                                                                                                |
| A clicked annotation whose playback fails to start, under `WebAudioProvider`                                  | `console.error` with the error object                                                                                                                                              | `console.warn` with one string that names the annotation and the error, as under `MediaElementProvider`                                                                                                                                                                                                    |
| The last annotation is removed while one of its edges is being dragged                                        | `MediaElementProvider`: the drag was cancelled. `WebAudioProvider`: whatever your own wiring did                                                                                   | the drag is cancelled and the removal stays, under both providers (read from the code, not tried in a browser)                                                                                                                                                                                             |
| The list with no annotations, rendered on its own                                                             | an empty box (as high as `height`)                                                                                                                                                 | nothing                                                                                                                                                                                                                                                                                                    |
| The list without `<AnnotationProvider>`                                                                       | threw (also `<Waveform />` and `<MediaElementWaveform />` with annotations)                                                                                                        | draws nothing; one development warning                                                                                                                                                                                                                                                                     |
| How far an edge can be dragged under `WebAudioProvider`                                                       | with your own wiring: as far as the `duration` you gave `useAnnotationDragHandlers` (the examples gave the audio's length: 0 on an empty timeline, where a dragged edge collapsed) | without an end under `WebAudioProvider`: past the end of the audio, also on an empty timeline, and the view widens to it ([the timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)). Under `MediaElementProvider` to the end of the audio, as before |
| The boundary shortcuts of `<KeyboardShortcuts annotations>` (`Shift+[`, `Shift+]`)                            | stop at the end of the audio                                                                                                                                                       | no end: an end moves past the end of the audio, as a dragged one does, also on an empty timeline ([the timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed))                                                                                          |
| A theme with its own `annotationBoxBorder`                                                                    | ignored: the border of a box, and the glow of the active box, were a fixed `#ff9800`                                                                                               | applied to both. The dark default of the key changed from `#c49a6c` to `#ff9800`, so the default themes draw what they drew                                                                                                                                                                                |
| The tints and glows of the active list row, an edited field and the active box                                | fixed `rgba()` colours                                                                                                                                                             | `color-mix()` of the theme colour. In a browser without `color-mix()` (Safari before 16.2, Chrome before 111, Firefox before 113) they are not drawn; the active row keeps its edge and the active box its border                                                                                          |
| A view with a `<WaveformAnnotationBoxes />` and annotations, under `WebAudioProvider`                         | no drag provider of the library's for annotations                                                                                                                                  | the part's own `DragDropProvider` around the row (nothing is mounted while there are no annotations or no `<AnnotationProvider>`)                                                                                                                                                                          |
| Two annotation lists on one page                                                                              | (one list)                                                                                                                                                                         | each scrolls its own container to the selected annotation when the selection changes and to the playing one when playback moves to it. In a browser where `scrollIntoView` has no `container` option, both also scroll the page; give one of them `scrollActivePosition="none"`                            |
| A row of the list and the keyboard                                                                            | (a row did nothing)                                                                                                                                                                | a row is played with the pointer only: it cannot be focused. The annotation shortcuts of `<KeyboardShortcuts annotations>` (arrows, Enter) play and move between annotations, under `WebAudioProvider`                                                                                                     |
| `WaveformTheme`                                                                                               | no `annotationTextItemActiveColor`                                                                                                                                                 | the key is optional in the type, so a complete theme object of yours still compiles; without it the colour is `#ff9800`                                                                                                                                                                                    |
| The ids of the three checkboxes                                                                               | `continuous-play`, `link-endpoints`, `editable-annotations`                                                                                                                        | generated (two of one checkbox no longer share an id)                                                                                                                                                                                                                                                      |
| Components rendered per move of an edge drag and per annotation boundary under `WebAudioProvider`             | 47 and 50 on the annotations example                                                                                                                                               | the same: the part gained its `DragDropProvider` and the list lost a wrapper. A view with boxes and no list renders one component more per move and per boundary                                                                                                                                           |

Not changed by this entry: `useAnnotationDragHandlers`, `useAnnotationsWithPreview`, `useAnnotationKeyboardControls` ([the annotation store entries](#useannotationdraghandlers-and-useannotationkeyboardcontrols-take-the-annotation-store) change their options and types), `<KeyboardShortcuts annotations>` (still `WebAudioProvider` only), `<ContinuousPlayCheckbox />`, `<DownloadAnnotationsButton />` (not changed by this entry; [One owner per exported name](#one-owner-per-exported-name-the-annotation-controls-move-to-the-annotations-package-re-exports-and-unused-exports-are-removed) moves the four controls to `@waveform-playlist/annotations`), the `AnnotationProvider` of `@waveform-playlist/annotations`, the annotation theme keys other than the two above, and the keys an edge can not be dragged with (a handle can be focused; the keyboard does not move it, as before).

## The options that only affect how a view draws are `<WaveformViewOptions>`; they leave the providers

**Packages:** `@waveform-playlist/browser` (major), `@waveform-playlist/ui-components` (major: the shape of `WaveformViewInfoContext`), `@waveform-playlist/spectrogram`. Both providers.

The row height, the bar style and the playhead width are no longer props of `WebAudioProvider` and `MediaElementProvider`. One component sets them, for every waveform root below it, under either provider:

```tsx
import { WebAudioProvider, Waveform, WaveformViewOptions } from '@waveform-playlist/browser';

<WaveformViewOptions waveHeight={100} barWidth={3} barGap={1} roundedBars>
  <WebAudioProvider arrangement={arrangement}>
    <Waveform />
  </WebAudioProvider>
</WaveformViewOptions>;
```

`<WaveformViewOptions>` may sit below the provider, above it, or above several providers. A prop that is left out is taken from the `<WaveformViewOptions>` above it, and from the defaults when there is none (`0` and `false` are values, not "left out"). It goes above a root, not among a root's children. The roots, the parts and the three ready-made views (`<Waveform />`, `<WaveformEditor />`, `<MediaElementWaveform />`) take none of these options.

`mono` and `theme` stay on the provider. The provider computes the peaks with `mono`. `fillViewport` is not a view option: it is removed, because the multitrack view always fills its container (see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)). The theme is read by the transport controls, the checkboxes and the annotation list too, which are drawn outside a view.

### New exports

| Export                                                                                             | Is                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<WaveformViewOptions>` (`@waveform-playlist/browser`)                                             | the view options. Props: `waveHeight` (pixels of one channel of a track; default 80), `barWidth` (default 1), `barGap` (default 0), `roundedBars` (default `false`), `progressBarWidth` (pixels of the playhead line; default `barWidth + barGap`), `children`. Type: `WaveformViewOptionsProps`             |
| `<WaveformTimescale height>`                                                                       | height in pixels of the timescale strip (default 30). The root reads it from the element. The first `<WaveformTimescale>` among the root's children decides; a strip with only a `<WaveformLoopRegion>` is 30 px                                                                                             |
| `WaveformViewInfo` (`@waveform-playlist/ui-components`)                                            | the type of the `useWaveformViewInfo()` value                                                                                                                                                                                                                                                                |
| `DEFAULT_WAVE_HEIGHT`, `DEFAULT_BAR_WIDTH`, `DEFAULT_BAR_GAP` (`@waveform-playlist/ui-components`) | 80, 1, 0                                                                                                                                                                                                                                                                                                     |
| theme key `spectrogramBackgroundColor`                                                             | the background of the area a spectrogram is drawn in: what shows until the spectrogram has been drawn and where a part of it is not mounted (a drawn spectrogram is opaque and covers it). Optional in `WaveformTheme`; `#000` in both default themes and when the key is missing (the value that was fixed) |

### Removed

| Removed                                                                                                                  | Use                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `waveHeight` on `WebAudioProvider` and `MediaElementProvider`                                                            | `<WaveformViewOptions waveHeight>`                                                                                                     |
| `barWidth` on both providers                                                                                             | `<WaveformViewOptions barWidth>`                                                                                                       |
| `barGap` on both providers                                                                                               | `<WaveformViewOptions barGap>`                                                                                                         |
| `roundedBars` on both providers                                                                                          | `<WaveformViewOptions roundedBars>`                                                                                                    |
| `progressBarWidth` on both providers                                                                                     | `<WaveformViewOptions progressBarWidth>`                                                                                               |
| `fillViewport` on `WebAudioProvider`                                                                                     | nothing: see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed) |
| `waveHeight`, `barWidth`, `barGap`, `roundedBars`, `progressBarWidth` of `usePlaylistData()` and `useMediaElementData()` | inside a root: the same fields of `useWaveformViewInfo()` from `@waveform-playlist/ui-components`                                      |
| `useWaveformViewInfo().controls` (`@waveform-playlist/ui-components`)                                                    | nothing: no component read it. The width of the controls column is the `width` you give `<WaveformTrackControls>`                      |
| `useWaveformViewInfo().zoomLevels`                                                                                       | nothing: no component read it. The zoom levels are the provider's `zoomLevels` prop                                                    |

`useAudioSettings()`, which replaces those two hooks for `sampleRate` (and `usePlaylistData()` for `mono`; `useMediaElementData()` had none), is `{ sampleRate, mono }` ([one hook per group of fields](#useplaylistdata-useplayliststate-and-useplaybackanimation-are-replaced-by-one-hook-per-group-of-fields)).

Removed names do not throw and have no shim. In plain JavaScript a leftover provider prop is ignored and a leftover field read is `undefined`; TypeScript reports each of them.

### Find and replace

**Find:** `waveHeight`, `barWidth`, `barGap`, `roundedBars` or `progressBarWidth` on `<WebAudioProvider>` or `<MediaElementProvider>`.

**Replace with:** the same props on a `<WaveformViewOptions>` around the view, or around the provider.

```tsx
// Before
<WebAudioProvider
  tracks={tracks}
  mono
  theme={theme}
  waveHeight={100}
  barWidth={3}
  barGap={1}
  roundedBars
>
  <Waveform />
</WebAudioProvider>

// After (`arrangement` replaces `tracks`: see the arrangement entry below)
<WebAudioProvider arrangement={arrangement} mono theme={theme}>
  <WaveformViewOptions waveHeight={100} barWidth={3} barGap={1} roundedBars>
    <Waveform />
  </WaveformViewOptions>
</WebAudioProvider>
```

Several players with the same options need one element:

```tsx
// Before
<MediaElementProvider track={first} waveHeight={60} barWidth={2} barGap={1}>
  <MediaElementWaveform />
</MediaElementProvider>
<MediaElementProvider track={second} waveHeight={60} barWidth={2} barGap={1}>
  <MediaElementWaveform />
</MediaElementProvider>

// After
<WaveformViewOptions waveHeight={60} barWidth={2} barGap={1}>
  <MediaElementProvider track={first}>
    <MediaElementWaveform />
  </MediaElementProvider>
  <MediaElementProvider track={second}>
    <MediaElementWaveform />
  </MediaElementProvider>
</WaveformViewOptions>
```

**Find:** `<MediaElementProvider` without a `waveHeight` prop.

**Replace with:** if the row must stay 100 px tall, `<WaveformViewOptions waveHeight={100}>` around it. The default is 80 under both providers now.

**Find:** `waveHeight`, `barWidth`, `barGap`, `roundedBars` or `progressBarWidth` next to `usePlaylistData(`, `useMediaElementData(` or `useAudioSettings(` (where a mechanical port moved them), including destructurings (`const { sampleRate, waveHeight } = usePlaylistData()`).

**Replace with:** in a component drawn inside a root (a child of the root that is not a part, a custom playhead, a panel of the track controls), `useWaveformViewInfo()` of `@waveform-playlist/ui-components`:

```tsx
// Before
const { sampleRate, waveHeight, barWidth } = usePlaylistData();

// After
import { useAudioSettings } from '@waveform-playlist/browser';
import { useWaveformViewInfo } from '@waveform-playlist/ui-components';

const { sampleRate } = useAudioSettings();
const { waveHeight, barWidth } = useWaveformViewInfo();
```

Outside a root `useWaveformViewInfo()` returns its defaults, not the options of a `<WaveformViewOptions>` above. A component there that needs one of the numbers keeps it in a constant or in state and passes the same value to `<WaveformViewOptions>`.

**Find:** `WaveformViewInfoContext.Provider` rendered by your own code (around `Track`, `SmartChannel`, `SmartScale` or `TimeScale` of `@waveform-playlist/ui-components` used directly).

**Replace with:** a value of the new shape. Remove `controls` and `zoomLevels`; add `roundedBars` and `progressBarWidth`, which are required now:

```tsx
// Before
<WaveformViewInfoContext.Provider
  value={{
    sampleRate,
    samplesPerPixel,
    zoomLevels: [256, 512, 1024],
    waveHeight: 80,
    timeScaleHeight: 30,
    controls: { show: false, width: 0 },
    barWidth: 1,
    barGap: 0,
  }}
>

// After
<WaveformViewInfoContext
  value={{
    sampleRate,
    samplesPerPixel,
    waveHeight: 80,
    timeScaleHeight: 30,
    barWidth: 1,
    barGap: 0,
    roundedBars: false,
    progressBarWidth: 1,
  }}
>
```

**Find:** `controls` or `zoomLevels` read from `useWaveformViewInfo()` or `useContext(WaveformViewInfoContext)`.

**Replace with:** your own values (see the table above). Both reads are `undefined` now.

### Behaviour changes

| Case                                                                                                                                                                                       | Before                                                                                                                                                                                                                                     | Now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One of the five props left on a provider in plain JavaScript                                                                                                                               | applied                                                                                                                                                                                                                                    | ignored: the defaults are drawn (80 px rows, bars 1 px wide with no gap and square ends, a playhead line 1 px wide)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `waveHeight`, `barWidth`, `barGap`, `roundedBars`, `progressBarWidth` read from a hook                                                                                                     | the provider's values, from `usePlaylistData()` or `useMediaElementData()`                                                                                                                                                                 | on no hook of the provider; a read moved to `useAudioSettings()` is `undefined` in plain JavaScript                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `waveHeight` under `MediaElementProvider` when none is set                                                                                                                                 | 100                                                                                                                                                                                                                                        | 80, the one default under both providers. Add `<WaveformViewOptions waveHeight={100}>` to look as before                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| A change of one of the options                                                                                                                                                             | changed the value of `usePlaylistData()` (`useMediaElementData()`): every reader of that hook rendered                                                                                                                                     | renders the roots below that `<WaveformViewOptions>` and what reads `useWaveformViewInfo()` in them. The value of `useAudioSettings()` does not change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A spectrogram in "both" mode (spectrogram above waveform, each half a row tall)                                                                                                            | the worker rendered the spectrogram at the full row height into a canvas half a row tall                                                                                                                                                   | the worker renders at the height the canvas has: half the row. `SpectrogramProvider` no longer reads a row height; it uses the height each canvas registered with                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The value of `WaveformViewInfoContext` (`useWaveformViewInfo()`)                                                                                                                           | had `controls` and `zoomLevels`; `roundedBars` and `progressBarWidth` were optional in the type, and inside a root `progressBarWidth` was not provided                                                                                     | no `controls`, no `zoomLevels`; `roundedBars` and `progressBarWidth` are required in the type and provided inside a root. A `WaveformViewInfoContext.Provider` of your own must give the new shape                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `barWidth={0}` with `barGap={0}`                                                                                                                                                           | a blank waveform, and a playhead line 0 px wide                                                                                                                                                                                            | the bar width becomes 1 (the `barWidth` warning) and the gap stays 0: bars 1 px wide with no gap, and a playhead line 1 px wide                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| A `barWidth` above 0 with a `barGap` that makes `barWidth + barGap` less than 1                                                                                                            | a sum of 0 (1 and -1) drew a blank waveform. A negative sum on `main` was read from the code and not tried; during this work a test of the new code with the guard removed did not end: the loop that draws the bars never reached its end | the gap is raised until the next bar is one pixel on (`1 - barWidth`), with one warning in development: 1 and -1 give a gap of 0, 2 and -5 a gap of -1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A `barGap` that is not a number (`NaN`)                                                                                                                                                    | used as given                                                                                                                                                                                                                              | replaced by 0, with one warning in development                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A `progressBarWidth` that is not above 0 (0, a negative number, `NaN`)                                                                                                                     | used as given: no visible playhead line for 0                                                                                                                                                                                              | replaced by `barWidth + barGap` (after the corrections above), with one warning in development. To draw no playhead, leave `<WaveformPlayhead>` out                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| A `waveHeight` or a `barWidth` that is not above 0 (0, a negative number, `NaN`)                                                                                                           | used as given                                                                                                                                                                                                                              | replaced by the default (80, 1), with one warning in development. The default playhead width is worked out from the corrected bar and gap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `Channel` of `@waveform-playlist/ui-components` used directly, with `barWidth + barGap` less than 1                                                                                        | as in the "less than 1" row above                                                                                                                                                                                                          | steps one pixel from bar to bar, without a warning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The height of the timescale strip                                                                                                                                                          | 30 px                                                                                                                                                                                                                                      | 30 px, or the `height` of the first `<WaveformTimescale>`. A `height` that is not a positive number: 30 is drawn, with one warning in development                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The background of the area a spectrogram is drawn in (what shows until the spectrogram has been drawn, and where a part of it is not mounted; a drawn spectrogram is opaque and covers it) | a fixed `#000`                                                                                                                                                                                                                             | the theme's `spectrogramBackgroundColor`, `#000` in both default themes and without the key. `SpectrogramChannel` of `@waveform-playlist/ui-components` reads it too. The key is optional in `WaveformTheme`, so a complete theme object of yours still compiles                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Two views under one provider                                                                                                                                                               | the same row height, bar style and playhead width in both (the provider's)                                                                                                                                                                 | each root draws with the `<WaveformViewOptions>` above it, so the two may differ in row height, bar style and playhead width. They share the provider's zoom, selection and playback, as before. A view at another zoom level: under `MediaElementProvider`, another provider (each is independent); under `WebAudioProvider` with the default Tone.js engine it is not available by adding a provider, because only one such provider should be mounted on a page (they share one Tone.js transport), tracked in [#805](https://github.com/naomiaro/waveform-playlist/issues/805). Both views follow playback, a zoom keeps each anchored on its own, and a spectrogram track draws in both ([the scroll entry](#every-view-under-a-provider-follows-playback-scrollcontainerref-and-setscrollcontainer-are-replaced-by-getscrollcontainers-and-registerscrollcontainer)) |
| A `<WaveformViewOptions>` nested in another, with a prop left out (or `null`)                                                                                                              | (new)                                                                                                                                                                                                                                      | inherits the value from the one above. A nested one therefore cannot return an option to its default or to its derived value: with `progressBarWidth={7}` outside and `barWidth={4}` inside the playhead stays 7 px wide. Write the value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A `<WaveformViewOptions>` among the children of a root                                                                                                                                     | (new)                                                                                                                                                                                                                                      | does nothing for that root, which reads the options above itself; the parts inside it are not recognised (they count as wrapped in a component). One warning in development. Put it around the root                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| A change of `progressBarWidth` alone                                                                                                                                                       | changed the value of `usePlaylistData()` (`useMediaElementData()`): every reader of that hook rendered                                                                                                                                     | changes the value of `useWaveformViewInfo()` in the views below: every reader of it in such a view renders (each track, each channel, the timescale, the tracks part, the default playhead). No waveform canvas is drawn again                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The timescale strip appears, disappears or changes height                                                                                                                                  | rendered the readers of `useWaveformViewInfo()`                                                                                                                                                                                            | the same, and those now include the tracks part (`<WaveformTracks>`) and the default playhead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The row height changes while a spectrogram is shown                                                                                                                                        | the canvases stayed mounted                                                                                                                                                                                                                | `SpectrogramChannel` mounts new canvases at the new height: it unregisters each old id (`onCanvasUnregister`), then registers the new canvas under it (`onCanvasRegister`); they show the theme's spectrogram background until the worker has drawn them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Not changed: `theme`, `samplesPerPixel` and `automaticScroll` on both providers; `mono`, `zoomLevels` and `sampleRate` on `WebAudioProvider`; `useWaveformViewInfo().sampleRate`, `.samplesPerPixel`, `.waveHeight`, `.timeScaleHeight`, `.barWidth` and `.barGap`. The multitrack timeline is at least 60 s long when it holds no audio, and at least 10 to 20 s past a take being recorded, moving in steps of 10 s; both are fixed values ([#804](https://github.com/naomiaro/waveform-playlist/issues/804)). It is drawn further as it is scrolled or played ([the timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)).

### What to check after the replacement

1. Search the whole project (examples and tests too) for `waveHeight=`, `barWidth=`, `barGap=`, `roundedBars` and `progressBarWidth=`: each remaining match must be on a `<WaveformViewOptions>`. A remaining `fillViewport` is removed (see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)).
2. Every MediaElement player whose provider had no `waveHeight`: each channel is drawn 80 px tall where it was 100.
3. Every destructuring of `useAudioSettings()`, also one a port of `usePlaylistData()` produced: only `sampleRate` and `mono` exist.

## The multitrack timeline has no end: `indefinitePlayback` and `fillViewport` are removed

**Packages:** `@waveform-playlist/browser` (both providers), `@waveform-playlist/core` (new export `endlessTimelineEnd`).

In v16 `WebAudioProvider` stopped playback when the cursor reached the end of the audio, unless its `indefinitePlayback` prop was set or a recording session was active, and its `fillViewport` prop drew the timeline as wide as its scroll container. `usePlaylistState()` returned both values. The multitrack timeline now has no end, and both props are removed:

- **Playback under `WebAudioProvider` runs until it is stopped or paused,** past the end of the audio, and on an empty timeline too: removing every track during playback no longer stops it. A play with a length, `play(start, duration)` (a selection, a play of an annotation with continuous play off), still stops at its end, and the cursor goes back to where that play began (the selection's start for selection playback, also one resumed part-way) (before: a play with a length could leave the cursor at its end). `MediaElementProvider` still stops at the end of its audio, and its plays with a length return the cursor to where they began too.
- **The multitrack view always fills its scroll container and is drawn past the audio.** `<Waveform />`, `<WaveformEditor />` and any view composed on `WaveformRoot` are drawn one to two container widths past the further of the visible right edge and the playhead, in steps of one container width, and at least to the end of the furthest annotation. Only the scroll range grows, never what is on screen, and scrolling back left shrinks only what is off screen, so scrolling right always finds more timeline. The `<MediaElementWaveform />` timeline is as long as its audio. The rule is exported by `@waveform-playlist/core` as `endlessTimelineEnd(reach, visible)`: both arguments and the result in one unit (seconds, or pixels at the current scale), `reach` the further of the visible right edge and the playhead.
- **Automatic scroll follows the playhead on an empty timeline too.** Before: it stopped while the timeline held no audio.
- **`seekTo(t)` under `WebAudioProvider` keeps any finite time from 0 on,** past the end of the audio included, and a time that is not a finite number (`NaN`, `Infinity`, `-Infinity`, or `undefined` from plain JavaScript) changes nothing. Under `MediaElementProvider` it is held between 0 and the length of the audio (`Infinity` is the end), and a time that does not convert to a number (`NaN`, `undefined`) changes nothing. Before, under both providers, `seekTo(NaN)` put `NaN` into the cursor.
- **`play(start, duration)` with a `start` that is not a finite number, or a `duration` that leaves the end `NaN`, plays nothing,** under both providers.
- **`FastForwardButton` goes to the end of the audio** (`useTimeline().duration` under `WebAudioProvider`, the track's length under `MediaElementProvider`) and is never disabled. `SkipForwardButton` moves past the end of the audio under `WebAudioProvider`.
- **An annotation edge has no end under the multitrack view:** a drag of the edge, and the edge keys of `<KeyboardShortcuts annotations>`, move it past the audio, and the view widens to it. Under `<MediaElementWaveform />` a dragged edge ends with the audio. `useAnnotationDragHandlers` and `useAnnotationKeyboardControls` keep their `duration` option: the latest an end may be, in seconds, with `Infinity` for no end.
- **`setRecordingActive(active, trackId)` stays** on `useEditorControls()`. It marks the take's track, which plays muted for the take; it has no part in stopping, since playback does not stop at the end of the audio.
- **A play the engine refuses to start** (its adapter throws, for a `play()` or a click on an annotation, or for the restart of a seek or a `setSelection` during playback) ends at once: `isPlaying` turns `false`, the cursor is at the position that play started from, no annotation is playing, a console warning is written and the new `onPlayRefused` prop is called ([A refused play is reported through `onPlayRefused`](#a-refused-play-is-reported-through-onplayrefused-play-no-longer-rejects)).
- **`MediaElementProvider`'s `playbackRate` prop:** a value that is not a finite number above 0 plays at 1, with one console warning (before: used as given). `undefined` and `null` are 1 without a warning, and a valid value is used as given (it is not clamped to the 0.5–2 of `setPlaybackRate`). `setPlaybackRate` ignores a value that does not convert to a number (before: `NaN` was stored).

A leftover `indefinitePlayback` or `fillViewport` prop is ignored at runtime, and a read of either from a hook is `undefined`; TypeScript reports each of them.

**Find:** `indefinitePlayback` and `fillViewport`: props of `<WebAudioProvider>`, fields read from `usePlaylistState()`, and their destructurings.

**Replace with:** delete them. A reader of `indefinitePlayback` gets what was `true`: playback never stops at the end of the audio. Code that relied on the stop at the end of the audio plays with a length instead: `play(start, duration - start)`, with `duration` from `useTimeline()` and a `start` before it. It stops at the end of the audio and puts the cursor back at `start`, as the removed stop did.

```tsx
// Before
<WebAudioProvider tracks={tracks} indefinitePlayback fillViewport>
  <Waveform />
</WebAudioProvider>

// After (`arrangement` replaces `tracks`: see the arrangement entry below)
<WebAudioProvider arrangement={arrangement}>
  <Waveform />
</WebAudioProvider>
```

```tsx
// Before
const { indefinitePlayback } = usePlaylistState();
const canFastForward = !indefinitePlayback;

// After: nothing to read. FastForwardButton is never disabled.
```

## A refused play is reported through `onPlayRefused`; `play()` no longer rejects

**Packages:** `@waveform-playlist/browser` (both providers; new prop `onPlayRefused`).

Both providers take a new prop, `onPlayRefused?: (error: Error) => void`, called with the refusal when a play cannot start:

- **Under `WebAudioProvider`:** the engine refuses to start a play: a `play()` or a click on an annotation; the restart of a seek or a `setSelection` during playback; continuous play switched on during playback; or a play resumed on a rebuilt engine. The error is the engine's own: the audio context cannot start (the engine's `init()` throws), or the adapter throws (its `play()`, or its `stop()` or `seek()` before a restart). The cursor is where that play started.
- **Under `MediaElementProvider`:** the browser refuses to start the media element (most often a play without a user gesture). The error is the browser's own, and the cursor stays where it was.

It is called after the provider has ended the play in its own state, so a `play()` called from the callback starts a new play; the `isPlaying` that components read turns `false` with the next render. `play()` resolves in every one of these cases. `onError` is not called for a refused play: it reports failures of the provider itself (an engine or player that cannot be built, a throwing `onReady`, a media error under `MediaElementProvider`), while a refused play can be tried again. A throw from `onPlayRefused` is written to the console and goes no further. The prop is read when it is called, so an inline arrow is fine under both providers.

Before, under `WebAudioProvider`: a refused `init()`, or an adapter `stop()` or `seek()` that threw before the play, rejected the promise `play()` returned (and a seek during playback, which calls `play()` without waiting for it, left that rejection unhandled); a refused adapter `play()` wrote only a console warning. Under `MediaElementProvider` a refused play called nothing.

**Find:** a `try` / `catch` around `await play(…)`, or a `.catch(` or `.then(` on the promise `play()` returns (`play` from `usePlaybackControls()`):

```bash
grep -rnE "play\(.*\)\s*\.(catch|then)\(|await play\(" src
```

It does not see a `play` renamed in a destructuring (`const { play: start } = usePlaybackControls()`) or a `.catch(` on the next line: read the callers of `play` as well.

**Replace with:** handle the refusal in `onPlayRefused`; `play()` needs no `catch` for it.

```tsx
// Before
try {
  await play();
} catch (err) {
  showProblem('Playback could not start');
}

// After
<WebAudioProvider
  arrangement={arrangement}
  onPlayRefused={() => showProblem('Playback could not start: press Play to try again')}
>
  …
</WebAudioProvider>;

await play(); // resolves; a refusal reaches onPlayRefused
```

## One owner per exported name: the annotation controls move to the annotations package; re-exports and unused exports are removed

**Packages:** `@waveform-playlist/annotations` (major), `@waveform-playlist/browser` (major), `@waveform-playlist/ui-components` (major), `@waveform-playlist/spectrogram` (major), `@waveform-playlist/core` (major: `getShortcutLabel` is removed; one type added). Both providers.

Among the React packages a name is now exported by one package. `browser`, `annotations`, `ui-components`, `spectrogram` and `recording` re-export nothing from another package: import a name from the package that owns it. Five names remain in two entry points, on purpose: `AutomaticScrollCheckbox`, `MasterVolumeControl`, `PlaybackRateSelect`, `SelectionTimeInputs` and `TimeFormatSelect`. The one in `@waveform-playlist/ui-components` is driven by props; the one in `@waveform-playlist/browser` reads the provider and renders it. (`Track` is two different things under one name: a type in `@waveform-playlist/core` and a component in `@waveform-playlist/ui-components`.) A test compares the entries of every package under `packages/` (the React packages, `@waveform-playlist/browser/tone`, core, engine, playout, media-element-playout, webaudio-peaks, worklets and the `@dawcore/*` packages). `createEffectInstance`, which was one function in `@waveform-playlist/browser/tone` and another in `@waveform-playlist/core`, is renamed in `@waveform-playlist/browser/tone`: [its own entry](#createeffectinstance-of-waveform-playlistbrowsertone-is-renamed-createtoneeffectinstance). Three more names are two different things in two packages: `ExportOptions` (the options of `useExportWav` in `@waveform-playlist/browser/tone` and of `exportAudio()` in `@dawcore/components`), `MeterEntry` (`@waveform-playlist/core` and `@dawcore/transport`, whose entry has a `Tick` and a `barAtTick`) and `RecordingOptions` (`@waveform-playlist/recording` and `@dawcore/components`).

The four annotation controls are owned by `@waveform-playlist/annotations` and are bound to the playlist provider there:

```tsx
import {
  ContinuousPlayCheckbox,
  LinkEndpointsCheckbox,
  EditableCheckbox,
  DownloadAnnotationsButton,
} from '@waveform-playlist/annotations';

// Under WebAudioProvider or MediaElementProvider. No <AnnotationProvider> needed.
<ContinuousPlayCheckbox />
<LinkEndpointsCheckbox />
<EditableCheckbox>Allow editing</EditableCheckbox>
<DownloadAnnotationsButton filename="chapters.json">Save chapters</DownloadAnnotationsButton>
```

The checkboxes take `className`, `disabled` and `children` (the label). The button takes `filename`, `disabled`, `className`, `children` (the label) and `title` (the tooltip). Every string the four controls draw can be supplied by your app: `children` on all four, `title` on the button. They read `useAnnotationOptions()`, `usePlaybackControls()` and `useAnnotations()`, so they show and change the provider's options and download the provider's annotations.

If your project uses a strict package manager (pnpm), a package you import from must be in your own `package.json`: after this entry that can include `@waveform-playlist/core`, `@waveform-playlist/ui-components` and `@waveform-playlist/playout`, which were reachable through `@waveform-playlist/browser` before.

### Moved: import from the owner

| Name                                   | Was imported from                                                  | Import from                                                     |
| -------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------- |
| `ContinuousPlayCheckbox`               | `@waveform-playlist/browser`                                       | `@waveform-playlist/annotations`                                |
| `LinkEndpointsCheckbox`                | `@waveform-playlist/browser`                                       | `@waveform-playlist/annotations`                                |
| `EditableCheckbox`                     | `@waveform-playlist/browser`                                       | `@waveform-playlist/annotations`                                |
| `DownloadAnnotationsButton`            | `@waveform-playlist/browser`                                       | `@waveform-playlist/annotations`                                |
| `ClipTrack` (type)                     | `@waveform-playlist/browser`                                       | `@waveform-playlist/core`                                       |
| `AudioClip` (type)                     | `@waveform-playlist/browser`                                       | `@waveform-playlist/core`                                       |
| `Fade` (type)                          | `@waveform-playlist/browser`                                       | `@waveform-playlist/core`                                       |
| `AnnotationData` (type)                | `@waveform-playlist/browser`                                       | `@waveform-playlist/core`                                       |
| `TimeFormat` (type)                    | `@waveform-playlist/browser`                                       | `@waveform-playlist/ui-components`                              |
| `EffectsFunction` (type)               | `@waveform-playlist/browser`                                       | `@waveform-playlist/playout`                                    |
| `TrackEffectsFunction` (type)          | `@waveform-playlist/browser`                                       | `@waveform-playlist/playout`                                    |
| `SpectrogramCanvasRegistration` (type) | `@waveform-playlist/browser` or `@waveform-playlist/ui-components` | `@waveform-playlist/core`                                       |
| `TrackMenuItem` (type)                 | `@waveform-playlist/spectrogram`                                   | `@waveform-playlist/ui-components` (the `items` of `TrackMenu`) |
| `samplesToSeconds`                     | `@waveform-playlist/ui-components`                                 | `@waveform-playlist/core`                                       |
| `secondsToSamples`                     | `@waveform-playlist/ui-components`                                 | `@waveform-playlist/core`                                       |
| `samplesToPixels`                      | `@waveform-playlist/ui-components`                                 | `@waveform-playlist/core`                                       |
| `pixelsToSamples`                      | `@waveform-playlist/ui-components`                                 | `@waveform-playlist/core`                                       |
| `pixelsToSeconds`                      | `@waveform-playlist/ui-components`                                 | `@waveform-playlist/core`                                       |
| `secondsToPixels`                      | `@waveform-playlist/ui-components`                                 | `@waveform-playlist/core`                                       |

The six conversion functions in `@waveform-playlist/ui-components` were copies of core's with the same arithmetic, so the results do not change.

### Renamed

| Was                                                                                                                                                                                        | Is                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SnapTo` of `@waveform-playlist/ui-components` (`'bar' \| 'beat' \| 'off'`)                                                                                                                | `BeatsAndBarsSnapTo` of `@waveform-playlist/ui-components`, the same three values. `SnapTo` of `@waveform-playlist/core` is another type (a longer list, used by the web components) and is unchanged: do not replace one with the other |
| `ContinuousPlayCheckboxProps`, `LinkEndpointsCheckboxProps`, `EditableCheckboxProps` of `@waveform-playlist/annotations` (`checked`, `onChange`, `className`; `disabled` on the first two) | `AnnotationCheckboxProps` of `@waveform-playlist/annotations` (`className`, `disabled`, `children`): one type for the three, and not the same shape                                                                                      |

### Removed

| Removed                                                                                                                                                                                 | Use                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The controlled `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` of `@waveform-playlist/annotations` (props `checked`, `onChange`, and `disabled` on the first two) | under a playlist provider: the bound component of the same name, without `checked` and `onChange`; `disabled` is still taken, now by all three. Without a provider: a checkbox of your own from `BaseCheckboxWrapper`, `BaseCheckbox` and `BaseCheckboxLabel` of `@waveform-playlist/ui-components` (below) |
| The controlled `DownloadAnnotationsButton` of `@waveform-playlist/annotations` (prop `annotations`)                                                                                     | under a playlist provider: the bound component of the same name, without the prop. Without a provider: `annotations.map(serializeAeneas)` and a download of your own (below)                                                                                                                                |
| `AnnotationsTrack`, `AnnotationsTrackProps` (`@waveform-playlist/annotations`)                                                                                                          | `AnnotationBoxesWrapper` with `height={100}` (its default is 30; `AnnotationsTrack`'s was 100). The other props are the same: `className`, `children`, `width` (`offset` is removed too: see [props and components the packages did not use](#props-and-components-the-packages-did-not-use-are-removed))   |
| `useAnnotationControls`, `UseAnnotationControlsOptions`, `UseAnnotationControlsReturn` (`@waveform-playlist/annotations`)                                                               | under a playlist provider: `useAnnotationOptions()` and `setContinuousPlay`, `setLinkEndpoints`, `setAnnotationsEditable` of `usePlaybackControls()`. Without one: two `useState`s and `updateAnnotationBoundaries` of `@waveform-playlist/core` (below)                                                    |
| `AnnotationUpdateParams` (`@waveform-playlist/annotations`)                                                                                                                             | `AnnotationBoundaryUpdate` of `@waveform-playlist/core`, the same six fields                                                                                                                                                                                                                                |
| `Annotation`, `AnnotationProps` (`@waveform-playlist/annotations`)                                                                                                                      | no one-to-one replacement. It drew one annotation as an overlay with its text edited inside the box. `AnnotationBox` draws a box; `AnnotationList` of `@waveform-playlist/browser` draws and edits the text                                                                                                 |
| `AnnotationIntegration.ContinuousPlayCheckbox`, `.LinkEndpointsCheckbox`, `.EditableCheckbox`, `.DownloadAnnotationsButton` (`@waveform-playlist/browser`)                              | nothing: no component reads them. The integration is `parseAeneas`, `serializeAeneas`, `AnnotationText`, `AnnotationBox`, `AnnotationBoxesWrapper`                                                                                                                                                          |
| `TrackControlsContext`, `useTrackControls` (`@waveform-playlist/ui-components`)                                                                                                         | nothing: no component provided or read the context. A track control panel reads its track with `useTrack()` of `@waveform-playlist/browser`                                                                                                                                                                 |
| `getShortcutLabel` (`@waveform-playlist/browser` and `@waveform-playlist/core`)                                                                                                         | a function of your own that builds the label from the shortcut's fields (below). The `KeyboardShortcut` type and `handleKeyboardEvent` stay in `@waveform-playlist/core` (browser's entry never had those two)                                                                                              |
| `AudioPosition`, `AudioPositionProps` of `@waveform-playlist/ui-components` (prop `formattedTime`)                                                                                      | `AudioPosition` of `@waveform-playlist/browser`, which reads the provider and takes no time. Without a provider: a `<span>` of your own with the text from `formatTime` of `@waveform-playlist/ui-components`                                                                                               |

Removed names do not throw and have no shim. TypeScript reports each leftover import of a removed or moved name. Without TypeScript it depends on the bundler and the kind of module that imports the name. Either the build fails on the missing export (Rollup and Vite; webpack when the importing file is a strict ES module, such as an `.mjs` file or a package with `"type": "module"`; native ES modules fail when the module is loaded), or the name is `undefined` at runtime (CommonJS; webpack for other files, with a warning): then React reports "Element type is invalid" when it is rendered as a component, and calling it is a `TypeError`. Which of the two webpack does was read in its source; the others are how those tools are known to behave and were not tried here.

### Find and replace

**Find:** `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` or `DownloadAnnotationsButton` in an import from `@waveform-playlist/browser`.

**Replace with:** the same names from `@waveform-playlist/annotations`. The JSX does not change.

```tsx
// Before
import {
  WebAudioProvider,
  Waveform,
  ContinuousPlayCheckbox,
  EditableCheckbox,
  DownloadAnnotationsButton,
} from '@waveform-playlist/browser';
import { AnnotationProvider } from '@waveform-playlist/annotations';

// After
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser';
import {
  AnnotationProvider,
  ContinuousPlayCheckbox,
  EditableCheckbox,
  DownloadAnnotationsButton,
} from '@waveform-playlist/annotations';
```

**Find:** `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox` or `EditableCheckbox` imported from `@waveform-playlist/annotations` and rendered with `checked` and `onChange`.

**Replace with:** under a playlist provider, delete the two props and the state behind them; the provider holds the option. To start it from a value, or to keep driving it from your own state, pass the value in the provider's `annotationList` (`editable`, `linkEndpoints`, `isContinuousPlay`).

```tsx
// Before
const [linkEndpoints, setLinkEndpoints] = useState(true);
<LinkEndpointsCheckbox checked={linkEndpoints} onChange={setLinkEndpoints} />;

// After (annotationStore from useCreateAnnotationStore: see the annotation store entry)
const annotationStore = useCreateAnnotationStore(() => initialAnnotations);
<WebAudioProvider
  arrangement={arrangement}
  annotationStore={annotationStore}
  annotationList={{ linkEndpoints: true }}
>
  <LinkEndpointsCheckbox />
</WebAudioProvider>;
```

Without a playlist provider, build the checkbox:

```tsx
import { useId } from 'react';
import {
  BaseCheckboxWrapper,
  BaseCheckbox,
  BaseCheckboxLabel,
} from '@waveform-playlist/ui-components';

function LinkEndpointsToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <BaseCheckboxWrapper>
      <BaseCheckbox
        type="checkbox"
        id={id}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <BaseCheckboxLabel htmlFor={id}>Link Endpoints</BaseCheckboxLabel>
    </BaseCheckboxWrapper>
  );
}
```

**Find:** `<DownloadAnnotationsButton` with an `annotations` prop.

**Replace with:** under a playlist provider, delete the prop: the button downloads the provider's annotations. Without one, write the file yourself:

```tsx
import { serializeAeneas } from '@waveform-playlist/annotations';
import type { AnnotationData } from '@waveform-playlist/core';

function downloadAnnotations(
  annotations: readonly AnnotationData[],
  filename = 'annotations.json'
) {
  const json = JSON.stringify(annotations.map(serializeAeneas), null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
```

**Find:** `ContinuousPlayCheckboxProps`, `LinkEndpointsCheckboxProps`, `EditableCheckboxProps`.

**Replace with:** `AnnotationCheckboxProps` where the type described the library's checkbox. It has no `checked` and no `onChange`: a wrapper of yours that forwarded those two needs its own props type.

**Find:** `AnnotationsTrack`.

**Replace with:** `AnnotationBoxesWrapper`, with the height written out.

```tsx
// Before
<AnnotationsTrack width={timelineWidth}>{boxes}</AnnotationsTrack>

// After
<AnnotationBoxesWrapper height={100} width={timelineWidth}>{boxes}</AnnotationBoxesWrapper>
```

**Find:** `useAnnotationControls`.

**Replace with:** under a playlist provider, the provider's options:

```tsx
// Before
const { continuousPlay, linkEndpoints, setContinuousPlay, setLinkEndpoints } =
  useAnnotationControls();

// After
const { continuousPlay, linkEndpoints } = useAnnotationOptions();
const { setContinuousPlay, setLinkEndpoints } = usePlaybackControls();
```

Without a provider, your own state and core's function. The hook started `linkEndpoints` at `true`; keep that default if you relied on it:

```tsx
// Before
const {
  continuousPlay,
  linkEndpoints,
  setContinuousPlay,
  setLinkEndpoints,
  updateAnnotationBoundaries,
} = useAnnotationControls();

// After
import { updateAnnotationBoundaries } from '@waveform-playlist/core';

const [continuousPlay, setContinuousPlay] = useState(false);
const [linkEndpoints, setLinkEndpoints] = useState(true);
```

`updateAnnotationBoundaries({ annotationIndex, newTime, isDraggingStart, annotations, duration, linkEndpoints })` takes the same object and returns a new array, as the hook's function did (the hook called it).

**Find:** `<Annotation ` and `Annotation,` or `{ Annotation }` in an import from `@waveform-playlist/annotations`. Match the whole word: `AnnotationBox`, `AnnotationText`, `AnnotationProvider` and `AnnotationData` are other names and stay.

**Replace with:** `AnnotationBox` for the box, and `AnnotationList` (`@waveform-playlist/browser`) or `AnnotationText` for the text. There is no component that edits the text inside the box.

**Find:** `getShortcutLabel`, imported from `@waveform-playlist/browser` or from `@waveform-playlist/core`.

**Replace with:** a function of your own. The removed one returned English words joined with `+`: for `metaKey`, `Cmd` on a Mac and `Ctrl` elsewhere; `Ctrl` for `ctrlKey`, left out whenever `metaKey` was also set (so on a Mac a shortcut with both showed `Cmd` only); for `altKey`, `Option` on a Mac and `Alt` elsewhere; `Shift` for `shiftKey`; then `key.toUpperCase()`, so the Space key came out as a blank. Nothing in the library called it. Name the keys and the modifiers in your own words:

```tsx
import type { KeyboardShortcut } from '@waveform-playlist/core';

// Your own names for the keys that need one, in your own language.
const KEY_NAMES: Record<string, string> = { ' ': 'Space' };

const shortcutLabel = (shortcut: KeyboardShortcut): string =>
  [
    shortcut.metaKey ? 'Cmd' : null,
    shortcut.ctrlKey ? 'Ctrl' : null,
    shortcut.altKey ? 'Alt' : null,
    shortcut.shiftKey ? 'Shift' : null,
    KEY_NAMES[shortcut.key] ?? shortcut.key.toUpperCase(),
  ]
    .filter(Boolean)
    .join('+');
```

**Find:** `ClipTrack`, `AudioClip`, `Fade` or `AnnotationData` in an import from `@waveform-playlist/browser`; `TimeFormat` in one; `EffectsFunction` or `TrackEffectsFunction` in one.

**Replace with:** an import from the owner (the table above).

```tsx
// Before
import {
  WebAudioProvider,
  Waveform,
  type ClipTrack,
  type AnnotationData,
  type TimeFormat,
  type EffectsFunction,
} from '@waveform-playlist/browser';

// After
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser';
import type { ClipTrack, AnnotationData } from '@waveform-playlist/core';
import type { TimeFormat } from '@waveform-playlist/ui-components';
import type { EffectsFunction } from '@waveform-playlist/playout';
```

**Find:** `samplesToSeconds`, `secondsToSamples`, `samplesToPixels`, `pixelsToSamples`, `pixelsToSeconds` or `secondsToPixels` in an import from `@waveform-playlist/ui-components`.

**Replace with:** the same names from `@waveform-playlist/core`.

**Find:** `SnapTo` in an import from `@waveform-playlist/ui-components`.

**Replace with:** `BeatsAndBarsSnapTo`. Leave a `SnapTo` imported from `@waveform-playlist/core` alone.

```tsx
// Before
import { BeatsAndBarsProvider, type SnapTo } from '@waveform-playlist/ui-components';
const [snapTo, setSnapTo] = useState<SnapTo>('beat');

// After
import { BeatsAndBarsProvider, type BeatsAndBarsSnapTo } from '@waveform-playlist/ui-components';
const [snapTo, setSnapTo] = useState<BeatsAndBarsSnapTo>('beat');
```

**Find:** `SpectrogramCanvasRegistration` in an import from `@waveform-playlist/browser` or `@waveform-playlist/ui-components`; `TrackMenuItem` in an import from `@waveform-playlist/spectrogram`.

**Replace with:** `SpectrogramCanvasRegistration` from `@waveform-playlist/core`; `TrackMenuItem` from `@waveform-playlist/ui-components`. Both types have the fields they had, except `TrackMenuItem.label`, which was never drawn and is removed (see [props and components the packages did not use](#props-and-components-the-packages-did-not-use-are-removed)). `SpectrogramCanvasRegistration` also gains four optional fields: `offsetSamples` and `durationSamples`, the range of the audio the canvas is drawn for (omitted: the clip's own), and `viewNumber` and `getScrollContainer`, the view the canvas is drawn in and a getter for that view's scrolling element. The library's views give every canvas its view's number, also with one view, so their canvas ids end `@${viewNumber}` (`@1` with one view; see [the canvas id entry](#a-spectrogram-canvas-id-ends-with-its-views-number)).

**Find:** `TrackControlsContext`, `useTrackControls`.

**Replace with:** delete them. The context was never provided by the library, so `useTrackControls()` returned its default, an empty fragment.

**Find:** `AudioPosition` in an import from `@waveform-playlist/ui-components`.

**Replace with:** `AudioPosition` from `@waveform-playlist/browser` under a playlist provider (no `formattedTime` prop), or an element of your own.

**Find:** an object given to `AnnotationIntegrationProvider` (`AnnotationIntegrationContext` since [the aliases were removed](#annotationintegrationprovider-and-spectrogramintegrationprovider-are-replaced-by-their-contexts)) (or typed `AnnotationIntegration`) with the entries `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` or `DownloadAnnotationsButton`.

**Replace with:** delete the four entries, and render your own controls where you rendered the library's.

### Behaviour changes

| Tree or code                                                                                                                                                                                                    | Before                                                                                                                                                                                                                                                                                                                                                                    | After                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The four controls under a playlist provider, without `<AnnotationProvider>`                                                                                                                                     | threw: `useAnnotationIntegration must be used within <AnnotationProvider>. …`                                                                                                                                                                                                                                                                                             | work: they read the playlist provider only                                                                                                                                                                                                                                                                             |
| The four controls without a playlist provider                                                                                                                                                                   | browser's threw (with or without `<AnnotationProvider>`); the controlled ones of the annotations package worked                                                                                                                                                                                                                                                           | throw the playlist hook's message (it names `WebAudioProvider or MediaElementProvider`)                                                                                                                                                                                                                                |
| One of the four still imported from `@waveform-playlist/browser`                                                                                                                                                | the bound control                                                                                                                                                                                                                                                                                                                                                         | a TypeScript error. Without TypeScript: a failed build, or `undefined` at runtime (React reports "Element type is invalid" where it is rendered), depending on the bundler (see above)                                                                                                                                 |
| `<ContinuousPlayCheckbox checked={…} onChange={…} />` (also the other two) imported from `@waveform-playlist/annotations`, under a playlist provider                                                            | showed `checked`, called `onChange`; the provider's option was not touched                                                                                                                                                                                                                                                                                                | `checked` and `onChange` are ignored: the box shows the provider's option and a click sets it; your `onChange` is not called. No error in plain JavaScript; a TypeScript error                                                                                                                                         |
| The same code without a playlist provider                                                                                                                                                                       | worked                                                                                                                                                                                                                                                                                                                                                                    | throws the playlist hook's message                                                                                                                                                                                                                                                                                     |
| `<DownloadAnnotationsButton annotations={…} />` imported from `@waveform-playlist/annotations`                                                                                                                  | downloaded the array it was given                                                                                                                                                                                                                                                                                                                                         | under a playlist provider the prop is ignored and the provider's annotations are downloaded; without one it throws the playlist hook's message                                                                                                                                                                         |
| A custom object passed to `AnnotationIntegrationProvider` (now `AnnotationIntegrationContext`) with its own four control entries                                                                                | browser's four controls rendered your components                                                                                                                                                                                                                                                                                                                          | the four entries are not read by anything. In TypeScript an object literal written where the `AnnotationIntegration` type is expected is an excess-property error when it has them (an object built in an untyped variable first is not)                                                                               |
| `children` of `DownloadAnnotationsButton`                                                                                                                                                                       | browser's button did not pass it on: the label was always "Download JSON"                                                                                                                                                                                                                                                                                                 | the label (default "Download JSON")                                                                                                                                                                                                                                                                                    |
| `title` on `DownloadAnnotationsButton`                                                                                                                                                                          | not taken: the tooltip was "No annotations to download" without annotations and "Download the annotations as JSON" with them                                                                                                                                                                                                                                              | given, it is the tooltip in both cases; left out, the same two sentences                                                                                                                                                                                                                                               |
| `disabled` on `DownloadAnnotationsButton`                                                                                                                                                                       | browser's button did not take it: disabled only while there were no annotations                                                                                                                                                                                                                                                                                           | makes the button unavailable (`aria-disabled="true"`); it is also unavailable while there are no annotations                                                                                                                                                                                                           |
| `children` of the three checkboxes                                                                                                                                                                              | not taken: the labels were fixed                                                                                                                                                                                                                                                                                                                                          | the label (defaults "Continuous Play", "Link Endpoints", "Editable Annotations")                                                                                                                                                                                                                                       |
| `disabled` on the three checkboxes                                                                                                                                                                              | the controlled `ContinuousPlayCheckbox` and `LinkEndpointsCheckbox` of `@waveform-playlist/annotations` took it; `EditableCheckbox` and browser's three did not                                                                                                                                                                                                           | all three take it: the input is disabled and a click changes nothing                                                                                                                                                                                                                                                   |
| `children={null}` on a checkbox                                                                                                                                                                                 | not taken                                                                                                                                                                                                                                                                                                                                                                 | counts as not given, like leaving it out: the default label is drawn. Only `null` and `undefined` do: `false` or `''` (as from `{condition && 'Label'}`) draws an empty label, and the input then has no accessible name. On `DownloadAnnotationsButton` only `undefined` is "not given": `null` draws an empty button |
| `useAnnotationIntegration().ContinuousPlayCheckbox` (or one of the other three control entries) read in your own code                                                                                           | the component                                                                                                                                                                                                                                                                                                                                                             | `undefined`: the integration no longer carries the controls. Import them from `@waveform-playlist/annotations`                                                                                                                                                                                                         |
| The bound `SelectionTimeInputs` when the automatic-scroll setting changes                                                                                                                                       | did not render                                                                                                                                                                                                                                                                                                                                                            | renders once per change: it reads `useDisplaySettings()`, whose value holds the time format and the automatic-scroll setting. (Seen once with a throwaway test; no test in the repository counts it)                                                                                                                   |
| `className` on the four controls, the input classes `continuous-play` and `link-endpoints`, the generated ids                                                                                                   |                                                                                                                                                                                                                                                                                                                                                                           | unchanged                                                                                                                                                                                                                                                                                                              |
| `AutomaticScrollCheckbox`, `MasterVolumeControl`, `SelectionTimeInputs` (the controlled ones of `@waveform-playlist/ui-components` and the bound ones of `@waveform-playlist/browser`, which render them)       | the inputs had the fixed ids `automatic-scroll`, `master-gain`, `audio_start` and `audio_end`, so two of one control on a page shared an id and a label reached the first one's input                                                                                                                                                                                     | each input has a generated id (`useId()`); the input classes `automatic-scroll`, `audio-start` and `audio-end` are unchanged. A selector such as `#master-gain` in your own CSS or tests no longer matches: use the class, the label or the accessible name                                                            |
| `SelectionTimeInputs`: the format the two times are shown and parsed in                                                                                                                                         | the component looked in the page for the first element with the class `time-format` when it mounted and followed that element's `change` events. So it stayed on `hh:mm:ss.uuu` when no `TimeFormatSelect` was on the page or one was mounted later, did not follow `setTimeFormat()` called from code, and on a page with two players followed the first player's select | the bound one of `@waveform-playlist/browser` shows the provider's `timeFormat` under both providers, whatever is on the page. The controlled one of `@waveform-playlist/ui-components` takes `format` (default `hh:mm:ss.uuu`) and reads nothing from the page: pass it the format your own select holds              |
| `AnnotationsTrack` replaced by `AnnotationBoxesWrapper`                                                                                                                                                         | a positioned container, default height 100, no `z-index`                                                                                                                                                                                                                                                                                                                  | the wrapper has `z-index: 110` and a default height of 30: write `height={100}`, and check what it now covers or is covered by                                                                                                                                                                                         |
| `useAnnotationControls()` replaced by your own state                                                                                                                                                            | `linkEndpoints` started `true`, `continuousPlay` `false`                                                                                                                                                                                                                                                                                                                  | whatever your `useState` starts with. The provider's options (`useAnnotationOptions()`) start `false` unless `annotationList` says otherwise                                                                                                                                                                           |
| `SnapTo` imported from `@waveform-playlist/ui-components`                                                                                                                                                       | `'bar' \| 'beat' \| 'off'`                                                                                                                                                                                                                                                                                                                                                | a TypeScript error (types only: nothing changes at runtime). The type is `BeatsAndBarsSnapTo`                                                                                                                                                                                                                          |
| A removed function called in plain JavaScript (`useAnnotationControls()`, `useTrackControls()`, a conversion imported from `@waveform-playlist/ui-components`, `getShortcutLabel` imported from either package) | ran                                                                                                                                                                                                                                                                                                                                                                       | a TypeScript error. Without TypeScript: a failed build, or a `TypeError` where the import is `undefined`, depending on the bundler (see above)                                                                                                                                                                         |

Not changed by this entry: `AnnotationProvider`, `AnnotationBox` and `AnnotationBoxesWrapper` (both change in [a later entry](#props-and-components-the-packages-did-not-use-are-removed) and [`AnnotationBox` draws its edge handles only with `editable`](#annotationbox-draws-its-edge-handles-only-with-editable)), `AnnotationText`, `parseAeneas` and `serializeAeneas` of `@waveform-playlist/annotations`; `WaveformAnnotationBoxes` and `AnnotationList` of `@waveform-playlist/browser`, which still draw nothing without `<AnnotationProvider>`; `useAnnotationIntegration()`, still exported by `@waveform-playlist/browser` (`AnnotationIntegrationProvider` is replaced by `AnnotationIntegrationContext`: [its own entry](#annotationintegrationprovider-and-spectrogramintegrationprovider-are-replaced-by-their-contexts)); `AudioPosition` of `@waveform-playlist/browser`; `SnapTo` and the conversion functions of `@waveform-playlist/core`; the five controls that `@waveform-playlist/ui-components` and `@waveform-playlist/browser` both export.

### What to check after the replacement

1. Search every import from `@waveform-playlist/browser` for the names in the "Moved" table, and the whole project for `getShortcutLabel`: none may remain.
2. Search for `checked=` and `onChange=` on the three annotation checkboxes and for `annotations=` on `DownloadAnnotationsButton`: none may remain.
3. With a strict package manager, every `@waveform-playlist/*` package you now import from is in your `package.json`.

## `createEffectInstance` of `@waveform-playlist/browser/tone` is renamed `createToneEffectInstance`

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

`@waveform-playlist/core` exports a different function under the old name: the effect registry's `createEffectInstance(type, audioContext, params)` (see [the effect registry moves to core](#web-components-the-effect-registry-moves-from-dawcorecomponents-to-waveform-playlistcore)). The one of `@waveform-playlist/browser/tone`, which builds a built-in Tone.js effect from its definition, is renamed. Its arguments, `(definition, initialParams?)`, and its result, an `EffectInstance`, are unchanged. Core's function keeps its name.

**Find:** `createEffectInstance` in an import from `@waveform-playlist/browser/tone`.

**Replace with:**

```tsx
// Before
import { createEffectInstance, getEffectDefinition } from '@waveform-playlist/browser/tone';

const instance = createEffectInstance(getEffectDefinition('reverb')!, { decay: 2 });

// After
import { createToneEffectInstance, getEffectDefinition } from '@waveform-playlist/browser/tone';

const instance = createToneEffectInstance(getEffectDefinition('reverb')!, { decay: 2 });
```

A leftover import of the old name does not throw and has no shim: see [what a leftover import does](#one-owner-per-exported-name-the-annotation-controls-move-to-the-annotations-package-re-exports-and-unused-exports-are-removed).

## `calculateDuration` is removed from `@waveform-playlist/core`: use `samplesToSeconds`

**Package:** `@waveform-playlist/core`.

Core's `calculateDuration(sampleCount, sampleRate)` returned `sampleCount / sampleRate`, which is what `samplesToSeconds(samples, sampleRate)` of core returns. `@waveform-playlist/engine` exports a different `calculateDuration(tracks)`, the end of the last clip in seconds; that one stays. With a strict package manager, `@waveform-playlist/core` must be in your own `package.json` to import `samplesToSeconds` from it.

**Find:** `calculateDuration` in an import from `@waveform-playlist/core`.

**Replace with:**

```ts
// Before
import { calculateDuration } from '@waveform-playlist/core';

const seconds = calculateDuration(buffer.length, buffer.sampleRate);

// After
import { samplesToSeconds } from '@waveform-playlist/core';

const seconds = samplesToSeconds(buffer.length, buffer.sampleRate);
```

## `FadeConfig` is imported from `@waveform-playlist/core`

**Package:** `@waveform-playlist/media-element-playout` (types only: nothing changes at runtime).

`@waveform-playlist/media-element-playout` re-exported core's `FadeConfig` type and no longer does. `MediaElementTrackOptions.fadeIn` and `fadeOut`, `setFadeIn` and `setFadeOut` take the same type as before. With a strict package manager (pnpm), an app that has `@waveform-playlist/core` only as a dependency of another package adds it to its own `package.json` before importing from it.

**Find:** `FadeConfig` in an import from `@waveform-playlist/media-element-playout`.

**Replace with:**

```ts
// Before
import type { FadeConfig } from '@waveform-playlist/media-element-playout';

// After
import type { FadeConfig } from '@waveform-playlist/core';
```

## Keyboard shortcuts yield to the focused control

**Packages:** `@waveform-playlist/core` (`handleKeyboardEvent`), `@waveform-playlist/browser` (`useKeyboardShortcuts`, `usePlaybackShortcuts`, `<KeyboardShortcuts>`).

A shortcut no longer fires for a key that the focused control uses itself. This fixes controls that could not be operated from the keyboard, and it changes what `Space` does right after you click a control:

| Focus is on                                                             | Before                                                | Now                                                                                  |
| ----------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------ |
| a `<button>` you clicked or tabbed to (Mute, Zoom In, your own buttons) | `Space` toggled playback and did not press the button | `Space` and `Enter` press the button                                                 |
| a `<select>` dropdown                                                   | `Space`, `Escape`, `0` and other shortcuts fired      | every key goes to the dropdown                                                       |
| a slider, checkbox or text input                                        | no shortcut fired                                     | unchanged                                                                            |
| a link                                                                  | `Space` toggled playback                              | unchanged for `Space`; `Enter` follows the link and no longer runs an Enter shortcut |
| anything except a text field, while a modal dialog is open              | `Escape` stopped playback and the dialog stayed open  | `Escape` closes the dialog                                                           |

`Space` is play/pause whenever focus is not on a control.

**Find:** nothing to search for in most apps; this is a behaviour change. Check any flow or test of yours that clicks a button and then presses `Space` expecting play/pause, and any element given `role="button"` without being a real `<button>` (those are not covered and still let shortcuts through).

**Replace with:** if a button of yours should not keep focus after a click, release it in the click handler:

```tsx
<button
  onClick={(event) => {
    toggleSomething();
    event.currentTarget.blur(); // Space is play/pause again
  }}
>
  Toggle
</button>
```

Do this only where it helps pointer users and the button is still reachable with `Tab`; a keyboard user who pressed the button loses their place when it blurs. The built-in buttons need nothing: after a click on `PlayPauseButton`, Space presses it again and toggles playback, and a built-in button that is unavailable (`aria-disabled="true"`, such as Stop after it stopped playback) lets Space and Enter through to the shortcuts.

If you call `handleKeyboardEvent` yourself, the rule is applied for you. For your own key listeners, `keyBelongsToFocusedControl(event)` from `@waveform-playlist/core` answers the same question.

## Undo and Escape during a drag

**Packages:** `@waveform-playlist/core` (`handleKeyboardEvent`), `@waveform-playlist/browser` (`useEditorControls`, `<KeyboardShortcuts>`, `useClipDragHandlers`, `ClipInteractionProvider`)

- **Undo and redo do nothing while a clip move, a clip trim or a track-reorder drag is in progress:** the keys of `<KeyboardShortcuts undo />` and `useEditorControls().undo()` / `redo()`. Before, an undo pressed with the mouse button held undid the step before the drag, and the drop then landed the clip away from the pointer; during a track drag it left the control panels' DOM (tab) order out of step with the screen. The arrangement's own `undo()` is not stopped.
- **An Escape that something other than a shortcut has already handled fires no shortcut.** `handleKeyboardEvent` skips an Escape whose default was prevented before it ran, unless a shortcut list prevented it (two lists that both bind Escape both run, as before). This is how Escape during a drag only cancels the drag: dnd-kit prevents the key's default when it cancels, so Stop and the annotation deselect do not also run, and the next Escape is handled as usual.

**Find:** code of yours that calls `preventDefault()` on an Escape `keydown` before the library's listener sees it (a listener on an element, or on `window` in the capture phase), for example to close a menu or popup, and that expects Escape to stop playback as well.

**Replace with:** don't call `preventDefault()` on that Escape if Stop should run too; or call the action yourself (`usePlaybackControls().stop()`).

## Meter levels and recording progress are sources, not state

**Packages:** `@waveform-playlist/browser` (`useOutputMeter`, `<Waveform recordingState>`), `@waveform-playlist/recording` (`useMicrophoneLevel`, `useRecording`, `useIntegratedRecording`). New types in `@waveform-playlist/core`; new hooks in `@waveform-playlist/ui-components` and `@waveform-playlist/recording`.

Meter levels change about 60 times a second, and a recording's elapsed time and preview peaks change every animation frame. The hooks used to return them as React state, so the component that called the hook re-rendered at that rate. They now return a **source**: an object with a stable identity, `subscribe(listener)` and `getSnapshot()`. The hook's component no longer re-renders when the value changes.

```typescript
// From @waveform-playlist/core
interface ValueSource<T> {
  subscribe(listener: (value: T) => void): () => void; // returns unsubscribe
  getSnapshot(): T;
}
type MeterSource = ValueSource<{ levels: number[]; peakLevels: number[]; rmsLevels: number[] }>;
type RecordingProgressSource = ValueSource<{ duration: number; peaks: (Int8Array | Int16Array)[] }>;
```

The five entries below each replace removed fields. They all use the same four ways to read a source:

| You had                                          | Use                                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `<SegmentedVUMeter levels={…} peakLevels={…} />` | `<SegmentedVUMeter meter={meter} />` (new prop; draws to the DOM, no re-render)                   |
| values read in render (labels, custom bars)      | `useMeterLevels(meter)` / `useRecordingProgress(progress)`: state, 10 updates a second by default |
| values that must be state at full rate           | `useSyncExternalStore(source.subscribe, source.getSnapshot)`                                      |
| an effect that depended on the value             | `source.subscribe(callback)` inside the effect                                                    |

`useMeterLevels` and the generic `useThrottledValue` are exported from `@waveform-playlist/ui-components`; `useRecordingProgress` from `@waveform-playlist/recording`. All three take `{ updateRate }` (updates per second).

`SegmentedVUMeter`'s `levels` and `peakLevels` props still work. The `meter` prop is an addition, and needs no migration by itself.

### `useOutputMeter`

`levels`, `peakLevels` and `rmsLevels` are removed from the return value. It is now `{ meter, resetPeak, error }`.

**Find:** `useOutputMeter(`.

**Replace with:**

```tsx
// Before
const { levels, peakLevels } = useOutputMeter({ channelCount: 2, isPlaying });
<SegmentedVUMeter levels={levels} peakLevels={peakLevels} />;

// After
const { meter } = useOutputMeter({ channelCount: 2, isPlaying });
<SegmentedVUMeter meter={meter} />;
```

If you read the numbers in render:

```tsx
// Before
const { levels, peakLevels, rmsLevels } = useOutputMeter({ channelCount: 2 });

// After
import { useMeterLevels } from '@waveform-playlist/ui-components';

const { meter } = useOutputMeter({ channelCount: 2 });
const { levels, peakLevels, rmsLevels } = useMeterLevels(meter);
```

### `useMicrophoneLevel`

`levels`, `peakLevels`, `rmsLevels` and the scalars `level` and `peakLevel` are removed. The return value is now `{ meter, resetPeak, error }`.

**Find:** `useMicrophoneLevel(`.

**Replace with:**

```tsx
// Before
const { levels, peakLevels } = useMicrophoneLevel(stream, { channelCount: 2 });
<SegmentedVUMeter levels={levels} peakLevels={peakLevels} />;

// After
const { meter } = useMicrophoneLevel(stream, { channelCount: 2 });
<SegmentedVUMeter meter={meter} />;
```

The scalars have no direct replacement. Take the maximum across channels:

```tsx
// Before
const { level, peakLevel } = useMicrophoneLevel(stream);

// After
const { meter } = useMicrophoneLevel(stream);
const { levels, peakLevels } = useMeterLevels(meter);
const level = Math.max(...levels);
const peakLevel = Math.max(...peakLevels);
```

### `useRecording`

`duration` and `peaks` are removed and replaced by `progress`, a `RecordingProgressSource`. The deprecated `level` and `peakLevel` (always `0`) are removed with no replacement; use `useMicrophoneLevel`.

**Find:** `useRecording(`.

**Replace with:**

```tsx
// Before
const { isRecording, duration, peaks, audioBuffer } = useRecording(stream);

// After
import { useRecordingProgress } from '@waveform-playlist/recording';

const { isRecording, progress, audioBuffer } = useRecording(stream);
const { duration, peaks } = useRecordingProgress(progress);
```

`useRecordingProgress` re-renders its component 10 times a second by default. If you only passed the values to the preview's `recordingState`, do not call it; pass `progress` itself (see below). After a stop, `progress.getSnapshot().duration` is the length of the recorded buffer, the same as `audioBuffer.duration`.

### `useIntegratedRecording`

`duration`, `level`, `peakLevel`, `levels`, `peakLevels`, `rmsLevels` and `recordingPeaks` are removed. Two sources replace them: `meter` (the microphone levels) and `progress` (the take's elapsed time and preview peaks).

**Find:** `useIntegratedRecording(`.

**Replace with:**

```tsx
// Before
const { isRecording, duration, levels, peakLevels, recordingPeaks } = useIntegratedRecording(
  tracks,
  setTracks,
  selectedTrackId,
  { currentTime }
);

<SegmentedVUMeter levels={levels} peakLevels={peakLevels} />;
<span>{duration.toFixed(1)}s</span>;

// After (the hook takes the arrangement: see its entry below)
const { isRecording, meter, progress } = useIntegratedRecording(arrangement, selectedTrackId, {
  currentTime,
});

<SegmentedVUMeter meter={meter} />;
<ElapsedTime progress={progress} />;

// A small component of its own, so only the label re-renders.
function ElapsedTime({ progress }: { progress: RecordingProgressSource }) {
  const { duration } = useRecordingProgress(progress);
  return <span>{duration.toFixed(1)}s</span>;
}
```

An effect that depended on `duration` (auto-scrolling to follow the take, for example) becomes a subscription:

```tsx
// Before
useEffect(() => {
  if (isRecording) followTake(duration);
}, [isRecording, duration]);

// After
useEffect(() => {
  if (!isRecording) return;
  followTake(progress.getSnapshot().duration);
  return progress.subscribe(({ duration }) => followTake(duration));
}, [isRecording, progress]);
```

### `<Waveform recordingState>`

Applies to the `recordingState` prop of v16's `<Waveform>` and `<PlaylistVisualization>`, which is now the `recordingState` of the `<WaveformRecordingPreview>` part (see the view entry). `durationSamples` and `peaks` are removed; pass the `progress` source from `useRecording` or `useIntegratedRecording` instead. Only the live preview clip follows it frame by frame.

**Find:** `recordingState=`.

**Replace with:**

```tsx
// Before
<Waveform
  recordingState={
    isRecording
      ? {
          isRecording: true,
          trackId: selectedTrackId,
          startSample,
          durationSamples: Math.floor(duration * sampleRate),
          peaks: recordingPeaks,
          bits: 16,
          latencyOffset,
        }
      : undefined
  }
/>

// After: the preview is a part of the view's tracks (see the view entry); the take's
// session is useRecordingSession({ isRecording, trackId: recordingTrackId })
<WaveformTracks>
  {isRecording && recordingTrackId ? (
    <WaveformRecordingPreview
      recordingState={{
        isRecording: true,
        trackId: recordingTrackId, // NOT the selected track id: see "a take stays on its track" below
        startSample,
        progress,
        bits: 16,
        latencyOffset,
      }}
    />
  ) : null}
</WaveformTracks>
```

If you produce the take's data yourself instead of using the recording hooks, build a source with `createValueSource` from `@waveform-playlist/core` and publish a new `{ duration, peaks }` object for each update:

```tsx
import { createValueSource, type RecordingProgress } from '@waveform-playlist/core';

const { source: progress, publish } = createValueSource<RecordingProgress>({
  duration: 0,
  peaks: [new Int16Array(0)],
});

// On each update. Publish new objects and arrays; do not change the old ones in place.
publish({ duration: seconds, peaks: nextPeaks });
```

**Behaviour change:** while a take is recording, the displayed timeline used to end exactly 10 seconds after the take and grow on every frame. It now grows in 10-second steps and ends between 10 and 20 seconds after the take, so the track rows are not resized on every frame.

## `activeEffects` is replaced by `effects` and `useActiveEffects()`

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

`useDynamicEffects()` no longer returns `activeEffects`. The effect list is replaced on every parameter change, and while it was React state of the hook, the component that called `useDynamicEffects()` (usually the root of the page) re-rendered on every slider step. The hook now returns `effects`, a source (`ValueSource<ActiveEffect[]>` from `@waveform-playlist/core`), and does not re-render when the chain changes. Everything else it returns keeps its identity between renders. Reading `activeEffects` from it gives `undefined` (a type error in TypeScript).

**Find:** `activeEffects` destructured or read from `useDynamicEffects()`.

**Replace with:** `effects` from the hook, and the new `useActiveEffects(effects)` hook in the component that draws the rack:

```tsx
// Before
import { useDynamicEffects } from '@waveform-playlist/browser/tone';

const { activeEffects, removeEffect } = useDynamicEffects();

// After
import { useDynamicEffects, useActiveEffects } from '@waveform-playlist/browser/tone';

const { effects, removeEffect } = useDynamicEffects();
const activeEffects = useActiveEffects(effects);
```

Both versions are lines from the body of one component. That is the smallest change, and that component re-renders on every chain change as it did before. Keep a single `useDynamicEffects()` call per master chain, the one whose `masterEffects` is given to `<WebAudioProvider effects={…}>`: a second call creates a second, empty chain. To stop the page re-rendering, move the `useActiveEffects()` call into the rack component:

```tsx
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  useDynamicEffects,
  useActiveEffects,
  type UseDynamicEffectsReturn,
} from '@waveform-playlist/browser/tone';

function App({ arrangement }: { arrangement: Arrangement }) {
  const masterFx = useDynamicEffects();

  return (
    <WebAudioProvider arrangement={arrangement} effects={masterFx.masterEffects}>
      <MasterRack masterFx={masterFx} />
      <Waveform />
    </WebAudioProvider>
  );
}

function MasterRack({ masterFx }: { masterFx: UseDynamicEffectsReturn }) {
  const activeEffects = useActiveEffects(masterFx.effects);

  return (
    <ul>
      {activeEffects.map((effect) => (
        <li key={effect.instanceId}>
          {effect.definition.name}
          <button onClick={() => masterFx.removeEffect(effect.instanceId)}>Remove</button>
        </li>
      ))}
    </ul>
  );
}
```

A component that calls `useActiveEffects()` re-renders when the chain changes (an effect added, removed, moved, bypassed, or a parameter set).

`ActiveEffect.kind` changed as well: see the next entry. `ActiveEffect` has a new optional `wetParam`.

**Behaviour change:** built-in effects with no wet control (compressor, limiter, gate, 3-band EQ) are now disconnected from the chain while bypassed. Before, `toggleBypass` did nothing audible for them during playback.

## `ActiveEffect.kind`: `'native'` is renamed `'tone'`, and `'custom'` is added

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

`ActiveEffect['kind']` (and `TrackActiveEffect['kind']`, the same type) was `'native' | 'wam'`. It is now `'tone' | 'wam' | 'custom'`:

- `'tone'` is a built-in Tone.js effect. This is the value that used to be `'native'`.
- `'wam'` is a hosted WAM plugin, unchanged.
- `'custom'` is new: a type registered with `registerEffect()` from `@waveform-playlist/core`.

The rename removes a clash. In `@waveform-playlist/core` and `@dawcore/components`, "native" means a registry effect built from native Web Audio nodes; in the React hooks it meant a Tone.js effect, which is the opposite. With registry effects now usable in React, the built-in entries are named for what they are.

**Find:** `kind === 'native'`, `kind !== 'native'`, `case 'native'` and `kind: 'native'` where the value is an `ActiveEffect` or `TrackActiveEffect` from `useDynamicEffects()` / `useTrackDynamicEffects()`.

**Replace with:** `'tone'`, and handle `'custom'` wherever the code branches on every kind:

```tsx
// Before
if (effect.kind === 'native') {
  // built-in Tone.js effect
} else {
  // WAM plugin
}

// After
if (effect.kind === 'tone') {
  // built-in Tone.js effect
} else if (effect.kind === 'wam') {
  // WAM plugin
} else {
  // 'custom': a type registered with registerEffect()
}
```

Do not change `kind: 'native'` in `<daw-editor>` code. `EffectState` and `SerializedEffectEntry` from `@dawcore/components` (`editor.getEffectsState()`, `editor.setEffectsState()`) still use `'native'` for a registry effect, and chains saved from `<daw-editor>` are unaffected.

## Effect chains survive a remount, and unmount no longer disposes them

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

`useDynamicEffects()` and `useTrackDynamicEffects()` used to dispose every effect instance when their component unmounted, and an `addWamEffect` that was still loading at that moment rejected. React runs the same cleanup for a real unmount, a StrictMode remount, Fast Refresh and a hidden `<Activity>`, and in the last three the chain has to be there afterwards. The hooks now have no cleanup: a chain keeps its list and its live instances across a remount, like any React state.

What changes for your code:

- **Releasing instances.** After a real unmount the instances are disposed when the chain is garbage-collected (a `FinalizationRegistry`). That is best effort: not prompt and not guaranteed. If an effect must stop at a known moment (an AudioWorklet that keeps processing, a WAM plugin), call `clearAllEffects()`, or `clearTrackEffects(trackId)` for each track, before the component goes away.
- **Adds in flight.** An unmount no longer aborts an add. `clearAllEffects()` / `clearTrackEffects(trackId)` do: an add that is still waiting (a custom effect's `prepare`, a WAM plugin loading) rejects with an "aborted: the effects chain was cleared" error and nothing is appended.
- **Default effects on mount.** The list survived a StrictMode remount before as well, so this is not new, but it is now the whole chain that survives: an unguarded mount effect adds its defaults twice in development, and both are live. Add defaults behind a ref guard.

**Find:** `useEffect` calls with an empty or stable dependency list that call `addEffect(`, `addEffectToTrack(`, `addWamEffect(` or `addWamEffectToTrack(`; and code that relied on unmounting a component to stop its effects.

**Replace with:**

```tsx
// Unguarded: two reverbs under StrictMode in development
useEffect(() => {
  addEffect('reverb');
}, [addEffect]);

// Guarded: one
const addedDefaults = useRef(false);
useEffect(() => {
  if (addedDefaults.current) return;
  addedDefaults.current = true;
  addEffect('reverb').catch(console.error);
}, [addEffect]);
```

```tsx
// To dispose the effects at a known moment, for example when a panel that
// owns the hooks is closed for good: call this from the handler that closes
// it. Do not call it from an effect cleanup, which also runs on a StrictMode
// remount and Fast Refresh.
masterFx.clearAllEffects();
tracks.forEach((track) => trackFx.clearTrackEffects(track.id));
```

## `trackEffectsState` is replaced by `getTrackEffects(trackId)`

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

`useTrackDynamicEffects()` no longer returns `trackEffectsState` (a `Map` of every track's effects), for the same reason as the entry above. It returns `getTrackEffects(trackId)`, which gives one track's chain as a source; the same source is returned for the same track id. The `TrackEffectsState` type is removed. New: `reorderTrackEffects(trackId, fromIndex, toIndex)`.

**Find:** `trackEffectsState`, and the type `TrackEffectsState`.

**Replace with:** `useActiveEffects(getTrackEffects(trackId))` in the component that draws that track's effects:

```tsx
// Before
import { useTrackDynamicEffects } from '@waveform-playlist/browser/tone';

const { trackEffectsState } = useTrackDynamicEffects();
const trackEffects = trackEffectsState.get(trackId) ?? [];

// After
import {
  useTrackDynamicEffects,
  useActiveEffects,
  type UseTrackDynamicEffectsReturn,
} from '@waveform-playlist/browser/tone';

// The component that called useTrackDynamicEffects() before still does, once,
// and passes the result to one component per track.
function TrackEffectsPanel({ trackIds }: { trackIds: string[] }) {
  const trackFx = useTrackDynamicEffects();

  return (
    <>
      {trackIds.map((trackId) => (
        <TrackEffects key={trackId} trackId={trackId} trackFx={trackFx} />
      ))}
    </>
  );
}

function TrackEffects({
  trackId,
  trackFx,
}: {
  trackId: string;
  trackFx: UseTrackDynamicEffectsReturn;
}) {
  const trackEffects = useActiveEffects(trackFx.getTrackEffects(trackId));

  return (
    <ul>
      {trackEffects.map((effect) => (
        <li key={effect.instanceId}>{effect.definition.name}</li>
      ))}
    </ul>
  );
}
```

The "Before" lines are from the body of the component that called the hook. Keep one `useTrackDynamicEffects()` call for the app, the one whose `getTrackEffectsFunction` is passed to the provider's `trackEffects` prop (see [the entry below](#track-effects-are-passed-to-the-provider-not-set-on-tracks)): a second call creates a second, empty set of chains.

`useActiveEffects()` is a hook, so it cannot be called in a loop over tracks: give each track its own component, as above. A track with no effects gives an empty array. `TrackActiveEffect` is now the same type as `ActiveEffect`.

`getTrackEffectsFunction(trackId)` now returns the same function for the same track id and never `undefined`.

## Track effects are passed to the provider, not set on tracks

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/playout`, `@waveform-playlist/browser`.

A track no longer carries its effects function. `ClipTrack.effects` is removed, and so is `effects` in `AudioTrackConfig` (the configs of the removed `useAudioTracks`). The provider has a `trackEffects` prop instead, and `createToneAdapter` a `trackEffects` option: a function from a track id to that track's effects function (or `undefined` for none).

Why: attaching the function meant copying every track object whenever the tracks changed, and in v16 every such copy disposed the engine and built a new one.

An `effects` field left on a track object is ignored at runtime: the chain is silently not connected. TypeScript reports it only where the object is checked against `ClipTrack` directly.

**Find:** `effects:` inside a `tracks.map(` (usually a `tracksWithEffects` memo), `effects` in an `AudioTrackConfig`, and `.effects` read from a track.

**Replace with:** the `trackEffects` prop:

```tsx
// Before
const { getTrackEffectsFunction } = useTrackDynamicEffects();

const tracksWithEffects = useMemo(
  () => tracks.map((track) => ({ ...track, effects: getTrackEffectsFunction(track.id) })),
  [tracks, getTrackEffectsFunction]
);

<WebAudioProvider tracks={tracksWithEffects} onTracksChange={setTracks}>

// After
const { getTrackEffectsFunction } = useTrackDynamicEffects();

<WebAudioProvider arrangement={arrangement} trackEffects={getTrackEffectsFunction}>
```

Delete the memo. (`arrangement` replaces `tracks` and `onTracksChange`: see [`WebAudioProvider` takes an `arrangement`](#webaudioprovider-takes-an-arrangement-tracks-ontrackschange-and-deferenginerebuild-are-removed).)

A fixed effects function per track, which used to be `effects` in the track config, is keyed by track id as well. Give the track an id you know, `audioTrack({ id, src })` (without it an id is generated and is on the track once it is in the arrangement; an empty string counts as no id). Ids must be unique: the arrangement refuses a duplicate track id.

```tsx
// Before
const { tracks } = useAudioTracks([
  { src: 'vocals.mp3', name: 'Vocals', effects: vocalReverb },
  { src: 'drums.mp3', name: 'Drums' },
]);

<WebAudioProvider tracks={tracks}>

// After
const arrangement = useCreateArrangement(() => [
  audioTrack({ id: 'vocals', src: 'vocals.mp3', name: 'Vocals' }),
  audioTrack({ id: 'drums', src: 'drums.mp3', name: 'Drums' }),
]);

// Module level, or memoized: any stable object.
const effectsByTrackId: Record<string, TrackEffectsFunction | undefined> = {
  vocals: vocalReverb,
};

<WebAudioProvider arrangement={arrangement} trackEffects={(trackId) => effectsByTrackId[trackId]}>
```

**When the function is called:** each time a track's audio graph is built, with the `trackEffects` function from the latest render. Passing a new function identity rebuilds nothing, so an inline arrow is fine. Returning a different effects function for a track that is already built takes effect the next time that track is built. So return the same function for the same track id for as long as the track exists; to change what a track's chain does while it plays, change the chain behind a stable function, which is what `useTrackDynamicEffects()` does.

**With your own adapter:** the provider's `trackEffects` prop, like `effects`, reaches the default Tone.js adapter only. If you pass `createAdapter`, give the function to the adapter yourself:

```tsx
// Before
<WebAudioProvider tracks={tracksWithEffects} createAdapter={() => createToneAdapter()}>

// After
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={() => createToneAdapter({ trackEffects: getTrackEffectsFunction })}
>
```

Also removed:

- The `TrackEffectsFunction` type exported from `@waveform-playlist/core` (it only typed the removed field). **Find:** `TrackEffectsFunction` imported from `@waveform-playlist/core`. **Replace with:** the same name from `@waveform-playlist/playout`.
- The deprecated `WaveformTrack` type from `@waveform-playlist/browser`. **Replace with:** `ClipTrack` from `@waveform-playlist/core`.

## A track has a kind: audio or MIDI, never both

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/engine`, `@waveform-playlist/playout`, `@waveform-playlist/browser`, `@waveform-playlist/recording`. (`loadMidiTracks` of `@dawcore/midi` makes MIDI tracks.)

`ClipTrack` has a new required field, `kind: 'audio' | 'midi'`. Every clip on an audio track is an audio clip, and every clip on a MIDI track has `midiNotes`. Before, a track could hold both, and the kind was guessed from the clips.

What sets it:

- `createTrack({ name, clips })` makes an audio track; pass `kind: 'midi'` for a MIDI track.
- `audioTrack()` makes an audio track. `loadMidiTracks` makes MIDI tracks.
- A track object you write by hand needs the field. A MIDI track without it is read as an audio track and rejected.

:::danger A track that breaks the rule throws

`EditorEngine.setTracks()`, `addTrack()` and `updateTrack(id, track)` throw an `Error` for a track whose clips do not match its kind, before changing anything. The message names the track and the clip.

**Under `WebAudioProvider` the throw reaches whoever offered the track.** The provider takes an arrangement (see [A refused track throws at the call](#a-refused-track-throws-at-the-call-onerror-is-for-an-engine-that-cannot-be-built)), whose `setTracks()`, `addTrack()` and `updateTrack()` check the track the same way: a track refused in the `useCreateArrangement` initializer is a render error for the nearest error boundary above the component that calls it, and one refused by `arrangement.addTrack()` is that call's exception. The provider's `onError` is not called for it.

An `onReady` callback that throws is a separate report: `[waveform-playlist] The onReady callback threw: …` is logged as a console error and `onError` is called with the error, and the playlist is ready.

If you call an `EditorEngine` yourself, the throw is synchronous: wrap the call in `try`/`catch`, or call `assertTrackKind(track)` from `@waveform-playlist/core` first.

:::

**Find:**

- Track objects written by hand: object literals typed `ClipTrack`, and anything added to the arrangement (or, before it, pushed into the provider's `tracks`) that did not come from `createTrack`, `audioTrack` or `loadMidiTracks`. TypeScript reports each one (`Property 'kind' is missing`).
- Tracks holding `midiNotes` clips that are built with `createTrack({ … })` and no `kind`.
- Saved projects: track data stored before this release has no `kind`.
- Tracks that hold audio clips and MIDI clips together.

**Replace with:**

```tsx
// Before
const drums: ClipTrack = {
  id: 'drums',
  name: 'Drums',
  clips,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
};
const keys = createTrack({ name: 'Keys', clips: [midiClip] });

// After
const drums: ClipTrack = {
  id: 'drums',
  kind: 'audio',
  name: 'Drums',
  clips,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
};
const keys = createTrack({ name: 'Keys', kind: 'midi', clips: [midiClip] });
```

For saved data and for tracks that mixed the two, `splitTrackByKind(track)` from `@waveform-playlist/core` gives back valid tracks:

```tsx
import { splitTrackByKind } from '@waveform-playlist/core';

const tracks = savedTracks.flatMap((track) => splitTrackByKind(track));
```

The argument may lack `kind`, so saved data type-checks without a cast.

- A track whose clips are all of one kind comes back as one track with that kind set. An empty track keeps the kind it has, or becomes an audio track.
- A track holding both comes back as two. The audio track keeps the id; the MIDI track gets the id plus `-midi` (or the id you pass as the second argument) and the same name, volume, pan, mute and solo.

After a split the two tracks are separate: each has its own fader, mute and solo, and its own effects chain. If you key `trackEffects` or other per-track state by id, give the new MIDI track its own entry.

**What else changes:**

- **Rendering.** A MIDI track is drawn as a piano roll, including while it is empty, and an audio track never is. `'piano-roll'` is no longer a render mode: see [the section below](#piano-roll-is-removed-from-rendermode).
- **Recording.** A take cannot be recorded onto a MIDI track, and a take now stays on the track it was started on. See [the next section](#useintegratedrecording-a-take-stays-on-its-track-pass-recordingtrackid-to-the-preview): it needs a code change in every app that shows the live preview.
- **Tone.js adapter (`createToneAdapter`).** A track is one playout track under its own id. The second playout track that a mixed track used to get, under the id plus `:midi`, no longer exists; if you reached into `TonePlayout` with that id, use the track's id. The `trackInput` getter of `ToneTrack`, which existed to join the two, is removed: a track's effects function already receives that node as its first argument.

## `'piano-roll'` is removed from `RenderMode`

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/ui-components`, `@waveform-playlist/browser`.

`RenderMode` is now `'waveform' | 'spectrogram' | 'both'`. A piano roll is not a mode you choose: it is how a MIDI track is drawn. Render modes apply to audio tracks only, and a `renderMode` on a MIDI track does nothing. With the spectrogram integration mounted, the default track panel of a MIDI track no longer shows the track menu (the render-mode choices and the spectrogram settings).

**Find:** the string `'piano-roll'` in TypeScript or JSX: `renderMode: 'piano-roll'` on a track, `renderMode="piano-roll"` on `<SmartChannel>`, comparisons such as `mode === 'piano-roll'`, and `switch` statements over `RenderMode`. TypeScript reports each one.

**Replace with:**

```tsx
// Before: a track drawn as a piano roll
const keys = createTrack({ name: 'Keys', clips: [midiClip], renderMode: 'piano-roll' });

// After: a MIDI track
const keys = createTrack({ name: 'Keys', kind: 'midi', clips: [midiClip] });
```

```tsx
// Before: asking a track how it is drawn
const isPianoRoll = track.renderMode === 'piano-roll';

// After
const isPianoRoll = track.kind === 'midi';
```

If you render `<SmartChannel>` from `@waveform-playlist/ui-components` yourself, it now draws a piano roll whenever it is given `midiNotes` (an empty array included; `null` and `undefined` mean an audio clip) and ignores `renderMode` and the spectrogram props for that clip:

```tsx
// Before
<SmartChannel renderMode="piano-roll" midiNotes={clip.midiNotes} {...rest} />

// After
<SmartChannel midiNotes={clip.midiNotes} {...rest} />
```

Pass `midiNotes` only for a MIDI clip, and pass the same array while the notes are unchanged: before, a missing `midiNotes` in piano-roll mode was drawn as an empty piano roll; now a missing `midiNotes` means an audio clip.

In a page rendered by `<Waveform>`, the channel element of each MIDI clip has the attribute `data-piano-roll`, and each track row has `data-track-kind="audio"` or `"midi"`, for styling and tests.

## `useIntegratedRecording`: a take stays on its track; pass `recordingTrackId` to the preview

**Packages:** `@waveform-playlist/recording`.

:::warning Change `recordingState.trackId` in every recording UI

`useIntegratedRecording` returns a new field, **`recordingTrackId`**. Pass it as `recordingState.trackId` (now on `<WaveformRecordingPreview>`, see the view entry) in place of the selected track id. If you keep passing the selected track id, the live preview is drawn on whichever track the user selects during a take, while the finished clip is added to the track the take was started on.

:::

What changed:

- **The take belongs to the track it was started on.** The track that is selected when `startRecording()` is called receives the clip. Before, the clip went to whichever track was selected when the take _stopped_, so selecting another track mid-take moved it. The target can no longer be switched while a take is running, as in `<daw-editor>`.
- **`recordingTrackId: string | null`** is that track's id while a take is running, and `null` whenever `isRecording` is false: before a take, after it stops (also when it stops by itself because the microphone was unplugged), and after a start that failed.
- **A MIDI track is refused.** `startRecording()` returns `false` and sets `error` when the selected track is a MIDI track. Before, the take was added to the MIDI track and replaced the MIDI clips it overlapped.
- **A second `startRecording()` while a take is running or starting returns `false`** and changes nothing.

**Find:** `recordingState=` on `<Waveform>` (or `PlaylistVisualization`), and any other place that uses the selected track id to mean "the track being recorded": a guard that stops the take when that track is removed, a label that names it, a call to `setRecordingActive(true, trackId)` made after the take has started.

**Replace with:**

```tsx
// Before
const { isRecording, startRecording, stopRecording } = useIntegratedRecording(
  tracks,
  setTracks,
  selectedTrackId,
  { currentTime }
);

<Waveform
  recordingState={
    isRecording && selectedTrackId
      ? { isRecording: true, trackId: selectedTrackId, startSample /* … */ }
      : undefined
  }
/>;

// After
const { isRecording, progress, recordingTrackId, startRecording, stopRecording } =
  useIntegratedRecording(arrangement, selectedTrackId, { currentTime });
useRecordingSession({ isRecording, trackId: recordingTrackId });

<WaveformTracks>
  {isRecording && recordingTrackId ? (
    <WaveformRecordingPreview
      recordingState={{
        isRecording: true,
        trackId: recordingTrackId,
        startSample,
        progress,
        bits: 16,
      }}
    />
  ) : null}
</WaveformTracks>;
```

```tsx
// Before: stop the take when its track is removed
if (isRecording && removedTrack.id === selectedTrackId) await stopRecording();

// After
if (isRecording && removedTrack.id === recordingTrackId) await stopRecording();
```

The selected track id decides where the _next_ take starts. The hook's first arguments change too: [`useIntegratedRecording` takes the arrangement](#useintegratedrecording-takes-the-arrangement-a-take-is-one-undo-step).

## `addEffect` and `addEffectToTrack` return a promise

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

`addEffect(effectId)` and `addEffectToTrack(trackId, effectId)` returned `void`. They now return `Promise<string>`, resolving with the new entry's `instanceId`. A built-in effect is still in the chain before the call returns, so code that does not use the return value keeps working. An id that is neither a built-in effect nor a type registered with `registerEffect()` now rejects; before, it logged a console error and did nothing.

**Find:** `addEffect(` and `addEffectToTrack(`.

**Replace with:** handle the rejection wherever the id is not a constant you know to be valid, and `await` the call if you need the id:

```tsx
// Before
addEffect(effectId);

// After
addEffect(effectId).catch((err) => showError(err));

// or, to use the new entry (inside an async function, such as an event handler)
const handleAddReverb = async () => {
  const instanceId = await addEffect('reverb');
  updateParameter(instanceId, 'decay', 3);
};
```

The promise also rejects when the chain could not be wired with the new effect (the previous chain is restored and nothing is added), and when `clearAllEffects()` / `clearTrackEffects(trackId)` ran while a custom effect was still preparing. For a custom effect, `updateParameter` ignores a value that is not a number.

`availableEffects` used to be the fixed list of built-ins. It now also lists registered custom types, only in native-context mode, and it is read when the component that called the hook renders: register custom effects before the component that shows the picker renders.

The promise exists because the same functions now add custom effects (types registered with `registerEffect()` from `@waveform-playlist/core`), whose `prepare` step is asynchronous. See [Custom Effects](./guides/effects.md#custom-effects).

## Offline effects functions are never `undefined`

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

`createOfflineEffectsFunction()` and `createOfflineTrackEffectsFunction(trackId)` returned `undefined` when the chain had no active effect, and a new function on every call that captured the chain as it was at that moment. They now always return a function: the same one on every call (per track id for the track variant), which reads the chain when the export runs. With no active effect it passes the audio straight through.

**Find:** `createOfflineEffectsFunction(` and `createOfflineTrackEffectsFunction(`, in particular an `undefined` check on the result, or code that calls them again to pick up a changed chain.

**Replace with:**

```tsx
// Before: undefined meant "no effects"
const offlineEffects = createOfflineEffectsFunction();
const hasEffects = offlineEffects !== undefined;

// After: ask the chain
const offlineEffects = createOfflineEffectsFunction();
const hasEffects = effects.getSnapshot().some((effect) => !effect.bypassed);
```

```tsx
// Before: called at export time so that it saw the current chain
<ExportWavButton effectsFunction={createOfflineEffectsFunction()} />;

// After: unchanged code, but the value is stable and may be created once
const offlineEffects = createOfflineEffectsFunction();
<ExportWavButton effectsFunction={offlineEffects} />;
```

Passing `undefined` as `effectsFunction` (to export without the master chain) still works; the hooks just no longer do it for you.

## `EffectInstance.effect` is replaced by `input` and `output`

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

An `EffectInstance` (returned by `createEffectInstance`, now [`createToneEffectInstance`](#createeffectinstance-of-waveform-playlistbrowsertone-is-renamed-createtoneeffectinstance), and `createWamEffectInstance`) had one node, `effect`. It now has `input` (where the chain connects in) and `output` (where it continues from), because a registered custom effect can have two different nodes. For a Tone.js effect and a WAM plugin they are the same node.

**Find:** `.effect` read from an `EffectInstance` or `WamEffectInstance`.

**Replace with:**

```tsx
// Before
const instance = createEffectInstance(definition);
source.connect(instance.effect);
instance.effect.connect(destination);

// After
import { connect } from 'tone';

const instance = createToneEffectInstance(definition);
connect(source, instance.input);
connect(instance.output, destination);
```

The nodes are typed `ToneAudioNode | AudioNode`, so use Tone's `connect()` helper, which accepts both, or `instance.connect(destination)` for the outgoing side.

Also changed: `EffectDefinition['category']` is now `EffectCategory`, the known category names or any other string (a registered custom effect names its own). `BuiltInEffectCategory` is the closed union it used to be. An exhaustive `switch` over `category` needs a `default` case.

## `EditorEngine`: the arrangement owns the tracks, the mix and the undo history

**Packages:** `@waveform-playlist/engine`, `@waveform-playlist/browser`.

This entry is for code that calls an `EditorEngine` itself: an engine you construct, or the one behind `useEngineRefs().playoutRef`. A React app on `WebAudioProvider` makes the arrangement itself and gives it to the provider: see [`WebAudioProvider` takes an `arrangement`](#webaudioprovider-takes-an-arrangement-tracks-ontrackschange-and-deferenginerebuild-are-removed).

The tracks, the per-track mix and the undo history now have one owner, the arrangement (`createArrangement()` from `@waveform-playlist/engine`). An engine built without the new `arrangement` option makes its own, so constructing and calling an engine works as before, except for the eight changes that have a heading below and the seven listed under [Also changed](#also-changed-in-the-engine) at the end. One more heading, [The arrangement's own API](#the-arrangements-own-api-clips-that-are-still-loading), is about code written against the arrangement itself, which is new. The [engine guide](/docs/framework-agnostic/engine#the-arrangement) describes the arrangement.

### `getState().tracks` is read-only

`EngineState.tracks` is now `readonly ClipTrack[]` and is no longer a copy: it is the engine's own array, shared with the undo history. Before, every `getState()` and every `statechange` carried a fresh copy of each track and of its `clips` array, so a write to a track or to the array of clips changed only your copy; the clip objects were already the engine's. `PlayoutAdapter.setTracks` receives a `readonly ClipTrack[]` too.

Under `WebAudioProvider` the tracks you read (`arrangement.getTracks()`, `useArrangementTracks(arrangement)`, `useTimeline().tracks`) are read-only too. The arrangement's own tracks are frozen as described next; in `useTimeline().tracks` a track that holds a clip still loading is a copy without that clip, not frozen itself (its clips are). Do not write to either.

Outside production builds (`process.env.NODE_ENV` is not `'production'`) the tracks array, each track, its `clips` array and each clip are frozen, so a write throws a `TypeError` in a module. In a production build nothing is frozen and a write silently changes the engine's state and its undo history. What a clip refers to (its `AudioBuffer`, peaks, fades, notes) is not frozen.

**Find:**

- Assignments to a track or clip that came from `engine.getState().tracks`, from a `statechange` listener's `state.tracks`, or from the arrangement: `track.name = …`, `track.clips.push(…)`, `clip.start = …`.
- `tracks.sort(…)`, `tracks.splice(…)` and other writes to the array itself, for `engine.getState().tracks`, a listener's `state.tracks` and the arrangement's tracks.
- Variables typed `ClipTrack[]` that are assigned `engine.getState().tracks`. TypeScript reports each one (`The type 'readonly ClipTrack[]' is 'readonly' and cannot be assigned to the mutable type 'ClipTrack[]'`).
- A custom `PlayoutAdapter` whose `setTracks`, `addTrack` or `updateTrack` writes to the tracks it is given.

**Replace with:**

```typescript
// Before
const state = engine.getState();
const track = state.tracks.find((t) => t.id === id);
track.name = 'Bass';
engine.updateTrack(id, track);

// After
const track = engine.getState().tracks.find((t) => t.id === id);
if (track) {
  engine.updateTrack(id, { ...track, name: 'Bass' });
}
```

```tsx
// Under WebAudioProvider: change a track through the arrangement
arrangement.updateTrack(id, (track) => ({ ...track, name: 'Bass' }));
```

```typescript
// Before
const tracks: ClipTrack[] = engine.getState().tracks;

// After
const tracks: readonly ClipTrack[] = engine.getState().tracks;
// or, when you need an array of your own to sort or splice:
const mine = [...engine.getState().tracks];
```

`setTracks()`, `addTrack()` and `updateTrack()` copy the tracks they are given, so the objects you pass in are never frozen and stay yours.

Also changed: `state.tracks` is the same array until the tracks or the mix change, and a track that did not change is the same object from one state to the next (except across a `setTracks()`, which copies every track it is given). Code that relied on a new array per `statechange` (an effect keyed on `state.tracks`) now runs only when something in it changed.

### A track's `volume`, `muted`, `soloed` and `pan` fields seed the mix once

The mix is kept by track id, apart from the track objects. A track's own four fields are read when its id has no mixer entry yet. Otherwise they are not read: `setTracks()` keeps the mix of an id that is in the tracks it replaces, and `updateTrack(id, track)` keeps the track's mix (also when the new track has another id). `addTrack()` reads them, also for the id of a track removed earlier. Before, `setTracks()` and `updateTrack(id, track)` took the mix from the fields of the tracks they were given.

`getState().tracks` and the tracks an adapter receives carry the current mix in those fields.

**Find:** code that changes a track's mix by passing a track with other `volume`, `muted`, `soloed` or `pan` values to `engine.setTracks()` or `engine.updateTrack(id, track)`.

**Replace with:**

```typescript
// Before
engine.updateTrack(id, { ...track, volume: 0.5, muted: true });

// After
engine.setTrackVolume(id, 0.5);
engine.setTrackMute(id, true);
```

The current mix holds an entry for each current track, and each undo and redo step holds the mix it had: a removed track's entry goes with it, and is in the step from before the removal, so undoing the removal brings it back. A track that enters later with that id (`addTrack()`, `setTracks()`) is seeded from its own fields.

### The mixer setters are undo steps; undo, redo and an abort bring back the mix of the state they return to

`setTrackVolume()`, `setTrackMute()`, `setTrackSolo()` and `setTrackPan()` (on the engine and on the arrangement) are undo steps: each call pushes one and clears the redo steps. Before, they made no step, and an undo step was a copy of the tracks with the mix they had when the step was made, so a fader move alone could not be undone, and undoing a clip move also undid a fader move made after it (the step held the mix from before the move). Now each saved state holds the tracks and the mix, and `undo()`, `redo()` and `abortTransaction()` bring back both: an undo takes back the last change, a fader move as well as a clip edit, and leaves an earlier fader move alone. Undoing a `removeTrack()` brings the track back with the mix it had; undoing an `updateTrack()` that gave a track a new id brings back the old id with the mix it had then. An undoable mixer call made inside an open transaction is part of it: an abort takes it back, and the commit's step holds it (a call with `{ undoable: false }` is written into the transaction's base, so an abort keeps it). An undo that changes only the mix increments `mixerVersion` and not `tracksVersion`, and reaches the adapter through its mixer setters, not `updateTrack`.

The setters take a last argument, `options?: MixerChangeOptions` (exported type):

- `{ gesture: id }`: calls with the same id, one after another, are one step (a fader drag). `createMixerGesture()` (from `@waveform-playlist/core`) makes the ids for one control and `gesture.attach(input)` ends a gesture on the input's own events; see [Mixer moves](/docs/framework-agnostic/engine#mixer-moves) in the engine guide.
- `{ undoable: false }`: no step. The value is also written into every undo and redo state, so no undo or redo brings back an older one. It wins over `gesture`, and an abort does not take it back.

`setTrackRecording(trackId, recording)` (new, on the engine and the arrangement) marks the track a take is recording onto: it plays muted for the take (`getState().tracks` and the adapter have it muted) while its mute in `arrangement.getMixer()` stays as it is. It is not an undo step, and it is not a record-arm.

**Find:**

- `setTrackVolume(`, `setTrackMute(`, `setTrackSolo(` and `setTrackPan(` called from a slider's `input` handler: each call is now a step.
- The same calls made for a value that is not the user's edit: automation, a mix restored from a saved project, a value synced from elsewhere, a mute set around a recording.
- Code or tests that expect `undo()` after a mixer call to take back an earlier clip edit, or `canRedo` to survive a mixer call.
- Code that keeps an earlier mix itself to set it back after an undo.

**Replace with:**

```typescript
// Before
slider.addEventListener('input', () => engine.setTrackVolume(trackId, slider.valueAsNumber));
engine.setTrackVolume(trackId, automationValue);

// After
import { createMixerGesture } from '@waveform-playlist/core';

const gesture = createMixerGesture(); // one per slider
gesture.attach(slider);
slider.addEventListener('input', () =>
  engine.setTrackVolume(trackId, slider.valueAsNumber, { gesture: gesture.id })
);
engine.setTrackVolume(trackId, automationValue, { undoable: false });
```

For a recording mute, use `engine.setTrackRecording(trackId, true)` and `false` instead of `setTrackMute`: nothing to remember and set back. Code that kept an earlier mix to set it back after an undo can go: the undo does it.

### Duplicate track ids and duplicate clip ids throw

`setTracks()`, `addTrack()` and `updateTrack(id, track)` now throw an `Error` whose message starts with `[waveform-playlist]`, before changing anything, for:

- two tracks with the same id (`setTracks`), a track whose id another track has (`addTrack`), or a track given a new id that another track has (`updateTrack`);
- two clips with the same id on one track (all three), two tracks holding one clip id (`setTracks`), or a clip whose id another track already holds (`addTrack`, `updateTrack`, and the arrangement's `addClip`). Clip ids are unique in the arrangement: a cache keyed by clip id, such as the peaks the React editor derives, would otherwise hold one entry for two clips. A clip keeps its id when it moves to another track: take it off its track before you put it on the other, in one transaction for one undo step (`<daw-editor>` does so when a `<daw-clip>` moves to another `<daw-track>`).

Before, such tracks were accepted. Under `WebAudioProvider` the arrangement refuses them at the call that offers them, as for a track of the wrong kind (see [A refused track throws at the call](#a-refused-track-throws-at-the-call-onerror-is-for-an-engine-that-cannot-be-built)).

**Find:** places that build track or clip ids by hand (an index, a file name, a copied clip that keeps its id), ids that are unique per track only (such as `clip-0` on every track), and saved projects.

**Replace with:** an id per track, and an id per clip across all tracks. `createTrack()`, `createClipFromSeconds()` and `createClipFromTicks()` of `@waveform-playlist/core` generate a new id on every call; for ids of your own, `crypto.randomUUID()`. An id built from a track and an index (`${trackId}-${index}`) is unique for the clips you load, but not for a clip added later to a track whose clip of that index has moved away. Do not reuse the id of a clip you removed either: the undo history can still hold it, and when you add the new clip without an undo step (`addTrack`, or the arrangement's `addClip`, without `{ undoable: true }`), the removed clip is taken out of every older state, so an undo of its removal no longer brings it back.

```typescript
// Before: a duplicated clip keeps its id
const copy = { ...clip, start: clip.start + clip.duration };

// After
const copy = { ...clip, id: crypto.randomUUID(), start: clip.start + clip.duration };
```

### `updateTrack(id, track)` with an unknown id does nothing

Before, `engine.updateTrack(id, track)` for an id no track has still pushed an undo step, incremented `tracksVersion`, called the adapter and emitted `statechange`, while the tracks stayed as they were. Now it changes nothing: no undo step, no adapter call, no `statechange`. The track is still checked first, so one whose clips do not match its kind throws.

**Find:** `engine.updateTrack(id, track)` used to send a track the engine does not hold to the adapter.

**Replace with:** `engine.addTrack(track)` for a new track.

### `commitTransaction()` and `clearHistory()` emit `statechange`; a mixer setter for a track that is not in the current tracks does not

- `commitTransaction()` emits one `statechange` when the transaction changed something, and `clearHistory()` when there was history to clear. Before, neither emitted, and `canUndo` / `canRedo` in the last state could be out of date.
- `commitTransaction()` adds no undo step, and emits nothing, when the tracks and the mix are back where the transaction began (the same track objects in the same order and the same mixer values). Before, a transaction in which anything had changed always added a step.
- `setTrackVolume()`, `setTrackMute()`, `setTrackSolo()` and `setTrackPan()` act on a track that is in the current tracks. For any other id they still call the adapter, but no longer increment `mixerVersion` or emit `statechange`, and nothing is stored. That includes a removed track whose removal can still be undone: a value set while it is away is not there when an undo brings it back.

**Find:** `statechange` listeners that count emissions, or that do work on every emission without comparing `tracksVersion` / `mixerVersion`; and code that waits for a `statechange` after a mixer setter for a track that is not in the current tracks, or that sets the mix of a removed track before undoing the removal.

**Replace with:** compare `state.tracksVersion` and `state.mixerVersion` with the last values seen to decide what to do. Neither changes on a `statechange` that is about the history alone. Set a track's mix while the track is in the tracks (after the undo, not before).

### `undo()` and `redo()` abort an open transaction first

Between `beginTransaction()` and `commitTransaction()`, `undo()` and `redo()` now abort the transaction (its changes are dropped) and then undo or redo the step before it. Before, they acted on the history while the transaction stayed open. `setTracks()` also ends an open transaction: a `commitTransaction()` or `abortTransaction()` after it logs a console warning and does nothing.

**Find:** `undo()` or `redo()` reachable while a drag is in progress (a keyboard shortcut during a pointer drag).

**Replace with:** nothing, if aborting the drag is what you want and the drag ends there. Otherwise call `commitTransaction()` before `undo()`.

After an `undo()` that aborted the transaction there is no transaction any more. A drag handler that goes on calling `moveClip(…, skipAdapter)` for later pointer moves makes each of them an undo step of its own, and its `commitTransaction()` or `abortTransaction()` at the end logs a console warning and does nothing. A host that offers undo during a drag has to cancel the gesture when undo is pressed (stop handling its pointer moves), or not offer undo while a drag is in progress.

The built-in editors do not offer undo during a drag: `useEditorControls().undo()` / `redo()` and `<KeyboardShortcuts undo />` do nothing while a clip move, a clip trim or a track-reorder drag is in progress (see [Undo and Escape during a drag](#undo-and-escape-during-a-drag)), and `<daw-editor>` does the same and opens its drag's transaction only when the pointer has passed the drag threshold. Escape cancels the drag in both. The arrangement's own `undo()` is not stopped: in React it still lands the clip away from the pointer (the drags there open no transaction), and in `<daw-editor>` `editor.engine.undo()` still aborts the drag's transaction this way.

### `addTrack()` is not an undo step unless `{ undoable: true }`

`engine.addTrack(track)` no longer makes an undo step. A track your code adds is the content the app loads, like a project a DAW opens: no `undo()`, `redo()` or `abortTransaction()` takes it out, because the track is also written into every undo and redo state and into the base of an open transaction. The redo steps are kept. In an older state the track goes after the nearest track before it (in the current order) that the state holds, or first when it holds none of them. An older state that holds another track of the same id (one removed earlier) loses that track first, and a step that then changes nothing is dropped. Before, each `addTrack()` pushed an undo step and cleared the redo steps, so an undo right after loading took the loaded track out, and apps called `clearHistory()` after their first load to prevent it.

`engine.addTrack(track, { undoable: true })` is one undo step, as `addTrack()` was. Use it when the add is the user's own edit: a dropped or picked file, a "new track" button. `removeTrack()` is unchanged: one undo step.

The arrangement has the same option on its `addTrack()`, and an `addClip(trackId, clip, options?)` that adds a clip the same way (see [The arrangement's own API](#the-arrangements-own-api-clips-that-are-still-loading) for the arrangement, which is new).

**Find:** calls of `addTrack()`, and the `clearHistory()` calls made after a first load:

```bash
grep -rnE '\.(addTrack|clearHistory)\(' src
```

For each `addTrack()` call, decide whether it is the user's edit. Each `clearHistory()` that only made the first load not undoable can go.

**Replace with:**

```typescript
// Before: tracks loaded at start, then the history cleared so that Undo does not remove them
for (const track of loadedTracks) engine.addTrack(track);
engine.clearHistory();

// After: an add is not an undo step
for (const track of loadedTracks) engine.addTrack(track);
```

```typescript
// Before: each dropped file was an undo step
for (const track of droppedTracks) engine.addTrack(track);

// After: the user's drop, one undo step for all its files
engine.beginTransaction();
for (const track of droppedTracks) engine.addTrack(track, { undoable: true });
engine.commitTransaction();
```

### The arrangement's own API: clips that are still loading

`createArrangement()`, the `Arrangement` type and everything on it are new in this version, so there is no earlier code to change. Three things to know when you write against it, because they differ from the engine's methods of the same names:

- **The clips in `arrangement.getTracks()` are `AudioClip | LoadingClip`.** The arrangement's tracks are `ArrangementTrack` (from `@waveform-playlist/core`), not `ClipTrack`: a clip whose audio is not loaded yet is a `LoadingClip`, which has `src` and optional `start`, `duration` and `offset` in seconds, and no `sourceDuration` or `audioBuffer`. `engine.getState().tracks` is still `readonly ClipTrack[]`: it leaves the loading clips out, and so do `getState().duration` and the tracks a `PlayoutAdapter` receives. The engine's own `setTracks()`, `addTrack()` and `updateTrack()` still take `ClipTrack`.
- **A loading clip on a MIDI track throws.** `createArrangement({ tracks })`, `arrangement.setTracks()`, `arrangement.addTrack()` and `arrangement.updateTrack()` throw for a `kind: 'midi'` track that holds a `LoadingClip`, before anything changes, with the error for a track whose clips do not match its kind (see [A track has a kind](#a-track-has-a-kind-audio-or-midi-never-both)). A loading clip is an audio clip.
- **`updateTrack()` keeps the clip objects the track already holds,** whether it is given a track object or a function of the current track. Every other clip object is copied. A clip you did not replace is therefore the same object before and after.

**Find:** code that reads `sourceDuration` or `audioBuffer` from a clip of `arrangement.getTracks()`, relies on its `start`, `duration` or `offset` being a number, or passes such a clip to a function that takes an `AudioClip`. TypeScript reports each one (`Property 'audioBuffer' does not exist on type 'LoadingClip'`; a loading clip's `start`, `duration` and `offset` are optional).

**Replace with:**

```typescript
import { isLoadingClip } from '@waveform-playlist/core';

for (const track of arrangement.getTracks()) {
  for (const clip of track.clips) {
    if (isLoadingClip(clip)) {
      // clip.src, and clip.start / clip.duration / clip.offset in seconds (each may be undefined)
      continue;
    }
    // an AudioClip: clip.start, clip.duration, clip.offset are numbers
    clip.audioBuffer;
  }
}
```

The [engine guide](/docs/framework-agnostic/engine#loading-audio) describes loading: which sources are fetched, `arrangement.sources`, `arrangement.retry()`, the `loadSource` option and `attachDecodeContext()`.

**A download that stops arriving fails after 30 seconds.** The arrangement's default loader fails a source when no response has started, or no new bytes have arrived, for 30 seconds: the source is `failed` with an `Error` whose `name` is `'TimeoutError'`, and `arrangement.retry(src)` starts it again. A download that keeps arriving is never cut off. `createArrangement({ sourceStallTimeout })` (and the same option of `useCreateArrangement`) changes the time in milliseconds, `Infinity` switches it off, and `sourceTimeout` adds a limit on the total time of one load, which is off unless set. See [A load that takes too long](/docs/framework-agnostic/engine#a-load-that-takes-too-long).

### Also changed in the engine

- **Undo, redo and `abortTransaction()` send the adapter only the tracks that differ.** When the same track ids are there before and after, the adapter's `updateTrack` is called for each track that changed (one `setTracks` per changed track for an adapter without `updateTrack`), and an undo of a reorder calls no adapter method. Before, every track was sent again. "The same tracks" is decided by track id: before, it was decided by the number of tracks, so an undo that swapped one track for another sent `updateTrack` calls; now it sends one `setTracks`.
- **A change made from inside a `statechange` listener is delivered after the one being handled.** Every listener gets the states in the order the changes were made. Before, the inner change was emitted at once, so listeners registered later saw the newer state first. The adapter call for the inner change is also made later, after the outer change has reached every listener; if it throws, the error reaches the caller of the outer method.
- **`selectedTrackId` is cleared when its track goes away by an undo, a redo or an aborted transaction, or when `updateTrack(id, track)` gives the track a new id.** `setTracks()` still leaves it alone.
- **A track given a new id through `updateTrack(id, track)` keeps its mix,** whatever the new track's mixer fields say, and the adapter receives every track through `setTracks` instead of an `updateTrack` call under the old id.
- **After `dispose()`, the engine's track, clip, mixer and history methods change its arrangement but call no adapter and emit no `statechange`, and `setTempo()` does nothing.** Before, they still called the disposed adapter.
- **`updateTrack(id, track)` calls the adapter only when the track plays differently.** When the new track's clips are the same clip objects in the same order (objects taken from this track in `getState().tracks`) and its own fields are unchanged, the adapter is not called; the undo step and the `statechange` are as before. Before, the adapter's `updateTrack` was called every time. `updateTrack(id)` with no track still sends the track every time.
- **Two or more track edits made from inside one `statechange` or `subscribe` listener run rebuild the adapter.** The first of them is delivered after the tracks have changed again, so the engine sends the adapter every track once (`setTracks`, which can interrupt playback); the edits still waiting make no adapter call. One track edit made from inside a listener is sent as itself (`updateTrack`, `addTrack` or `removeTrack`). A reorder and a move made with `skipAdapter` count as track edits here. If a rebuild matters, make several track edits from an event handler, not from inside a listener (a transaction does not change this: it groups undo steps, not adapter calls). After an adapter call for a track change has thrown, the next track change sends every track.

**Find:** a custom `PlayoutAdapter` or a test that counts `setTracks` / `updateTrack` calls after an undo; `engine.updateTrack(id, track)` with an unchanged track, used to make the adapter rebuild that track (use `engine.updateTrack(id)`); `statechange` listeners that call an engine method and rely on later listeners seeing that change first; code that reads `selectedTrackId` after an undo; calls on an engine after `dispose()`.

**Replace with:** nothing for an adapter that implements `updateTrack(trackId, track)` and `setTracks(tracks)` by replacing what it holds. In a listener, read the state it is handed, not `engine.getState()`, when it needs the state of the change it is handling.

## Web components: the effect registry moves from `@dawcore/components` to `@waveform-playlist/core`

**Packages:** `@dawcore/components`, `@waveform-playlist/core`.

This entry is for code that uses `<daw-editor>`. It is listed here because the registry is now shared: one `registerEffect()` call makes a custom effect available to `<daw-editor>` and to the React effects hooks.

`@dawcore/components` no longer exports `registerEffect`, `getEffectDefinitions`, `createEffectInstance`, or the types `EffectDefinition`, `EffectParamDef` and `EffectInstance`. They are exported from `@waveform-playlist/core`, where two of the types have new names. `@dawcore/components` still exports `EffectState` and `SerializedEffectEntry`, and the `native-*` built-ins are still registered when `@dawcore/components` is imported (each only if that name is not already registered, so a type you registered under a `native-*` name first is kept).

**Find:** imports of any of these names from `@dawcore/components`.

**Replace with:** the same import from `@waveform-playlist/core`, added to your `package.json` as a direct dependency:

| From `@dawcore/components` | From `@waveform-playlist/core`  |
| -------------------------- | ------------------------------- |
| `registerEffect`           | `registerEffect`                |
| `getEffectDefinitions`     | `getEffectDefinitions`          |
| `createEffectInstance`     | `createEffectInstance`          |
| `EffectDefinition` (type)  | `NativeEffectDefinition` (type) |
| `EffectInstance` (type)    | `NativeEffectInstance` (type)   |
| `EffectParamDef` (type)    | `EffectParamDef` (type)         |

```typescript
// Before
import { registerEffect, type EffectDefinition } from '@dawcore/components';

const definition: EffectDefinition = {
  /* … */
};
registerEffect('my-effect', definition);

// After
import { registerEffect, type NativeEffectDefinition } from '@waveform-playlist/core';

const definition: NativeEffectDefinition = {
  /* … */
};
registerEffect('my-effect', definition);
```

The definition shape is unchanged apart from two additions: an optional `prepare(audioContext)` hook on the definition, and an optional `label` on `EffectParamDef`. New in core: `unregisterEffect(type)`, and `prepareEffect(type, audioContext)`, which runs a type's async `prepare` hook (on `<daw-editor>`, the new method `editor.prepareEffect(type)`). One rule of `NativeEffectInstance` is now stated and relied on by both hosts: the host owns every connection out of `output` and disconnects all of them when it rewires the chain, so do not connect `output` to anything inside the effect (take a feedback tap from a node before it).

Core's `createEffectInstance(type, audioContext, params)` builds a registered effect. The function of `@waveform-playlist/browser/tone` that builds a built-in Tone.js effect, `createEffectInstance(definition, initialParams)` until now, is [renamed `createToneEffectInstance`](#createeffectinstance-of-waveform-playlistbrowsertone-is-renamed-createtoneeffectinstance).

## Web components: `KeyBinding` and the shortcut map types are imported from `@waveform-playlist/core`

**Package:** `@dawcore/components` (types only: nothing changes at runtime).

`@dawcore/components` declared its own `KeyBinding`, the same type as `@waveform-playlist/core`'s (`Pick<KeyboardShortcut, 'key' | 'ctrlKey' | 'shiftKey' | 'metaKey' | 'altKey'>`), and no longer exports it. `PlaybackShortcutMap`, `SplittingShortcutMap` and `UndoShortcutMap` are now exported from `@waveform-playlist/core`, and no longer from `@dawcore/components`: React's `<KeyboardShortcuts>` takes the same maps.

**Find:** `KeyBinding`, `PlaybackShortcutMap`, `SplittingShortcutMap` or `UndoShortcutMap` in an import from `@dawcore/components`.

**Replace with:**

```ts
// Before
import type { KeyBinding, PlaybackShortcutMap } from '@dawcore/components';

// After
import type { KeyBinding, PlaybackShortcutMap } from '@waveform-playlist/core';
```

`@waveform-playlist/core` is a peer dependency of `@dawcore/components`, installed with the other peers in [Getting Started](/docs/web-components/getting-started#installation). With a strict package manager it must be in your own `package.json` to be imported.

## Web components: `<daw-track kind="midi">` declares a MIDI track

**Packages:** `@dawcore/components`.

This entry is for code that uses `<daw-editor>`. A `<daw-track>` now has a `kind` attribute, `audio` (the default) or `midi`, and holds clips of that kind only. `render-mode="piano-roll"` no longer exists: a MIDI track is always drawn as a piano roll, and `render-mode` (`waveform` or `spectrogram`) is for audio tracks. The old value, on the attribute or in `addTrack` / `updateTrack`, logs a console warning that names `kind="midi"` and is treated as `waveform`.

`editor.loadMidi()` and `editor.addTrack({ midi: { notes } })` set the kind for you and need no change.

**Find:**

- `<daw-track render-mode="piano-roll">` in markup, and `setAttribute('render-mode', 'piano-roll')` / `track.renderMode = 'piano-roll'` in scripts.
- `editor.addTrack({ renderMode: 'piano-roll', clips: [{ midiNotes }] })`.
- A `<daw-track>` that has both `<daw-clip src>` children and clips with `midiNotes`.

**Replace with:**

```html
<!-- Before -->
<daw-track name="Piano" render-mode="piano-roll"></daw-track>

<!-- After -->
<daw-track name="Piano" kind="midi"></daw-track>
```

```typescript
// Before
await editor.addTrack({ name: 'Piano', renderMode: 'piano-roll', clips: [{ midiNotes }] });

// After
await editor.addTrack({ name: 'Piano', kind: 'midi', clips: [{ midiNotes }] });
```

Put audio clips and MIDI clips on separate `<daw-track>` elements.

**What happens to a clip of the wrong kind:** it is not added, and the editor dispatches `daw-clip-error` with `{ trackId, clipId, error }` (for a clip with no `<daw-clip>` element, such as the `<daw-track src>` shorthand, `clipId` is the id the editor gave it). This covers:

- when a track loads: a MIDI clip (no `src`) on an audio track, and a `<daw-clip src>` on a MIDI track;
- `editor.addClip()` with a `src` onto a MIDI track (the promise rejects, nothing is fetched);
- `midiNotes` assigned to a source-less clip of an audio track.

If every clip of a track is refused, the track enters with no clips, `daw-track-error` follows, and `addTrack()` still resolves with its id. Listen for `daw-clip-error`: an un-migrated `render-mode="piano-roll"` track shows up as that event and an empty track.

A `<daw-clip>` appended to a track later is checked the same way: a source-less clip on a MIDI track is added (not an undo step: what the page adds never is), on an audio track it is refused with `daw-clip-error`.

Also:

- Set `kind` before the track is added to the editor. A later change is not applied: the `<daw-track>` element logs a console warning, the track keeps its kind (which the `kind` property returns), and the `kind` attribute keeps what the page wrote. To change the kind, remove the track and add one of the other kind.
- `editor.startRecording()` onto a MIDI track records nothing and dispatches `daw-recording-error`.
- `editor.tracks` entries have a `kind` field, and `TrackConfig` (the argument of `addTrack`) an optional one. The exported `TrackDescriptor` and `TrackWithId` types therefore have a new required field: code that builds one of them by hand must add `kind`.

## Playout adapters are not given a track's view fields

**Packages:** `@waveform-playlist/engine` (`PlayoutAdapter`), `@waveform-playlist/core` (`TRACK_VIEW_FIELDS`, `PlayoutTrack`), `@waveform-playlist/playout`, `@dawcore/transport`.

The fields that say how a track is drawn are listed in core's `TRACK_VIEW_FIELDS`: `name`, `color`, `height`, `renderMode`, `spectrogramConfig`, `spectrogramColorMap`. The engine gives an adapter its tracks without them (core's `PlayoutTrack`), and a change of those fields alone makes no adapter call: a rename or a render-mode choice during playback no longer stops the track's audio on the native transport (it stayed silent until the track's next clip). It is still an undo step and a `statechange`, and `getState().tracks` keeps the fields. The adapter's tracks are copies that share the engine's clips, so they are not the same objects as `getState().tracks`.

An adapter whose own methods still say `ClipTrack` keeps compiling (TypeScript checks method parameters bivariantly) and reads `undefined` for those fields at runtime; only the search below finds it.

**Find:** in a `PlayoutAdapter` of your own, a read of `track.name`, `track.color`, `track.height`, `track.renderMode`, `track.spectrogramConfig` or `track.spectrogramColorMap` on a track the engine gave it; and a comparison of a given track with `engine.getState().tracks` by identity.

**Replace with:** the track's id, or the fields from `engine.getState().tracks` (or `arrangement.getTracks()`) when the adapter really needs one; compare by id.

```ts
// Before
setTracks(tracks: readonly ClipTrack[]): void {
  for (const track of tracks) console.log(`building ${track.name}`);
}
// After
setTracks(tracks: readonly PlayoutTrack[]): void {
  for (const track of tracks) console.log(`building ${track.id}`);
}
```

## `WebAudioProvider` takes an `arrangement`: `tracks`, `onTracksChange` and `deferEngineRebuild` are removed

**Packages:** `@waveform-playlist/browser`.

The provider no longer takes a tracks array from your state and hands changes back. It takes an **arrangement**, an `Arrangement` from `@waveform-playlist/engine` that you make with `useCreateArrangement` from `@waveform-playlist/browser`. The arrangement owns the tracks and their clips, the mix (volume, mute, solo, pan by track id), the undo history and the loading of the audio the clips name. The provider derives everything it publishes from it and writes nothing back, except the mark on the track a take records onto (`setTrackRecording`, see [the take's track entry](#the-track-a-take-records-onto-shows-muted-during-the-take-and-its-mute-button-is-unavailable)). A clip move, trim or split, a reorder, an undo and a recorded take each change the arrangement, and you read the tracks there.

What goes with it:

- **No copy of the tracks in your state.** Change tracks through the arrangement's methods (`addTrack`, `removeTrack`, `updateTrack`, `setTracks`, `reorderTrack`, the mixer setters, `undo`, `redo`), from a handler or an effect. Below the provider `useArrangement()` returns it. Read the tracks with `useArrangementTracks(arrangement)` (every clip, loading or not) or, below the provider, `useTimeline().tracks` (loaded clips only).
- **One arrangement per playlist.** `useCreateArrangement` reads its initializer once and returns the same object on every render. A new `arrangement` object passed to the provider is a new playlist: everything below the provider mounts again, with a new engine; playback stops, and the zoom, the selection, the loop, the master volume and the scroll position start from their initial values. A development build says so once with a console warning (`WebAudioProvider was given a new \`arrangement\` prop: everything below it mounts again …`).
- **A track change never builds a new engine.** Before, a `tracks` array that did not come from the engine (a set of tracks that replaced the previous one) disposed the engine and built a new one, and `deferEngineRebuild` held that back during progressive loading. Now an engine is built when the provider mounts, when `effects` changes identity and when `zoomLevels` changes content; adding, removing or replacing tracks changes the running engine. `deferEngineRebuild` has nothing left to defer.
- **Not an undo step:** the tracks the initializer returns, and the tracks you add later with `addTrack` unless you pass `{ undoable: true }` (for the user's own edit, such as a dropped file; see [Adding Tracks at Runtime](/docs/react/guides/loading-audio#adding-tracks-at-runtime)). A first load you make yourself needs no `clearHistory()`.

In plain JavaScript a leftover `tracks`, `onTracksChange` or `deferEngineRebuild` prop is ignored: nothing reads it, nothing warns. A provider given no `arrangement` at all (or anything that is not an object, `null` included) throws an `Error` while it renders, in development and production builds alike, with this message:

```text
[waveform-playlist] WebAudioProvider needs an `arrangement` prop: an arrangement made with `useCreateArrangement`, which owns the tracks. The `tracks` and `onTracksChange` props were removed. See https://naomiaro.github.io/waveform-playlist/docs/react/upgrading
```

The nearest error boundary above the provider catches it. TypeScript reports each leftover prop and the missing `arrangement`.

**Find:** `<WebAudioProvider` with `tracks=`, `onTracksChange=` or `deferEngineRebuild=`; the `useState` that holds the tracks you passed to it (often `useState<ClipTrack[]>`), and the `useEffect` that copied loaded tracks into that state.

**Replace with:**

```tsx
// Before
const { tracks: loadedTracks, loading } = useAudioTracks(configs, { immediate: true });
const [tracks, setTracks] = useState<ClipTrack[]>([]);
useEffect(() => {
  if (!loading) setTracks(loadedTracks);
}, [loadedTracks, loading]);

const removeTrack = (id: string) => setTracks((prev) => prev.filter((t) => t.id !== id));

<WebAudioProvider tracks={tracks} onTracksChange={setTracks} deferEngineRebuild={loading}>
  <Waveform />
</WebAudioProvider>;

// After
import { WebAudioProvider, Waveform, useCreateArrangement } from '@waveform-playlist/browser';
import { audioTrack } from '@waveform-playlist/core';

const arrangement = useCreateArrangement(() => configs.map((config) => audioTrack(config)));

const removeTrack = (id: string) => arrangement.removeTrack(id);

<WebAudioProvider arrangement={arrangement}>
  <Waveform />
</WebAudioProvider>;
```

`configs` above are `audioTrack()` options, not the old `AudioTrackConfig`: see the next entry for the differences (`startTime` is `start`).

Tracks you built yourself as `ClipTrack[]` (decoded `AudioBuffer`s, MIDI tracks) go into the arrangement as they are: `useCreateArrangement(() => myTracks)` for the first ones, `arrangement.addTrack(track)` later, `arrangement.setTracks(tracks)` to replace them all (that also clears the undo history).

The `Arrangement` type is exported by `@waveform-playlist/engine`, a dependency of `@waveform-playlist/browser`. Add it to your own dependencies if you import the type and your package manager is strict (pnpm).

## `useAudioTracks` and `useDynamicTracks` are removed; a track names its audio with `audioTrack()`

**Packages:** `@waveform-playlist/browser`.

Removed from `@waveform-playlist/browser/tone`: `useAudioTracks`, `useDynamicTracks`, and the types `AudioTrackConfig`, `TrackSource`, `TrackLoadError` and `UseDynamicTracksReturn`. A track names its audio itself: `audioTrack(options)` from `@waveform-playlist/core` builds a track whose clip has a `src`, and the arrangement fetches and decodes it once the provider has its first adapter. The provider decodes with its adapter's `AudioContext` (before, the hooks decoded on the Tone.js global context).

A leftover import of a removed name fails the build (`useAudioTracks` is not exported); where a bundler lets it through, the value is `undefined` and the call throws a `TypeError`.

**`AudioTrackConfig` to `audioTrack()` options:**

| `AudioTrackConfig`                                                                                                                                                                      | `audioTrack()`                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startTime`                                                                                                                                                                             | `start` (seconds)                                                                                                                                                            |
| `src` (a URL)                                                                                                                                                                           | `src`: a URL, a `Blob` or a `File`                                                                                                                                           |
| `name`, `audioBuffer`, `waveformData`, `duration`, `offset`, `fadeIn`, `fadeOut`, `color`, `volume`, `muted`, `soloed`, `pan`, `renderMode`, `spectrogramConfig`, `spectrogramColorMap` | the same                                                                                                                                                                     |
| `effects`                                                                                                                                                                               | removed: the provider's `trackEffects` prop, keyed by track id (see [track effects are passed to the provider](#track-effects-are-passed-to-the-provider-not-set-on-tracks)) |
| (none)                                                                                                                                                                                  | `id` (the track's id), `clipId`, `gain`                                                                                                                                      |

`useAudioTracks`' second argument, `{ immediate }` (and its alias `progressive`), is gone with it: every playlist now loads progressively. The rows are drawn at once, a clip with a `duration` or `waveformData` is drawn as a dimmed placeholder while its audio loads, and a clip that names only its `src` is drawn when it has loaded (see [Placeholders](/docs/react/guides/loading-audio#placeholders-while-audio-loads)). A placeholder is drawn only once the provider knows its real sample rate: pass the provider's `sampleRate` prop to have them from the first render.

**What replaces each returned field:**

| Before                                          | After                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useAudioTracks().tracks`                       | `useArrangementTracks(arrangement)`, or `useTimeline().tracks` below the provider                                                                                                                                                                                                                                                                                                                                                                        |
| `loading`                                       | `useArrangementSources(arrangement).isLoading` (the provider need not wait for it; Play works from the first ready)                                                                                                                                                                                                                                                                                                                                      |
| `loadedCount`, `totalCount`                     | `sources.size - pendingCount - failedCount`, `sources.size` of `useArrangementSources(arrangement)`                                                                                                                                                                                                                                                                                                                                                      |
| `error` (a string)                              | the `error` (an `Error`) of each `failed` entry in `useArrangementSources(arrangement).sources`; `arrangement.retry(src)` starts it again                                                                                                                                                                                                                                                                                                                |
| `useDynamicTracks().addTracks(sources)`         | `arrangement.addTrack(audioTrack({ src }), { undoable: true })` for each source of a user's drop (inside `beginTransaction()` / `commitTransaction()` for one undo step), without the option for content your app loads; a `{ src, name }` source is `audioTrack({ src, name })`                                                                                                                                                                         |
| `removeTrack(trackId)`                          | `arrangement.removeTrack(trackId)`                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `loadingCount`, `isLoading`                     | `pendingCount`, `isLoading` of `useArrangementSources(arrangement)`                                                                                                                                                                                                                                                                                                                                                                                      |
| `errors` (failed tracks, removed automatically) | the `failed` entries of `useArrangementSources(arrangement).sources`. A failed track is not removed for you: to take a dropped file out again, call `arrangement.removeTrack(id, { undoable: false })` from an effect over that value and `useArrangementTracks(arrangement)` (not from inside `arrangement.subscribe`). The effect needs both: a track that was undone before its file failed comes back through a Redo that leaves `sources` as it was |

**A dropped file's track looks different while it loads.** `useDynamicTracks` added a placeholder track with `clips: []` and a name ending in `" (loading...)"`, and replaced it with the loaded track (same id). `arrangement.addTrack(audioTrack({ src: file }), { undoable: true })` adds the track at once with its plain name (the file name without its extension) and one clip that is still loading (`isLoadingClip(clip)` is true); when the file has decoded, that clip becomes a loaded clip of the same id, in place. Code that recognised a loading track by `clips.length === 0` or by the `" (loading...)"` suffix reads `isLoadingClip` or `useArrangementSources(arrangement)` instead.

**A download that stops arriving now fails.** `useAudioTracks` waited for ever on a request that hung (`loading` stayed `true`). The arrangement's default loader fails the source after 30 seconds without data, with an `Error` whose `name` is `'TimeoutError'`; `sourceStallTimeout: Infinity` in the `useCreateArrangement` options brings the old wait back. See [A Load That Takes Too Long](/docs/react/guides/loading-audio#a-load-that-takes-too-long).

**The load error messages changed.** The hooks threw `Failed to fetch <src>: <statusText>` (with the whole `src`) and `Invalid audio buffer for <src>`. The arrangement's loader gives `Failed to fetch <label>: <status> <statusText>` for a response that is not OK, `Failed to fetch <label>` for a network failure or a refused cross-origin request, `Decoded audio is empty: <label>`, and the browser's own error, unchanged, when the decoder rejects the data. `<label>` is the URL without its query string, its fragment and a user name or password, `data: URL` / `blob: URL` for those, a `File`'s name, or `Blob`. Code that matches on the text of the old messages has to match the new ones.

**`useCreateArrangement` reads four options.** `useCreateArrangement(init?, { loadSource?, undoLimit?, sourceTimeout?, sourceStallTimeout? })` reads `init` and those four options on the first render only; any other key is not read (a `tracks` key left in the options from plain JavaScript does nothing: declare the tracks in `init`).

**Find:** `useAudioTracks`, `useDynamicTracks`, `AudioTrackConfig`, `TrackSource`, `TrackLoadError`, `UseDynamicTracksReturn`, `startTime:` in a track config, `URL.createObjectURL` used only to hand a file to `useAudioTracks`, `" (loading...)"`, and code that matches on `Failed to fetch` or `Invalid audio buffer`.

**Replace with:**

```tsx
// Before
import { useAudioTracks, useDynamicTracks } from '@waveform-playlist/browser/tone';

const { tracks, loading, error } = useAudioTracks([
  { src: '/audio/vocals.mp3', name: 'Vocals' },
  { src: '/audio/guitar.mp3', name: 'Guitar', startTime: 4, duration: 30 },
]);
if (loading) return <div>Loading…</div>;
if (error) return <div>Error: {error}</div>;

// Runtime additions
const { tracks, addTracks, removeTrack, isLoading, errors } = useDynamicTracks();
addTracks(files);

// After
import { useCreateArrangement, useArrangementSources } from '@waveform-playlist/browser';
import { audioTrack } from '@waveform-playlist/core';

const arrangement = useCreateArrangement(() => [
  audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }),
  audioTrack({ src: '/audio/guitar.mp3', name: 'Guitar', start: 4, duration: 30 }),
]);
const { isLoading, failedCount } = useArrangementSources(arrangement);

// Runtime additions: the user's drop, one undo step
arrangement.beginTransaction();
files.forEach((file) => arrangement.addTrack(audioTrack({ src: file }), { undoable: true }));
arrangement.commitTransaction();
```

Several clips on one track are `LoadingClip` objects (`{ id, src, start, duration, offset }`, seconds) in the track's `clips`; see [Several Clips per Track](/docs/react/guides/loading-audio#several-clips-per-track).

**MIDI:** `useMidiTracks` from `@waveform-playlist/midi` is removed. Load with `loadMidiTracks(src)` from `@dawcore/midi`, add each track to the arrangement (not an undo step), and render the provider after that: see [`useMidiTracks` is removed: load with `loadMidiTracks`](#usemiditracks-is-removed-load-with-loadmiditracks).

## `useTimeline()`: `onTracksChange` is removed; `tracks` is read-only and holds loaded clips

**Packages:** `@waveform-playlist/browser`.

In v16 these four values and `onTracksChange` were on `usePlaylistData()`. They are on `useTimeline()` now ([one hook per group of fields](#useplaylistdata-useplayliststate-and-useplaybackanimation-are-replaced-by-one-hook-per-group-of-fields)), whose value is `{ tracks, peaksDataArray, duration, isReady }`, and what they hold changed:

- **`onTracksChange` is removed.** It is on no hook; a leftover read from the value is `undefined`, and calling it throws a `TypeError`. Change tracks through the arrangement (`useArrangement()`).
- **`tracks` is `readonly ClipTrack[]` and holds loaded clips only.** It is the arrangement's tracks without the clips whose audio is still loading. A track whose clips are all loaded is the arrangement's own object, frozen outside production builds; a track that holds a clip still loading is a copy without that clip. Do not write to either. Every track is there, also while all its clips load.
- **`peaksDataArray` can hold placeholder records.** A clip still loading that has a `duration` or `waveformData` has a record with `isPlaceholder: true` in its track's row, and no clip in `tracks`. So below the track, the two arrays do not line up: find a record by `clipId`. At track level they still do: `tracks[i]`, `peaksDataArray[i]` and `useMixer().trackStates[i]` are the same track.
- **`duration` counts loaded audio only**, and equals the engine's. The view is drawn wide enough for a placeholder that ends later; `seekTo` keeps a finite time past `duration` (the timeline has no end: see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)).
- **An export renders what has loaded.** `ExportWavButton` and `useExportWav().exportWav(tracks, trackStates)` with these `tracks` render the loaded clips; a clip still loading is left out.
- **Read-only parameters (not breaking).** `useExportWav().exportWav(tracks, trackStates, options?)` now takes `readonly ClipTrack[]` and `readonly TrackState[]`, and `ClipCollisionModifier.configure({ tracks })` takes `readonly ClipTrack[]` (or a function returning one), so these `tracks` can be passed as they are; a mutable array is still accepted.

**Find:** `onTracksChange` next to `usePlaylistData`; `peaksDataArray[i][j]` read together with `tracks[i].clips[j]`; assignments to `tracks[i]`, `tracks[i].clips` or a clip of them; `duration` used as "the length of every clip".

**Replace with:**

```tsx
// Before
const { tracks, peaksDataArray, onTracksChange } = usePlaylistData();
const clip = tracks[i].clips[j];
const record = peaksDataArray[i][j];
onTracksChange?.(tracks.map((t) => (t.id === id ? { ...t, name } : t)));

// After
const { tracks, peaksDataArray } = useTimeline();
const arrangement = useArrangement();
const clip = tracks[i].clips[j];
const record = peaksDataArray[i].find((r) => r.clipId === clip.id);
arrangement.updateTrack(id, (track) => ({ ...track, name }));
```

## Ready comes once per mount, after the first sources; Play does nothing before it

**Packages:** `@waveform-playlist/browser`.

Before, `onReady` was called and the window event `webaudio-provider:ready` dispatched after every engine build: the first load and every full rebuild. Now both happen **once per mount of the provider**: the first time an engine is attached and no source of the arrangement is still pending. A source that failed counts as settled; an empty arrangement is ready when its engine is attached; a file added during the first load extends the wait; a source that never settles means never ready. A later engine build, a StrictMode remount or an `<Activity>` hide and reveal does not repeat them.

`useTimeline().isReady` (and `data-waveform-state` on the view) turns true at the same moment. After that it is false only while a later engine is being built (an `effects` or `zoomLevels` change) and true again when that engine is attached, whatever is still loading.

The event's `detail` is `{ trackCount, duration }`: `trackCount` counts every track of the arrangement, loaded or not; `duration` is the length of the loaded audio in seconds.

**Play does nothing before the first ready.** `play()` returns at once and queues nothing: a Play press, Space or an annotation click during the first load does nothing (the annotation is not highlighted either), and does not start later by itself. A development build writes one console warning per mount: `[waveform-playlist] play() was called before the playlist was ready and did nothing: …`; a production build is silent. Edits, the mixer, `seekTo` and `setSelection` work before ready. `play()` called from `onReady`, or from an effect or a layout effect that runs when `isReady` turns true, works. A `play()` made from an app's own `arrangement.sources` listener when the last of the first sources settles runs before React has committed that ready, and is refused: wait for `isReady` or `onReady`.

A page that loads something before its tracks exist (MIDI, peaks files) adds the tracks and then renders the provider, so that its one ready means "the tracks are in".

**Find:** `onReady` and `webaudio-provider:ready` handlers that expect to run again after a rebuild or a change of tracks; code that calls `play()` on mount, from a timer, or from a handler that can run during the first load (autoplay, a "play" deep link); tests that count ready events.

**Replace with:**

```tsx
// Before: play on mount (queued until the engine was built)
useEffect(() => {
  play();
}, []);

// After: play when the playlist is ready
const { isReady } = useTimeline();
useEffect(() => {
  if (isReady) play();
}, [isReady, play]);

// Or
<WebAudioProvider arrangement={arrangement} onReady={() => startPlaybackOnce()}>
```

:::note Fixed: an inline `onReady` or `onError` no longer rebuilds the engine

Before, a new `onReady` or `onError` function identity (an inline arrow, on every render of the component that renders the provider) made the provider build its engine again. Both are now read when they are called, so an inline arrow is fine.

:::

## A refused track throws at the call; `onError` is for an engine that cannot be built

**Packages:** `@waveform-playlist/browser`.

The arrangement refuses a track whose clips do not match its `kind`, a clip still loading on a MIDI track, two tracks with one id, two clips with one id (on a track, or on two tracks) and a track whose clips overlap (the next section), before changing anything. Before, such a track reached the engine inside the provider, which caught the throw, called `onError`, and left the playlist in its loading state. Now the throw reaches whoever offered the track:

- from the `useCreateArrangement` initializer it is a render error, thrown by the component that calls the hook: the nearest error boundary **above that component** catches it;
- from `arrangement.addTrack()`, `setTracks()` or `updateTrack()` it is that call's exception, in your handler or effect.

`onError` now means "the engine or its adapter could not be built" (a missing optional peer, a `createAdapter` that throws, invalid `zoomLevels` / `samplesPerPixel`), plus an `onReady` that throws. It is called only for a build that is still current: not for one replaced by a newer build or a StrictMode remount, nor after the provider unmounted (before, `onError` was called for those too). A source that fails to load does not call it: read `useArrangementSources(arrangement)`.

**Find:** `onError` handlers that show a message for a bad track or a duplicate id; places that add tracks without a `try`.

**Replace with:**

```tsx
// Before: a bad track came back through onError
<WebAudioProvider tracks={tracks} onError={(e) => showProblem(e.message)}>

// After: catch it where the track is offered
try {
  arrangement.addTrack(track);
} catch (error) {
  showProblem(error instanceof Error ? error.message : String(error));
}

// …and an error boundary AROUND the component that calls useCreateArrangement:
// a boundary inside that component (around its provider) does not catch the initializer's throw
function Editor() {
  const arrangement = useCreateArrangement(() => initialTracks);
  return (
    <WebAudioProvider arrangement={arrangement}>
      <Waveform />
    </WebAudioProvider>
  );
}

<WaveformErrorBoundary fallback={<p>The playlist could not be created.</p>}>
  <Editor />
</WaveformErrorBoundary>

// onError stays for engine build failures
<WebAudioProvider arrangement={arrangement} onError={(e) => showProblem(e.message)}>
```

`WaveformErrorBoundary` is exported by `@waveform-playlist/ui-components`.

## Clips on a track cannot overlap

**Packages:** `@waveform-playlist/engine`, `@waveform-playlist/browser`, `@waveform-playlist/core` (lengths from seconds).

A track whose clips overlap is refused like the tracks above: `createArrangement`, `useCreateArrangement`, the arrangement's `setTracks`, `addTrack` and `updateTrack`, and `EditorEngine`'s `setTracks`, `addTrack` and `updateTrack` throw before changing anything:

```text
[waveform-playlist] Track "vocals": clip "take-1" overlaps clip "take-2". Clips on a track cannot overlap.
```

Clips that touch (one ends at the time where the next starts, compared on the clip-time grid) are accepted. A clip still loading counts where its length is known (a `duration`, or `waveformData`), and a clip of unknown length counts at its start: no other clip may start where it starts or cover that point. Before, overlapping clips were accepted, played on top of each other, and a move of 0 pixels next to one could commit a negative start.

Moves and trims stop at a clip still loading, as they stop at a loaded one. When the audio of a clip of unknown length arrives and runs into the next clip, the clip ends where the next one starts, with a warning (`its audio ran into clip "…" and was cut where it starts`). A clip still loading whose `offset` is at or past the end of its audio is removed when the audio arrives, with a warning, and not as an undo step; before, it stayed loading and its source showed as failed (`clip "<id>": offset is at or past the end of the audio`). To tell the user, read the change that removed it: `arrangement.subscribe((change) => change.removedClips?.filter((c) => c.cause === 'noAudioLeft').forEach(({ trackId, clipId }) => …))`. A take does not start on a track that holds a clip still loading; when an Undo during the take brings one back, the take trims, removes or splits it in seconds where its length is known; one of unknown length that starts under the take is removed when the next clip starts at or before the take's end (it starts at the take's end otherwise), and one that starts before the take is kept and cut where the next clip (at the latest, the take) starts when its audio arrives. A part after the take that its peaks leave with less than one grid unit (1/282,240,000 s) of audio is removed with the take and listed in that change's `removedClips` with `cause: 'requested'`, under its own id (`<id>-carve-<take's end in grid units>` when the part before the take is kept).

Clips that touch in seconds touch in samples wherever a sample count is derived (`clipTimelineSamples`, `clipSourceSamples`: each end is rounded from its own time). Before, a duration was rounded by itself, and about one boundary in eight between back-to-back clips overlapped by one sample.

**Find:** tracks your code builds with several clips (`clips: [`); clips placed by a computed start, a file's timestamps or a server's list; two clips on one track that both default to a start of 0.

**Replace with:** give each clip a start after the previous one ends, and catch the throw where clips come from outside your code. To check a list before offering it, `findClipOverlap(clips)` from `@waveform-playlist/engine` names the first two that overlap:

```ts
import { findClipOverlap } from '@waveform-playlist/engine';

// Before: t1 holds a clip from 0 to 30 s, and the added clip starts at 0 too:
// the two played over each other
arrangement.updateTrack('t1', (t) => ({ ...t, clips: [...t.clips, { id: 'b', src: '/b.opus' }] }));

// After: the added clip starts where the first one ends (30 s)
arrangement.updateTrack('t1', (t) => ({
  ...t,
  clips: [...t.clips, { id: 'b', src: '/b.opus', start: 30 }],
}));

// Clips from outside your code (a file, a server): check before offering them
const overlap = findClipOverlap(track.clips);
if (overlap) {
  console.warn(`Clip "${overlap.first}" overlaps clip "${overlap.second}"`);
} else {
  arrangement.addTrack(track);
}
```

## `ClipPeaks` has a required `isPlaceholder` field

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/ui-components`.

`ClipPeaks` has a new required field, `isPlaceholder: boolean`. It is true for the record of a clip whose audio is still loading: `WebAudioProvider` puts such a record in `useTimeline().peaksDataArray` for each clip still loading that has a `duration` or `waveformData` (see [`useTimeline()`](#usetimeline-ontrackschange-is-removed-tracks-is-read-only-and-holds-loaded-clips)); `MediaElementProvider` sets it to `false` on every record.

`Clip` (`@waveform-playlist/ui-components`) takes the matching `isPlaceholder?: boolean` (default `false`). A placeholder clip is drawn without a drag handle and without trim handles, and dimmed: the whole clip container, header included, got `opacity` from the theme key `placeholderClipOpacity` (after v17 only the body does: [A loading clip dims its body only](#a-loading-clip-dims-its-body-only)) (optional; 0.5 when the theme does not set it or sets something that is not a number from 0 to 1), and its container carries `data-clip-placeholder="true"`. A placeholder that has no peaks (only a `duration`) is drawn by the multitrack view with the new `<ClipPlaceholderBody />` (`@waveform-playlist/ui-components`) as its first child: a box of the clip's extent in the colour of the waveform's bars, `data-clip-placeholder-body="true"`.

Code that only reads `ClipPeaks` is not affected; TypeScript code that builds a `ClipPeaks` object no longer compiles without the field. In plain JavaScript a record built without it is drawn as a loaded clip (`undefined` and `null` both render the loaded clip).

**Find:** an object literal typed `ClipPeaks` (or a function returning one), for example in a test or a custom `peaksDataArray`.

**Replace with:** the same object with `isPlaceholder: false`.

```ts
// Before
const record: ClipPeaks = { clipId, trackName, peaks, startSample, durationSamples };

// After
const record: ClipPeaks = {
  clipId,
  trackName,
  peaks,
  startSample,
  durationSamples,
  isPlaceholder: false,
};
```

## `isDraggingRef` is removed

**Package:** `@waveform-playlist/browser`.

In v16 `usePlaylistData()` returned `isDraggingRef`, and `useClipDragHandlers` took it as an option: while it was true, `WebAudioProvider` ignored changes to `tracks`, so that the per-move `onTracksChange` of a trim did not rebuild the engine. It is removed and has no replacement: a trim no longer changes the tracks while it is dragged (see [A clip trim previews in the view and is one undo step](#a-clip-trim-previews-in-the-view-and-is-one-undo-step)), and the provider has no `tracks` prop to hold back. `EngineRefsContextValue` (`useEngineRefs()`) has seven fields: `playbackStartTimeRef`, `audioStartPositionRef`, `getPlaybackTime`, `getAudioContextTime`, `getLookAhead`, `getOutputLatency` and `playoutRef`.

A leftover read of `isDraggingRef` is `undefined`, with no error at the read; code that sets `isDraggingRef.current` throws where it does. A TypeScript build reports the property as missing.

**An app with its own trim gesture** (one that does not use `useClipDragHandlers`): keep the gesture in your own state while the pointer is down and, on release, make one call on the arrangement, `arrangement.trimClip(trackId, clipId, boundary, delta)`, with the delta in seconds (`useArrangement()` below the provider). It is one undo step, and it works while no engine is attached.

**Find:** `isDraggingRef`, next to `usePlaylistData`, or in the options of `useClipDragHandlers`.

**Replace with:** delete it.

```tsx
// Before
const { playoutRef, isDraggingRef } = usePlaylistData();

// After
const { playoutRef } = useEngineRefs();
```

## `useClipDragHandlers` and `useClipSplitting` read the arrangement from the provider

**Package:** `@waveform-playlist/browser`.

In v16 `useClipDragHandlers` took `{ tracks, onTracksChange, samplesPerPixel, engineRef, isDraggingRef, snapSamplePosition? }` and `useClipSplitting` took `{ tracks, samplesPerPixel, engineRef }`. Now `useClipDragHandlers({ snapSamplePosition? })` has one option and can be called with none, and `useClipSplitting()` has none: both hooks work on the arrangement of the nearest `WebAudioProvider` (`useArrangement()`) at its zoom level (`useZoom().samplesPerPixel`), and both throw outside it (`useArrangement must be used within WebAudioProvider`) and under `MediaElementProvider` (`useArrangement needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it`).

- **One call per gesture, one undo step each.** A move is one `arrangement.moveClip()` on drop, a trim one `arrangement.trimClip()` on release (see [the trim entry](#a-clip-trim-previews-in-the-view-and-is-one-undo-step)), a split one `arrangement.splitClip()`. Before, a drag opened an engine transaction at its start and committed it at its end, and a trim called `onTracksChange` on every pointer move.
- **A move, trim or split made while no engine is attached is kept** (before the first build, during a rebuild), and the next engine plays it. Before, it was not synced and a console warning said so (`engineRef is null — move not synced to adapter`, and the same for a trim and a split). `splitClipAt(trackId, clipId, time)` returns `true` with no engine attached.
- **The clip and track are the ones picked up.** A move or a trim commits the clip and track captured at drag start (by their ids), also if the row moves or other clips change position during the drag; the clip index in the drop's data is not read. A move whose clip is no longer in that track at the drop is dropped with a console warning (`[waveform-playlist] The move was dropped: track "t1" has no clip "c1".`).
- **A clip still loading** cannot be dragged, trimmed or split: its placeholder has no handles, and `splitClipAt` returns `false` for it.
- **The handlers' identity:** within one mount of the provider (the arrangement and the provider's trim preview do not change then) `onDragStart` keeps its identity, `onDragMove` changes with `samplesPerPixel` or the sample rate, and `onDragEnd` with `samplesPerPixel`.

In plain JavaScript leftover `tracks`, `onTracksChange`, `samplesPerPixel`, `engineRef` and `isDraggingRef` options are ignored. A leftover `samplesPerPixel` changes nothing when it was `useZoom().samplesPerPixel`, as the docs said to pass; a different value (a constant, a state of your own) is now replaced by the provider's zoom level where pixels become samples: the distance of a move and of a trim, and the snapping of a split. TypeScript reports them: `Object literal may only specify known properties` for `useClipDragHandlers`, `Expected 0 arguments, but got 1` for `useClipSplitting`. `ClipCollisionModifier.configure({ tracks, samplesPerPixel })` still takes tracks: give it the arrangement's, `() => arrangement.getTracks()`, so that a move stops at a clip still loading as the drop does (its `tracks` is typed `readonly ArrangementTrack[]` or a function returning one; `useTimeline().tracks` is accepted too).

**Find:** `useClipDragHandlers({` and `useClipSplitting({` with `tracks`, `onTracksChange`, `samplesPerPixel`, `engineRef` or `isDraggingRef`.

**Replace with:**

```tsx
import { useClipDragHandlers, useClipSplitting } from '@waveform-playlist/browser';

// Before
const { tracks, playoutRef, isDraggingRef } = usePlaylistData();
const handlers = useClipDragHandlers({
  tracks,
  onTracksChange: setTracks,
  samplesPerPixel,
  engineRef: playoutRef,
  isDraggingRef,
});
const { splitClipAtPlayhead } = useClipSplitting({
  tracks,
  samplesPerPixel,
  engineRef: playoutRef,
});

// After
const handlers = useClipDragHandlers();
const { splitClipAtPlayhead } = useClipSplitting();
```

## `splitClipAt` takes a track id and a clip id; the clip drags find clips by id

**Package:** `@waveform-playlist/browser`.

`useClipSplitting().splitClipAt` was `(trackIndex, clipIndex, splitTime)` in v16 and is now `(trackId, clipId, splitTime)`. A track id or a clip id that is not in the arrangement, and a clip still loading, return `false` and change nothing. `splitClipAtPlayhead()` picks the loaded clip under the playhead on the selected track, as before.

The clip drags find their clip by id too. The drag data of a clip keeps its shape (`clipId`, `trackIndex`, `clipIndex`, and `boundary` for a trim handle) and gains `trackId`, the id of the clip's track, when the `Clip` was given one (every clip `<WaveformTracks>` draws). `useClipDragHandlers` and `ClipCollisionModifier` look the clip up by `clipId` among the loaded clips of its track, and `clipIndex` is not read: it is a position in the drawn row, which can hold placeholders that are not loaded clips. `useClipDragHandlers`, `ClipCollisionModifier`, the track selection of `ClipInteractionProvider` and the watch that cancels a drag when the arrangement changes what is dragged find the track by `trackId` when the data has one, and by `trackIndex` only when it has none. Code that builds its own drag source for these handlers must put the clip's `clipId` in the data, and should put its `trackId` there too.

**Find:** `splitClipAt(` with a number as its first argument. TypeScript reports each one (`Argument of type 'number' is not assignable to parameter of type 'string'`); in plain JavaScript the call returns `false`.

**Replace with:**

```tsx
import { useClipSplitting, useTimeline } from '@waveform-playlist/browser';

const { tracks } = useTimeline();
const { splitClipAt } = useClipSplitting();

// Before
splitClipAt(trackIndex, clipIndex, splitTime);

// After
const track = tracks[trackIndex];
splitClipAt(track.id, track.clips[clipIndex].id, splitTime);
```

## The draggable ids of a clip are its track id and clip id

**Package:** `@waveform-playlist/ui-components` (major; the clips `@waveform-playlist/browser` draws use it).

The three draggables of a clip had ids built from positions: `clip-<trackIndex>-<clipIndex>` for the move, `clip-boundary-left-<trackIndex>-<clipIndex>` and `clip-boundary-right-<trackIndex>-<clipIndex>` for the trim handles. A clip with a `trackId` (every clip the library draws) now has ids built from identity: `clip/<trackId>/<clipId>`, `clip-boundary-left/<trackId>/<clipId>` and `clip-boundary-right/<trackId>/<clipId>`, each part `encodeURIComponent`-encoded. A position changes when a clip arrives earlier in the row (a placeholder that finishes loading) or a track is reordered; an id built from it then named another clip while a drag was under way. A `Clip` drawn on its own without a `trackId` keeps the positional ids. The drag data keeps its fields (`clipId`, `trackIndex`, `clipIndex`, `startSample`, `durationSamples`, and `boundary` on a handle) and gains `trackId` (see [above](#splitclipat-takes-a-track-id-and-a-clip-id-the-clip-drags-find-clips-by-id)), and the handlers read the data, not the id.

**Find:** `clip-boundary-left-`, `clip-boundary-right-`, `` `clip-${`` (or `'clip-' +`) in your own drag handlers, collision detectors, sensors or test selectors.

**Replace with:** read `event.operation.source.data` instead of parsing the id; where the id itself is matched, use the new form.

```tsx
// Before
const isTrimHandle = String(source.id).startsWith('clip-boundary-');
const [trackIndex, clipIndex] = String(source.id).split('-').slice(-2);

// After: the data says it all (the id is clip-boundary-left/<trackId>/<clipId>)
const { boundary, trackIndex, clipId } = source.data;
const isTrimHandle = boundary !== undefined;
```

## A clip trim previews in the view and is one undo step

**Package:** `@waveform-playlist/browser`.

In v16 a trim changed the tracks on every pointer move: `useClipDragHandlers` called `onTracksChange` per move, `isDraggingRef` kept the provider from rebuilding the engine meanwhile, and `engine.trimClip()` committed the delta on release. Now the tracks do not change while a trim handle is dragged. The dragged clip is drawn at the previewed start, length and offset, with the waveform for that slice, and only that clip's view follows the pointer. On release the handler calls `arrangement.trimClip(trackId, clipId, boundary, delta)` once: a trim is one undo step. Escape (a cancelled drag) clears the preview and changes nothing.

The preview is internal to the library. `useClipDragHandlers` and the clip view read it themselves; there is no exported hook or context to read or write it.

- **The width follows a trim dragged past the end.** While the previewed end is past the end of the audio, the view is at least as wide as that end rounded up to the next 10 seconds; after the release it is at least the exact new duration. The recording layout's own rule is unchanged. The multitrack view is also drawn past the audio, always beyond the visible right edge (see [the multitrack timeline has no end](#the-multitrack-timeline-has-no-end-indefiniteplayback-and-fillviewport-are-removed)), so a width that shrinks on the release, or when the edge is dragged back inside, shrinks only what is off screen.
- **A trimmed edge stops at a neighbouring clip during the drag.** Each move is constrained by `arrangement.constrainTrimDelta`, after the edge has been snapped to the grid. Before, the snapped edge was drawn without that constraint and the engine applied it on release, so with snapping on an edge could be drawn past a neighbour. The committed result is the same.
- **With no engine attached** (before the first build, during a rebuild) the trim is kept, and the next engine plays it.

**Find:** a test or a component that counts track changes during a trim (`onTracksChange` calls in v16), or reads the tracks while a trim handle is dragged to learn the clip's new bounds.

**Replace with:** read the tracks after the release, from the arrangement (`arrangement.getTracks()`, `useArrangementTracks(arrangement)`) or `useTimeline().tracks`. Nothing has to draw the trim during the drag: the library's clip view does.

## Edits and undo work with no engine attached

**Packages:** `@waveform-playlist/browser`.

The four mixer setters, `reorderTrack`, `undo` and `redo` of `useEditorControls()` call the provider's arrangement. They work before the first engine is built and while an engine is rebuilt, and the next engine plays what they changed. Before, `reorderTrack`, `undo` and `redo` with no engine did nothing and warned (`reorderTrack: engine not ready, call ignored`, and the same for `undo` and `redo`).

The undo history is the arrangement's: it survives an engine rebuild (an `effects` or `zoomLevels` change) and an `<Activity>` hide of the provider. Before, a full rebuild started with a new engine and an empty history. Audio arriving for a clip is not an undo step and does not clear the history.

**Find:** code that waits for an engine before calling a setter, `reorderTrack`, `undo` or `redo`.

**Replace with:** call them whenever; nothing to wait for.

## Undo moves a fader back: every mixer change is an undo step

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/engine`.

A mute, solo, volume or pan change is an undo step, in the same history as the clip edits, and an undo or a redo brings back the mix of the state it returns to. With the built-in controls (`<TrackMuteButton />`, `<TrackSoloButton />`, `<TrackVolumeSlider />`, `<TrackPanSlider />`, so also `<WaveformEditor />` and `<DefaultTrackControls>`), Undo after a fader move moves the fader back. A drag of a slider is one step, a key press on it is one (a held arrow key that repeats is one), and a click on mute or solo is one. Before, a mixer change made no step: Undo after a fader move took back the edit before it and left the fader where it was.

A mixer change clears the redo steps, as any other edit does. `useMixer().trackStates` and `useTrack()` follow an undo with no code of yours; `useUndoRedo().canUndo` is true after a fader move.

Keyboard Undo (`<KeyboardShortcuts undo />`) does not fire while a slider has focus, and a slider keeps the focus after a mouse drag: press the key after focus has left the slider (a click elsewhere, Tab), or give the page an Undo button (`useEditorControls().undo`, enabled by `useUndoRedo().canUndo`). This is not new (no shortcut fires while an `<input>` has focus); it now matters for the mixer ([#730](https://github.com/naomiaro/waveform-playlist/issues/730)).

**Find:** tests or code that expect Undo after a mixer change to take back an earlier clip edit, or `canRedo` to stay true after one; code of yours that keeps an earlier mix to set it back after an undo.

**Replace with:** nothing for the built-in controls. Code that put a mix back after an undo can go: the undo does it. For a slider of your own see the next entry, and for mixer changes made from code the one after it.

## A slider of your own makes one undo step per move until it passes a gesture

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/engine`.

A range input calls its `onChange` on every move, so a slider of your own that calls a mixer setter there now makes one undo step per move: Undo after a drag moves the fader back by one move only. Pass one gesture id for the whole drag. The setters take a last argument, `options?: MixerChangeOptions`: `setTrackVolume(trackId, volume, options?)` and the other three of `useEditorControls()`, and `setVolume(volume, options?)` and the other three of `useTrack()`. Calls with the same `gesture` id, one after another, are one step. `createMixerGesture()` makes the ids for one slider: `gesture.id` is the id to pass, and `gesture.attach(input)` ends the gesture on the input's `change` (the end of a pointer drag), on the `keyup` of an arrow, Page, Home or End key held down, and on `blur`; it returns the function that detaches it. Make one per slider, so two sliders never share an id. Mute and solo buttons need nothing: each click is one step.

`createMixerGesture` is exported from `@waveform-playlist/core`, the package the app already imports `audioTrack` from. The type of the options, `MixerChangeOptions`, is exported from `@waveform-playlist/engine`.

The "Before" snippets are v16's code, which passed a track index; the "After" snippets pass a track id, as the setters take since [the track controls became pieces](#track-controls-are-composed-from-pieces-bound-to-a-track-the-mixer-setters-take-a-track-id).

**Find:** `setTrackVolume(`, `setTrackPan(`, `setVolume(` and `setPan(` called from an `onChange` (or an `onInput`, or a listener of the `input` event); also `setTrackMute(` and `setTrackSolo(` or `setMuted(` and `setSoloed(` called from a control that fires many times per gesture.

**Replace with:**

```tsx
// Before
const { setTrackVolume } = usePlaylistControls();
<input
  type="range"
  min="0"
  max="1"
  step="0.01"
  value={volume}
  onChange={(e) => setTrackVolume(trackIndex, parseFloat(e.target.value))}
/>;

// After
import { useEffect, useRef, useState } from 'react';
import { createMixerGesture } from '@waveform-playlist/core';

function VolumeSlider({ trackId, volume }: { trackId: string; volume: number }) {
  const { setTrackVolume } = useEditorControls();
  const [gesture] = useState(createMixerGesture); // one per slider, kept across renders
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = ref.current;
    return input ? gesture.attach(input) : undefined;
  }, [gesture]);
  return (
    <input
      ref={ref}
      type="range"
      min="0"
      max="1"
      step="0.01"
      value={volume}
      onChange={(e) => setTrackVolume(trackId, parseFloat(e.target.value), { gesture: gesture.id })}
    />
  );
}
```

In a track's panel, the same with `useTrack()`: `setVolume(parseFloat(e.target.value), { gesture: gesture.id })`. A slider drawn in a `.map()` over the tracks becomes a component of its own, as above, so that each has its own gesture.

A slider component that is not an `<input>` (Radix's `Slider`, for one) has no `change` event for `attach()`: pass `{ gesture: gesture.id }` from its value callback and call `gesture.end()` where a drag or a key press ends, in its `onPointerUp`, `onPointerCancel`, `onKeyUp` and `onBlur`. The [Flexible API example](/examples/flexible-api) does this.

## Mixer changes made from code are undo steps; pass `{ undoable: false }` for automation

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/engine`.

A mixer setter called from code is an undo step too, each call one: restoring a saved mix, automation, a value synced from elsewhere. Before, no such call was a step. A change that is not the user's edit takes `{ undoable: false }`: no step, and the value is also written into every undo and redo state, so no undo or redo brings back an older one. With `gesture` as well, `undoable: false` wins.

The "Before" snippet is v16's code, which passed a track index; the "After" snippet passes a track id, as the setters take since [the track controls became pieces](#track-controls-are-composed-from-pieces-bound-to-a-track-the-mixer-setters-take-a-track-id).

**Find:** `setTrackMute(`, `setTrackSolo(`, `setTrackVolume(` and `setTrackPan(` (of `usePlaylistControls()` in v16, of `useEditorControls()` or of the arrangement) and `setMuted(`, `setSoloed(`, `setVolume(` and `setPan(` (of `useTrack()`) called from an effect, a timer, a load or restore function, or a subscription, rather than from a control.

**Replace with:**

```tsx
// Before
const { setTrackVolume, setTrackMute } = usePlaylistControls();
saved.forEach((t, i) => {
  setTrackVolume(i, t.volume);
  setTrackMute(i, t.muted);
});

// After
const { setTrackVolume, setTrackMute } = useEditorControls();
const restore = { undoable: false } as const;
saved.forEach((t) => {
  setTrackVolume(t.id, t.volume, restore);
  setTrackMute(t.id, t.muted, restore);
});
```

To make a restore one step the user can take back, leave the options out and wrap the calls in `arrangement.beginTransaction()` and `arrangement.commitTransaction()` (see the next entry).

## A mixer change made inside a transaction is part of it; an abort takes it back

**Packages:** `@waveform-playlist/engine`, `@waveform-playlist/browser`.

Between `arrangement.beginTransaction()` and `commitTransaction()`, a mixer setter call joins the transaction like any other edit: the commit makes one step of the edits and the mixer changes together, and `abortTransaction()` (or an `undo()` or `redo()` during the transaction, which abort it first) takes the mixer changes back with the rest. A `gesture` id is ignored inside a transaction. A call with `{ undoable: false }` is not taken back by the abort. Before, a mixer change inside a transaction was not part of it and stayed after an abort; a transaction in which only the mix changed now makes a step.

**Find:** `beginTransaction()` with a mixer setter called before its `commitTransaction()` or `abortTransaction()`.

**Replace with:** nothing, when the mixer change belongs to the transaction. A mixer change that must stay after an abort is made after the transaction ends, or with `{ undoable: false }`.

## `useIntegratedRecording` takes the arrangement; a take is one undo step

**Packages:** `@waveform-playlist/recording`.

`useIntegratedRecording(arrangement, selectedTrackId, options?)` (was `(tracks, setTracks, selectedTrackId, options?)`). The hook keeps no copy of the tracks: it reads the arrangement when a take starts and when it ends, and adds the take with one `arrangement.updateTrack()`, so the take and the clips it trims, removes or splits are one undo step. `@waveform-playlist/recording` now depends on `@waveform-playlist/engine` for the `Arrangement` type.

`startRecording()` refuses (resolves `false`, records nothing, sets `error` with a message that starts `Cannot start recording: ` and names the track or id):

- no track selected (as before);
- a selected id the arrangement does not hold: `Cannot start recording: the selected track "<id>" is not in the arrangement. Add it with arrangement.addTrack() first.` Before, the take started and was lost at the end;
- a MIDI track (as before);
- a track that holds a clip whose audio is still loading, whose load failed, or that cannot be made from its audio (each has its own message).

A take refused at the end (the track's kind changed during the take) sets `error` to `Recording completed but the take could not be saved on track "<id>": …`, with the arrangement's error as `cause`; a track removed during the take gives `Recording completed but track "<id>" no longer exists. The recorded audio could not be saved.`, as before.

In plain JavaScript the old call does not work: the arguments are read in the new order, so with no track selected the hook throws while it renders (the old third argument, `null`, is read as the options), and otherwise `startRecording()` rejects with a `TypeError` (`arrangement.getTracks is not a function`). TypeScript reports the old call.

**Find:** `useIntegratedRecording(` with four arguments, or with `tracks` and `setTracks` first.

**Replace with:**

```tsx
// Before
const recording = useIntegratedRecording(tracks, setTracks, selectedTrackId, { currentTime });

// After
const arrangement = useArrangement(); // under WebAudioProvider; or the one you made
const recording = useIntegratedRecording(arrangement, selectedTrackId, { currentTime });
```

## The track a take records onto shows muted during the take, and its Mute button is unavailable

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/engine`.

While a take records onto a track (`useRecordingSession`, or `setRecordingActive(true, trackId)`), the provider marks that track in the arrangement as the one the take is recording onto (`arrangement.setTrackRecording(trackId, true)`), so what it already holds does not play under the punch-in. That track plays muted for the take; the take's mute is not an undo step, and undo and redo do not change it. Before (v16), the provider muted the track in the engine for the take while the mixer and the Mute button still showed it unmuted; a mute or an unmute made during the take went to the engine (an unmute made the track heard under the take), and when the take ended the provider set the engine's mute from before the take back, whatever the Mute button showed. Now:

- `useMixer().trackStates` and the track's Mute button show it muted during the take: its `muted` is the track's own mute or the take's mute;
- `arrangement.getMixer()` holds the track's own mute, which the take does not change: a mute set on that track during the take stays after it, and the mute from before the take is not written back (there is nothing to write back);
- the built-in `<TrackMuteButton />` of that track is unavailable (`aria-disabled="true"`) during the take; solo, volume and pan stay available;
- `useTrack().isRecording` is true for that track, for a mute control of your own;
- the take's mute is cleared when the take ends or the take's track changes, and when the provider unmounts or is hidden by `<Activity>` while a take is recording. One track is recorded onto at a time: naming one clears any other.

Edges: a take started during the first load records without playback (Play does nothing before the first ready); an `<Activity>` hide of the component that calls `useRecordingSession` ends the session (when it also calls `useIntegratedRecording` the take ends too and is added to its track; with `isRecording` from elsewhere still `true`, the reveal mutes the track again); removing the take's track during a take as an undo step, and undoing that removal after the take, brings the track back with its own mute (the end of the take clears its take mute). A mute control of your own that toggles from the reported value during a take (`setMuted(!muted)`, `setTrackMute(id, !trackStates[i].muted)`) sets the track's own mute to false, since `muted` is true for the take: the track stays muted for the take and comes out of it unmuted.

**Find:** a mute control of your own in a track panel or a mixer strip; code that reads `trackStates[i].muted` during a take, or `arrangement.getMixer().get(id).muted` to learn whether a track is heard; code that mutes or unmutes the take's track during a take, or that saves a track's mute before a take to set it back after.

**Replace with:**

```tsx
// A mute control of your own, in a track panel
const { muted, isRecording, setMuted } = useTrack();
<button disabled={isRecording} aria-pressed={muted} onClick={() => setMuted(!muted)}>
  Mute
</button>;
```

```tsx
// Is the track heard? Its own mute or the take's mute
const silent = arrangement.getMixer().get(id)?.muted || arrangement.recordingTrackIds.has(id);
// or, under the provider: useMixer().trackStates[i].muted
```

Code that saved a track's mute before a take and set it back after can go.

## `@waveform-playlist/midi` is replaced by `@dawcore/midi`

**Packages:** `@waveform-playlist/midi`, which is no longer published, and `@dawcore/midi`.

`@waveform-playlist/midi` held the `useMidiTracks` hook (removed: the next entry) and a re-export of the MIDI parser (`parseMidiFile`, `parseMidiUrl`, `ParsedMidi`, `ParsedMidiTrack`, `ParseMidiOptions`). The parser comes from `@dawcore/midi`, the package that defines it, with the same names and behaviour, and so does `loadMidiTracks`, the function that replaces the hook. The last stable version, `13.0.4`, stays on npm. `@dawcore/midi` has the same dependencies (`@tonejs/midi`, `@waveform-playlist/core`) and no peer dependency.

**Find:** `@waveform-playlist/midi` in `package.json` and in imports.

**Replace with:**

```sh
npm uninstall @waveform-playlist/midi
npm install @dawcore/midi
```

```ts
// Before
import { parseMidiFile } from '@waveform-playlist/midi';

// After
import { parseMidiFile } from '@dawcore/midi';
```

For `useMidiTracks`, apply the next entry.

## `useMidiTracks` is removed: load with `loadMidiTracks`

**Package:** `@waveform-playlist/midi` (replaced by `@dawcore/midi`: see the entry above).

`useMidiTracks(configs, { sampleRate })` returned `{ tracks, loading, error, loadedCount, totalCount }` for the provider's `tracks` prop, which no longer exists. The hook is removed, with its types `MidiTrackConfig`, `UseMidiTracksOptions` and `UseMidiTracksReturn`. Its replacement is `loadMidiTracks` of `@dawcore/midi` (with `LoadMidiTracksOptions`), which has no `react` peer dependency.

`loadMidiTracks(src, options)` is a function: `src` is one URL, `File` or `Blob`, and it resolves to `ClipTrack[]` with `kind: 'midi'`. The app keeps its own loading and error state and adds the tracks to the arrangement.

What the hook did that the function does not:

| `useMidiTracks`                                                                                       | Now                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Several configs in one call, fetched in parallel                                                      | One `loadMidiTracks` call per file; `Promise.all` for several, then add the tracks in the order you want                                                                                               |
| `loading`, `error`, `loadedCount`, `totalCount`                                                       | Your own state around the promise; a rejection carries the message                                                                                                                                     |
| A config's `startTime`                                                                                | The option `start` (seconds)                                                                                                                                                                           |
| A config's `muted`, `soloed`, `volume`, `pan`, `color`                                                | Set them on the returned track before adding it: `arrangement.addTrack({ ...track, volume: 0.8 })`                                                                                                     |
| A config's `name` (used only with `midiNotes`; the tracks of a file always kept their own MIDI names) | For a file, the new option `name` names the track and its clip when the file yields exactly one track; leave it out to keep the file's name, as the hook did. Several tracks keep their own MIDI names |
| A config with `midiNotes` (notes you already have, no file)                                           | Build the track with `createClipFromSeconds` and `createTrack({ kind: 'midi' })` from `@waveform-playlist/core` (below)                                                                                |
| A reload when a config changed                                                                        | Call `loadMidiTracks` again and replace the tracks yourself (`arrangement.removeTrack`, `arrangement.addTrack`); every call makes new track and clip ids                                               |
| The fetched file kept in memory, so a changed option did not fetch again                              | Not kept. To parse one file several ways, fetch it once and pass the `Blob`                                                                                                                            |

**Find:** `useMidiTracks`, `MidiTrackConfig`, `UseMidiTracksOptions`, `UseMidiTracksReturn`.

**Replace with:**

```tsx
// Before
import { useMidiTracks } from '@waveform-playlist/midi';

const { tracks, loading, error } = useMidiTracks([{ src: '/music/song.mid' }], {
  sampleRate: 48000,
});
if (loading) return <p>Loading MIDI…</p>;
if (error) return <p>Error: {error}</p>;
return <WebAudioProvider tracks={tracks}>…</WebAudioProvider>;

// After
import { loadMidiTracks } from '@dawcore/midi';

const arrangement = useCreateArrangement();
const [loaded, setLoaded] = useState(false);
const [error, setError] = useState<string | null>(null);

useEffect(() => {
  const controller = new AbortController();
  loadMidiTracks('/music/song.mid', { signal: controller.signal })
    .then((tracks) => {
      if (arrangement.getTracks().length === 0) {
        // Not undo steps: no Undo takes the loaded file out
        tracks.forEach((track) => arrangement.addTrack(track));
      }
      setLoaded(true);
    })
    .catch((err: unknown) => {
      // An abort (unmount, StrictMode's first run) is not an error
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    });
  return () => controller.abort();
}, [arrangement]);

if (error) return <p>Error: {error}</p>;
if (!loaded) return <p>Loading MIDI…</p>;
return <WebAudioProvider arrangement={arrangement}>…</WebAudioProvider>;
```

Render the provider after the tracks are in: the playlist's ready happens once per mount and waits only for audio sources ([MIDI guide](/docs/react/guides/midi#basic-usage)). `loadMidiTracks` takes no `sampleRate`: a clip's times are seconds.

Notes you already have, with no file:

```tsx
// Before
const { tracks } = useMidiTracks([{ midiNotes: notes, name: 'Synth Lead', duration: 30 }], {
  sampleRate: 48000,
});

// After
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';

const clip = createClipFromSeconds({
  start: 0,
  duration: 30, // seconds; the hook's default was the end of the last note
  sourceDuration: 30,
  midiNotes: notes,
  name: 'Synth Lead',
});
arrangement.addTrack(createTrack({ name: 'Synth Lead', kind: 'midi', clips: [clip] }));
```

## The annotations are an annotation store's: `annotationList.annotations` and `onAnnotationsChange` are removed

**Packages:** `@waveform-playlist/browser` (major), `@waveform-playlist/core` (additions). Both providers.

The providers no longer take the annotations from your state and hand changes back. They take an **annotation store**, an `AnnotationStore` from `@waveform-playlist/core` that you make with `useCreateAnnotationStore` from `@waveform-playlist/browser`. The store owns the annotations; the provider publishes what it holds and writes nothing back. An edge drag, a boundary key, a text, id or action-button edit in the list and your own code each change the store, with `set(list)`, `update(fn)` or `rename(from, to)` (the list's id edit), and every change applies to the store's list as it is at the moment of the call. Before, the library built each change from the annotations of the last render and handed the whole array to `onAnnotationsChange`, so two changes in one tick lost one (two `setAnnotations(fn)` calls, or an annotation your app added in the same tick as a drag release).

What goes with it:

- **`annotationList` holds the three options only:** `editable`, `linkEndpoints`, `isContinuousPlay`. Its `annotations` field is removed; so is `onAnnotationsChange` on both providers.
- **No store, no annotations.** Without `annotationStore` the provider has none (`useAnnotations().annotations` is `[]`) and makes no store of its own; the drag, the boundary keys and the list's edits have nothing to write to.
- **To save the annotations,** subscribe to the store (`store.subscribe(listener)`, which returns the function that unsubscribes), or read it with `useStoredAnnotations(store)` and save from an effect.
- **One store per editor.** `useCreateAnnotationStore(init?, options?)` reads `init` once and returns the same store on every render. `options.beforeChange(next, current)` is your rule for every change: return `next` to accept it, `current` to refuse it, or another list to adjust it (see [Your Rules for Every Change](/docs/react/guides/annotations#your-rules-for-every-change-beforechange)).
- **The same store works under either provider**, and above the provider (`useStoredAnnotations` takes it as an argument).

In plain JavaScript a leftover `annotationList.annotations` or `onAnnotationsChange` is ignored: the provider shows no annotations, and nothing warns. TypeScript reports both.

**Find:** `onAnnotationsChange=` on `WebAudioProvider` or `MediaElementProvider`; `annotations` inside their `annotationList`; the `useState` that held those annotations.

**Replace with:**

```tsx
// Before
const [annotations, setAnnotations] = useState<AnnotationData[]>(initialAnnotations);

<WebAudioProvider
  arrangement={arrangement}
  annotationList={{ annotations, editable: true }}
  onAnnotationsChange={(next) => {
    setAnnotations(next);
    save(next);
  }}
>
  <AnnotationProvider>
    <Waveform />
  </AnnotationProvider>
</WebAudioProvider>;

// After
import { useCreateAnnotationStore, useStoredAnnotations } from '@waveform-playlist/browser';

const annotationStore = useCreateAnnotationStore(() => initialAnnotations);

const annotations = useStoredAnnotations(annotationStore); // only where you read them
useEffect(() => {
  save(annotations);
}, [annotations]);

<WebAudioProvider
  arrangement={arrangement}
  annotationStore={annotationStore}
  annotationList={{ editable: true }}
>
  <AnnotationProvider>
    <Waveform />
  </AnnotationProvider>
</WebAudioProvider>;
```

The effect above also runs once on mount, with the initial annotations. To save only the changes, subscribe instead: `useEffect(() => annotationStore.subscribe(() => save(annotationStore.getAnnotations())), [annotationStore])`.

Where your code replaced the annotations (a file loaded, a "clear all" button), call `annotationStore.set(list)`; where it changed them from the previous value, `annotationStore.update((current) => next)`:

```tsx
// Before
setAnnotations(fragments.map(parseAeneas));
setAnnotations((prev) => prev.filter((a) => a.id !== id));

// After
annotationStore.set(fragments.map(parseAeneas));
annotationStore.update((current) => current.filter((a) => a.id !== id));
```

A `useMemo` that built the `annotationList` object from the annotations needs them no more: `useMemo(() => ({ isContinuousPlay: true }), [])`.

**New exports:** `useCreateAnnotationStore` and `useStoredAnnotations` (`@waveform-playlist/browser`); `createAnnotationStore`, `AnnotationStore`, `AnnotationStoreOptions`, `applyAnnotationBounds` and `AnnotationBoundsChange` (`@waveform-playlist/core`). `applyAnnotationBounds(current, changes)` writes the `start` and `end` of each change onto the annotation with that id, keeps everything else, skips ids that are not in `current`, and returns `current` itself when nothing changes.

## `setAnnotations` is removed: write through the annotation store

**Package:** `@waveform-playlist/browser`. Both providers.

`setAnnotations` of `usePlaylistControls()` and `useMediaElementControls()` has no successor on `usePlaybackControls()`, the hook that replaces both ([one set of hooks](#one-set-of-hooks-and-controls-for-both-providers)). That hook has `annotationStore` instead: the store given to the provider's `annotationStore` prop, or `undefined` without one. Its identity changes only when the prop does. A component of your own that adds, removes or changes annotations writes through it, or through the store your app made, with `set` and `update`.

A `setAnnotations` read from `usePlaybackControls()` is `undefined`, and calling it is a `TypeError` in plain JavaScript (`setAnnotations is not a function`); TypeScript reports the missing property.

**Find:** `setAnnotations` read from `usePlaylistControls()` or `useMediaElementControls()`.

**Replace with:**

```tsx
// Before
const { setAnnotations } = usePlaylistControls();
setAnnotations((prev) => [...prev, newAnnotation]);
setAnnotations([]);

// After
const { annotationStore } = usePlaybackControls();
annotationStore?.update((current) => [...current, newAnnotation]);
annotationStore?.set([]);
```

A function update reads the store's list at the moment of the call: two updates in one tick both land, in either order. Compute what you add inside the function from `current`, not from `useAnnotations()` of the last render (the annotations example finds the gap for a new annotation that way).

## `useAnnotationDragHandlers` and `useAnnotationKeyboardControls` take the annotation store

**Package:** `@waveform-playlist/browser`.

Both hooks take `store: AnnotationStore | undefined` in place of `annotations` and `onAnnotationsChange`. They read the annotations from the store and write their changes to it:

- **The drag** keeps the `start` and `end` of every annotation it has touched (the dragged one and the neighbours it moved, also one moved back to where it was). Each move is worked out over the store's current list with those bounds on top, so a neighbour your app moved during the drag stops the edge, or is carried by it, from where it is now. With `preview`, the moves are published to the preview (the store's current list with the drag's bounds on top, so a change made elsewhere is drawn at once) and only the release writes: the touched bounds, by id, onto the store's list as it is then; an annotation added during the drag stays, and so does any other edit made elsewhere, except to the `start` and `end` of the dragged annotation: those are the drag's, and Escape writes nothing. A neighbour the drag had moved and your app then moved stays where your app put it. Without `preview`, every move writes all the touched bounds, and Escape writes each touched annotation's bounds from the start of the drag back, by id.
- **The drag ends** and writes nothing more (its preview cleared) when the dragged annotation is removed from the store (a "clear all" included), when the provider is given another store, or when the component unmounts. Without `preview` the moves already written stay.
- **The boundary keys** (`[`, `]`, `Shift+[`, `Shift+]`) find the active annotation by id in the store's list when the key is pressed. A key at a limit (a start at 0, an end at the end of the audio, an annotation at its shortest) changes nothing and tells no subscriber.
- **Without a store** (`store: undefined`) both hooks do nothing: there are no annotations to drag, select or move.

In plain JavaScript a call that still passes `annotations` and `onAnnotationsChange` and no `store` does nothing: no drag moves an edge, no key selects or moves an annotation. TypeScript reports the two options and the missing `store`.

**Find:** `useAnnotationDragHandlers(` and `useAnnotationKeyboardControls(` with `annotations` and `onAnnotationsChange` in their options.

**Replace with:**

```tsx
// Before
const { annotations, activeAnnotationId } = usePlaylistState();
const { setAnnotations, setActiveAnnotationId } = usePlaylistControls();
const handlers = useAnnotationDragHandlers({
  annotations,
  onAnnotationsChange: setAnnotations,
  samplesPerPixel,
  sampleRate,
  duration,
  linkEndpoints,
});
useAnnotationKeyboardControls({
  annotations,
  activeAnnotationId,
  onAnnotationsChange: setAnnotations,
  onActiveAnnotationChange: setActiveAnnotationId,
  duration,
  linkEndpoints,
});

// After
const { activeAnnotationId } = useActiveAnnotation();
const { annotationStore, annotationPreview, setActiveAnnotationId } = usePlaybackControls();
const handlers = useAnnotationDragHandlers({
  store: annotationStore,
  preview: annotationPreview,
  samplesPerPixel,
  sampleRate,
  duration,
  linkEndpoints,
});
useAnnotationKeyboardControls({
  store: annotationStore,
  activeAnnotationId,
  onActiveAnnotationChange: setActiveAnnotationId,
  duration,
  linkEndpoints,
});
```

`useAnnotationsWithPreview(annotations, preview)` (new in this major) takes and returns `readonly AnnotationData[]`. `<WaveformAnnotationBoxes>` and `<KeyboardShortcuts annotations>` call the two hooks with the provider's store themselves.

## `AnnotationText` writes to an annotation store; `onAnnotationUpdate` is removed

**Package:** `@waveform-playlist/annotations`.

`AnnotationText` no longer reports its edits through a callback. It takes `store?: AnnotationStore` instead: a text edit, an id edit and an action button call `store.update`, and each finds its annotation by id in the store's list as it is then. `annotations` stays what the list draws (`readonly AnnotationData[]` is accepted). Under a provider, `<AnnotationList>` passes the provider's store; this entry is for an `AnnotationText` you render yourself.

- **Without `store` the list is read-only:** no field can be edited and no action button is drawn, whatever `editable` says. Before, the fields were editable without `onAnnotationUpdate` (the edit was dropped) and `controls` were drawn whenever given.
- **The id field refuses a duplicate id** as it refused an empty one: nothing is written and the field shows the stored id again. Before, a duplicate was accepted.
- **A field whose edit was not stored** (refused by the store's `beforeChange`) shows the stored value again.
- **An action** (`AnnotationAction`, type unchanged) is called with copies: a new array and a copy of each annotation with its `lines`, so it may change them in place, as before. `index` is the annotation's position in the store's list. Annotations the action did not change keep their objects.

In plain JavaScript a leftover `onAnnotationUpdate` is ignored, and without a `store` the list is read-only. TypeScript reports the prop.

**Find:** `onAnnotationUpdate` on `<AnnotationText`.

**Replace with:**

```tsx
// Before
const [annotations, setAnnotations] = useState<AnnotationData[]>(initialAnnotations);
<AnnotationText annotations={annotations} editable onAnnotationUpdate={setAnnotations} />;

// After
import { useCreateAnnotationStore, useStoredAnnotations } from '@waveform-playlist/browser';

const store = useCreateAnnotationStore(() => initialAnnotations);
const annotations = useStoredAnnotations(store);
<AnnotationText annotations={annotations} editable store={store} />;
```

Without `@waveform-playlist/browser`, make the store with `createAnnotationStore(initialAnnotations)` from `@waveform-playlist/core` (once, outside the render) and re-render on `store.subscribe`.

## `useAnnotations().annotations` is read-only, and frozen in development

**Packages:** `@waveform-playlist/browser`, `@waveform-playlist/core`.

`useAnnotations().annotations` (`AnnotationsContextValue`) is typed `readonly AnnotationData[]`, as are `useStoredAnnotations(store)` and `store.getAnnotations()`. They are the store's own list. In a development build the store freezes the array, each annotation and each annotation's `lines`. A development build here is one where `process.env.NODE_ENV` is anything but `'production'` (a bundler's dev server; an unset `NODE_ENV` counts too); a page that loads the module with no bundler and no `process` freezes nothing. On a frozen list `.sort(…)`, `.push(…)` and the other array writes throw a `TypeError` in any code; an assignment to a field (`annotations[0].end = 4`) throws in strict code, which every module is, and is silently ignored in a sloppy-mode script. In a production build nothing is frozen, and such a write changes the annotations every reader shares, without telling anyone.

The store freezes what you give it too: after `store.set(list)` (or an `update` that returns `list`), `list` and its annotations are frozen in a development build. Do not keep changing them.

The inputs that only read a list accept `readonly` arrays: `AnnotationText`'s `annotations`, `AnnotationFormat.serialize`, `useAnnotationsWithPreview` and core's `updateAnnotationBoundaries`. This breaks no code that calls them. It does break an `AnnotationFormat` you implement yourself whose `serialize` takes `AnnotationData[]`: under `strictFunctionTypes` (part of `strict`) TypeScript reports TS2322, because the interface now passes a `readonly` list. The `annotations` argument of an `AnnotationAction` stays `AnnotationData[]`: it is a copy, meant to be changed.

**Find:** a list from `useAnnotations()` (or `useAnnotationsWithPreview`) passed to a parameter of yours typed `AnnotationData[]`; `.sort(`, `.push(`, `.splice(` or `.reverse(` called on it; an assignment to a field of one of its annotations.

**Replace with:** widen your parameter to `readonly AnnotationData[]`, or pass a copy; sort a copy; change annotations through the store.

**Find:** an object typed `AnnotationFormat` that you write (a format of your own), with `serialize: (annotations: AnnotationData[]) => …`.

**Replace with:** the same function with its parameter widened to `readonly AnnotationData[]` (copy it first if the function sorts or changes it).

```ts
// Before
const csvFormat: AnnotationFormat = {
  name: 'csv',
  parse: parseCsv,
  serialize: (annotations: AnnotationData[]) => annotations.map(toCsvRow).join('\n'),
};

// After
const csvFormat: AnnotationFormat = {
  name: 'csv',
  parse: parseCsv,
  serialize: (annotations: readonly AnnotationData[]) => annotations.map(toCsvRow).join('\n'),
};
```

```tsx
// Before
const { annotations } = usePlaylistState();
const sorted = annotations.sort((a, b) => a.start - b.start);
annotations[0].end = 4;

// After
const { annotations } = useAnnotations();
const sorted = [...annotations].sort((a, b) => a.start - b.start);
const { annotationStore } = usePlaybackControls();
annotationStore?.update((current) => current.map((a, i) => (i === 0 ? { ...a, end: 4 } : a)));
```

## Invalid annotations throw at the store: duplicate ids, overlaps, inverted and mixed lists; the store sorts

**Packages:** `@waveform-playlist/core`, `@waveform-playlist/browser`, `@waveform-playlist/annotations`.

The store checks every list it is given, in every build: the initial list, `set`, what `update`'s function returns and what `beforeChange` returns. Each annotation needs a `start` and an `end` that are finite numbers (and ticks that are finite numbers, when given), no two annotations may have the same `id`, the list is all tick-based (both `startTick` and `endTick`) or all seconds-based, no annotation ends before it starts (equal is allowed), and no two overlap (touching is fine). A tick-based list is judged on its ticks. A list that fails throws a `TypeError` from the call, and the store keeps its value:

```text
[waveform-playlist] Invalid annotations: annotation "f001" needs numeric start and end (got string and string). Parse text formats first, e.g. parseAeneas() from @waveform-playlist/annotations.
[waveform-playlist] Invalid annotations: two annotations have the id "3".
[waveform-playlist] Invalid annotations: annotations "a" (0–1.5) and "b" (1–2) overlap; annotations may touch but not overlap.
```

Before, a development build checked only the first annotation, logged a console error and showed no annotations; a production build checked nothing; and two annotations with one id, two that overlap, one ending before it starts, or a list out of order were accepted by the provider (the id field of the list refused only an empty id). On such a list an edge drag or a boundary key could stop at or move the wrong annotation. Now a throw from the `useCreateAnnotationStore` initializer is a render error, caught by the nearest error boundary above the component that calls the hook; a throw from `set` or `update` is that call's exception, in your handler or effect.

The store keeps the list in time order: `getAnnotations()`, `useAnnotations().annotations`, the list's rows and the `annotations` an action gets are sorted by start (by `startTick` in a tick-based list) and then by end, whatever order the app gave; annotations equal in both keep the given order. An app that showed its annotations in its own order sorts a copy for display.

The library's own edits that would break a rule change nothing and write a console warning (`[waveform-playlist] annotations "x" (3–3.4) and "c" (3–4) overlap; annotations may touch but not overlap. The change is refused.`): an action button whose `action` returns such a list, Escape on an edge drag that would put an edge back over an annotation the app added during the drag, and a preview release onto one added after the last move. The same check is `updateAnnotationsIfValid(store, fn)` in core, for an app's own edits: it returns the rule broken instead of throwing.

The id field of the list refuses a duplicate id: nothing is written and the field shows the stored id again.

**Find:** annotations loaded from a file or a server; Aeneas fragments (`begin`/`end` strings) passed without `parseAeneas`; lists that can hold two annotations with one id (ids made from a time or a counter); lists that can hold overlapping annotations (a transcription with overlapping speakers) or mix annotations with and without ticks; `action` functions that move an edge; code that reads `getAnnotations()` in an order of its own.

**Replace with:** parse first, give every annotation its own id, and catch the throw where the list comes from outside your code:

```tsx
// Before: an invalid file showed no annotations, with a console error in development
setAnnotations(JSON.parse(text));

// After
try {
  annotationStore.set((JSON.parse(text) as AeneasFragment[]).map(parseAeneas));
} catch (error) {
  showProblem(error instanceof Error ? error.message : String(error));
}
```

## Spectrogram choices are stored on the track

**Packages:** `@waveform-playlist/core` (`TrackSpectrogramOverrides` removed), `@waveform-playlist/browser` (`trackSpectrogramOverrides` of `useSpectrogramIntegration()` removed), `@waveform-playlist/spectrogram` (`SpectrogramProvider`).

The track menu, `useTrack().setRenderMode` and the spectrogram settings dialog change the track in the arrangement: its `renderMode`, `spectrogramConfig` and `spectrogramColorMap`. `SpectrogramProvider` keeps no per-track overrides of its own. What a consumer sees:

- Each choice is an undo step, and clears the redo history like any edit. Choosing the mode a track is already drawn with (an unset mode is a waveform) changes nothing, and so does a mode for a MIDI track and an Apply in the settings dialog that changed nothing.
- A change the app makes to the track with `arrangement.updateTrack` after a choice in the menu is drawn. Before, the menu's override won for good.
- `arrangement.getTracks()` holds the choices. `arrangement.setTracks(…)` replaces them with the tracks it is given (before, a choice survived it by track id), and a track added with the id of a removed one starts from its own fields.

Reading the removed `trackSpectrogramOverrides` gives `undefined`, so `.get(…)` on it throws.

**Find:** `trackSpectrogramOverrides` and `TrackSpectrogramOverrides`.

**Replace with:** the track's own fields, from `useTimeline().tracks` (or `arrangement.getTracks()`):

```ts
// Before
const { trackSpectrogramOverrides } = useSpectrogramIntegration();
const override = trackSpectrogramOverrides.get(track.id);
const mode = override?.renderMode ?? track.renderMode ?? 'waveform';
const config = override?.config ?? track.spectrogramConfig;
const colorMap = override?.colorMap ?? track.spectrogramColorMap;
// After
const mode = track.renderMode ?? 'waveform';
const config = track.spectrogramConfig;
const colorMap = track.spectrogramColorMap;
```

An app that keeps its own copy of the tracks and hands them to `arrangement.setTracks` should take the tracks from `arrangement.getTracks()` first, or the user's choices are replaced.

## Smaller changes of the provider

**Packages:** `@waveform-playlist/browser`.

- **An engine build that fails during playback shows stopped.** When a rebuild started during playback and the new engine cannot be built, `isPlaying` turns false and the cursor stays where it was; nothing starts by itself after a later successful build.
- **A load in flight across an engine rebuild** carries on with the previous adapter's `AudioContext`. A `createAdapter` whose adapter closes its context in `dispose()` can make such a load fail; `arrangement.retry(src)` loads it again.
- **Loading is aborted and restarted around an `<Activity>` hide**: the provider gives the arrangement its decode context on mount and takes it back on unmount or a hide; loads in flight are aborted and start again on the reveal.
- **`useArrangement()`** is new: the provider's arrangement, below `WebAudioProvider`.

**Find:** nothing to change for these unless your code depended on the old behaviour (a playback that resumed after a failed rebuild, an adapter that closes its context).

## `SegmentedVUMeter`: `showScale` is replaced by `hideScale`

**Package:** `@waveform-playlist/ui-components`.

A boolean prop defaults to `false` here, so the option is now the one that turns the scale off. The dB scale is still drawn by default.

In plain JavaScript a leftover `showScale={false}` is ignored and the scale is drawn; TypeScript reports it (`Property 'showScale' does not exist`). A leftover `showScale` (true) changes nothing.

**Find:** `showScale` on `SegmentedVUMeter`.

**Replace with:**

```tsx
// Before
<SegmentedVUMeter meter={meter} showScale={false} />
// After
<SegmentedVUMeter meter={meter} hideScale />
```

## `AnnotationBox` draws its edge handles only with `editable`

**Package:** `@waveform-playlist/annotations`.

`editable` defaulted to `true` and now defaults to `false`. The boxes that `@waveform-playlist/browser` draws (`<WaveformAnnotationBoxes>`) always pass it, from the provider's `editable` option, so they are unchanged. An `AnnotationBox` you render yourself without `editable` has no handles now.

**Find:** `<AnnotationBox` without an `editable` prop.

**Replace with:**

```tsx
// Before: handles drawn
<AnnotationBox annotationId={a.id} annotationIndex={i} startPosition={x0} endPosition={x1} />
// After
<AnnotationBox annotationId={a.id} annotationIndex={i} startPosition={x0} endPosition={x1} editable />
```

## `useZoomControls` and `useMasterVolume` are removed from the entry

**Package:** `@waveform-playlist/browser`, with the types `ZoomControls` and `MasterVolumeControls`.

They were the provider's own hooks: they took an engine ref and held a copy of the engine's state, which followed the engine only when its `onEngineState` was handed every `statechange`, as the provider did for its own call. The provider's hooks give the same values and setters.

**Find:** `useZoomControls`, `useMasterVolume`, `ZoomControls` and `MasterVolumeControls` in an import from `@waveform-playlist/browser`.

**Replace with:**

```tsx
// Before
const { samplesPerPixel, zoomIn, zoomOut, canZoomIn, canZoomOut } = useZoomControls({
  engineRef,
  initialSamplesPerPixel,
});
const { masterVolume, setMasterVolume } = useMasterVolume({ engineRef });
// After
const { samplesPerPixel, canZoomIn, canZoomOut } = useZoom();
const { masterVolume } = useMixer();
const { zoomIn, zoomOut, setMasterVolume } = useEditorControls();
```

## Props and components the packages did not use are removed

**Packages:** `@waveform-playlist/ui-components` and `@waveform-playlist/annotations`.

| Removed                                                                 | What it did                                                                                                                                                                      | Replace with                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `theme` of `WaveformFrame` (it was required)                            | nothing: the component reads the theme from styled-components                                                                                                                    | remove the prop                                                                                                                                                                                                                                                                            |
| `StyledPlaylist`                                                        | `WaveformFrame` with the theme injected into the unread `theme` prop                                                                                                             | `WaveformFrame`                                                                                                                                                                                                                                                                            |
| `LoopRegion`, `LoopRegionProps`                                         | an overlay with two markers; the views draw the loop with `TimescaleLoopRegion`, which stays                                                                                     | `TimescaleLoopRegion`, or an overlay of your own                                                                                                                                                                                                                                           |
| `trackIndex`, `clipIndex` of `ClipHeader` and `ClipBoundary`            | nothing (`Clip` keeps both: they are in the drag data)                                                                                                                           | remove the props                                                                                                                                                                                                                                                                           |
| `isOverlay` of `Clip`                                                   | drew the clip in the flow (not at its position) for a drag overlay, without drag or trim handles; nothing in the packages renders a drag overlay                                 | no replacement: a `Clip` is placed at its `startSample`. A copy left with `isOverlay` in plain JavaScript is now a real clip: with `showHeader` (and without `disableHeaderDrag`) it registers the header and both edges as draggables under the clip's own ids, beside the clip it copies |
| `offset` of `Track` (the views passed 0)                                | a `padding-left` inside the track. It moved only children placed in the flow, such as a `Channel` rendered straight in the track; a `Clip` sets its own `left` and was not moved | remove it; for content of your own, a wrapper with `padding-left`. The track's row element no longer has an inline `padding-left: 0px`, so a `padding-left` your CSS gives that element now applies                                                                                        |
| `offset` of `AnnotationBoxesWrapper` (`@waveform-playlist/annotations`) | a `padding-left` inside the wrapper. It moved only children placed in the flow; an `AnnotationBox` sets its own `left` and was not moved                                         | remove it; for content of your own, a wrapper with `padding-left`                                                                                                                                                                                                                          |
| `samplesPerPixel` of `SpectrogramChannel` (it was required)             | nothing                                                                                                                                                                          | remove the prop                                                                                                                                                                                                                                                                            |
| `samplesPerPixel` of `SmartChannel`                                     | overrode the `WaveformViewInfoContext` value for a piano roll (the spectrogram did not read it)                                                                                  | the `samplesPerPixel` of the `WaveformViewInfoContext` value around it                                                                                                                                                                                                                     |
| `label` of `TrackMenuItem`                                              | nothing: `TrackMenu` draws each item's `content`                                                                                                                                 | remove the field                                                                                                                                                                                                                                                                           |

In plain JavaScript a leftover prop is ignored (`isOverlay` aside, above); for `offset` that removes the padding it made, which moved no clip and no annotation box, and for `SmartChannel`'s `samplesPerPixel` the context's value is used. TypeScript reports each one.

**Find:** the names in the first column.

**Replace with:**

```tsx
// Before
<WaveformFrame theme={theme} tracksWidth={width}>{rows}</WaveformFrame>
<ClipBoundary clipId={id} trackIndex={t} clipIndex={c} edge="left" />
<SpectrogramChannel index={0} length={w} waveHeight={80} samplesPerPixel={1024} clipId={id} onCanvasRegister={reg} onCanvasUnregister={unreg} />
// After
<WaveformFrame tracksWidth={width}>{rows}</WaveformFrame>
<ClipBoundary clipId={id} edge="left" />
<SpectrogramChannel index={0} length={w} waveHeight={80} clipId={id} onCanvasRegister={reg} onCanvasUnregister={unreg} />
```

## `useIntegratedRecording` no longer switches microphone by itself

**Package:** `@waveform-playlist/recording`.

When the selected microphone left the device list, `useIntegratedRecording` asked for the first remaining one itself. It does not any more: the hooks open a microphone only when the app asks.

- When the open microphone is unplugged (or its permission revoked), `stream` becomes `null` and `error` says "The microphone was disconnected or its permission was revoked. Request microphone access again." This is `useMicrophoneAccess`'s behaviour, so it holds without `useIntegratedRecording` too. Before, the ended stream stayed in `stream` when no other microphone was there.
- `selectedDevice` is the microphone that is open: the id its stream reports (`getSettings().deviceId`), and `null` while none is open. Before, it named the first device of the list once access was granted, until `changeDevice()` chose another, whether or not that device was the one open, and it kept naming a device after a `changeDevice()` that failed. After `requestMicAccess()` it names the microphone that was opened: the default (`'default'` in Chromium), or the one the `audioConstraints` option names. A microphone chosen earlier is opened again with `changeDevice(id)`; the hook keeps no memory of it.
- New: `hasLabels` (also on `useMicrophoneAccess`) is `true` when `devices` names the real microphones. Chromium holding the permission named them before any microphone was open in our runs, so a picker can offer them and `changeDevice(id)` opens only the one chosen. Firefox and WebKit (Safari's engine) named them only once a microphone was open, so there the first open is still `requestMicAccess()`.

**Find:** components that use `useIntegratedRecording` or `useMicrophoneAccess` and show a "enable microphone" control only before the first grant; pickers that read `selectedDevice` as always naming a device, or fall back to `devices[0]`.

**Replace with:** show the control while no device is named and nothing is open (`!stream && !hasLabels`; `hasPermission` is removed, see the next section); otherwise the picker, with an option for a `selectedDevice` that `devices` does not hold (`null` included): a `<select>` whose value matches no option shows its first device.

```tsx
// Before: after an unplug the hook opened another microphone by itself, and
// the picker showed the first device of the list
{
  !hasPermission ? (
    <button onClick={requestMicAccess}>Enable microphone</button>
  ) : (
    <select value={selectedDevice ?? ''} onChange={(e) => changeDevice(e.target.value)}>
      {devices.map((d) => (
        <option key={d.deviceId} value={d.deviceId}>
          {d.label}
        </option>
      ))}
    </select>
  );
}

// After: the app asks, and the picker shows the open microphone or none.
// In the component's body:
const listed = devices.some((d) => d.deviceId === selectedDevice);

// In its JSX, where the picker was:
{
  !stream && !hasLabels ? (
    <button onClick={requestMicAccess}>Enable microphone</button>
  ) : (
    <select value={(listed && selectedDevice) || ''} onChange={(e) => changeDevice(e.target.value)}>
      {!listed && (
        <option value="" disabled>
          Choose a microphone
        </option>
      )}
      {devices.map((d) => (
        <option key={d.deviceId} value={d.deviceId}>
          {d.label}
        </option>
      ))}
    </select>
  );
}
```

## `hasPermission` is removed from the recording hooks

**Package:** `@waveform-playlist/recording`.

`useMicrophoneAccess` and `useIntegratedRecording` no longer return `hasPermission`. It was kept by hand beside `stream` and could disagree with it. A device switch cleared `stream` and left `hasPermission` `true`, so a `stopStream()` during the switch, or a hide while its grant arrived, left it `true` with no stream: a Record button that read it stayed enabled, and `startRecording()` failed with "No microphone stream available". Read `stream` instead.

Two differences from the old field:

- While a request is opening a microphone (`changeDevice(id)`, or `requestAccess()` / `requestMicAccess()` while one is open), `stream` is `null`: the request stops the open microphone first. `hasPermission` stayed `true` then, with nothing to record from.
- Neither says whether the browser holds the microphone permission. `stream` says whether this hook has a microphone open; `hasPermission` was `false` after a `stopStream()` that closed one, with the permission still granted. `hasLabels` says whether the browser names the devices.

**Find:** `hasPermission`, in the values of `useMicrophoneAccess()` and `useIntegratedRecording()`.

**Replace with:** `stream !== null` (destructure `stream` if the component does not already).

```tsx
// Before
const { hasPermission, requestAccess } = useMicrophoneAccess();
if (!hasPermission) return <button onClick={() => requestAccess()}>Enable microphone</button>;

// After
const { stream, requestAccess } = useMicrophoneAccess();
if (stream === null) return <button onClick={() => requestAccess()}>Enable microphone</button>;
```

## Under `StrictMode`, a microphone request behind a run-once ref opens nothing

**Package:** `@waveform-playlist/recording`. Development builds only.

`useMicrophoneAccess` now stops a request that was still waiting for the browser when its effect was cleaned up for a hide or Fast Refresh (as it already did for an unmount), so that a hidden component reopens no microphone. In development, `<StrictMode>` runs each effect, cleans it up and runs it again; a request made in the first run is stopped by that cleanup. An effect that skips its second run with a ref therefore opens no microphone. Before, the first request's microphone was kept.

**Find:** a mount effect that calls `requestAccess()` (or `requestMicAccess()` of `useIntegratedRecording`) behind a ref that makes it run once.

**Replace with:** the same effect without the guard. React advises the same: [don't use refs to prevent an effect from running twice](https://react.dev/learn/synchronizing-with-effects#dont-use-refs-to-prevent-effects-from-firing). Without the guard the effect also runs when a hidden `<Activity>` is shown again, in production too, and asks again: the hide closed the microphone.

```tsx
// Before
const asked = useRef(false);
useEffect(() => {
  if (asked.current) return;
  asked.current = true;
  requestAccess();
}, [requestAccess]);

// After
useEffect(() => {
  requestAccess();
}, [requestAccess]);
```

## Recording types nothing read are removed

**Package:** `@waveform-playlist/recording`.

| Removed                                  | What it did                                            | Replace with                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `RecordingState` (type)                  | nothing: no hook returned it                           | the fields of `UseRecordingReturn` (`isRecording`, `isPaused`, `progress`)                                             |
| `RecordingData` (type)                   | nothing: no hook returned it                           | `UseRecordingReturn['audioBuffer']` and `progress`                                                                     |
| `deviceId` of `RecordingOptions`         | nothing: `useRecording` records the stream it is given | `requestAccess(deviceId)` of `useMicrophoneAccess`, or `changeDevice(deviceId)` of `useIntegratedRecording`            |
| `audioConstraints` of `RecordingOptions` | nothing, for the same reason                           | `requestAccess(deviceId, audioConstraints)`, or the `audioConstraints` option of `useIntegratedRecording`, which stays |

In plain JavaScript a leftover option is ignored, as it was before. TypeScript reports each one.

**Find:** `RecordingState`, `RecordingData`, and `deviceId` or `audioConstraints` in the options of `useRecording(stream, { … })`.

**Replace with:**

```tsx
// Before: neither option reached the microphone
const { stream } = useMicrophoneAccess();
const recording = useRecording(stream, { deviceId, audioConstraints: { echoCancellation: true } });
// After: the stream is asked for with them
const { stream, requestAccess } = useMicrophoneAccess();
const recording = useRecording(stream);
await requestAccess(deviceId, { echoCancellation: true });
```

## MediaElement player: the `samplesPerPixel` prop is followed

**Package:** `@waveform-playlist/browser`.

`MediaElementProvider` read `samplesPerPixel` once, at mount. There is no zoom control under this provider, so the prop is the only place the zoom level is set, and the provider now follows it: a new value redraws the waveform at it (`useZoom().samplesPerPixel` takes it), and the player is not rebuilt. The view stays anchored as described in [the next entry](#a-zoom-change-keeps-the-pointer-the-selection-the-cursor-or-the-centre-in-place).

A value finer than the waveform data (below its `scale`, the samples per pixel the `.dat` file was made at) is drawn at the data's own resolution, and `useZoom().samplesPerPixel` reports that value. Before, such a value (at mount) left the track's row empty, with the console warning `Failed to extract peaks from waveform data: … Zoom level … too low`.

`automaticScroll` (both providers) and the `samplesPerPixel` of `WebAudioProvider` stay initial values. The provider owns them afterwards (`setAutomaticScroll` of `usePlaybackControls()`; `zoomIn` and `zoomOut` of `useEditorControls()`), and a later change of the prop is not followed, as before.

**Find:** a `samplesPerPixel` on `MediaElementProvider` that changes after mount (state of the app, a prop passed down). If the old behaviour, a level fixed at mount, is what you want, pass a value that does not change.

**Replace with:** nothing to change: the change now shows.

## A zoom change keeps the pointer, the selection, the cursor or the centre in place

**Package:** `@waveform-playlist/browser` (both providers).

When the zoom level changes (`zoomIn()` / `zoomOut()` of `useEditorControls()`, the MediaElement provider's `samplesPerPixel` prop), the view keeps one point in place, as far as the scroll range allows. Before, `WebAudioProvider` kept the centre of the view (except on an empty timeline, below); the MediaElement player could not change its zoom until this release. With several views under one provider, each view keeps its own point (a hovering pointer counts only for the view under it). The point is the first of:

1. **The time under a mouse or pen hovering over the timeline** (the tracks or the ruler), hit-tested at the zoom: an element drawn above the timeline (a toolbar, a popover) is not the timeline. A touch does not hover: after a tap this step is passed over.
2. **A selected range that is on screen** and does not fill the view: its centre, or the centre of its visible part when its centre is off screen. A point selection (after a click) is not a range.
3. **The cursor** (where Play starts; the playhead during playback), when it is on screen.
4. **The centre of the view.**

A click on the Zoom In or Zoom Out button puts the pointer on the button, so the buttons use the range, the cursor or the centre. Pressed from the keyboard while the mouse rests over the timeline, they keep the time under the mouse. On an empty timeline `WebAudioProvider` left the view alone on a zoom; it now anchors too (at scroll 0 with the cursor at 0, the start stays in view). With automatic scroll on (and audio on the timeline), the playhead is centred again on the next frame of playback.

Two more changes:

- **A zoom out from a scrolled view no longer jumps.** `WebAudioProvider` read the scroll position after the content had shrunk, when the browser had already clamped it to the new width, and kept the wrong time at the centre (on the multi-clip example, a Zoom Out from the middle of the timeline moved the centre by 12% of the timeline's length: `e2e/multi-clip.spec.ts`, "a zoom button keeps the time at the centre of the view where it is", run against the previous provider). The anchor now starts from the position before the zoom.
- **The scroll is set before the new zoom is painted** (a layout effect), not after (an effect).

A Ctrl/⌘ + wheel or pinch zoom gesture is not part of the library yet: [#933](https://github.com/naomiaro/waveform-playlist/issues/933).

**Find:** code that sets the scroll container's `scrollLeft` after a zoom of its own, to keep a point in view: in a `useEffect` it now runs after the provider's adjustment and replaces it (before, the provider's ran after it).

**Replace with:** nothing for most apps. To keep a point the four steps do not cover (a marker, an annotation, the playhead while a range is on screen), set `scrollLeft` in a `useEffect` that depends on `useZoom().samplesPerPixel`, in a component below the provider. A `useLayoutEffect` there would not do: a child's layout effects run before the provider's, whose adjustment would replace the value.

## `AnnotationIntegrationProvider` and `SpectrogramIntegrationProvider` are replaced by their contexts

**Package:** `@waveform-playlist/browser`.

They were aliases of `AnnotationIntegrationContext.Provider` and `SpectrogramIntegrationContext.Provider`. In React 19 a context is its own provider, and the two contexts are exported instead. `<AnnotationProvider>` and `<SpectrogramProvider>` are unchanged; this concerns code that provides an integration object of its own.

**Find:** `AnnotationIntegrationProvider` and `SpectrogramIntegrationProvider`.

**Replace with:**

```tsx
import { AnnotationIntegrationContext } from '@waveform-playlist/browser';

// Before
<AnnotationIntegrationProvider value={integration}>{children}</AnnotationIntegrationProvider>
// After
<AnnotationIntegrationContext value={integration}>{children}</AnnotationIntegrationContext>
```

## `SpectrogramMenuItems` is renamed `spectrogramMenuItems`

**Package:** `@waveform-playlist/spectrogram`, with its type: `SpectrogramMenuItemsProps` is `SpectrogramMenuItemsOptions`.

It is a function that returns an array of `TrackMenuItem`, not a component; the name says so now. It takes the same options and returns the same items, without the `label` the first one had (`TrackMenuItem.label` is removed: [above](#props-and-components-the-packages-did-not-use-are-removed)).

**Find:** `SpectrogramMenuItems` and `SpectrogramMenuItemsProps`.

**Replace with:**

```tsx
// Before
import {
  SpectrogramMenuItems,
  type SpectrogramMenuItemsProps,
} from '@waveform-playlist/spectrogram';
const items = SpectrogramMenuItems({ renderMode, onRenderModeChange, onOpenSettings });
// After
import {
  spectrogramMenuItems,
  type SpectrogramMenuItemsOptions,
} from '@waveform-playlist/spectrogram';
const items = spectrogramMenuItems({ renderMode, onRenderModeChange, onOpenSettings });
```

## Selection, loop, zoom, selected track and master volume are the provider's

**Package:** `@waveform-playlist/browser`, `WebAudioProvider`.

The provider now owns these five values and gives them to its engine. Before, the engine owned them and the provider followed the engine's `statechange` event.

What this fixes: a call to `setSelection`, `setLoopEnabled`, `setLoopRegion`, `clearLoopRegion`, `setSelectedTrackId`, `zoomIn` or `zoomOut` made while the provider had no engine did nothing. That is before the first engine of a mount exists, and while a new engine is being built after the `effects` function or the `zoomLevels` changed. These calls now take effect at once, and the next engine starts with the values.

What changes for an app: a call made on the engine object itself is no longer followed. `playoutRef.current.setSelection(1, 2)` or `playoutRef.current.zoomIn()` (the engine from `useEngineRefs()`) changes that engine's copy only: the highlight, the zoom and the values of `useSelection()`, `useLoop()`, `useZoom()`, `useSelectedTrackId()` and `useMixer().masterVolume` stay as they were, and the next engine the provider builds starts with the provider's values. `setLoopRegion`, `setLoopEnabled` and `setMasterVolume` called on the engine still reach the audio until then.

`canZoomIn` and `canZoomOut` are now right from the first render. Before, both were `true` until the first engine existed.

**Find:** `playoutRef.current` followed by `setSelection`, `setLoopRegion`, `setLoopEnabled`, `selectTrack`, `zoomIn`, `zoomOut`, `setZoomLevel` or `setMasterVolume`.

**Replace with:**

```tsx
// Before
const { playoutRef } = usePlaylistData();
playoutRef.current?.setSelection(1, 2);
playoutRef.current?.setLoopRegion(1, 2);
playoutRef.current?.setLoopEnabled(true);
playoutRef.current?.selectTrack(trackId);
playoutRef.current?.zoomIn();
playoutRef.current?.setMasterVolume(0.5);
// After
const { setSelection } = usePlaybackControls();
const { setLoopRegion, setLoopEnabled, setSelectedTrackId, zoomIn, setMasterVolume } =
  useEditorControls();
setSelection(1, 2);
setLoopRegion(1, 2);
setLoopEnabled(true);
setSelectedTrackId(trackId);
zoomIn();
setMasterVolume(0.5);
```

`setSelection` from `usePlaybackControls()` also moves the cursor to the start of the range and restarts playback there if it is running; the engine's own `setSelection` did neither. There is no replacement for `setZoomLevel` with an arbitrary level: zoom moves one step at a time through `zoomLevels`.

## Chorus, tremolo, auto panner and auto filter are started for you

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`).

Tone.js builds the LFO of `Chorus`, `Tremolo`, `AutoPanner` and `AutoFilter` stopped; until `start()` is called each is a fixed delay, gain, pan and filter. The library never called it, so these four built-in effects did not move, during playback or in an exported WAV. `createToneEffectInstance` now starts them, and with it the effects hooks and the WAV export. A mix that uses one of the four sounds different.

Nothing to change unless you worked around it by starting the node yourself. That second `start()` now throws in Tone.js when it lands at the same audio time as the library's ("Start time must be strictly greater than previous start time"). A call right after the instance is created does, on a running context too; so does a call at any later moment while the audio context is suspended, and any call in an offline render.

**Find:** `.start()` called on the node of an effect instance, which is `instance.effect` (before [`effect` became `input` and `output`](#effectinstanceeffect-is-replaced-by-input-and-output)) or `instance.input`. The node is typed `ToneAudioNode | AudioNode`, so in TypeScript the call is on a cast: search for `.effect as` and `.input as` as well as for `.start()`.

**Replace with:**

```tsx
// Before
import type { Tremolo } from 'tone';

const instance = createEffectInstance(getEffectDefinition('tremolo')!);
(instance.effect as Tremolo).start();

// After
const instance = createToneEffectInstance(getEffectDefinition('tremolo')!);
```

A Tone.js effect you construct yourself (`new Tremolo()`) is not touched: start it as before.

## WAV export: one track is chosen by id, and `applyEffects` is removed

**Package:** `@waveform-playlist/browser` (`@waveform-playlist/browser/tone`): `ExportWavButton` and `useExportWav().exportWav()`.

- **`mode` and `trackIndex` are replaced by `trackId`.** A track was chosen by its position, and a `trackIndex` without `mode: 'individual'` was ignored (the mix was exported). Now `trackId` names the track; left out, the mix is exported. An id that is not among the tracks rejects with `No track with id "<id>" to export` (before: `Invalid track index for individual export`).
- **A track exported on its own ignores its mute.** Its volume, pan and track effects apply, and the master chain when `effectsFunction` is given; its mute and the other tracks' solo do not. Before, the solo was ignored but a muted track gave a silent file.
- **The mix leaves out every muted track.** A track that is muted and soloed was silent in the mix as before, but it still counted for the channel count: a stereo clip on it made the file stereo. It is now left out like any muted track.
- **`applyEffects` is removed.** It was `true` by default and turned off the master chain, every track chain and the clip fades together, so an export without effects lost its fades too. Fades are now always exported. The effect chains are exported when their functions (`effectsFunction`, `createOfflineTrackEffects`) are given; for an export without effects, leave them out.
- **`isExporting` stays `true` until the last export started from the same `useExportWav()` call has finished.** Before, the first export to finish set it to `false` while another was still rendering. `progress` is the progress of the export started last. An export refused at once (no tracks, an unknown `trackId`) rejects and sets `error` without changing either.
- **A single track's file name has control characters and `/ \ : * ? " < > |` replaced.** Each of them in the track name becomes `_` in `<filename>_<track name>.wav`; spaces and every other character stay. Before, the name was passed to the browser as it was.
- **`ExportWavButton` without `onExportError` writes a failed export to the console** with `console.error`, the error itself as the second argument. Before, the failure was dropped. A throw from your `onExportComplete` is no longer passed to `onExportError`: it is an unhandled promise rejection of the click, like a throw in any other handler of yours.

**Find:** `mode=`, `trackIndex` and `applyEffects` on `<ExportWavButton>`; `mode:`, `trackIndex:` and `applyEffects:` in the options of `exportWav(`; the message `Invalid track index for individual export`.

**Replace with:**

```tsx
// Before
<ExportWavButton mode="individual" trackIndex={0} filename="stem" />
<ExportWavButton mode="master" applyEffects effectsFunction={offlineMaster} />
<ExportWavButton applyEffects={false} />
await exportWav(tracks, trackStates, {
  mode: 'individual',
  trackIndex: i,
  applyEffects: withEffects,
  effectsFunction: offlineMaster,
  createOfflineTrackEffects: trackFx.createOfflineTrackEffectsFunction,
});

// After (`tracks` is `useTimeline().tracks`, the tracks the button exports)
<ExportWavButton trackId={tracks[0]?.id} filename="stem" />
<ExportWavButton effectsFunction={offlineMaster} />
<ExportWavButton />
await exportWav(tracks, trackStates, {
  trackId: tracks[i].id,
  effectsFunction: withEffects ? offlineMaster : undefined,
  createOfflineTrackEffects: withEffects ? trackFx.createOfflineTrackEffectsFunction : undefined,
});
```

TypeScript reports a leftover prop, and a leftover option in an object literal written in the call. In JavaScript, or in an options object built elsewhere, it is ignored and nothing warns:

- `mode="individual"` with `trackIndex` exports **the mix**, to `<filename>.wav` (it was `<filename>_<track name>.wav`). Pass `trackId`.
- `applyEffects={false}` next to `effectsFunction` or `createOfflineTrackEffects` exports **with** those effects. Leave the functions out instead.
- `<ExportWavButton applyEffects={false} />` with no effects function given now exports the clip fades, which it left out before. To export without fades, remove them from the clips first; there is no option for it.

`ExportWavButton`'s `isExporting` and `progress` stay inside the button. To show them elsewhere, call `useExportWav()` and draw your own button ([`useExportWav`](./api/hooks.md#useexportwav)).

## The mixer setters throw for a volume or pan that cannot be played

**Packages:** `@waveform-playlist/browser` (`WebAudioProvider`), `@waveform-playlist/engine`.

`setTrackVolume`, `setTrackPan` and `setMasterVolume` from `useEditorControls()`, and `setVolume` and `setPan` from `useTrack()`, used to store any value in the provider's or the engine's state before handing it to the playout. With Tone.js (the default playout), a `NaN` or infinite volume then threw a plain `Error` from inside Tone, and a pan outside -1 to 1 a `RangeError`, after the state had changed; a negative volume played at -80 dB; and a numeric string such as `'0.5'` was accepted as a volume. Now a volume must be a finite number of 0 or more (above 1 boosts) and a pan a finite number from -1 to 1. Any other value, a string included, throws before anything changes: a `TypeError` for a value that is not a finite number, a `RangeError` for a number out of range. The throw reaches the code that called the setter, as an exception in your event handler. The built-in controls only send values inside these ranges.

The tracks of an arrangement are checked the same way when they are passed in (`useCreateArrangement`, and `setTracks`, `addTrack`, `addClip` and `updateTrack` on the arrangement): a track's `volume` and `pan`, and a loaded clip's `start`, `offset`, `duration`, `gain`, `sourceDuration`, `startTick` and fades. A fade that is not an object throws a `TypeError`. A clip made with `createClipFromSeconds()` or `audioTrack()` from numbers in these ranges passes. `undefined` and `null` both mean a field that was not given: a loaded clip built by hand without `gain` or `sourceDuration` gets a gain of 1 and its source's length (the buffer's duration, else the waveform data's), else `offset + duration`. `useCreateArrangement` builds the arrangement while your component renders, so a throw from its tracks is a render error, which reaches the nearest error boundary.

`reorderTrack(trackId, toIndex)` (from `useEditorControls()`, on the arrangement and on the engine) throws a `TypeError` for an index that is not an integer: `NaN`, `Infinity` or `-Infinity`, a fraction, a numeric string, `null` or `undefined`. Until now `NaN` moved the track to the top with an undo step, `Infinity` moved it to the end, and a fraction could make an undo step that changed nothing. An integer outside the order is still the first or the last place.

Code that uses the engine directly: `moveClip`, `trimClip` and `splitClip` throw a `TypeError` for a value that is not a finite number (until now `moveClip(NaN)` and `trimClip(NaN)` stored `NaN` with an undo step, and `splitClip` warned and did nothing). `new EditorEngine()` throws for a `sampleRate` or `bpm` that is not a positive finite number (`undefined` or `null` takes the default); an `adapter.ppqn` or `ppqn` option that is given but is not a whole number of 1 or more is ignored with a console warning. `engine.setTempo(bpm, atTick)` throws for an `atTick` that is given and is not a finite number of 0 or more (it was passed on to the adapter as it was); `undefined` and `null` are a tick that was not given.

**Find:** `setTrackVolume(`, `setTrackPan(`, `setMasterVolume(`, `setVolume(`, `setPan(`, `reorderTrack(` and `setTempo(` called with a value your code computes (a string from an input's `value`, a division, a control of your own), one of them passed by reference (`onChange={setMasterVolume}`), and hand-written clip objects (`as AudioClip`, `: AudioClip`):

```bash
grep -rnwE 'set(TrackVolume|TrackPan|MasterVolume|Volume|Pan|Tempo)|reorderTrack' src
grep -rnE '(as|:) AudioClip([^[:alnum:]_]|$)' src
```

**Replace with:** a check before the call:

```tsx
// Before
setTrackVolume(trackId, Number(input.value) / 100);

// After
const volume = Number(input.value) / 100;
if (Number.isFinite(volume) && volume >= 0) setTrackVolume(trackId, volume);
```

## A shortcut without a modifier is its key alone, and your shortcuts are matched first

**Packages:** `@waveform-playlist/core` (`KeyboardShortcut`, `KeyBinding`, `matchesKeyBinding`, `handleKeyboardEvent`), `@waveform-playlist/browser` (`useKeyboardShortcuts`, `usePlaybackShortcuts`, `<KeyboardShortcuts>`, `useAnnotationKeyboardControls`).

A modifier a shortcut left unset used to match any state: `{ key: 's' }` also ran on Cmd+S, Ctrl+S and Alt+S, and took the browser's own shortcut with it. So did the built-in keys: with `clipSplitting` on, Cmd+S split a clip, and Ctrl+0 rewound. Now:

- **Ctrl, Cmd (`metaKey`) and Alt are exact.** `true` must be held; unset or `false` must not be. `{ key: 's' }` is S alone.
- **Shift is exact only when named.** Unset matches with or without Shift, as before, because Shift changes the key itself (`?`, `{`). `shiftKey: true` and `shiftKey: false` are exact, as before.
- **The built-in keys run only on their own modifiers.** Space, Escape, `0`, S, the annotation keys (arrows, Home, End, Escape, `[`, `]`, `{`, `}`, Enter) run nothing with one of the three held, and Space and S nothing with Shift. The others name no Shift state and still run with it held (Shift+Escape stops). `{` and `}` no longer name Shift: the key is already the shifted one. Undo is Ctrl+Z or Cmd+Z and redo the same with Shift, and neither runs with a further modifier (Ctrl+Alt+Z).
- **Your shortcuts are matched first.** `<KeyboardShortcuts additionalShortcuts>` and `usePlaybackShortcuts({ additionalShortcuts })` used to come after the built-in keys, where the first match wins: a shortcut of yours on Space, or (because an unset modifier matched any state) on Cmd+S, never ran while that built-in was on. Now yours runs and the built-in on the same combination does not. That includes the annotation keys of `<KeyboardShortcuts annotations>`: a shortcut of yours on ArrowLeft used to run as well as the annotation key, and now runs in its place. `useAnnotationKeyboardControls` called directly takes the combinations to leave alone as `reservedBindings`.
- **One key press runs one action in `<KeyboardShortcuts>`.** The component has one list and the first match runs, in the order `<daw-keyboard-shortcuts>` and `<daw-annotation-track>` use: your shortcuts, an annotation key that applies, playback, splitting, undo. An annotation key applies when it has something to act on: the selection keys with annotations in the store, Escape, Enter and the boundary keys with an annotation selected. While playing, Stop is matched before the annotation keys. So **Escape while playing stops and the selected annotation stays selected** (Stop no longer clears it: see [the annotation selection and the playing annotation are two values](#the-annotation-selection-and-the-playing-annotation-are-two-values)), **and while not playing (stopped or paused) Escape with an annotation selected only deselects it**, where it also ran Stop before. Escape with no annotation selected is no longer taken by the annotation keys (it used to be prevented and do nothing): it reaches Stop, or the browser when `playback` is off. A remap that puts two actions on one key runs the first in that order (two annotation actions: the first in the order of the action names listed in the [Annotations guide](/docs/react/guides/annotations)). The web components use the same order and the same rule for Stop. Their Stop keeps the selected annotation, as React's now does; the two differ where their annotation keys apply differently (a `<daw-annotation-track>` takes the selection keys of an empty track, needs `editable` for the boundary keys, and gives a key up when the first annotation action on it does not apply). `useAnnotationKeyboardControls` now has one listener in place of two, and returns `shortcuts`, the keys that apply now, for a list of your own (`enabled: false` keeps the hook from listening). A hook called on its own beside another shortcut list is still a second list: a key both bind runs in both.
- **A character your layout types with Option or AltGr.** Where such a key press reports Alt as held (Option on a Mac; AltGr is reported by Windows browsers as Ctrl and Alt), a binding that names no Alt does not match it; where it reports neither, the key matches as before. On a German layout those characters include `[`, `]`, `{` and `}`, the keys that move an annotation's boundaries: give those four other keys with `annotationShortcuts` (below). Layout-independent bindings are [issue #730](https://github.com/naomiaro/waveform-playlist/issues/730). (The matcher was run with such events; no real layout or platform was.)
- **`DEFAULT_ANNOTATION_SHORTCUTS` is frozen and typed read-only,** like the three new sets beside it: every editor on the page reads the same object. Code that changed it in place no longer changes it: an assignment throws in strict code (every module) and is silently ignored in a classic script; `push` and the like throw in both. Pass a remap instead. In TypeScript one of its lists is a `readonly KeyBinding[]`, so passing it where a `KeyBinding[]` is expected no longer compiles: type the receiver `readonly KeyBinding[]`, or copy the list (`[...DEFAULT_ANNOTATION_SHORTCUTS.selectNext]`).
- **`null` reads as not given.** A binding with a modifier set to `null` used to match nothing at all; now `null` is the same as leaving the modifier out.
- **`usePlaybackShortcuts().shortcuts` lists yours first,** then the built-in ones, and a built-in entry no longer carries `preventDefault: true` (the default is still prevented: that is what an unset `preventDefault` means).

**Find:** shortcuts that name no modifier and were meant to run with one held; shortcuts on the same key as a built-in one. The search finds the calls that take shortcuts and the places a list is typed; a list written with no type next to it is found through the call that receives it.

```bash
grep -rnE "additionalShortcuts|useKeyboardShortcuts\(|usePlaybackShortcuts\(|matchesKeyBinding\(|handleKeyboardEvent\(|KeyboardShortcut|KeyBinding" src
```

**Replace with:** one shortcut per combination that should run. Nothing to change for a shortcut that was meant as the key alone; explicit `ctrlKey: false`, `metaKey: false` and `altKey: false` can go.

```tsx
// Before: ran on K, Ctrl+K, Cmd+K and Alt+K
{ key: 'k', action: openPalette }

// After: K alone. For the palette on Ctrl+K and Cmd+K:
{ key: 'k', ctrlKey: true, action: openPalette },
{ key: 'k', metaKey: true, action: openPalette },
```

A shortcut of yours that shares a combination with a built-in key and relied on the built-in winning now replaces it: remove yours, or move it to another key.

The built-in bindings are exported from `@waveform-playlist/core` (`DEFAULT_PLAYBACK_SHORTCUTS`, `DEFAULT_SPLITTING_SHORTCUTS`, `DEFAULT_UNDO_SHORTCUTS`, `DEFAULT_ANNOTATION_SHORTCUTS`, and `bindShortcuts(bindings, handlers)` to make shortcuts of them); `<daw-keyboard-shortcuts>` uses the same ones.

**New: other keys for the built-in actions.** `<KeyboardShortcuts>` takes `playbackShortcuts`, `splittingShortcuts`, `undoShortcuts` and `annotationShortcuts`, each a map of one binding per action, the maps `<daw-keyboard-shortcuts>` and `<daw-annotation-track>` take. A remapped action has that binding in place of its default keys; the others keep theirs.

```tsx
<KeyboardShortcuts
  playback
  annotations
  playbackShortcuts={{ playPause: { key: 'p' } }}
  annotationShortcuts={{
    moveStartEarlier: { key: ',' },
    moveStartLater: { key: '.' },
    moveEndEarlier: { key: '<' },
    moveEndLater: { key: '>' },
  }}
/>
```

The hooks take the same maps: `usePlaybackShortcuts({ playbackShortcuts })` and `useAnnotationKeyboardControls({ shortcuts })`.

## The annotation selection and the playing annotation are two values

**Packages:** `@waveform-playlist/browser` (both providers, `<KeyboardShortcuts>`, `<AnnotationList>`, `<WaveformAnnotationBoxes>`), `@waveform-playlist/annotations` (`AnnotationText`, `AnnotationBox`), `@waveform-playlist/core` (`RenderAnnotationItemProps`), `@waveform-playlist/ui-components` (two optional theme keys).

`activeAnnotationId` used to do two jobs: it was the annotation the user selected, and playback wrote it too. With continuous play on, playback moved it to the annotation the playhead was in (`null` in a gap); with continuous play off, playback set it to the annotation under the playhead when none was active, and left an active one alone. Stop and the end of the audio cleared it. So with continuous play on, a selection made during playback was overwritten on the next frame, and a Stop left nothing selected. They are now two values of `useActiveAnnotation()`, under both providers:

- **`activeAnnotationId` is the selection only.** The user writes it (a click on a box or a list row, the selection keys of `<KeyboardShortcuts annotations>`) and your code does (`setActiveAnnotationId(id)`). Playback never writes it. `stop()`, the end of a range, the end of the audio under `MediaElementProvider`, `seekTo` and `setSelection` leave it. Under `MediaElementProvider`, new audio (another `source` or `waveformData`) still sets it to `null`.
- **The selection names an annotation the store holds.** When the selected annotation leaves the annotation store (removed, its id changed by `set` or `update`, or another store given), `activeAnnotationId` becomes `null`, and an annotation added later with the old id is not selected. A rename made with the store's new `rename(from, to)`, which the editable list's id edit calls, keeps the annotation selected under its new id. `setActiveAnnotationId(id)` is judged when the provider renders: a call in the same batch as the change that adds the id (a `set`, a new `annotationStore`) is taken, and an id the store does not hold then is ignored, as if the call had not been made, with a warning in development. Before, any id was stored, nothing was drawn as selected, and an annotation added later with it became selected. `<daw-annotation-track>` also clears its selection when the annotation leaves, follows an element whose id changes, and ignores an id it does not hold; it judges the id when it is set, so a select before the element that adds the id is ignored there.
- **`playingAnnotationId` is new: the annotation the playhead is in while playing** (`start <= time < end`). `null` in a gap, kept on pause, `null` once playback stops (Stop, playback ending by itself, and under `WebAudioProvider` a start that throws or an engine that cannot be rebuilt during playback). It is read-only: there is no setter. It is worked out by the frames of a running play, so a seek while paused does not move it; the next frame of playback does. Under `MediaElementProvider`, new audio sets it to `null` too, and a player replaced for the same audio (the track renamed, for example), which stops playback, leaves it as a pause does.
- **With continuous play off, only a play of an annotation ends at an annotation's end:** `playAnnotation(annotation)` (what a click on a box or a row calls) and Enter in `<KeyboardShortcuts annotations>` (which now calls `playAnnotation` for the selected annotation). A plain play (the Play button, Space, `play()`, `play(start)`, `play(start, duration)`) is never cut at an annotation's end, whether or not an annotation is selected.
- **A play of an annotation survives a pause.** Paused and resumed from the cursor (the Play button, Space, `play()`), it carries on as that play: with continuous play off it ends at the annotation's end, and the cursor returns to where the play of the annotation began. A play from another position (`play(start)`) or with a length of its own (`play(start, duration)`) is a plain play, and so is a resume made with continuous play on. With a range highlighted (and looping off) the Play button and Space play the range instead, which is a plain play.
- **What ends a play of an annotation early.** A `seekTo` or a `setSelection`, during it or while it is paused, and a Stop: what plays next is a plain play, which no annotation cuts (during playback it runs on from the new position; a range set with `setSelection` plays to its own end). Continuous play switched on while it is running takes the end away for the rest of that play, also when the annotation was moved or removed meanwhile; switching it off again does not bring the end back. Two cases under `WebAudioProvider` keep the end: an annotation that starts inside the highlighted selection and ends where the selection ends plays as the selection, which continuous play does not affect, and a switch made while the engine is being rebuilt reschedules nothing.
- **The boxes and the list draw both.** The selected box and row have the look that "active" had. The box and the row of the playing annotation have `aria-current="true"` and, when they are not the selected ones, a lighter look; a box or row that is both shows the selected look. `<AnnotationList>` scrolls the selected row into view when the selection changes and the playing row when playback moves to it (`scrollActivePosition` and `scrollActiveContainer` apply to both, and `'none'` turns both off).

**Find:** every reader of the active annotation, and every place that builds one of the changed types:

```bash
grep -rnE "[aA]ctiveAnnotationId|useActiveAnnotation\(|ActiveAnnotationContextValue" src
```

For each reader, decide which of the two it meant. A call of `setActiveAnnotationId` with an id the store does not hold when the provider next renders is now ignored, also when the store adds the id later (after an `await` that loads the annotations, for example): select after the `set`, or in the same batch. A rename your code makes with `set` or `update` now clears the selection; make it with `store.rename(from, to)` to keep it. Code that shows "what is playing now" (a caption, a karaoke line, a now-playing label) meant the playing annotation. Code that edits, deletes or moves "the current annotation" meant the selection.

Then the plays that relied on an annotation's end stopping them, and the stops that relied on the selection being cleared. `play` and `stop` are matched as whole words, so the pattern also finds them destructured (`const { stop } = usePlaybackControls()`) and passed as a handler (`onClick={stop}`):

```bash
grep -rnE "(^|[^A-Za-z])(play|stop)([^A-Za-z]|$)|PlayPauseButton|StopButton|[cC]ontinuousPlay|<KeyboardShortcuts" src
```

Then the custom rows and boxes, an annotation integration of your own, and the theme keys of the active look:

```bash
grep -rnE "RenderAnnotationItemProps|renderAnnotationItem|isActive|<AnnotationList|<AnnotationText|<AnnotationBox|AnnotationIntegrationContext|Annotation(Text|Box)IntegrationProps|annotationBoxActive|annotationTextItemActive" src
```

And the tests that read the look of a box or a row (among the hits, the ones about annotations):

```bash
grep -rnE --exclude-dir=node_modules "toHaveStyle|toHaveCSS|getComputedStyle" .
```

**Replace with:**

A reader that wanted the playing annotation reads `playingAnnotationId`:

```tsx
// Before: followed the playhead with continuous play on
const { activeAnnotationId } = usePlaylistState();
const caption = annotations.find((a) => a.id === activeAnnotationId);

// After
const { playingAnnotationId } = useActiveAnnotation();
const caption = annotations.find((a) => a.id === playingAnnotationId);
```

To show the playing annotation and fall back to the selected one while nothing plays, read both: `playingAnnotationId ?? activeAnnotationId`.

Code that relied on Stop clearing the selection clears it itself:

```tsx
// Before: stop() left no annotation active
const { stop } = usePlaylistControls();
<button onClick={stop}>Stop</button>;

// After
const { stop, setActiveAnnotationId } = usePlaybackControls();
<button
  onClick={() => {
    stop();
    setActiveAnnotationId(null);
  }}
>
  Stop
</button>;
```

The same goes for playback ending by itself: clear the selection from an effect on `useIsPlaying()` if your UI needs it cleared then.

Code that relied on a plain play stopping at an annotation's end plays the annotation, or a range:

```tsx
// Before: with continuous play off, playback stopped at the end of the active annotation
setActiveAnnotationId(annotation.id);
play(annotation.start);

// After: selects it, plays it, and ends at its end with continuous play off
playAnnotation(annotation);

// Or, without selecting it and whatever continuous play says:
play(annotation.start, annotation.end - annotation.start);
```

`play`, `playAnnotation` and `setActiveAnnotationId` are on `usePlaybackControls()`. When a play of an annotation reaches the annotation's end, the cursor returns to where playback started: the annotation's start.

A custom row can show both states. `RenderAnnotationItemProps` has a new required field `isPlaying`, so the function is called with `{ annotation, index, isActive, isPlaying, onClick, formatTime }`:

```tsx
// Before: isActive was the selected row and, with continuous play on, the playing one
const renderRow = ({ annotation, isActive, onClick }: RenderAnnotationItemProps) => (
  <div onClick={onClick} className={isActive ? 'row active' : 'row'}>
    {annotation.lines.join(' ')}
  </div>
);

// After: isActive is the selected row, isPlaying the row the playhead is in
const rowClass = (isActive: boolean, isPlaying: boolean) =>
  isActive ? 'row active' : isPlaying ? 'row playing' : 'row';

const renderRow = ({ annotation, isActive, isPlaying, onClick }: RenderAnnotationItemProps) => (
  <div onClick={onClick} className={rowClass(isActive, isPlaying)}>
    {annotation.lines.join(' ')}
  </div>
);
```

A row function that ignores `isPlaying` still compiles and still draws the selected row. Code of your own that builds a `RenderAnnotationItemProps` (a test that calls the row function) or an `ActiveAnnotationContextValue` adds the new field: `isPlaying: false`, `playingAnnotationId: null`.

With the components of `@waveform-playlist/annotations` used directly, pass the playing annotation as well: `playingAnnotationId` (optional) on `AnnotationText`, `isPlaying` (optional) on `AnnotationBox`. An annotation integration of your own (`AnnotationIntegrationContext`) receives the same two props: `AnnotationTextIntegrationProps.playingAnnotationId` and `AnnotationBoxIntegrationProps.isPlaying`. A component that ignores them draws no playing look and sets no `aria-current`.

CSS, and tests, that took the active look to mean "playing" select the playing box or row by its attribute. In a test:

```tsx
// Before: the highlighted row was the one being played
expect(row).toHaveStyle({ borderLeftColor: '#ff9800' });

// After
expect(row).toHaveAttribute('aria-current', 'true');
```

The colours of the playing look are two optional theme keys, which no built-in theme sets: `annotationBoxPlayingBackground` (without it, the box's border colour mixed 30% into `annotationBoxBackground`) and `annotationTextItemPlayingBackground` (without it, `annotationTextItemActiveColor` at 8%). The `…Active…` keys keep their names and now colour the selected box and row only.

**Behaviour.**

| What                                                                                              | Before                                                                                                                                                                                                                                                                                         | Now                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeAnnotationId` during playback, continuous play on                                          | followed the playhead: the annotation it was in, `null` in a gap                                                                                                                                                                                                                               | does not change; `playingAnnotationId` follows the playhead                                                                                                                                                                                                       |
| `activeAnnotationId` during playback, continuous play off, none active                            | set to the annotation under the playhead                                                                                                                                                                                                                                                       | stays `null`; `playingAnnotationId` follows the playhead                                                                                                                                                                                                          |
| `activeAnnotationId` during playback, continuous play off, one active                             | not changed                                                                                                                                                                                                                                                                                    | not changed; `playingAnnotationId` follows the playhead                                                                                                                                                                                                           |
| A plain play with continuous play off and an annotation active                                    | stopped at the end of the active annotation. Under `WebAudioProvider` the cursor returned to where playback started; the MediaElement player wrote no position (see [its entry](#mediaelement-player-stop-the-ends-of-playback-seeking-and-the-selection-follow-the-multitrack-players-rules)) | runs on; no annotation cuts it                                                                                                                                                                                                                                    |
| A plain play with continuous play off and none active                                             | stopped at the end of the annotation the playhead entered first                                                                                                                                                                                                                                | runs on                                                                                                                                                                                                                                                           |
| `play(start, duration)` with continuous play off and an annotation active                         | stopped at that annotation's end when it came before the end of the range                                                                                                                                                                                                                      | plays the range                                                                                                                                                                                                                                                   |
| A click on a box; Enter with `<KeyboardShortcuts annotations>`                                    | selected the annotation and played it, to its end with continuous play off                                                                                                                                                                                                                     | the same. Enter now goes through `playAnnotation`, as the click does. (A click on a list row did nothing in v16: see [the annotation UI entry](#the-annotation-ui-is-two-parts-with-their-own-options-the-annotation-options-have-one-home-under-both-providers)) |
| `seekTo` during a play of an annotation, continuous play off                                      | playback went on from the new position and still stopped at the active annotation's end (at once for a position at or past it)                                                                                                                                                                 | playback restarts at the new position and runs on                                                                                                                                                                                                                 |
| `WebAudioProvider`: continuous play switched on during a play of a clicked annotation             | the play still stopped at the annotation's end, whatever the toggle did afterwards (the audio was rescheduled without an end, the loop kept the one it started with)                                                                                                                           | the end is gone for the rest of the play: playback runs on                                                                                                                                                                                                        |
| MediaElement player: continuous play switched on, then off, during a play of a clicked annotation | ran on while it was on; switched off, playback stopped at the end of the annotation the playhead was then in                                                                                                                                                                                   | the end is gone for the rest of the play: playback runs on                                                                                                                                                                                                        |
| `stop()`; the Stop button; Escape while playing with `<KeyboardShortcuts playback>`               | `activeAnnotationId` set to `null`                                                                                                                                                                                                                                                             | `activeAnnotationId` kept; `playingAnnotationId` `null`                                                                                                                                                                                                           |
| The audio or the timeline plays to its end                                                        | `activeAnnotationId` set to `null`                                                                                                                                                                                                                                                             | `activeAnnotationId` kept; `playingAnnotationId` `null`                                                                                                                                                                                                           |
| Pause                                                                                             | `activeAnnotationId` kept                                                                                                                                                                                                                                                                      | both kept                                                                                                                                                                                                                                                         |
| Pause, then Play with no range highlighted, during a play of an annotation (continuous play off)  | ended at the annotation's end; under `WebAudioProvider` the cursor returned to where it was paused, and the MediaElement player wrote no position                                                                                                                                              | ends at the annotation's end, and the cursor returns to where the play of the annotation began                                                                                                                                                                    |
| `setSelection` during playback                                                                    | `activeAnnotationId` kept                                                                                                                                                                                                                                                                      | kept                                                                                                                                                                                                                                                              |
| Escape with `<KeyboardShortcuts playback annotations>`                                            | see [the shortcut entry](#a-shortcut-without-a-modifier-is-its-key-alone-and-your-shortcuts-are-matched-first)                                                                                                                                                                                 | playing: stops, and the annotation stays selected. Not playing with an annotation selected: deselects it. None selected: Stop. The same three steps as `<daw-editor>`                                                                                             |
| The active look of a box and a row                                                                | on the selected annotation, and moved by playback                                                                                                                                                                                                                                              | on the selected annotation only                                                                                                                                                                                                                                   |
| The box and the row the playhead is in                                                            | the active look (with continuous play on)                                                                                                                                                                                                                                                      | `aria-current="true"`; a lighter look when not selected                                                                                                                                                                                                           |
| `<AnnotationList>` scrolling                                                                      | to the active row when it changed, which playback also caused                                                                                                                                                                                                                                  | to the selected row when the selection changes, to the playing row when playback moves to it                                                                                                                                                                      |
| `MediaElementProvider`, new audio                                                                 | `activeAnnotationId` kept                                                                                                                                                                                                                                                                      | `activeAnnotationId` and `playingAnnotationId` set to `null` (item 6 of [the provider owns the selection](#mediaelement-player-the-provider-owns-the-selection-and-runs-the-one-animation-loop))                                                                  |

**Not changed, and different in the web components on purpose:** a click on an annotation plays it in React; in `<daw-editor>` it selects the annotation and moves the cursor to its start without playing.

**Also new:** `createAnnotationLookup()` and the type `AnnotationLookup` are exported from `@waveform-playlist/core`: the per-frame lookup both providers and `<daw-editor>` find the playing annotation with (`atTime(annotations, time)`, `byId(annotations, id)`), for a playback loop of your own.

## Every view under a provider follows playback; `scrollContainerRef` and `setScrollContainer` are replaced by `getScrollContainers` and `registerScrollContainer`

**Package:** `@waveform-playlist/browser` (both providers).

In v16 the provider kept one scrolling element: `scrollContainerRef` held it and `setScrollContainer(element)` set it (fields of `usePlaylistControls()` and `useMediaElementControls()`; the [one set of hooks](#one-set-of-hooks-and-controls-for-both-providers) entry replaces those hooks). Each view set its element when it attached and `null` when it detached, so with two views under one provider automatic scroll and the zoom adjustment moved only the view that attached last, and no view once either view was removed. Now every view registers its scrolling element, and the provider keeps them all:

- **Automatic scroll centres the playhead in every view**, each in its own width.
- **A zoom keeps each view anchored on its own** (the order is in [the zoom entry](#a-zoom-change-keeps-the-pointer-the-selection-the-cursor-or-the-centre-in-place)): a hovering mouse or pen anchors the view under it, and each other view keeps a selected range that is on screen in it, else the cursor when it is on screen, else its centre in place.
- **Removing one view leaves the others following.** A view hidden in an `<Activity>` is out of the list while it is hidden, so it does not follow, and goes last when it is shown again, with the number it had.
- **A spectrogram track draws in every view**, each at its own row height.

`usePlaybackControls()` has three functions in place of the two fields. Each keeps its identity, and a view joining or leaving does not change the value of `usePlaybackControls()`: read the list when you need it, as `scrollContainerRef.current` was read.

| Function                                                                           | What it does                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getScrollContainers(): readonly HTMLElement[]`                                    | the scrolling element of every registered view, in the order they registered. A frozen array, the same one until a view joins or leaves. One view: `getScrollContainers()[0]`                                          |
| `registerScrollContainer(element: HTMLElement \| null): (() => void) \| undefined` | a React 19 ref callback: adds the element and returns its removal; `null` returns `undefined`. The library's views call it themselves                                                                                  |
| `getViewNumber(element: HTMLElement \| null): number \| undefined`                 | the number the provider gave the element when it first registered (1, 2, …; never reused, kept for the element's life, so an `<Activity>` reveal keeps it); `undefined` for `null` and for an element never registered |

A removal takes the element out of the list at once; the provider finishes it a microtask later, and an element registered again before then (a ref callback that is a new function on each render, StrictMode) keeps its place. Each registration's removal acts once, and only while it is the element's latest registration.

In plain JavaScript a leftover `scrollContainerRef.current` throws (`scrollContainerRef` is `undefined`), and so does a call of `setScrollContainer`. TypeScript reports both.

**Find:**

```bash
grep -rnwE 'scrollContainerRef|setScrollContainer' src
```

The pattern also finds `WaveformFrame`'s `scrollContainerRef` prop (below), the option of `useAnnotationKeyboardControls` ([next entry](#useannotationkeyboardcontrols-scrollcontainerref-is-replaced-by-getscrollcontainers-and-a-navigation-key-scrolls-every-view)) and any ref of your own with that name.

**Replace with:**

Code that read the one view's element reads the first registered one:

```tsx
// Before
const { scrollContainerRef } = usePlaylistControls();
const width = scrollContainerRef.current?.clientWidth ?? 0;

// After: one view
const { getScrollContainers } = usePlaybackControls();
const width = getScrollContainers()[0]?.clientWidth ?? 0;
```

With several views, go through `getScrollContainers()`.

A view of your own built from `WaveformFrame` of `@waveform-playlist/ui-components` registers its element; `registerScrollContainer` is a ref callback, and `WaveformFrame` hands the removal it returns to React:

```tsx
// Before (WaveformFrame was Playlist, and took the theme)
const { setScrollContainer } = usePlaylistControls();
<WaveformFrame theme={theme} scrollContainerRef={setScrollContainer} tracksWidth={width}>
  {rows}
</WaveformFrame>;

// After
const { registerScrollContainer } = usePlaybackControls();
<WaveformFrame scrollContainerRef={registerScrollContainer} tracksWidth={width}>
  {rows}
</WaveformFrame>;
```

A view that also needs its element (for its spectrogram rows, for example) passes a stable callback that keeps the element and returns `registerScrollContainer(element)`: see [A View Built From ui-components](/docs/react/guides/composing-the-view#a-view-built-from-ui-components). `WaveformFrame`'s `scrollContainerRef` may now return a cleanup, which the frame passes to React; a callback that returns nothing is called with `null` on detach, as before.

Code that called `setScrollContainer(null)` to stop the following of a view calls the function `registerScrollContainer` returned for that element.

## `useAnnotationKeyboardControls`: `scrollContainerRef` is replaced by `getScrollContainers`, and a navigation key scrolls every view

**Package:** `@waveform-playlist/browser`.

The option `scrollContainerRef` (a ref to one scrolling element) is replaced by `getScrollContainers?: () => readonly (HTMLElement | null)[]`. A navigation key (an arrow key, Home, End), a call of the returned `selectPrevious`, `selectNext`, `selectFirst` or `selectLast`, and a call of the returned `scrollToAnnotation(id)` centre the annotation, as far as the scroll range allows, in each view where it is not fully in view. `null` entries are skipped. The function is called when the hook scrolls, and the latest one passed is the one called, so an inline function rebuilds nothing. `<KeyboardShortcuts annotations>` passes the provider's `usePlaybackControls().getScrollContainers`.

A leftover `scrollContainerRef` option is ignored, and nothing scrolls. TypeScript reports it in an object literal.

**Find:** the `scrollContainerRef` option in calls of `useAnnotationKeyboardControls(`. The pattern of [the previous entry](#every-view-under-a-provider-follows-playback-scrollcontainerref-and-setscrollcontainer-are-replaced-by-getscrollcontainers-and-registerscrollcontainer) lists it among its hits.

**Replace with:**

The hook also takes the annotation store in place of `annotations` and `onAnnotationsChange` ([its entry](#useannotationdraghandlers-and-useannotationkeyboardcontrols-take-the-annotation-store)):

```tsx
// Before: scrollContainerRef from usePlaylistControls() or useMediaElementControls()
useAnnotationKeyboardControls({
  annotations,
  onAnnotationsChange: setAnnotations,
  activeAnnotationId,
  onActiveAnnotationChange: setActiveAnnotationId,
  duration,
  linkEndpoints,
  scrollContainerRef,
});

// After
const { getScrollContainers } = usePlaybackControls();
useAnnotationKeyboardControls({
  store: annotationStore,
  activeAnnotationId,
  onActiveAnnotationChange: setActiveAnnotationId,
  duration,
  linkEndpoints,
  getScrollContainers,
});
```

A ref of your own to one element becomes a function that returns it: `getScrollContainers: () => [myRef.current]`.

## A spectrogram canvas id ends with its view's number

**Package:** `@waveform-playlist/browser`, for a `SpectrogramIntegration` of your own.

The library's views give every spectrogram canvas the number of the view it is drawn in, also on a page with one view. The canvas id ends `@${viewNumber}`, `clip-1-ch0-chunk3@1` where it was `clip-1-ch0-chunk3`, and the registration has `viewNumber` and `getScrollContainer`. `SpectrogramProvider` reads both. An integration of your own that only keeps the ids as keys is not affected; one that parses an id by hand stops matching at the `@`.

**Find:**

```bash
grep -rnwE 'registerSpectrogramCanvas|unregisterSpectrogramCanvas' src
```

**Replace with:** read the parts from the registration (`clipId`, `channelIndex`, `chunkIndex`, `viewNumber`), or parse an id with `parseSpectrogramCanvasId` from `@waveform-playlist/core`, which returns `viewNumber` when the id has one:

```ts
// Before
const [, clipId, channel, chunk] = /^(.+)-ch(\d+)-chunk(\d+)$/.exec(canvasId)!;

// After
const { clipId, channelIndex, chunkIndex, viewNumber } = parseSpectrogramCanvasId(canvasId)!;
```
