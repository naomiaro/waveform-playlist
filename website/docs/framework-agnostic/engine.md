---
sidebar_position: 9
description: 'Use the EditorEngine directly for Svelte, Vue, vanilla JS, or headless editing without React'
---

# Using the Engine Directly

The `@waveform-playlist/engine` package is **framework-agnostic** — no React, Vue, or Svelte dependencies. It provides:

- A stateful `EditorEngine` class with event-driven state management
- An arrangement (`createArrangement()`): the owner of the tracks, the mix and the undo history, which an engine plays
- A pluggable `PlayoutAdapter` interface for any audio backend
- Pure functions for clip/timeline operations

Use the engine directly when building with Svelte, Vue, vanilla JS, or when you need headless timeline editing (e.g., server-side or testing).

## Installation

```bash
npm install @waveform-playlist/engine @waveform-playlist/core
```

The engine's only peer dependency is `@waveform-playlist/core` (data model types).

## Quick Start

```typescript
import { EditorEngine } from '@waveform-playlist/engine';
import { createTrack, createClipFromSeconds } from '@waveform-playlist/core';

// 1. Create an engine (use AudioContext.sampleRate for the hardware rate)
const engine = new EditorEngine({
  sampleRate: 48000, // Match your AudioContext.sampleRate
  samplesPerPixel: 1024, // must be one of the zoom levels
});

// 2. Subscribe to state changes
engine.on('statechange', (state) => {
  console.log('Tracks:', state.tracks.length);
  console.log('Duration:', state.duration, 'seconds');
  console.log('Playing:', state.isPlaying);
});

// 3. Add tracks
const track = createTrack({
  name: 'Vocals',
  clips: [
    createClipFromSeconds({
      audioBuffer: myAudioBuffer,
      start: 0,
      name: 'Intro',
    }),
  ],
});

engine.setTracks([track]);

// 4. Control playback (requires a PlayoutAdapter — see below)
engine.play();
engine.pause();
engine.stop();

// 5. Clean up
engine.dispose();
```

:::tip Headless editing
The `adapter` option is optional. Without an adapter, the engine handles all state management (tracks, selection, zoom, etc.) but playback methods are no-ops. This is useful for headless editing, testing, or building a custom audio layer.
:::

## EditorEngine

### Constructor Options

```typescript
const engine = new EditorEngine(options?: EditorEngineOptions);
```

| Option                | Type                   | Default                              | Description                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------- | ---------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adapter`             | `PlayoutAdapter`       | `null`                               | Audio playback backend                                                                                                                                                                                                                                                                                                                                                                       |
| `arrangement`         | `Arrangement`          | a new, empty one                     | The arrangement to play, from `createArrangement()`. See [The Arrangement](#the-arrangement)                                                                                                                                                                                                                                                                                                 |
| `sampleRate`          | `number`               | `48000`                              | Audio sample rate (use `AudioContext.sampleRate` for hardware rate). Throws for a value that is not a positive finite number; `undefined` or `null` takes the default                                                                                                                                                                                                                        |
| `samplesPerPixel`     | `number`               | `1024`                               | Initial zoom level. Must be one of `zoomLevels`, or the constructor throws                                                                                                                                                                                                                                                                                                                   |
| `zoomLevels`          | `number[]`             | `[256, 512, 1024, 2048, 4096, 8192]` | Available zoom steps (samples per pixel)                                                                                                                                                                                                                                                                                                                                                     |
| `undoLimit`           | `number`               | `100`                                | Maximum number of undo steps. Only when the engine makes its own arrangement; with `arrangement` it is ignored, with a console warning                                                                                                                                                                                                                                                       |
| `attachDecodeContext` | `boolean`              | `true`                               | With an adapter, the engine gives its arrangement `adapter.audioContext` to decode audio with and takes it away in `dispose()`. `false`: the host attaches a context itself. See [Loading Audio](#loading-audio)                                                                                                                                                                             |
| `bpm`                 | `number`               | the arrangement's tempo, else `120`  | Initial tempo, set as `setTempo(bpm)` sets it: the clips of a passed `arrangement` that are placed by beats move to their beats at it. The default is the tempo the arrangement has ([The Tempos and Time Signatures](#the-tempos-and-time-signatures)); the adapter's own is not asked for. Throws for a value that is not a number from 1 to 1000; `undefined` or `null` takes the default |
| `audioTimebase`       | `'seconds' \| 'beats'` | `'seconds'`                          | What places the clips of an audio track without a `timebase` when the tempo changes ([What Places a Clip](#what-places-a-clip)). Change it with `setAudioTimebase()`. Any other value throws a `TypeError`; `undefined` or `null` takes the default                                                                                                                                          |

### State Snapshot

Call `getState()` to get the engine state as one object:

```typescript
const state = engine.getState();
```

The returned `EngineState` contains:

**Tracks**

| Field           | Type                   | Description                                                                                                                                                                                                                                                                                                                           |
| --------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tracks`        | `readonly ClipTrack[]` | The tracks and their clips, each track with its current volume, mute, solo, pan and pan law. Not a copy: read it, never write to it                                                                                                                                                                                                   |
| `tracksVersion` | `number`               | Monotonic counter — increments on structural track changes only                                                                                                                                                                                                                                                                       |
| `mixerVersion`  | `number`               | Monotonic counter — increments on every change of the current mix: a per-track mixer edit (volume/mute/solo/pan/pan law), a track's first decoded audio deciding its pan law, an undo, a redo or an aborted transaction that brings back other values, and the start or end of a take's mute on a track that is in the current tracks |
| `duration`      | `number`               | Total timeline duration in seconds                                                                                                                                                                                                                                                                                                    |

**Playback**

| Field         | Type      | Description                                                                                                                             |
| ------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `currentTime` | `number`  | Where the last play, seek, pause or stop put the position, in seconds. It does not move during playback: read `engine.getCurrentTime()` |
| `isPlaying`   | `boolean` | Whether playback is active                                                                                                              |

**Zoom**

| Field             | Type      | Description                          |
| ----------------- | --------- | ------------------------------------ |
| `samplesPerPixel` | `number`  | Current zoom level                   |
| `sampleRate`      | `number`  | Audio sample rate                    |
| `zoomIndex`       | `number`  | Index into the `zoomLevels` array    |
| `canZoomIn`       | `boolean` | Whether further zoom in is possible  |
| `canZoomOut`      | `boolean` | Whether further zoom out is possible |

**Selection & Loop**

| Field             | Type              | Description                                             |
| ----------------- | ----------------- | ------------------------------------------------------- |
| `selectedTrackId` | `TrackId \| null` | Currently selected track                                |
| `selectionStart`  | `number`          | Start of selection range (guaranteed `<= selectionEnd`) |
| `selectionEnd`    | `number`          | End of selection range                                  |
| `loopStart`       | `number`          | Start of loop region (guaranteed `<= loopEnd`), seconds |
| `loopEnd`         | `number`          | End of loop region, seconds                             |
| `isLoopEnabled`   | `boolean`         | Whether loop playback is active                         |

**Volume**

| Field          | Type     | Description                                                |
| -------------- | -------- | ---------------------------------------------------------- |
| `masterVolume` | `number` | Master output volume: linear gain, 0 or more (default `1`) |

**Tempo & History**

| Field     | Type      | Description                                                                                                     |
| --------- | --------- | --------------------------------------------------------------------------------------------------------------- |
| `bpm`     | `number`  | The tempo at the start of the timeline; one set at a later beat does not change it                              |
| `canUndo` | `boolean` | Whether `undo()` does something now: a step that brings back another tempo waits until nothing plays or records |
| `canRedo` | `boolean` | The same for `redo()`                                                                                           |

:::warning `tracks` is shared, not copied
`getState()` returns a new object on every call, but `state.tracks` is the engine's own array, shared with the undo history. It is the same array until the tracks or the mix change. Never write to the array, to a track or to a clip in it: make a copy and hand the copy to `updateTrack()`. Outside production builds the array, each track, its `clips` array and each clip are frozen, so a write throws. See [Shared, Read-Only Tracks](#shared-read-only-tracks).

`setTracks()`, `addTrack()` and `updateTrack()` copy the tracks they are given, so the objects you pass in stay yours.
:::

### Track Management

```typescript
// Replace all tracks (clears the undo history and ends an open transaction).
// The adapter gets what differs: a track that plays the same plays on
engine.setTracks(tracks: readonly ClipTrack[]): void;

// Add a track: at the end, or at `index` in the order (cut to a whole number,
// held between 0 and the number of tracks; an index that is not a finite
// number throws a TypeError and changes nothing). Not an undo step unless
// `undoable: true` (see "What you add is not an undo step" below)
engine.addTrack(track: ClipTrack, options?: AddTrackOptions): void;

// Remove by ID (no-op if not found)
engine.removeTrack(trackId: TrackId): void;

// With a track: replace the track that has this ID (no-op if no track has it).
// Without one: send the current track to the adapter again.
engine.updateTrack(trackId: TrackId, track?: ClipTrack): void;

// Move a track to another place in the order (not audible; the adapter is not called).
// toIndex is an integer: one outside the order is the first or the last place;
// anything else (NaN, an infinity, a fraction, a string) throws a TypeError.
engine.reorderTrack(trackId: TrackId, toIndex: number): void;

// Select a track (no-op if already selected)
engine.selectTrack(trackId: TrackId | null): void;
```

`setTracks()`, `addTrack()` and `updateTrack(id, track)` check the tracks before they change anything, and throw an `Error` for:

- a track whose clips do not match its `kind`;
- a track ID that another track has;
- two clips with the same ID on one track, or a clip whose ID another track holds (clip IDs are unique in the arrangement; the arrangement's `addClip` refuses such a clip too). A clip that `addTrack` or the arrangement's `addClip` adds without an undo step takes its ID out of every other track in the undo and redo states and an open transaction's base, so no undo, redo or abort puts one clip ID on two tracks (an older state has the clip only on the track it was added to; for the arrangement's `addClip`, on no track where it would overlap a clip there or the state does not hold that track; a step that no longer changes anything is dropped). So do not give a new clip the ID of a removed clip: the removed clip is then taken out of every older state, so an undo of its removal no longer brings it back;
- clips on one track that overlap (clips that touch are accepted; `findClipOverlap(clips)` names the first two that overlap; `assertNoOverlappingClips(track)` and `assertClipsOfTrackKind(track)` throw the arrangement's own error for a track before you offer it). On an audio track placed by beats a tempo change moves the starts of clips and not their lengths, so it can make clips overlap. (A MIDI clip keeps its length in beats, so two of them never come to overlap that way.) `updateTrack` and `addClip` then refuse only an overlap the edit adds: a clip can still be removed, changed or added in a free place, and a take can be recorded. `findAddedClipOverlap(clips, before)` names the first overlap that `before`, the track's clips until now, did not have.

They also throw for a number that cannot be played, a `TypeError` for a value that is not a finite number and a `RangeError` for one out of range: a track's `volume` (0 or more) and `pan` (-1 to 1), and each loaded clip's `start`, `offset`, `sourceDuration`, `gain` and `startBeat` (0 or more, and a `startBeat` less than 2^32, core's `BEAT_LIMIT`) and `duration` (above 0); a `fadeIn` or `fadeOut` must be an object (else a `TypeError`) with a `duration` of 0 or more, and a `type` that is one of core's `FADE_TYPES` (`linear`, `logarithmic`, `sCurve`, `exponential`) or not given (else a `TypeError`). A clip also needs a length on the clip-time grid (its end at least one unit, about 3.5 ns, past its start) and a `start`, an `offset`, an end (`start + duration`) and an end in the source (`offset + duration`) under 2^22 seconds (4,194,304 s, about 48 days; core's `CLIP_TIME_LIMIT_SECONDS`): outside either is a `RangeError`. So is a loaded clip whose end in the source (`offset + duration`) runs past the end of its source by more than a sample at 44100 Hz (core's `clipRunsPastSource`; #1093): the source's length is its buffer's duration when it has one, else its `sourceDuration`, else its waveform data's (core's `clipSourceDuration`; a clip with none of the three gets `offset + duration`). The arrangement stores that length as the `sourceDuration` of every loaded clip it takes, so a length declared beside a buffer, longer or shorter, is replaced by the buffer's, and a right trim stops at the end of the audio. A MIDI clip that carries an `audioBuffer` is refused with a `TypeError` (`… a MIDI clip takes no audioBuffer; its notes are its source`) on a `kind: 'midi'` track and by `addClip`; on an audio track, `setTracks`, `addTrack` and `updateTrack` refuse it first as a MIDI clip on an audio track. A move or a trim stops a grid unit before the 2^22 s limit, as it stops at 0 and at a neighbour, and a tempo change that would move a clip there throws a `RangeError` before anything changes. A tempo change stores each start it re-derives on the clip-time grid with the clip's length, as a move does, so a clip keeps its end in the source. So every edit of a valid clip, a split and a recording's carve included, gives valid clips, and a tempo change keeps every clip inside its source and under the limit. A tempo change can make clips overlap on an audio track placed by beats: a `duration` is seconds and does not follow the tempo, so clips that touch can overlap after a faster tempo. `setTracks` and `addTrack` then refuse that track until its clips are moved apart or the tempo is set back, while an edit of it is refused only for an overlap it adds; a tempo change is not an undo step (#1062). An optional field (`volume`, `pan`, `gain`, `sourceDuration`, `startBeat`, `fadeIn`, `fadeOut`) that is `undefined` or `null` was not given: the default applies, and a `null` fade is no fade. A missing or `null` `start`, `offset` or `duration` throws a `TypeError`, which is also what a clip in the older shape gets (sample counts and a `sampleRate`, no `start`): its old fields are not read. A clip, loaded or loading, that gives a value for `startSample`, `durationSamples`, `offsetSamples` or `sourceDurationSamples` is refused with a `TypeError` too, also when it has its times in seconds beside them (`… startSample is no longer a clip field; give start, offset and duration in seconds`). A clip that names a `src` and has neither an `audioBuffer` nor `midiNotes` is a loading clip (`isLoadingClip`), also when it carries `waveformData`: it is loaded from its `src`, and its `start`, `offset` and `duration` are checked when the audio arrives (those of a loading MIDI clip at once). A loaded audio clip without `gain` gets a gain of 1. A MIDI clip has no `gain`, `fadeIn` or `fadeOut`: one given from plain JavaScript is not checked and not kept. A loading audio clip's numbers are checked when its audio arrives (see [Loading Audio](#loading-audio)).

A MIDI clip has no `gain` and no fades: from plain JavaScript they are not read and not kept. Its `startBeat`, `offsetBeats` and `durationBeats` are checked too, and it may leave out its times ([MIDI clips](#midi-clips)).

A track's `volume`, `muted`, `soloed`, `pan` and `panLaw` fields are the mix it enters with (a track without a `panLaw` takes the law of the first decoded audio it holds, and keeps it). They are read when its ID has no mixer entry yet. `setTracks()` keeps the mix of an ID that is in the tracks it replaces; `updateTrack(id, track)` keeps the track's mix, also when the new track has another ID. In those cases the fields are not read (a `volume` or `pan` that cannot be played still throws). `addTrack()` reads them, also for the ID of a track removed earlier. Use the [volume methods](#volume) to change the mix.

The mix holds an entry for each current track; each undo and redo step keeps the mix it had, so a removed track's entry is in the step from before the removal and comes back with it.

`updateTrack(id, track)` calls the adapter only when the track plays differently from before. A track whose loaded clips are the same objects in the same order and whose own fields are unchanged, apart from the view fields (`TRACK_VIEW_FIELDS`: name, colour, height, render mode, spectrogram config, colour map and timebase), is not sent; the undo step and the `statechange` are the same either way. Clips are compared by identity: a clip object this track already holds (one taken from this track in `getState().tracks` or `arrangement.getTracks()`) is kept as it is, and any other clip object, also one held by another track, is copied and counts as changed.

`updateTrack(id, track)` may give the track an ID no other track has. The track keeps its mix. The adapter gets it through `addTrack` under the new ID, and a `removeTrack` for the old one; without these two methods it receives every track through `setTracks`.

#### What you add is not an undo step

`addTrack()` makes no undo step unless you pass `{ undoable: true }`. A track your app loads is part of its content, like a project a DAW opens: no undo, redo or aborted transaction takes it out. The track is written into every undo and redo state, and into the base of an open transaction, and the redo steps are kept. In an older state it goes after the nearest track before it (in the current order) that the state holds, or first when the state holds none of them, with its own mix. An older state that holds another track of the same ID (one the user removed) loses that track first, and a step that then changes nothing is dropped. That includes a track your app renamed away from the ID (`updateTrack` with a new `id`): an undo back past the rename then has neither the renamed track nor the old one (the new track stays), so do not reuse an ID you renamed away from.

Pass `{ undoable: true }` when the add is the user's own edit, such as a dropped file or a "new track" button: it is then one undo step. For several tracks of one gesture (one drop of three files), make them one step with a transaction:

```typescript
engine.beginTransaction();
for (const track of droppedTracks) engine.addTrack(track, { undoable: true });
engine.commitTransaction();
```

`removeTrack()` is an undo step either way.

`selectedTrackId` becomes `null` when its track goes away: by `removeTrack()`, by an undo, a redo or an aborted transaction that takes the track away, or when `updateTrack()` gives the track a new ID. `setTracks()` leaves it alone, also when the new tracks do not include it: a host may empty the tracks and add them again. The id then stays through changes of other tracks, until a track of that id is back and is taken away.

### Clip Editing

All clip operations take **seconds**, the unit a clip's times are in:

```typescript
// delta and at must be finite numbers: any other value throws a
// TypeError and changes nothing.

// Move a clip by delta seconds (constrained to prevent overlaps).
// Returns the delta actually applied (0 when the clip cannot move).
engine.moveClip(clipId: ClipId, delta: number, skipAdapter?: boolean): number;

// Trim a clip boundary by delta seconds
engine.trimClip(
  clipId: ClipId,
  boundary: 'left' | 'right',
  delta: number,
  skipAdapter?: boolean
): void;

// Split a clip at a time on the timeline, in seconds
engine.splitClip(clipId: ClipId, at: number): void;
```

A split keeps the clip's `id` on the left half and gives the right half a new one, so whatever names the clip (a selection, an element, a cache keyed by id) follows its left half. An undo brings the whole clip back under the same id.

A MIDI clip splits the same way, on the beat grid (322,560 places to the beat), at the one nearest to the place you name. Both halves keep the clip's whole `midiNotes` array, its `midiChannel` and its `midiProgram`; as with audio, each half is a window on that source (`offset` and `duration`). The piano roll draws only the notes inside a clip's window, and the Tone adapter (`@waveform-playlist/playout`, the adapter that plays MIDI) plays only those. A note that crosses the split is played by both halves: the left half releases it at the split and the right half strikes it again there. A SoundFont sample that does not loop (a piano, a drum) rings for its whole length, also past the split.

All three methods:

- Validate track and clip IDs (warn to console if not found)
- Apply collision constraints automatically (no overlaps)
- Enforce minimum clip duration (0.1 seconds)
- Increment `tracksVersion` and emit `statechange`
- Are undo steps

With `skipAdapter` set to `true`, `moveClip()` and `trimClip()` change the state and emit `statechange` without calling the adapter. It is for a custom drag that writes each pointer move: send the track once on drop with `engine.updateTrack(trackId)`. The library's own drags (`<daw-editor>`, the React editor) draw a preview and call `moveClip()` / `trimClip()` once on release.

### Playback

```typescript
// Start playback (optionally from a time position)
engine.play(startTime?: number, endTime?: number): void;

// Pause at current position
engine.pause(): void;

// Stop and return to the position playback started from,
// or to where a seek() while stopped or paused moved it
engine.stop(): void;

// Seek to a time position (any non-negative value — plays silence beyond audio)
engine.seek(time: number): void;

// Move the end of the play that runs, or take it away (no argument: it plays on)
engine.setPlayEnd(endTime?: number): void;

// The position in seconds: the one to give to play() and seek()
engine.getCurrentTime(): number;

// The position that is heard: the one to draw a playhead or a readout from
engine.getAudibleTime(): number;
```

During playback `getCurrentTime()` is the adapter's position, and `getAudibleTime()` is that less the look-ahead and the output latency. While nothing plays both are the engine's own position, where the next `play()` begins, wherever the adapter's transport is: Tone.js has one transport for the page, which another editor may play, and an app can play or move the transport itself. Such an app reads the position there: `adapter.transport.getCurrentTime()` of the native adapter, `getTransport().seconds` of Tone.js.

`seek()` and `setPlayEnd()` change a play that runs without starting it again: neither sends `stop` or `play`, `stop()` still returns to where the play began, and a count-in is not played again. After a `seek()` the play has no end; give it one with `setPlayEnd()`. An end at or before the position ends the play, as reaching it does (`stop` is sent). While nothing plays, `setPlayEnd()` does nothing: the next `play()` has an end of its own. An end that is not a finite number throws. A seek during a count-in starts the count-in again for the new position.

:::note Adapter required
Playback methods delegate to the `PlayoutAdapter`. Without an adapter, `play()` still updates `isPlaying` state and emits events, but no audio plays.
:::

### Selection & Loop

```typescript
// Set selection range (automatically normalizes start <= end)
engine.setSelection(start: number, end: number): void;

// Set loop region (automatically normalizes start <= end)
engine.setLoopRegion(start: number, end: number): void;

// Toggle loop mode
engine.setLoopEnabled(enabled: boolean): void;
```

The loop stays on its beats: a tempo change moves `loopStart` and `loopEnd` as it moves a clip placed by beats. A loop from 2 to 2.6 s at 120 bpm is from about 1.71 to 2.23 s at 140 bpm, and goes back to 2 to 2.6 s at 120 bpm. The new times come in the same `statechange` as the new `bpm` and the clips.

It does so for every tempo change: `engine.setTempo()` and `arrangement.setMusicalTime()`.

To keep a loop on its seconds, set it again after the change:

```typescript
engine.setTempo(140);
engine.setLoopRegion(2, 2.6);
```

A play with an end (`play(start, end)`, `setPlayEnd(end)`) does not loop. A loop that is set or switched on during one starts to loop when the end is taken away (`setPlayEnd()`), or at the next play that has no end and starts before the loop's end.

### Zoom

```typescript
// Step zoom in (lower samplesPerPixel = more detail)
engine.zoomIn(): void;

// Step zoom out
engine.zoomOut(): void;

// Jump to a specific zoom level (snaps to closest available level)
engine.setZoomLevel(samplesPerPixel: number): void;
```

### Tempo

```typescript
// bpm: a number from 1 to 1000 (core's tempoProblem). Any other value throws before
// anything changes, also on a disposed engine: a TypeError for a value that is not a
// finite number, a RangeError for one out of range. atBeat, when given (not undefined or
// null), is where the tempo starts: a beat (quarter notes from 0), else it throws the
// same way. A tempo that would move a clip placed by beats, or the loop, to 2^22 s or
// past it throws a RangeError. It is a request to the arrangement, which owns the tempos:
// without atBeat it is the tempo of the whole timeline, and one with several tempos
// ignores it with a warning (arrangement.setMusicalTime() replaces them). Not an
// undo step (arrangement.setMusicalTime(time, { undoable: true }) is). Another tempo throws an Error while something plays or waits to, and
// during a take: pause or stop first.
engine.setTempo(bpm: number, atBeat?: number): void;

// What places the clips of audio tracks without a timebase of their own; it moves nothing
engine.setAudioTimebase(timebase: 'seconds' | 'beats'): void;
```

### Volume

```typescript
// Master output volume: linear gain, finite and 0 or more (above 1 boosts).
// Any other value throws (a TypeError, or a RangeError below 0) and changes nothing.
engine.setMasterVolume(volume: number): void;

// Per-track mix: each call is an undo step (see Undo & Redo).
// volume: finite, 0 or more. pan: finite, -1 to 1. A non-number or a non-finite value
// throws a TypeError, one out of range a RangeError, before anything changes.
engine.setTrackVolume(trackId: TrackId, volume: number, options?: MixerChangeOptions): void;
engine.setTrackMute(trackId: TrackId, muted: boolean, options?: MixerChangeOptions): void;
engine.setTrackSolo(trackId: TrackId, soloed: boolean, options?: MixerChangeOptions): void;
engine.setTrackPan(trackId: TrackId, pan: number, options?: MixerChangeOptions): void;
// The pan law: 'mono' or 'stereo'. Any other value, 'auto' included, throws a TypeError
engine.setTrackPanLaw(trackId: TrackId, panLaw: 'mono' | 'stereo', options?: MixerChangeOptions): void;

interface MixerChangeOptions {
  /** Changes with the same id, one after another, are one undo step. */
  gesture?: string;
  /** Not an undo step: the value is written into every saved state as well. */
  undoable?: false;
}

// The tracks a take is recording onto: they play muted
engine.recordingTrackIds: ReadonlySet<TrackId>; // read-only: the arrangement's set
```

Each per-track method stores the value in the arrangement's mix, calls the adapter, increments `mixerVersion` and emits `statechange`; the next `state.tracks` carries the value in that track's field. Each call is an undo step, unless its options say otherwise ([Mixer moves](#mixer-moves)). They act on a track that is in the current tracks, and on a value that changes. For any other track ID (one the engine has never seen, or a removed track) and for the value the track already has, no state changes, no undo step is made and no `statechange` is emitted, but the adapter method is still called.

`recordingTrackIds` holds the IDs of the tracks a take is recording onto. Such a track plays muted for the take: `state.tracks` and the adapter have it muted, while its mute in `arrangement.getMixer()` stays as it is and comes back when the take ends (use the set to disable that track's mute control). A mute set during the take is stored and heard after it.

The set follows the arrangement's running takes. Code that records audio adds its take with `arrangement.addTake()` when it starts, and calls the function that returns once the take is saved; `useIntegratedRecording` and `<daw-editor>` do this. `arrangement.takes` lists the takes that are starting or recording:

```typescript
import { createValueSource } from '@waveform-playlist/core';
import type { RecordingTake, TakePhase } from '@waveform-playlist/engine';

const phase = createValueSource<TakePhase>('starting'); // phase.publish('recording') once it captures
const take: RecordingTake = {
  trackId: 'vocals',
  phase: phase.source,
  // When the first sample was captured, on the clock of the context that records; null until it is known
  captureStart: () => capture.firstSample, // { context: audioContext, time: seconds }
  stop: () => capture.stopAndSave(), // a promise; publish 'stopping' first
};
const removeTake = arrangement.addTake(take);
// Once the take is saved, or its start failed:
removeTake();
```

`takePosition(arrangement)` is where on the timeline a take that begins to capture now lies, in seconds: the playback position, or the cursor while nothing plays; 0 with no player on the arrangement. Read it as the capture begins, before the take's phase becomes `'recording'` (`takeSkip()` measures from the position read last), and not when the take is asked for (an overdub's playback may have begun in between), and place the clip there:

```typescript
import { takePosition } from '@waveform-playlist/engine';

function onCaptureBegins() {
  capture.start = takePosition(arrangement); // the clip's `start`
  phase.publish('recording');
}
```

The musician plays to what they hear, and playback is heard late: by the latency of the audio output and the adapter's `lookAhead`. The capture also begins before the playback: by a few milliseconds, or by a whole count-in. Skip both at the take's start, as both editors do, or the performance lands late. `takeSkip(arrangement, take)` returns how much, in seconds:

- **The latency:** the `lookAhead`, plus the round trip the app gave the adapter (`roundTripLatency`), else the output latency (`outputLatency` of the adapter, else what the browser reports). The first reading above 0 stands for the rest of the take: a context that has just started reports 0. What the app gave counts as the adapter had it when the playback began, and a change after that is for the next take.
- **What was captured before the playback began,** from the take's `captureStart()`. With `null` it counts as 0. A capture that begins after the playback counts against the `lookAhead`, and takes that much away at most. When the capture and the playback are on two audio contexts, it is accurate to the longer of their blocks: up to about 10 ms in our runs. While the playback has not begun, during a count-in, `takeSkip()` is more than was captured: nothing of the take is on the timeline yet.

It is 0 for a take without playback. Read it while the take runs, with each block of audio you capture, and before `removeTake()`: a take that was removed has none. Keep the audio you skip in the clip, before its `offset`, so that a trim of its left edge brings it back.

```typescript
import { latencySamples } from '@waveform-playlist/core';
import { takeSkip } from '@waveform-playlist/engine';

function onAudio() {
  // Samples of the recording to skip: the clip's `offset` is `skipped / sampleRate` seconds
  capture.skipped = latencySamples(takeSkip(arrangement, take), sampleRate);
}
```

A take starts at rest and cannot be paused: `addTake()` throws while the arrangement plays (an overdub starts the take and then the playback), and what the engine alone does with it is to mute its track and hold its loop. In an editor (`WebAudioProvider`, `<daw-editor>`) whatever pauses or stops playback ends the take, a playback that fails included, the end of the last take stops the playback that runs with it, and the playhead cannot be moved while there is one. The engine's loop does not wrap while a take runs; `isLoopEnabled` and the region stay as they are, and the loop applies again afterwards. The engine's own `seek()` and `play(time)` are not refused: do not call them during a take. A take is not an undo step, and undo, redo, an aborted transaction, `setTracks()` and `clearHistory()` do not change the takes. It is not a record-arm.

The track of a take stays until the function `addTake()` returned is called. `arrangement.takeTrackIds` holds those tracks, one whose take is only starting or is being saved included. `removeTrack()`, a `setTracks()` without the track and an `updateTrack()` that gives it another id throw and change nothing. An undo, a redo or an aborted transaction may take the track away: look for it when the take ends, and report the loss when it is not back.

### Undo & Redo

```typescript
engine.undo(): void;
engine.redo(): void;
engine.canUndo; // boolean, also in EngineState: whether undo() does something now
engine.canRedo;
engine.clearHistory(): void;

// Group several changes into one undo step (a drag)
engine.beginTransaction(): void;
engine.commitTransaction(): void;
engine.abortTransaction(): void; // put the tracks and the mix back as they were at beginTransaction()
```

- Undo steps are made by `addTrack(track, { undoable: true })`, `removeTrack()`, `updateTrack(id, track)`, `reorderTrack()`, `moveClip()`, `trimClip()`, `splitClip()`, `setTrackVolume()`, `setTrackMute()`, `setTrackSolo()`, `setTrackPan()` and `setTrackPanLaw()`, and by `arrangement.setMusicalTime(time, { undoable: true })`. `setTracks()` clears the history. `addTrack()` without `{ undoable: true }`, `arrangement.addTake()`, `setTempo()`, the master volume, selection, loop and zoom are not undo steps ([What you add is not an undo step](#what-you-add-is-not-an-undo-step)).
- Undo, redo and an aborted transaction restore the tracks, the clips and the mix of the state they return to. Undoing a `removeTrack()` brings the track back with the mix it had; undoing an `updateTrack()` that gave a track a new ID brings back the old ID with the mix it had then. An undoable mixer change made inside a transaction is part of it, and an abort takes it back; one made with `{ undoable: false }` is written into the transaction's base as well, so an abort keeps it. An undo that changes only the mix increments `mixerVersion`, not `tracksVersion`.
- `undo()` and `redo()` called while a transaction is open abort the transaction first.
- A step that brings back another tempo is made only while nothing plays or records. Until then `canUndo` (or `canRedo`) is `false`, and the call does nothing, with a warning in the console.
- `commitTransaction()` adds one undo step and emits `statechange` when the transaction changed something. Tempos set in it with `{ undoable: true }` are a step of their own, before the one of the tracks: the first undo takes back the tracks, also while they play, and the next one the tempos. When the tracks and the mix are back where the transaction began (the same tracks in the same order with the same values, and the same mixer values; for example a clip moved away and back, a render mode changed and changed back, or a track added during the transaction and then taken out with the arrangement's `removeTrack(id, { undoable: false })`), it adds no step and emits nothing. `clearHistory()` emits `statechange` when there was history. So `canUndo` and `canRedo` in the state are current.
- After an undo, a redo, an aborted transaction or a `setTracks()` the adapter receives only the tracks that differ: `addTrack` for each that came, then `updateTrack` for each that stayed and differs, then, after the setters of the next sentences, `removeTrack` for each that went. A track that plays the same gets no call, so it plays on, its effects included. An adapter without `addTrack` or `removeTrack` receives one `setTracks` when the set of IDs differs, and so does one without `updateTrack` when a track that stayed differs too. With the same IDs before and after, one without `updateTrack` receives one `setTracks` per differing track (after a `setTracks()` one in all). `setTracks()` compares tracks by what they say, so a copy is the same track, and so is one whose note list or fade was changed in place; when no track stays, the adapter receives one `setTracks`. An undo of a reorder calls no adapter method. A mixer value that differs reaches the adapter through its setter (`setTrackVolume` and so on), because a track call does not carry the mix to every adapter; an undo that changes only the mix calls the setters and no track method.

#### Mixer moves

By default each mixer call is an undo step of its own. A fader drag makes many calls, so pass the same `gesture` ID for all of them: calls with one ID, one after another, are one step. Another undo step, an undo, a redo, `clearHistory()`, `setTracks()`, a transaction, or a `removeTrack()` or `removeClip()` with `{ undoable: false }` that takes something out of the tracks or of a saved state, in between ends that step, and the next call with the ID makes a new one; a take that starts or ends, a call that changes nothing and an `{ undoable: false }` call do not (unless the `undoable: false` call makes the gesture's step equal to the current state, which drops the step; one that makes the step below equal to the gesture's step leaves the gesture going). When a gesture ends where its step began, the step is dropped and the history it found comes back: the redo states its first call cleared, and a step the undo limit evicted for it. `{ undoable: false }` makes no step: the value is written into every undo and redo state as well, so no undo or redo brings back an older one; it is for values that are not the user's edit, such as automation, and it wins over `gesture`.

`createMixerGesture()`, from `@waveform-playlist/core`, makes the IDs for one control. Use one per slider:

```typescript
import { createMixerGesture } from '@waveform-playlist/core';

const gesture = createMixerGesture();
const detach = gesture.attach(slider); // ends the gesture on the slider's own events
slider.addEventListener('input', () => {
  engine.setTrackVolume(trackId, slider.valueAsNumber, { gesture: gesture.id });
});

gesture.end(); // ends the gesture by hand: the next call starts a new step
detach(); // removes the listeners attach added
```

`attach(input)` ends the gesture on the input's `change` event (the end of a pointer drag), except while an arrow, Page Up, Page Down, Home or End key is held down: then on that key's `keyup`, so a held key that repeats is one step. A `blur` ends it too, and so does the lift of the pointer that pressed it (WebKit gives a tap no `change`). Mute and solo buttons need no helper: each click is one step. The IDs are unique per helper, also across two installed copies of the package.

### Events

```typescript
engine.on(event, listener): void;
engine.off(event, listener): void;
```

| Event          | Listener Signature                         | When                                                                   |
| -------------- | ------------------------------------------ | ---------------------------------------------------------------------- |
| `statechange`  | `(state: EngineState) => void`             | Any state change                                                       |
| `play`         | `() => void`                               | Playback starts                                                        |
| `pause`        | `() => void`                               | Playback pauses                                                        |
| `stop`         | `(how?: { readonly atEnd: true }) => void` | Playback stops; `how.atEnd` when a play came to the end it was given   |
| `adaptererror` | `(error: unknown) => void`                 | The adapter threw on a change of the arrangement, once for each change |

A play has an end when you give it one: `play(startTime, endTime)` or `setPlayEnd()`. The engine then stops by itself, and its `stop` event carries `{ atEnd: true }`. A play without an end rolls on until `stop()` or `pause()`, whose event carries nothing.

The `statechange` event fires on every change (tracks, mix, undo history, selection, zoom, volume, playback state), after the engine has made its adapter call for that change. A change made from inside a `statechange` listener is delivered after the one being handled has reached every listener, so all listeners see the changes in the order they were made. One track edit made from inside a listener is still the current state when it is delivered, and the adapter gets the call for that edit (`updateTrack`, `addTrack` or `removeTrack`). Two or more track edits made in one listener run are different: the first is delivered after the tracks have changed again, so the engine sends the adapter every track once (`setTracks`, a full rebuild that can interrupt playback), and the edits still waiting make no adapter call. A reorder and a move made with `skipAdapter` count as track edits here, although neither needs an adapter call of its own. When a rebuild matters, make several track edits from an event handler, not from inside a `statechange` or `subscribe` listener (a transaction does not change this: it groups undo steps, not adapter calls). After an adapter call for a track change has thrown, the next change of the tracks (not a reorder or a move made with `skipAdapter`), the tempo or the time signature also sends every track. If the adapter throws while a track change is applied, that change emits `adaptererror` and no `statechange`, and the error reaches the caller of the engine method; for a change made from inside a listener, that is the caller of the outer method, the one whose `statechange` the listener was handling. Use the `tracksVersion` field to distinguish structural track changes, and `mixerVersion` to distinguish per-track mixer edits (volume/mute/solo/pan), from other state updates.

### Cleanup

```typescript
engine.dispose(options?: { keepAdapter?: boolean }): void;
```

Disposes the adapter, clears all event listeners, stops following the arrangement and takes back the audio context it gave the arrangement to decode with (loads in flight are aborted and stay pending). Safe to call multiple times. An arrangement you passed in is not cleared: see [The Arrangement](#the-arrangement).

With `{ keepAdapter: true }` the adapter is not disposed: playback is stopped first (as `stop()` does, with its `stop` event), and the engine lets go of the adapter's `onPlaybackEnded`. The adapter is emptied (`setTracks([])`), so the tracks of this engine stop playing through it even when the next arrangement has none (an empty arrangement sends nothing). A new engine can then be built with the same adapter on another arrangement; its constructor sends that arrangement's tracks to the adapter. `<daw-editor>` does this when `editor.arrangement` is set.

## The Arrangement

An arrangement is the owner of three things: the tracks with their clips, the mix (volume, mute, solo, pan and pan law by track ID), and the undo history with its transactions. Everything else reads it and changes it by calling its methods. An `EditorEngine` plays an arrangement: it follows it by subscription, and for each change it makes the adapter call and emits `statechange`. The engine owns the rest: transport, selection, loop, zoom, the selected track and the master volume.

An engine built without the `arrangement` option makes an arrangement of its own, and every example above works that way. Make the arrangement yourself when it has to exist before the engine does, or outlive it:

```typescript
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';

const arrangement = createArrangement({
  tracks: [track], // the first tracks; not an undo step
  undoLimit: 50, // default 100; read back as arrangement.undoLimit
});

const engine = new EditorEngine({ adapter, arrangement });
```

### Reading

```typescript
// The tracks and their clips. The same array until they change.
arrangement.getTracks(); // readonly ArrangementTrack[]: clips are TrackClip | LoadingClip

// The current mix by track ID. The same Map until a value changes, an entry is added or entries are dropped.
arrangement.getMixer(); // ReadonlyMap<TrackId, TrackMixerValues>
arrangement.getMixer().get(trackId); // { volume, muted, soloed, pan } | undefined

// Told once per change (tracks, mix or history), in the order the changes were made.
const unsubscribe = arrangement.subscribe(() => {
  render(arrangement.getTracks(), arrangement.getMixer());
});

arrangement.tracksVersion; // counts changes to the tracks
arrangement.mixerVersion; // counts the changes of the current mix (the setters, an undo of the mix, a take's mute)
arrangement.canUndo;
arrangement.canRedo;
```

`getTracks()` holds each track as it entered: its `volume`, `muted`, `soloed`, `pan` and `panLaw` fields are not updated by the mixer setters. The current values are in `getMixer()`. (`engine.getState().tracks` is the same tracks with the current mix written into those fields and without the clips that are [still loading](#loading-audio).)

A subscriber is called with `{ type, removedClips?, removedTrackIds?, edit? }`: the kind of change it was (`ArrangementChangeType` in the [type reference](#typescript)) and, when the change took clips out by itself because nothing of their audio was left after their `offset`, those clips (`{ trackId, clipId, cause: 'noAudioLeft' }`); an `updateTrack(id, next, { removedClips })` lists the clip ids it is given there too, with `cause: 'requested'`, as a take does for the part of a clip still loading that its punch-in left with nothing of its peaks (the `dropped` of `carveTrackClipRange`). `<daw-editor>` reports the `'noAudioLeft'` entries as `daw-clip-error`; a take of its own reports the tails it dropped, with its own message; ids an app requests fire nothing. `removedTrackIds` lists the ids of the tracks a removal, an undo, a redo, an abort or a new ID took away; it is absent when there are none and on every other kind of change, also on a `'set'`: `setTracks` replaces the whole set, and an app may empty the tracks and add them again, so compare `getTracks()` for those. `edit` names the undo step the change made, an undo took back or a redo made again (`{ kind: 'clipMove', step: 'undone', track, clip, count }`), for a message or a history list; it is absent for a change that is no undo step and inside an open transaction, whose commit has it. A listener reads what changed from the arrangement itself. A listener that takes no argument works as well. It is called after the engine has made its adapter call for that change. Two changes reach subscribers without the adapter being in step: one made with `skipAdapter`, and the `bpm` a new engine is given, which subscribers hear before that engine sends its first tracks to its adapter. `getMixer()` is also replaced, without a change of `mixerVersion`, when a track with a new ID enters or entries are dropped, and an undo, a redo or an abort replaces it with the mix of the state it returns to. A subscriber that throws is reported with `console.warn` and does not fail the change. `getTracks()` and `getMixer()` return the same object until it changes, so a subscriber can tell what changed by comparing with what it read last time.

Make track changes from an event handler (or a listener of `arrangement.sources`), not from inside a `subscribe()` or `statechange` listener: two or more track edits made inside one listener run make an engine send its adapter every track at once (`setTracks`), which can interrupt playback (see [Events](#events)). The same rule holds under the React provider: see [Loading Audio](/docs/react/guides/loading-audio#adding-tracks-at-runtime).

### Changing

The arrangement has the engine's track, clip, mixer and history methods: `setTracks`, `addTrack`, `removeTrack`, `updateTrack`, `reorderTrack`, `moveClip`, `trimClip`, `splitClip`, `getClipBounds`, `constrainTrimDelta`, `setTrackVolume`, `setTrackMute`, `setTrackSolo`, `setTrackPan`, `setTrackPanLaw` (each with the same `options`), `undo`, `redo`, `clearHistory`, `beginTransaction`, `commitTransaction` and `abortTransaction`, and it tells you whether a transaction is open (`inTransaction`: code that groups its own changes into one step joins an open transaction rather than opening one, which would replace it). The engine's methods call them, so a change made through either reaches the adapter and emits `statechange`.

Besides [loading audio](#loading-audio), four things are on the arrangement only:

```typescript
// Add a clip at the end of a track's clips: not an undo step unless { undoable: true }
arrangement.addClip(trackId, clip);
arrangement.addClip(trackId, clip, { undoable: true });

// Remove a track for good: no undo step, and no undo or redo brings it back
arrangement.removeTrack(trackId, { undoable: false });

// Remove a clip: an undo step; with { undoable: false }, for good, as above
arrangement.removeClip(clipId);
arrangement.removeClip(clipId, { undoable: false });

// Replace a track with a function of the current one (not called for an unknown ID)
arrangement.updateTrack(trackId, (track) => ({ ...track, name: 'Bass' }));
```

`addClip()` checks the track with the clip added as `updateTrack()` checks a track: a clip of the other kind, a clip ID the track or another track already holds, or a clip that overlaps one of the track's throws an `Error` and changes nothing, and a loaded clip whose numbers cannot be played throws a `TypeError` or `RangeError`. For an ID no track has it changes nothing; a loaded clip whose numbers cannot be played throws there too. Without `{ undoable: true }` it is added like a track that is [not an undo step](#what-you-add-is-not-an-undo-step): the clip is written into every undo and redo state that holds the track, except a state where it would overlap one of that track's clips there (an undo of the edit that made room for it takes it out, and a redo brings it back), and an older clip of the same ID, in that track or in another, is taken out of the saved states first. With `{ undoable: true }` it is one undo step. The engine has no `addClip()`.

`updateTrack()`, given a track or a function, keeps each clip object the track already holds and copies every other clip. The clips you did not replace are therefore the same objects afterwards.

`removeTrack(trackId, { undoable: false })` is for a track that should never have been there, such as a dropped file that could not be decoded. The track is taken out of the current tracks and out of every undo and redo state, and an undo step that no longer changes anything is dropped. Its mixer values go with it.

`removeClip(clipId, { undoable: false })` does the same for one clip: it is taken out of every state, on whichever track the state holds it, so a clip moved to another track does not come back through an undo or a redo on the track it came from or went to. A track that, without the clip, is the track as an earlier state holds it becomes that object, so the step that only added the clip is dropped too and no undo or redo is left that changes nothing. `<daw-editor>` uses it for a clip element the page removes: what the page removes is gone for good. Without the option, `removeClip` is an undo step; nothing happens when the current tracks do not hold the clip.

The arrangement's `moveClip()` and `trimClip()` have no `skipAdapter` argument; that one is the engine's.

### Loading Audio

A clip of an arrangement may name its audio instead of carrying it. The arrangement fetches and decodes each source once, reports where each one is, and replaces the clip with a loaded one when the audio arrives.

An arrangement's tracks are `ArrangementTrack` (from `@waveform-playlist/core`): each clip is a `TrackClip` (loaded: an `AudioClip`, or a [`MidiClip`](#midi-clips) with `midiNotes`) or a `LoadingClip` (a `src` and times in seconds; the audio, or with `kind: 'midi'` the notes, are not loaded yet). `isLoadingClip(clip)` tells them apart. `createArrangement({ tracks })`, `getTracks()`, `setTracks()`, `addTrack()` and `updateTrack()` of the arrangement use that type; a track that goes in may also hold MIDI clips without times (`NewTrack`). The engine's own `setTracks()`, `addTrack()` and `updateTrack()` still take `ClipTrack`, whose clips are all loaded.

`audioTrack()` from core builds a track with one clip. With `src` and no `audioBuffer` that clip is a `LoadingClip`:

```typescript
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { audioTrack, isLoadingClip } from '@waveform-playlist/core';

const arrangement = createArrangement({
  tracks: [
    audioTrack({ id: 'guitar', src: '/audio/guitar.opus' }),
    audioTrack({ id: 'vocals', src: '/audio/vocals.opus', start: 4 }), // seconds
  ],
});

// Nothing is fetched yet: there is no audio context to decode with.
arrangement.sources.getSnapshot().pendingCount; // 2

// An engine with an adapter attaches adapter.audioContext, and the loads start.
const engine = new EditorEngine({ adapter, arrangement });

// Where each source is
const stop = arrangement.sources.subscribe(({ sources, isLoading }) => {
  showSpinner(isLoading);
  for (const [src, state] of sources) {
    if (state.status === 'failed') showRetryButton(src, state.error); // state.error is an Error
  }
});

// The tracks: a loading clip's start, duration and offset may be undefined; narrow with isLoadingClip
arrangement.subscribe(() => {
  for (const track of arrangement.getTracks()) {
    for (const clip of track.clips) {
      if (isLoadingClip(clip)) {
        drawPlaceholder(clip.start ?? 0, clip.duration); // seconds; duration may be undefined
      } else {
        drawClip(clip.start, clip.duration); // seconds
      }
    }
  }
});

// A source whose load failed is started again only by this
arrangement.retry('/audio/guitar.opus');
```

A `src` is a URL string, a `Blob` or a `File`. A string is one source however many clips name it; a `Blob` or `File` is a source by identity.

#### What a loading clip is, and is not

- It is copied on its way in, stays the same object through every operation on its track, keeps its place among the track's clips and is part of the undo steps. An audio one has no `startBeat`: the arrangement keeps its beat beside it. A MIDI one has its places in beats, as a loaded one has.
- It cannot be edited. `moveClip()`, `trimClip()` and `splitClip()` on it log a console warning (`… is still loading and cannot be edited until its audio has loaded`, or `its notes have loaded` for a MIDI clip) and change nothing; `getClipBounds()` returns `null` and `constrainTrimDelta()` returns `0`. A move or a trim of a loaded clip stops at its span: at its start or its end when its length is known (a `duration`, or `waveformData`); when it is not, the clip holds its start (one unit of the clip-time grid, a few nanoseconds), which nothing may cover.
- It is an audio clip, or with `kind: 'midi'` a MIDI clip ([Loading MIDI files](#loading-midi-files)). `createArrangement({ tracks })`, `setTracks()`, `addTrack()` and `updateTrack()` throw for a track that holds one of the other kind, with the same error as for a loaded clip of the other kind, and change nothing.
- An engine neither plays nor reports it. The tracks an adapter is sent and `getState().tracks` are each track without its loading clips, and `getState().duration` counts loaded clips only. Read `arrangement.getTracks()` to draw the clips that are still loading.
- A change that leaves a track's loaded clips (the same objects in the same order) and its own fields other than the view fields as they were makes no adapter call for that track: adding, replacing or removing a loading clip, a change of a view field, and an undo or a redo of those. The `statechange` is still emitted. `engine.updateTrack(id)` with no track always sends.

#### Which sources are loaded

Every source a loading clip names in the current tracks, in an undo or redo state, in the base of an open transaction, or in a state that an open mixer gesture's first change let go (the redo steps it cleared, or the oldest undo step at the undo limit): a gesture that returns to its start value brings them back, and they are let go when the gesture ends (an undo, a redo, a transaction, another undoable change, `clearHistory()`, `setTracks()`; a mixer change with `undoable: false` or a load arriving can leave it open). An undo therefore never fetches a source again. When no state names a source any more (the track was removed and the history cleared, an edit cleared the redo steps that named it, or `setTracks()` replaced everything), its load is aborted and its audio is let go; a clip that names it later starts a new fetch.

A loaded clip that carries both `src` and `audioBuffer` (what `audioTrack({ src, audioBuffer })` builds) counts as well: its buffer is used for that source, nothing is fetched, and a loading clip of the same `src` is loaded from it. A loaded clip with `src` and no `audioBuffer` is not fetched and does not appear in `sources`: it never gets audio from the arrangement.

#### When the audio arrives

Every audio clip that names the source becomes an `AudioClip` (a MIDI clip becomes a `MidiClip`: [Loading MIDI files](#loading-midi-files)):

- It keeps its `start`, `offset` and `duration` in seconds. Without a `duration` the clip runs from `offset` to the end of the audio, and its `sourceDuration` is the buffer's duration.
- The clip keeps its `id`, and its `name`, `color`, `gain`, `fadeIn`, `fadeOut`, `waveformData` and `src`.
- A `duration` that runs past the end of the audio is cut to it, with one console warning when it is more than one sample of the buffer past the end.
- It gets the `startBeat` of the place it has.

This happens in the current tracks and in every undo and redo state, so an undo brings back a loaded clip. It is not an undo step. When the current tracks changed, subscribers are told once and `tracksVersion` goes up by one; an engine sends each track that gained a clip to its adapter (`updateTrack`, or `setTracks` for an adapter without it) and emits one `statechange`. When only undo or redo states changed, nobody is told except the subscribers of `sources`.

A clip added later that names a source that is already loaded is a loaded clip when the call that added it returns (audio; a MIDI file is let go once the clips that wait for it have their notes, so a later clip loads it again). A clip that comes in carrying `src` and `audioBuffer` for a source other loading clips are waiting for loads those clips inside the same call: one notification and one `statechange`, and the adapter is also sent each other track that gained a clip.

The engine emits `adaptererror`, with the error, for each change its adapter threw on. If the adapter throws while an engine applies audio that arrived, there is no caller to fail: the engine still emits the `statechange`, sends the adapter every track at the next change of the tracks, the tempo or the time signature, and, when nothing listens to `adaptererror`, logs `[waveform-playlist] The playout adapter failed while loaded audio was applied:` with the error. For every other change an adapter that throws fails the call that made the change, and no `statechange` is emitted for it. A change made from inside a listener has no call of its own to fail (the outer call throws the first error only); `adaptererror` is told of it too. The change stands: the arrangement throws the error after it has made the change. To tell that from a refusal, which changes nothing, run the call through `callPastAdapter(arrangement, call)`: it returns `{ error }` (an `AdapterFailure`) when the call threw after a change, `null` when nothing threw, and rethrows a throw that moved neither `tracksVersion` nor `mixerVersion`. `<daw-editor>` reports such an error with `daw-error` (`operation: 'adapter'`), as the React provider does with `onAdapterError`, and draws the change: like the React provider, it draws the tracks from the arrangement, not from `statechange`.

#### `arrangement.sources` and `retry()`

`sources` is a `ValueSource`: `getSnapshot()` returns the current value and `subscribe(listener)` calls the listener with each new one (the shape React's `useSyncExternalStore` takes). The value:

```typescript
interface ArrangementSourcesValue {
  sources: ReadonlyMap<ClipSource, ArrangementSourceState>;
  pendingCount: number;
  failedCount: number;
  isLoading: boolean; // true while a source is pending
  canPlay: boolean; // false until the first ready, then true for good (#1203)
}

interface ArrangementSourceState {
  status: 'pending' | 'loaded' | 'failed';
  error?: Error; // when failed
}
```

It is the same object until a source is added or dropped, a status changes, a failed source gets another error, or `canPlay` turns true. A new value is published after the subscribers of `arrangement.subscribe()` have been told about the change it belongs to, so a listener of `sources` that sees `loaded` finds the loaded clip in `getTracks()`. The other way round, a listener of `arrangement.subscribe()` that finds the loaded clip still reads its source as `pending` in `sources`. The order of the entries of `sources` means nothing.

A source is `failed` in two cases:

| Case                                                                                                                                                                                                                                                                                     | What the tracks show                                                                                                                    | `error`                                                                                              | How it ends                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| The load failed: the fetch, the decode, or getting the audio context                                                                                                                                                                                                                     | No track changes; the clips stay loading clips                                                                                          | What the loader rejected with                                                                        | `arrangement.retry(src)` starts the load again. Nothing else does         |
| A clip in the current tracks cannot be made from the audio: its `start`, `offset`, `duration` or `gain` is not a usable number, or a `fadeIn` or `fadeOut` is not an object with a usable `duration` and a `type` of core's `FADE_TYPES` (a `null` gain, fade or fade type is not given) | That clip stays a loading clip; other clips of the same source are loaded                                                               | An `Error` with the message `clip "<id>": <reason>`                                                  | When that clip is no longer in the current tracks. `retry()` does nothing |
| Nothing of a clip's audio is left after its `offset` (the offset is at or past the end of the audio)                                                                                                                                                                                     | That clip is removed from every state that holds it, with a console warning; not an undo step, and a step that only added it is dropped | None: the source is not failed (`loaded` while another clip names it; otherwise it leaves `sources`) | Nothing to do                                                             |

A MIDI clip is in the second case too when its file has no notes or no track of the number in `midiTrack`.

For the second case, replace or remove the clip with `updateTrack()`: the failure is cleared at once. Only clips in the current tracks count, so an undo step that still holds the clip does not keep the failure, and an undo that brings the clip back brings the failure back.

`retry(src)` does nothing for a source that is pending or loaded, and for one no clip names.

#### The first ready: `canPlay` and `holdFirstReady()`

`arrangement.canPlay` (also `canPlay` in the `sources` value) is `false` until the first time an engine is attached, no source is pending and no hold is open, and `true` from then on, never `false` again (#1203). It is checked in a microtask after each change, so tracks added in the same task as the attach count. A source that only an undo or redo state names counts as pending. Both editors read it: React's `useIsPlaying().canPlay` and `<daw-editor>`'s `canPlay` and `daw-ready`; Play does nothing before it, and a recorded take does not start before it.

`arrangement.holdFirstReady()` returns a function that releases the hold: an app that creates the arrangement and then fetches its tracks keeps the first ready back with it. Holds add up, a second call of the same function does nothing, and after the first ready a hold does nothing.

```typescript
const release = arrangement.holdFirstReady();
try {
  arrangement.setTracks(await fetchProject());
} finally {
  release();
}
```

`takeRefusal(arrangement, trackId)` says why a recorded take cannot start on a track, or returns `null`: no track (`trackId` is `null` when none is selected), while the arrangement plays (a take starts at rest), before the first ready, a track the arrangement does not hold, a MIDI track, a track holding a clip whose audio is not loaded. Both editors refuse a start with it. `trackRemovalRefusal(arrangement, trackId)` says why a track cannot be removed (a take is on it), or returns `null`. `takeNotSaved(trackName, refusal?)` makes the error of a take that is on no track: `The recording on "Vocals" could not be saved: the track is gone.`, or `… the track does not take it.` with `refusal` as its `cause`.

#### How a source is loaded

`createArrangement({ loadSource })` replaces how a source becomes an `AudioBuffer`. The default, exported as `defaultLoadSource`, fetches a string (or reads a `Blob` or `File` with `arrayBuffer()`) and decodes it with `audioContext.decodeAudioData()`. It checks the abort signal before it starts and after each step, so a cancelled load neither decodes nor resolves. A decoded source is held whole: about 1.38 GB for an hour of stereo audio at 48 kHz, and two to three times that while it decodes, more for an uncompressed file in Chrome and Safari (the React loading guide, [Memory Use of Decoded Audio](/docs/react/guides/loading-audio#memory-use-of-decoded-audio)).

```typescript
import { createArrangement, defaultLoadSource } from '@waveform-playlist/engine';
import type { LoadSource } from '@waveform-playlist/engine';

const loadSource: LoadSource = async (src, context) => {
  // Pass the whole context on: it carries `stallTimeout`, which defaultLoadSource
  // applies to a URL (a Blob is not timed). The fetch below is not under that limit.
  if (typeof src !== 'string') return defaultLoadSource(src, context);
  const { signal, audioContext } = context;
  const response = await fetch(src, { signal, credentials: 'include' });
  if (!response.ok) throw new Error(`Failed to fetch audio: ${response.status}`);
  return audioContext.decodeAudioData(await response.arrayBuffer());
};

const arrangement = createArrangement({ loadSource });
```

A `loadSource` of your own should pass `signal` to what it awaits: the arrangement aborts a load when its source is no longer named and when the audio context is taken away.

The error messages `defaultLoadSource` writes itself:

| Message                                           | When                                                                                                                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Failed to fetch <source>: <status> <statusText>` | The response is not ok                                                                                                                                                    |
| `Failed to fetch <source>`                        | `fetch` threw a `TypeError` (a network failure, a refused cross-origin request). The `TypeError` is in the error's `cause` when the source is named unchanged (see below) |
| `No data arrived from <source> for <n> s`         | No response had started, or no new bytes of the body had arrived, for the stall limit (an `Error` named `TimeoutError`, see [below](#a-load-that-takes-too-long))         |
| `Decoded audio is empty: <source>`                | The decoded buffer has no samples                                                                                                                                         |
| `Failed to decode audio: <source>`                | The decoder rejected with something that is not an `Error`                                                                                                                |

In these, `<source>` is the URL without its query string, its fragment and a user name or password before the host (each can hold a secret). A URL in which the browser's URL parser finds a user name or password (also in forms such as one slash after the scheme, backslashes, or white space in front) is named in its parsed, absolute form without them. A malformed URL that the parser refuses loses only its query string and fragment. The browser's `TypeError` is kept in `cause` only when the name in the message is the source unchanged. When anything was left out of the name (a user name or password, a query string, a fragment, a `data:` or `blob:` URL) the error has no `cause`, because the browser's own message can quote the whole URL (Chromium's does for a URL with a user name or password). A `data:` or `blob:` URL is never echoed (`data: URL`, `blob: URL`), a `File` is called by its name and any other `Blob` is `Blob`. An `Error` the browser's decoder rejects with is passed on unchanged: its message is the browser's and does not name the source. An abort is passed on as the `AbortError` it is.

#### Loading MIDI files

A clip `{ kind: 'midi', id, src, midiTrack }` on a MIDI track names a MIDI file. The engine has no MIDI parser, so the arrangement is given one:

```typescript
import { createTrack } from '@waveform-playlist/core';
import { loadMidiSource } from '@dawcore/midi';

const arrangement = createArrangement({
  loadMidiSource,
  tracks: [
    {
      ...createTrack({ name: 'Bass', kind: 'midi' }),
      clips: [{ kind: 'midi', id: 'bass', src: '/song.mid', midiTrack: 1, startBeat: 4 }],
    },
  ],
});
```

- `midiTrack` counts the tracks of the file that have notes, from 0, in the order `loadMidiTracks()` gives them. Left out, the clip plays the first, with a warning that lists them when there are several.
- The clip becomes a [`MidiClip`](#midi-clips) when the file arrives. With no length it ends with its last note, at least a quarter note long; notes that run into the next clip are cut there, with a warning.
- The tempos of the file are not read. `loadMidiTracks()` and `addMidiTracks()` of `@dawcore/midi` add a whole file, with its tempos.
- The file is in `sources`, and the limits below apply to it. It is `failed` when it cannot be read: `retry()` loads it again. It is `failed` too when it has no notes or no track of that number (replace or remove the clip), or when the arrangement was made without `loadMidiSource` (give it one when you create it); `retry()` changes neither.

#### A load that takes too long

Two limits fail a load that takes too long. Both are options of `createArrangement`, in milliseconds. A load that runs into one fails its source like any other failed load: the source is `failed`, its `error` is an `Error` whose `name` is `'TimeoutError'`, and `retry(src)` starts it again with its whole time.

| Option               | Default  | What it limits                                                                                                                                                                                                                                                           |
| -------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sourceStallTimeout` | `30000`  | How long a load may go without receiving data: no response yet, or no new bytes of the body. `defaultLoadSource` applies it to a fetch, so a download that keeps arriving is never cut off, however long it takes. Reading a `Blob` or `File` and decoding are not timed |
| `sourceTimeout`      | no limit | The total time of one load, from the call of `loadSource` to its result, decoding included. The arrangement enforces it around any `loadSource`, also one that ignores its signal                                                                                        |

```typescript
const arrangement = createArrangement({
  sourceStallTimeout: 60_000, // a slow server: wait a minute for data
  sourceTimeout: 5 * 60_000, // and never longer than five minutes for one source
});
```

`Infinity` switches a limit off, and so does a number above 2147483647 (2^31 - 1 ms, about 24.8 days: no timer holds more). `undefined` and `null` take the default; any other value that is not a number above 0 throws when the arrangement is made (a `TypeError` for a value that is not a number, a `RangeError` for 0 or less). The wait for an audio context to decode with is not counted: the time starts when the load does, and starts again when the load is started again (a `retry`, or a context attached again).

A `loadSource` of your own is not timed by `sourceStallTimeout`. It receives the value as `stallTimeout` in its second argument, and `defaultLoadSource` applies it to a URL when you pass that argument on. A fetch your loader makes itself is under no limit unless you time it (with `context.stallTimeout`, say) or set `sourceTimeout`. A source can still load for ever where the stall limit does not look: a `loadSource` of your own, a download that keeps arriving and never ends (a live stream), a file read or a decode that never finishes, a limit set to `Infinity`. `sourceTimeout` ends each of these. The one wait no limit covers is the wait for an audio context: a source stays `pending` until one is attached.

The messages are `No data arrived from <source> for 30 s` and `Loading <source> took longer than 300 s` (the number is the limit in force, in seconds), with `<source>` named as [described above](#loading-audio). Where a response has no readable body stream, only the wait for the response is timed.

#### The audio context to decode with

Nothing is fetched until the arrangement has an audio context to decode with. Until then its sources are `pending`.

- `new EditorEngine({ adapter, arrangement })` attaches `adapter.audioContext` in its constructor and takes it away in `dispose()`.
- An engine without an adapter attaches nothing.
- With `attachDecodeContext: false` the engine leaves it to you.

To attach one yourself:

```typescript
import { attachDecodeContext } from '@waveform-playlist/engine';

// getContext is called for each load, so it may create or resume the context when the first one is needed
const detach = attachDecodeContext(arrangement, async () => audioContext);

detach();
```

`detach()` aborts the loads in flight. Their sources stay `pending`, loaded sources stay loaded, and the next attach starts the aborted ones again. That is what happens between one engine's `dispose()` and the next engine. One context at a time: a second attach while one is attached logs a console warning and replaces the first, and the first one's `detach` then does nothing. A `getContext` that rejects fails the source with that error; `retry()` asks again.

### Without an Engine

An arrangement needs no engine. Every method above works on one that has none, and a new tempo moves the clips placed by beats at once.

### Swapping the Engine

An arrangement outlives its engine. Dispose the engine, build another on the same arrangement, and the tracks, the mix and the undo history are all still there:

```typescript
const arrangement = createArrangement();
let engine = new EditorEngine({ adapter: adapterA, arrangement });
engine.setTracks(tracks);
engine.setTrackVolume(trackId, 0.5);
engine.moveClip(clipId, 1); // one second

engine.dispose();

engine = new EditorEngine({ adapter: adapterB, arrangement });
engine.getState().tracks.length; // as before
engine.canUndo; // true
```

A clip's `startBeat`, the tempos and the time signatures are in beats, quarter notes from 0. A beat means the same with every adapter and with no engine, so an engine that attaches converts nothing: the tracks, the undo and redo states and `tracksVersion` stay as they are, and no subscriber is told. An adapter that counts ticks works out its own from the beats. If the adapter throws on the tempos it is told, the constructor throws, nothing in the arrangement has changed and the engine is not attached.

A new tempo moves the clips placed by beats in every undo and redo state and in the base of an open transaction too. An undo after a tempo change therefore brings such a clip back to its beat, not to its old seconds (one that would pass the limit of clip times there keeps them); a clip placed by seconds comes back to its seconds, with the beat they have now.

The loop is not handed on: give it to the new engine with `setLoopRegion()`, in seconds. At the same tempos it is then on the beats it had.

The new engine sends the tracks it finds to its adapter once, in its constructor, with their mix. If that call throws, the constructor throws and the engine is no longer attached to the arrangement. After `dispose()`, the engine's track, clip, mixer, recording and history methods still change the arrangement, but call no adapter and emit no `statechange`, and `setTempo()` changes nothing (a `bpm` or an `atBeat` that cannot be played still throws). It holds no adapter any more: `play()` does nothing, and `pause()`, `stop()` and `seek()` do not reach a kept adapter that the next engine plays on. Selection, loop, zoom, the playback position and the master volume belong to the engine and start from their defaults in the new one.

An arrangement plays through one engine at a time. Building a second engine on an arrangement whose first engine has not been disposed logs a console warning. Two engines alive on one arrangement is unsupported: the second engine takes the place of the first, whose adapter is not told of later tempos. The `arrangement` option accepts only an object made by `createArrangement()`; anything else throws. `isArrangement(value)` (exported) tells whether a value is one, the way the engine checks it. The engine recognises an arrangement by a versioned `Symbol.for` key, not by `instanceof`, so one made by another installed copy of `@waveform-playlist/engine` (an app and a library that pin different versions) is accepted when both copies use the same key version. The keys are `@waveform-playlist/engine/arrangement/time-base/v16`, `@waveform-playlist/engine/arrangement/attach-decode/v16` and `@waveform-playlist/engine/arrangement/playback/v16` (v1 until the mixer became undoable, v2 until `addTrack` took an `index`, v3 until `addTrack` became no undo step by default and `addClip` was added, v4 until clip times became seconds, v5 until the clip methods took a clip id and no track id, v6 until the arrangement held the running takes, v7 until a take's latency became one number, v8 until `takeTrackIds`, v9 until a take told when its capture began, v10 until a change said which tracks it took away, v11 until the arrangement owned the tempos and time signatures, v12 until a tempo change moved the cursor and the selection, v13 until `musicalTime` named its `ppqn`, v14 until MIDI clips were held in ticks, v15 until the song was counted in beats): an engine and an arrangement from copies on either side of such a change refuse each other.

### The Tempos and Time Signatures

The arrangement owns the tempos and time signatures, and nothing else keeps them. `arrangement.musicalTime` reads them, before the first engine, while one plays and between two, and `arrangement.setMusicalTime()` replaces them. `engine.setTempo()` asks the arrangement. The engine tells its adapter what to play; it never reads a tempo from it. They are placed in beats, as a clip's `startBeat`:

```typescript
const arrangement = createArrangement({
  tracks,
  musicalTime: {
    tempos: [
      { beat: 0, bpm: 120 },
      { beat: 4, bpm: 90, interpolation: 'linear' }, // a ramp from 120 to 90
    ],
    meters: [{ beat: 0, numerator: 3, denominator: 4 }],
  },
});

// Later: one list is replaced, the other stays
arrangement.setMusicalTime({
  ...arrangement.musicalTime,
  meters: [{ beat: 0, numerator: 7, denominator: 8 }],
});
```

- **A beat is a quarter note, counted from 0, in every time signature.** In 7/8 a bar is 3.5 beats long. A beat may be a fraction. Every beat is kept on a grid of 322,560 units to the beat (core's `BEAT_UNITS_PER_QUARTER`), which holds triplets and the usual tuplets exactly. Core's `positionToBeat('8:0:0', arrangement.musicalTime)` gives the beat of a place in bars, counted through every time signature, and `notationToBeats('8n.')` the length of a note. A place that comes in ticks, from a MIDI file for example, is `tick / ppqn` beats.
- An empty list means that none was set: 120 bpm, 4/4. Core's `tempoOf(arrangement.musicalTime)` converts between seconds and beats with it, and the engine and both editors convert with it too.
- **The tempos change only at rest.** While something plays, a play waits to start or a take is being recorded or saved, `setMusicalTime()` and `engine.setTempo()` throw an `Error` for other tempos, also for one that starts after the playhead, and nothing changes. Pause or stop first, then play on. The same tempos again, or other time signatures, are accepted. A tempo change during playback may come once audio can be stretched ([#1384](https://github.com/naomiaro/waveform-playlist/issues/1384)). Tempos and ramps that are set before Play are played through without a break.
- The clips of tracks [placed by beats](#what-places-a-clip), the loop, the selection, the cursor and the place Stop returns to move with their beats at once: pause at beat 9, change the tempo, and Play goes on from beat 9. The clips move without an engine too.
- It is no undo step, unless you ask for one: `setMusicalTime(time, { undoable: true })`. An undo of that step (an edit of kind `'tempoChange'`) brings back the tempos and time signatures from before. Tempos set without the option take those of earlier steps out of the history, unless they play the same (set back to the ones the last tempo step replaced, only that step goes, and any tempo step of Redo): no undo brings back tempos your app has replaced.
- Each change that is played differently is announced to `subscribe()` as `'recompute'`, `engine.setTempo()` included.
- It throws, and changes nothing, for a list that cannot be played (a `RangeError`: a list starts at beat 0, its beats increase, a time signature begins on a bar line), for a tempo that would move a clip or the loop to 2^22 s or past it, for a call made from inside an adapter's own `setMusicalTime()`, and when that method throws. An adapter that throws later, on a track it is sent at its new time, does not undo the change. A value that is no list throws a `TypeError`.
- Set many tempos with one `setMusicalTime()`: a loop of `engine.setTempo(bpm, beat)` works out every clip each time.

Both adapters play several tempos and ramps: clips, MIDI notes, the loop, bounded plays and the exported file.

**On the native transport, set nothing on the transport itself while an engine plays it.** `adapter.transport.setTempo()`, `removeTempo()`, `clearTempos()`, `setMeter()`, `removeMeter()` and `clearMeters()` then throw an error that names `arrangement.setMusicalTime()`. What your app set on the transport before the engine was built (`new NativePlayoutAdapter(audioContext, { tempo: 100 })` too) is replaced by what the arrangement has, 120 bpm and 4/4 when it has none, with a warning when that differs. A transport without an engine is yours, and after `engine.dispose({ keepAdapter: true })` it is again, at the tempos it last played.

**On the Tone.js adapter, Tone's own Transport runs at the arrangement's tempos** while an engine plays the adapter, so that what your app schedules on it in beats is on the beats of the clips: [Your own Tone.js parts beside the clips](#your-own-tonejs-parts-beside-the-clips).

A new engine plays the tempos and time signatures the arrangement has: its adapter is told them before it gets the tracks.

- A native transport whose `ppqn` cannot count the time signatures (a beat or a bar line between two of its ticks) plays the song all the same, with its metronome and its count-in in 4/4, and warns.
- A `bpm` that is given to the engine is set as `setTempo(bpm)` sets it: an arrangement made at 140 bpm and given to an engine with `bpm: 100` is drawn and played at 100. When the arrangement has several tempos, when a clip would pass the limit of clip times, while the engine before it still plays, or during a take, it is not set, with a warning.
- An adapter that throws on the tempos, or on the `bpm`, stops the build: the constructor throws, the engine is not attached to the arrangement, and the tempos stay with the arrangement for the next adapter. Dispose the adapter yourself, or build with it again.

### What Places a Clip

A track's `timebase` says what its clips hold on to when the tempo changes:

| `timebase`  | A tempo change                         | The clip is placed by                                          |
| ----------- | -------------------------------------- | -------------------------------------------------------------- |
| `'seconds'` | leaves them where they are             | `start`; its `startBeat` is worked out                         |
| `'beats'`   | moves them, so they stay on their beat | `startBeat`, or `start` without one; its `start` is worked out |

```typescript
const loop = createTrack({ name: 'Drum loop', timebase: 'beats', clips });

arrangement.updateTrack(loop.id, (track) => ({ ...track, timebase: 'seconds' }));
```

- **A MIDI track is always placed by beats,** and its clips follow the tempo with their length and their notes too ([MIDI clips](#midi-clips)). The arrangement refuses one with `timebase: 'seconds'` (a `TypeError`).
- **An audio track without a `timebase` goes by the engine's `audioTimebase`,** which is `'seconds'`. `engine.setAudioTimebase('beats')` changes it. Both editors set it from what they space evenly: seconds for time (the default), beats for bars (`<daw-editor timeline-axis="beats">`, `<WebAudioProvider timelineAxis={beatsAxis}>`).
- So the same song can move in one app and stay in another. Set the `timebase` of a track that has to do the same everywhere.
- **Setting either moves nothing.** The next tempo change goes by it. A track's `timebase` is part of an undo step; the engine's `audioTimebase` is not. Between two engines the last one's `audioTimebase` still holds.
- On a track placed by beats only the beats count: a clip offered with another `start` and the `startBeat` it had stays where it was, with a warning in development. Change its `startBeat`, leave it out, or call `moveClip(clipId, delta)`, which moves it by `delta` seconds on either.
- The sound inside an audio clip keeps its speed: only its start moves, and the clip keeps its length in seconds.

### MIDI Clips

A MIDI clip holds its notes and its place in beats, so all of it follows the tempo. Its times in seconds are worked out from them, again after each tempo change and each move.

```typescript
import { createMidiClip, createTrack } from '@waveform-playlist/core';

const lead = createTrack({
  name: 'Lead',
  kind: 'midi',
  clips: [
    createMidiClip({
      startBeat: 4, // or start, in seconds
      midiNotes: [
        // Quarter notes, from where the notes of the clip begin
        { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 },
        { midi: 64, name: 'E4', startBeat: 1, durationBeats: 0.5, velocity: 0.8 },
      ],
    }),
  ],
});

arrangement.addTrack(lead);
```

- **Its times may be missing.** `createMidiClip()` gives a `NewMidiClip`: `start`, `duration` and `offset`, each in seconds or in beats (`startBeat`, `durationBeats`, `offsetBeats`) or left out. The arrangement fills them in at the song's tempo when the clip goes in: no start is 0, no offset is 0, and without a length the clip ends where its last note ends, at least a quarter note long. A track with such clips is a `NewTrack`, which `createArrangement({ tracks })`, `setTracks()`, `addTrack()` and `updateTrack()` of the arrangement take; `addClip()` takes the clip. `midiClipAt(clip, songTempoOf(arrangement))` gives the clip with the times it will have, for the engine's own `setTracks()`, `addTrack()` and `updateTrack()`.
- **Beats count before seconds.** To move or resize a clip with `updateTrack()`, change its beats, or leave them out and give the seconds. A `start` or a `duration` changed beside the beats the clip had is ignored, with a warning in development. `moveClip()` and `trimClip()` take seconds, as for audio, and the clip lands on the nearest place of the beat grid.
- **A clip moved to another tempo has another length in seconds** and the same one in beats. Whether it fits before its neighbour is judged in beats.
- **Its right edge goes on past the last note,** up to the next clip: there is no audio that ends.

### Your own Tone.js parts beside the clips

With the Tone.js adapter, your app can schedule on `Tone.getTransport()` itself, in Tone's notation, and play, pause, seek and loop through the engine or the editor. `"4n"` is a quarter note of the song, `"2:0:0"` the start of its third bar, under one tempo, several, or a glide. The [Tone Transport example](/examples/tone-transport) does it, with a readout of how far each event is from the clips.

```typescript
import * as Tone from 'tone';
import { createToneAdapter } from '@waveform-playlist/playout';

// First the adapter: it gives Tone its audio context, and with it a new Transport.
const adapter = createToneAdapter();

const hat = new Tone.NoiseSynth().toDestination();
new Tone.Loop((time) => hat.triggerAttackRelease('32n', time), '4n').start(0);
Tone.getTransport().schedule((time) => hat.triggerAttackRelease('8n', time), '2:0:0');
Tone.getTransport().schedule((time) => hat.triggerAttackRelease('8n', time), '1:2:0'); // beat 6
```

- **Create the adapter before your parts.** A part made before it is on another Transport, which nobody starts. In React, make them once the provider is ready (`useIsPlaying().canPlay`), since `useToneAdapter` makes the adapter.
- **A time in Tone's ticks needs the adapter's `ppqn`.** Notation (`"4n"`, `"2:0:0"`) needs none. For a time such as `"480i"`, say what a tick is: with `createToneAdapter({ ppqn: 480 })` (`useToneAdapter({ ppqn: 480 })` in React) the `PPQ` of Tone's Transport is 480 and `"480i"` is one beat. Without the option the PPQ stays what it is, Tone's own 192 unless something changed it. The song is in beats and does not depend on it. Do not set `Tone.getTransport().PPQ` yourself: Tone keeps its parts in ticks and does not convert them, so the ones you have would play at the wrong speed. For the same reason an adapter leaves the PPQ as it is, with a warning, when something is on the Transport already or the PPQ would be above 15360. Tone calls back on every tick: about 1 ms of work for each second of play at 192 (at 120 bpm), 2 ms at 480 and 4 ms at 960.
- **Change the tempo with `arrangement.setMusicalTime()`,** not with `Tone.getTransport().bpm`. A `bpm` your app writes is put back to the song's tempo, with a warning that names the call. Tone has it for about 50 ms, and your parts are back on the beat within half a second more; the clips do not move. The song's own tempo changes only while it is paused or stopped.
- **Move the song with the engine or the editor,** not with the Transport. While it plays, a `position` your app sets there, a `stop()` with a `start()` right after it, or a `loop` it turns on is undone within about 50 ms, with a warning: the clips go on where they were. A `stop()` or `pause()` of the Transport alone stops the song there, but the engine is not told and a clip that sounds plays on to its end: call `engine.pause()` instead.
- **Prefer `Tone.Loop` and `Transport.schedule()` where a fraction of a tick counts.** `Tone.Part` and `Tone.Sequence` keep their events on whole ticks, and Tone's own rounding can put one a tick off, also a step that is a whole number of ticks: 3.5 ms at 90 bpm and 192 ticks, under 1 ms at 133 bpm and 480. A higher `ppqn` makes it smaller.
- **A time in beats that Tone turns into seconds stays in seconds.** `new Tone.FeedbackDelay('8n')` is as long as an eighth note was when it was made. To have it follow the tempo, sync it once it is made: `Tone.getTransport().syncSignal(delay.delayTime)`.
- **Tone has one time signature.** It is the arrangement's first; `"2:0:0"` is counted in it when the part is made, so make such parts again after a new time signature.
- **At the end of a bounded play** (`play(start, end)`, an annotation), events of your own from the end on are not called. When the end is moved to less than about 0.15 s after what is heard, events up to there can have been called already.
- **A play or a loop that begins less than a tick after a beat** calls your event on that beat, up to a tick early: Tone itself puts `"0:3:0"` a tick before the beat at many tempos. A loop that begins or ends between two ticks goes round on the clips' time, and your events just after the wrap can be a tick off.
- **An export renders the arrangement alone.** Render your own parts with `Tone.Offline()`, whose Transport has its own PPQ and 120 bpm until you set them, and mix the two. Give it a look-ahead (`context.lookAhead = 0.01`), or its sounds begin up to 2.7 ms late.

When no engine plays the adapter (`engine.dispose({ keepAdapter: true })`), the Transport is yours, at the last tempo it had. Two engines on one page share it: the one that plays has its tempos there, and at rest the one that moved last.

## Implementing a PlayoutAdapter

The `PlayoutAdapter` interface connects the engine to any audio backend. The engine calls these methods; your adapter translates them into audio API calls.

```typescript
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import { askToStart } from '@waveform-playlist/core';
import type { MusicalTime, PlayoutTrack } from '@waveform-playlist/core';

class MyAudioAdapter implements PlayoutAdapter {
  readonly audioContext = new AudioContext();

  async init(): Promise<void> {
    // First, with nothing awaited before it: throws when the browser refuses
    askToStart(this.audioContext);
    await this.audioContext.resume();
    // Load worklets, etc.
  }

  setTracks(tracks: readonly PlayoutTrack[]): void {
    // Rebuild audio graph from tracks.
    // Read the tracks, never write to them. They carry no view fields (name,
    // color, renderMode…): a change of those alone never causes a call.
  }

  play(startTime: number, endTime?: number): void {
    // Start audio playback from startTime
  }

  // Optional: without it engine.setPlayEnd() stops the adapter and plays it
  // again, which is heard as a gap. Both editors call it after every seek too.
  setPlayEnd(endTime?: number): void {
    // Move the end of the running play, or take it away (undefined)
  }

  // Optional: how the engine learns that a play came to its end
  onPlaybackEnded(callback: (() => void) | null): void {
    // Keep the callback; call it once when a play reaches its end
  }

  pause(): void {
    // Pause audio playback
  }

  stop(): void {
    // Stop audio and reset
  }

  seek(time: number): void {
    // Move playhead to time position; while playing, the audio has to go on
    // from it: engine.seek() calls nothing else
  }

  getCurrentTime(): number {
    // Return current playback position in seconds
    return 0;
  }

  isPlaying(): boolean {
    // Return whether audio is currently playing
    return false;
  }

  setMasterVolume(volume: number): void {
    // Set master output level
  }

  setTrackVolume(trackId: string, volume: number): void {
    /* ... */
  }
  setTrackMute(trackId: string, muted: boolean): void {
    /* ... */
  }
  setTrackSolo(trackId: string, soloed: boolean): void {
    /* ... */
  }
  setTrackPan(trackId: string, pan: number): void {
    /* ... */
  }

  setLoop(enabled: boolean, start: number, end: number): void {
    // Configure loop region
  }

  // Optional: the tempos and time signatures (MusicalTime of core), for an
  // adapter that uses them itself. null: the engine has let go of the adapter
  setMusicalTime(time: MusicalTime | null): void {
    // Set the metronome, or a transport that other code reads
  }

  dispose(): void {
    // Clean up audio resources
  }
}

// Use it:
const engine = new EditorEngine({
  adapter: new MyAudioAdapter(),
});
```

`init()` is called before the first play, and before every play whose audio context does not run. See [When the browser refuses to start the audio](#when-the-browser-refuses-to-start-the-audio) for the line with `askToStart`.

`addTrack(track)`, `removeTrack(trackId)` and `updateTrack(trackId, track)` are optional. When the adapter has them, the engine calls them for a change to one track, and for each track that an undo, a redo or a `setTracks()` brings, takes away or changes; otherwise it calls `setTracks` with every track. An added track may belong anywhere in the order of the tracks: the order is not audible, and the adapter is not told it. The tracks an adapter receives carry the current mix in their `volume`, `muted`, `soloed` and `pan` fields.

`play()`, and a `seek()` while it plays, tell every source to start at one time a little ahead, not "now": the audio thread can render a block between two starts, and the later source is then that much late until it ends. Ahead by the buffer of the context (`baseLatency || UNREPORTED_BASE_LATENCY_SECONDS`, core's 15 ms for Firefox, which reports 0) and the time the calls take: the native adapter adds 10 ms. Let `getCurrentTime()` rest at the start until then, so that the playhead and a take follow what is heard, or report the time as the adapter's `lookAhead`.

An audio clip that is edited while its track plays reaches the adapter through `updateTrack`, with the clips that did not change. Let those play on: core's `isSameClipSound(before, after)` says whether two audio clips are heard as one. For the others, stop the old source and start the new one at one time a little ahead, core's `clipHandoverTime(audioContext)` (20 ms and the context's `baseLatency`, or 35 ms where it reports none, as in Firefox): with "now" for both, a gap of a few milliseconds is heard now and then. Pass the audio context itself: edits that follow each other closely get one time, and a clip that is moved to another track is an update of each. Up to that time the song is heard as it was, and from then on as it is now. So ask core's `playsToHandover(source, handover, currentTime)` for each old source, those that an edit just before has told to stop included. It is true for one that has begun, and for one that is to begin inside its clip before the handover, because an edit just before, a loop that goes back or a play has put it there: without it, edits that follow each other at every frame would be silent. Stop the others at once: the new source begins at the handover, and a clip that is gone must not begin. `clipJoinTime` says when a new clip starts, which with a loop is asked for each pass that is scheduled. A clip that is deleted just before a loop goes back into it is therefore heard after that until the handover, 35 ms at most with small buffers. The built-in adapters play by these two functions.

`removeTrack` is the same edit as an update that takes all the track's clips: let what sounds of it play to `clipHandoverTime(audioContext)`, and take the track's nodes apart when its last source has ended. A track can be replaced by another one, or a clip moved off it just before, and the sound has to go on until the other track takes over. Silence a track that has or had effects of its own at once, before its chain is disconnected, or its end is heard without them; replaced during a play, such a track leaves about 20 to 35 ms of silence, longer on a busy page. A pause, a stop and a seek stop the sources that are leaving, too. A `setTracks` during a play is a removal and an addition of each track, all at one `clipHandoverTime(audioContext)`. When `addTrack` brings the same id back within that time, two tracks of that id exist for a moment: keep them apart.

The clips and the loop reach the adapter in seconds, and again when a tempo moves them, so an adapter that plays audio alone needs no `setMusicalTime`. The notes of a MIDI clip are in beats: core's `timedNotes(clip, tempo)` gives their seconds. With `setMusicalTime`, the engine tells the adapter the lists when it is built, before the tracks, and before each change, placed in beats (core's `tempoOf(time)` converts with them). An adapter that counts ticks works out its own: core's `tickOfBeatUnits(beatUnits(beat), ppqn)`. Throw for a list you cannot play: the change is then made nowhere. The engine calls it with `null` when it lets go of the adapter; keep what is there. Your app can also call it on an adapter it holds, but should not while an engine uses the adapter: the arrangement would not know.

### When the browser refuses to start the audio

A browser starts an `AudioContext` only after a click or a key press in the page. Without one it leaves the promise of `resume()` pending: it does not reject, and nobody is told. An adapter that only awaits `resume()` then leaves the editor waiting, with a Pause button and no sound.

core's `askToStart(audioContext)` asks the browser first and throws an error named `NotAllowedError` when the context may not start. Call it right before `resume()`, with nothing awaited before it, so that it is still part of the click. The play then ends at once and is reported: `WebAudioProvider` calls [`onPlayRefused`](/docs/react/api/providers/web-audio-provider#onplayrefused), and `<daw-editor>` sends `daw-error` with `operation: 'play'`. The next press of Play asks again. `NativePlayoutAdapter` and `createToneAdapter()` do this already.

Give it the browser's own `AudioContext`, not the object of a library that wraps it. It does nothing for a context that runs, is closed or has run before, for an offline one and, except in Firefox, for one of another window.

It refuses one play that could have started, in WebKit and in Chromium started with `--autoplay-policy=user-gesture-required` (not the default): a click resumed the context, it was suspended before any audio had run (`currentTime` is still 0), and more than about 5 seconds later it is started without a click. Let the context run for a moment before you suspend it, until `currentTime` is above 0. A few refusals are not found, all in WebKit, where the play then waits: a player in a frame from another site that a message from the outer page starts in the moment of a click there; a play by the Escape key; and a play without a click more than about 5 seconds after the last one, while another element or audio context of the page sounds, or while the page has the microphone open with its track disabled. (With the track on, WebKit lets audio start without a click, and `askToStart` too.)

In WebKit `navigator.mediaSession.playbackState` reads `'playing'` after the question, and stays so when the sound has stopped: an app that shows the state there sets it itself, at the start and at the end of a play. WebKit puts its own value there some milliseconds after the press and replaces one set in the press itself: set it once the play runs.

:::tip Built-in adapter
The `@waveform-playlist/playout` package provides `createToneAdapter()` — a production `PlayoutAdapter` built on Tone.js. In React, `useToneAdapter` from `@dawcore/react/tone-adapter` makes one for `WebAudioProvider`.
:::

## Pure Operations

The engine also exports pure functions used internally. These are useful for custom UIs or headless processing:

### Clip Operations

```typescript
import {
  constrainClipDrag,
  constrainBoundaryTrim,
  splitClip,
  canSplitAt,
  trackClipSpans,
  findClipOverlap,
  findAddedClipOverlap,
  songTempoOf,
  timesAfterMove,
  timesAfterTrim,
} from '@waveform-playlist/engine';

// What a move or a trim of `clip` collides with: the track's loaded clips and
// the spans of its clips still loading, in time order
const sortedClips = trackClipSpans(track.clips);
const clipIndex = sortedClips.indexOf(clip);

// Every delta, position and minimum below is in seconds. The tempo is the song's:
// a MIDI clip is judged in beats, and its length in seconds
// depends on where it is. Made once for each arrangement.musicalTime.
const tempo = songTempoOf(arrangement);

// Constrain a drag delta to prevent overlaps (a delta of 0 never moves the clip)
const safeDelta = constrainClipDrag(clip, delta, sortedClips, clipIndex, tempo);
// Where the clip is then: { start, duration, offset } and, of a MIDI clip, its beats
const moved = timesAfterMove(clip, safeDelta, tempo);

// Constrain a boundary trim (MIN_CLIP_DURATION_SECONDS is from @waveform-playlist/core)
const safeTrim = constrainBoundaryTrim(
  clip,
  delta,
  'left',
  sortedClips,
  clipIndex,
  MIN_CLIP_DURATION_SECONDS,
  tempo
);
const trimmed = timesAfterTrim(clip, 'left', safeTrim, tempo);

// Check if a split is valid, then split
if (canSplitAt(clip, at, MIN_CLIP_DURATION_SECONDS, tempo)) {
  const { left, right } = splitClip(clip, at, tempo); // left.id === clip.id
}

// Clips on a track cannot overlap: the arrangement refuses a track whose clips
// do. To check a list first:
const overlap = findClipOverlap(track.clips); // { first, second } or null
// To check an edit of a track, whose clips a tempo change can have made overlap:
const added = findAddedClipOverlap(editedClips, track.clips); // { first, second } or null
```

### Timeline Operations

```typescript
import {
  calculateDuration,
  findClosestZoomIndex,
  calculateZoomScrollPosition,
  clampSeekPosition,
} from '@waveform-playlist/engine';

// Total duration across all tracks
const duration = calculateDuration(tracks);

// Find nearest zoom level
const index = findClosestZoomIndex(targetSpp, zoomLevels);

// Keep viewport centered during zoom
const newScrollLeft = calculateZoomScrollPosition(
  oldSpp,
  newSpp,
  scrollLeft,
  containerWidth,
  sampleRate
);

// Clamp a seek position to the range 0..duration
const time = clampSeekPosition(requestedTime, duration);
```

### Viewport Operations

The viewport arithmetic of virtual scrolling is in `@waveform-playlist/core`, where both editors read it (the engine does not export it):

```typescript
import {
  calculateViewportBounds,
  getVisibleChunkIndices,
  shouldUpdateViewport,
} from '@waveform-playlist/core';

// Calculate visible region with overscan buffer (1.5 container widths on each side)
const { visibleStart, visibleEnd } = calculateViewportBounds(scrollLeft, containerWidth);

// Which canvas chunks are visible? Computed from the range, not by visiting every chunk;
// empty when an argument is not a finite number
const chunks = getVisibleChunkIndices(totalWidth, chunkWidth, visibleStart, visibleEnd);

// Should we recalculate? (debounce small scroll movements)
if (shouldUpdateViewport(oldScroll, newScroll, threshold)) {
  // re-render
}
```

## Key Concepts

### Clip Times Are Seconds, Compared on One Grid

A clip holds **seconds** and no sample rate, so the same clip means the same thing on a 44.1 kHz and on a 48 kHz machine:

```typescript
clip.start; // 1    where the clip starts on the timeline
clip.duration; // 2    how long it plays
clip.offset; // 0    where in its audio it starts playing
clip.sourceDuration; // 10   how long its audio is
```

Doubles in seconds cannot be compared exactly (`0.1 + 0.2 !== 0.3`), so every comparison of clip times (do two clips touch, does one overlap another, is a split inside the clip) is made in whole units of one grid, 282,240,000 units per second, which every common sample rate divides. A clip ends at the unit of `start + duration`, and an edit computes in units and stores the result, so clips that touch keep touching through any number of moves, trims and splits, at every sample rate.

Where a sample count is needed (a buffer position for playback, a pixel for drawing), it is derived at the rate of the thing being indexed, with `clipTimelineSamples(clip, rate)` and `clipSourceSamples(clip, rate)` from `@waveform-playlist/core`:

```typescript
import { clipTimelineSamples, clipSourceSamples } from '@waveform-playlist/core';

// On a timeline counted at the view's or the engine's rate
const { startSample, durationSamples } = clipTimelineSamples(clip, 48000);

// In the clip's own audio, at the buffer's rate
const { offsetSamples } = clipSourceSamples(clip, clip.audioBuffer.sampleRate);
```

### No-Op Emission Guards

The engine avoids unnecessary listener calls. Mutating methods bail early when:

- A constrained drag/trim delta resolves to zero
- A track/clip ID is not found
- A zoom level is already at the requested value
- Selection, loop region or master volume values haven't changed
- `updateTrack(id, track)` names a track the engine does not have (the track object is still checked, and an invalid one throws)
- `moveClip`, `trimClip` or `splitClip` names a clip that is still loading
- A transaction that changed nothing is committed or aborted

This prevents wasted re-renders in your UI framework.

### Shared, Read-Only Tracks

The tracks are immutable. A change replaces the tracks array and only the track and clip objects that changed; every other track is the same object as before, so comparing by identity (`prev.tracks[i] !== next.tracks[i]`) finds what changed. The exception is `setTracks()`: it copies every track it is given, so after it no track is the object it was. An undo step is a reference to an earlier array.

- `setTracks()`, `addTrack()` and `updateTrack()` copy each track and clip they are given — your objects are not retained
- `updateTrack()` keeps a clip object the track already holds, so a clip you did not replace is the same object afterwards
- `getState().tracks` and `arrangement.getTracks()` are **not** copies. They are typed `readonly ClipTrack[]` (`readonly ArrangementTrack[]` for `getTracks()`, which also holds the clips that are still loading). The tracks an adapter receives are copies without the view fields (core's `TRACK_VIEW_FIELDS`, typed `PlayoutTrack`) that share these clips, frozen the same way.
- Outside production builds (`process.env.NODE_ENV` is not `'production'`; a page that loads the module with no bundler, and so has no `process`, counts as production) the tracks array, each track, its `clips` array and each clip are frozen, so a write throws in a module. What a clip refers to (its `AudioBuffer`, peaks, fades, notes) is not frozen

To change a track, build a new one from it:

```typescript
const track = engine.getState().tracks.find((t) => t.id === trackId);
if (track) {
  engine.updateTrack(trackId, { ...track, name: 'Bass' });
}
```

### Invariant Normalization

The engine normalizes ordering automatically:

- `setSelection(10, 5)` → `selectionStart = 5, selectionEnd = 10`
- `setLoopRegion(20, 10)` → `loopStart = 10, loopEnd = 20`

Consumers can trust that `EngineState.selectionStart <= selectionEnd` and `loopStart <= loopEnd`.

### tracksVersion Counter

The `tracksVersion` field in `EngineState` is a monotonic counter that increments **only** on structural track changes: `setTracks`, `addTrack`, `removeTrack`, `reorderTrack`, `updateTrack(id, track)`, `moveClip`, `trimClip`, `splitClip`, `undo`, `redo`, an aborted transaction that had changed something, a change of the tempos (`setTempo`, `arrangement.setMusicalTime()` or the `bpm` of a new engine; not a change of the time signatures alone, nor `setTempo` with the one tempo there is), and the audio of a loading clip in the current tracks arriving (see [Loading Audio](#loading-audio)). It does **not** increment on selection, zoom, master volume, or loop changes, on a change of the undo history alone (`commitTransaction`, `clearHistory`), nor on per-track mixer edits. Use it to skip expensive operations (like audio graph rebuilds or peak regeneration) when only non-structural state changed.

Per-track mixer edits (`setTrackVolume`, `setTrackMute`, `setTrackSolo`, `setTrackPan`, `setTrackPanLaw`) instead bump a separate `mixerVersion` counter (and emit `statechange`). This lets a consumer refresh what it shows of the mix without re-running the structural work gated on `tracksVersion`. The split matters because mixer setters fire continuously during a volume/pan slider drag.

## Example: Vanilla JavaScript

A plain DOM UI that reacts to engine state — no framework required:

```html
<div id="app">
  <p id="status">Stopped</p>
  <p id="info">Duration: 0s | Tracks: 0</p>
  <button id="play">Play</button>
  <button id="pause">Pause</button>
  <button id="stop">Stop</button>
  <button id="zoom-in">Zoom In</button>
  <button id="zoom-out">Zoom Out</button>
</div>

<script type="module">
  import { EditorEngine } from '@waveform-playlist/engine';
  import { createTrack, createClipFromSeconds } from '@waveform-playlist/core';

  const engine = new EditorEngine({ sampleRate: 48000 });

  // Update DOM on every state change
  engine.on('statechange', (state) => {
    document.getElementById('status').textContent = state.isPlaying ? 'Playing' : 'Stopped';
    document.getElementById('info').textContent =
      `Duration: ${state.duration.toFixed(2)}s | Tracks: ${state.tracks.length}`;
    document.getElementById('zoom-in').disabled = !state.canZoomIn;
    document.getElementById('zoom-out').disabled = !state.canZoomOut;
  });

  // Wire up buttons
  document.getElementById('play').onclick = () => engine.play();
  document.getElementById('pause').onclick = () => engine.pause();
  document.getElementById('stop').onclick = () => engine.stop();
  document.getElementById('zoom-in').onclick = () => engine.zoomIn();
  document.getElementById('zoom-out').onclick = () => engine.zoomOut();
</script>
```

## Example: Svelte Integration

A minimal Svelte store that subscribes to engine state:

```svelte
<script>
  import { onMount, onDestroy } from 'svelte';
  import { writable } from 'svelte/store';
  import { EditorEngine } from '@waveform-playlist/engine';

  const engine = new EditorEngine({ sampleRate: 48000 });

  const state = writable(engine.getState());

  function handleStateChange(newState) {
    state.set(newState);
  }

  onMount(() => {
    engine.on('statechange', handleStateChange);
  });

  onDestroy(() => {
    engine.dispose();
  });
</script>

<div>
  <p>Duration: {$state.duration.toFixed(2)}s</p>
  <p>Playing: {$state.isPlaying}</p>
  <p>Tracks: {$state.tracks.length}</p>

  <button on:click={() => engine.play()}>Play</button>
  <button on:click={() => engine.pause()}>Pause</button>
  <button on:click={() => engine.stop()}>Stop</button>

  <button on:click={() => engine.zoomIn()} disabled={!$state.canZoomIn}>Zoom In</button>
  <button on:click={() => engine.zoomOut()} disabled={!$state.canZoomOut}>Zoom Out</button>
</div>
```

## TypeScript

All types are exported from `@waveform-playlist/engine`:

```typescript
import type {
  EngineState,
  EngineEvents,
  EditorEngineOptions,
  PlayoutAdapter,
  Arrangement,
  CreateArrangementOptions,
  AddTrackOptions,
  AddClipOptions,
  ArrangementUpdateTrackOptions,
  ArrangementRemovedClip,
  ArrangementRemovedClipCause,
  RemoveTrackOptions,
  RemoveClipOptions,
  EngineDisposeOptions,
  MixerChangeOptions,
  ClipBounds,
  TrackMixerValues,
  ArrangementSourcesValue,
  ArrangementSourceState,
  LoadSource,
} from '@waveform-playlist/engine';
```

Data model types come from `@waveform-playlist/core`:

```typescript
import type {
  TrackClip,
  ClipTrack,
  ArrangementTrack,
  NewTrack, // what goes into an arrangement: MIDI clips may have no times yet
  NewMidiClip,
  LoadingClip,
  ClipSource,
  ValueSource,
  MixerGesture, // what createMixerGesture() returns
} from '@waveform-playlist/core';
```

### EngineState

```typescript
interface EngineState {
  tracks: readonly ClipTrack[]; // shared, not a copy; frozen outside production builds; loaded clips only
  tracksVersion: number;
  mixerVersion: number;
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  samplesPerPixel: number;
  sampleRate: number;
  selectedTrackId: TrackId | null;
  zoomIndex: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  selectionStart: number;
  selectionEnd: number;
  masterVolume: number;
  loopStart: number;
  loopEnd: number;
  isLoopEnabled: boolean;
  bpm: number;
  canUndo: boolean;
  canRedo: boolean;
}
```

### EditorEngineOptions

```typescript
interface EditorEngineOptions {
  adapter?: PlayoutAdapter;
  arrangement?: Arrangement;
  sampleRate?: number;
  samplesPerPixel?: number;
  zoomLevels?: number[];
  undoLimit?: number;
  attachDecodeContext?: boolean; // default true
  audioTimebase?: 'seconds' | 'beats'; // default 'seconds'
  bpm?: number;
}
```

### Arrangement

```typescript
function createArrangement(options?: CreateArrangementOptions): Arrangement;

interface CreateArrangementOptions {
  tracks?: readonly NewTrack[]; // the first tracks; not an undo step
  musicalTime?: MusicalTime; // the first tempos and time signatures. Default: none set, 120 bpm and 4/4
  undoLimit?: number; // default 100
  loadSource?: LoadSource; // default: defaultLoadSource
  loadMidiSource?: LoadMidiSource; // how a MIDI file becomes notes: loadMidiSource of @dawcore/midi
  sourceTimeout?: number; // ms; the total time of one load. Default: no limit (Infinity)
  sourceStallTimeout?: number; // ms; how long a load may receive no data. Default 30000
}

type LoadSource = (
  src: ClipSource,
  context: {
    signal: AbortSignal;
    audioContext: BaseAudioContext;
    stallTimeout?: number; // the arrangement's sourceStallTimeout (ms); defaultLoadSource applies it
  }
) => Promise<AudioBuffer>;

const defaultLoadSource: LoadSource;

// Returns the function that detaches
function attachDecodeContext(
  arrangement: Arrangement,
  getContext: () => Promise<BaseAudioContext>
): () => void;

interface ArrangementSourceState {
  status: 'pending' | 'loaded' | 'failed';
  error?: Error;
}

interface ArrangementSourcesValue {
  sources: ReadonlyMap<ClipSource, ArrangementSourceState>;
  pendingCount: number;
  failedCount: number;
  isLoading: boolean;
  canPlay: boolean; // false until the first ready, then true for good (#1203)
}

interface AddTrackOptions {
  index?: number; // where the track enters (cut to a whole number, held between 0 and the number of tracks); left out: the end
  undoable?: boolean; // true: one undo step. Left out: no step; the track is written into every saved state
}

interface AddClipOptions {
  undoable?: boolean; // true: one undo step. Left out: no step; the clip is written into every saved state where it fits
}

interface ArrangementUpdateTrackOptions {
  // Ids of clips the update removed, listed in the change's removedClips with cause 'requested'.
  // Before anything changes, a list that is not of strings throws a `TypeError` and an id listed twice
  // an `Error`, in every form of the call; an id that a track still holds (the new track or any other)
  // throws an `Error` in every form, also in a call that changes nothing.
  removedClips?: readonly ClipId[];
}

interface RemoveTrackOptions {
  undoable?: boolean; // false: no undo step, and the track leaves every undo and redo state
}

interface MixerChangeOptions {
  gesture?: string; // changes with the same id, one after another, are one undo step
  undoable?: false; // not an undo step: the value is written into every saved state as well
}

// From @waveform-playlist/core
function createMixerGesture(): MixerGesture;

interface MixerGesture {
  readonly id: string; // the id to pass while a gesture is going on
  end(): void; // the next change starts a new step
  attach(input: HTMLInputElement): () => void; // ends the gesture on the input's own events; returns the detach function
}

type ArrangementChangeType =
  | 'set' // setTracks replaced the whole set
  | 'add' // one track was added
  | 'remove' // one track was removed
  | 'update' // one track changed: updateTrack, or a clip added, removed, moved, trimmed or split
  | 'reorder' // one track was moved
  | 'restore' // an undo, a redo or an abort changed the tracks (and maybe the mix)
  | 'restoreMix' // an undo, a redo or an abort changed the mix only
  | 'load' // audio arrived: loading clips became loaded clips (or were removed: removedClips)
  | 'mixer' // one of the mixer setters changed a volume, mute, solo, pan or pan law
  | 'recording' // a take was added or removed (`takes`), or it began to record or is stopping
  | 'recompute' // musicalTime is another, with clips moved to their beats, also by an undo, a redo or an abort (one change, with any tracks and mix it brings back)
  | 'history'; // only what can be undone or redone changed

interface ArrangementChangeInfo {
  readonly type: ArrangementChangeType;
  /**
   * The clips this change took out of the current tracks. cause
   * 'noAudioLeft': taken out by itself, because nothing of their audio was
   * left after their `offset`: a clip still loading whose audio arrived (on
   * a 'load'), or one added when its audio was loaded already (on that
   * 'add', 'update' or 'set'). cause 'requested': on an 'update', the clips its
   * caller listed in updateTrack's removedClips option (a loading clip's tail
   * a punch-in's carveTrackClipRange dropped), part of that undo step.
   * Absent when there are none; a clip your code removes without listing it there
   * is never listed.
   */
  readonly removedClips?: readonly ArrangementRemovedClip[];
  /**
   * The ids this change took away: no track has them right after it. On a
   * 'remove', an 'update' that gave the track a new id, and a 'restore' (an
   * undo, a redo or an abort) or a 'recompute' of one that also brought back
   * another tempo. Absent when there are none, and on every other type, also on
   * a 'set'.
   */
  readonly removedTrackIds?: readonly TrackId[];
  /** The undo step this change made, took back or made again; absent for a change that is no step. */
  readonly edit?: ArrangementEdit;
}

interface ArrangementEdit {
  readonly kind: ArrangementEditKind; // core's: 'clipMove', 'trackRemove', 'volume', 'tempoChange', … or 'several'
  readonly step: 'made' | 'undone' | 'redone';
  readonly track?: ArrangementTrack; // the track, or the clip's track; absent for 'several' and 'tempoChange'
  readonly clip?: TrackClip | LoadingClip;
  readonly trackIds?: readonly TrackId[]; // 'trackAdd' and 'trackRemove': the ids of all of them
  readonly count: number; // how many tracks or clips; track and clip are the first
}

interface ArrangementRemovedClip {
  readonly trackId: TrackId;
  readonly clipId: ClipId;
  readonly cause: ArrangementRemovedClipCause;
}

type ArrangementRemovedClipCause =
  | 'noAudioLeft' // the arrangement took it out: nothing of its audio was left after its offset
  | 'requested'; // the caller of updateTrack listed it in the removedClips option

interface TrackMixerValues {
  volume: number;
  muted: boolean;
  soloed: boolean;
  pan: number;
  /** 'auto' until the track's first decoded audio decides it; then 'mono' or 'stereo'. */
  panLaw: 'auto' | 'mono' | 'stereo';
}

/** A clip's times, in seconds. */
interface ClipBounds {
  offset: number;
  duration: number;
  start: number;
  sourceDuration: number;
}

interface Arrangement {
  // read
  getTracks(): readonly ArrangementTrack[];
  getMixer(): ReadonlyMap<TrackId, TrackMixerValues>;
  subscribe(listener: (change: ArrangementChangeInfo) => void): () => void;
  readonly tracksVersion: number;
  readonly mixerVersion: number;

  // whole set
  setTracks(tracks: readonly NewTrack[]): void;

  // tracks
  addTrack(track: NewTrack, options?: AddTrackOptions): void;
  addClip(
    trackId: TrackId,
    clip: TrackClip | LoadingClip | NewMidiClip,
    options?: AddClipOptions
  ): void;
  removeTrack(trackId: TrackId, options?: RemoveTrackOptions): void;
  removeClip(clipId: ClipId, options?: RemoveClipOptions): void;
  updateTrack(
    trackId: TrackId,
    next: NewTrack | ((track: ArrangementTrack) => NewTrack),
    options?: ArrangementUpdateTrackOptions
  ): void;
  reorderTrack(trackId: TrackId, toIndex: number): void;

  // clips (a clip that is still loading cannot be edited)
  // (deltas and positions are seconds)
  moveClip(clipId: ClipId, delta: number): number;
  trimClip(clipId: ClipId, boundary: 'left' | 'right', delta: number): void;
  splitClip(clipId: ClipId, at: number): void;
  getClipBounds(clipId: ClipId): ClipBounds | null;
  constrainTrimDelta(clipId: ClipId, boundary: 'left' | 'right', delta: number): number;

  // mixer (each call is an undo step; see MixerChangeOptions)
  setTrackVolume(trackId: TrackId, volume: number, options?: MixerChangeOptions): void;
  setTrackMute(trackId: TrackId, muted: boolean, options?: MixerChangeOptions): void;
  setTrackSolo(trackId: TrackId, soloed: boolean, options?: MixerChangeOptions): void;
  setTrackPan(trackId: TrackId, pan: number, options?: MixerChangeOptions): void;
  setTrackPanLaw(trackId: TrackId, panLaw: 'mono' | 'stereo', options?: MixerChangeOptions): void;

  // the running takes (outside the history)
  readonly takes: readonly RecordingTake[]; // starting or recording
  addTake(take: RecordingTake): () => void; // the returned function removes it
  readonly recordingTrackIds: ReadonlySet<TrackId>; // the tracks they record onto: play muted
  readonly takeTrackIds: ReadonlySet<TrackId>; // the tracks of every added take: cannot be removed

  // history
  readonly undoLimit: number; // the undoLimit it was made with (default 100)
  readonly canUndo: boolean; // whether undo() does something now (see Undo and Redo)
  readonly canRedo: boolean;
  undo(): void;
  redo(): void;
  clearHistory(): void;
  beginTransaction(): void;
  commitTransaction(): void;
  abortTransaction(): void;
  readonly inTransaction: boolean; // a transaction is open: join it rather than open one

  // loading
  readonly sources: ValueSource<ArrangementSourcesValue>;
  retry(src: ClipSource): void;
  readonly canPlay: boolean; // the first ready has happened (#1203)
  readonly musicalTime: MusicalTime; // every tempo and time signature: the arrangement owns them; placed in beats
  setMusicalTime(time: MusicalTime, options?: SetMusicalTimeOptions): void; // { tempos, meters }: replaces both lists; an empty one is 120 bpm or 4/4. An undo step with { undoable: true }. Throws for what cannot be played
  holdFirstReady(): () => void; // keep the first ready back; call the result to let it go
}
```

### PlayoutAdapter

```typescript
interface PlayoutAdapter {
  readonly audioContext: AudioContext;
  init(): Promise<void>; // askToStart(audioContext), then resume(): rejects when the browser refuses
  setTracks(tracks: readonly PlayoutTrack[]): void; // PlayoutTrack: a ClipTrack without core's TRACK_VIEW_FIELDS
  addTrack?(track: PlayoutTrack): void;
  removeTrack?(trackId: TrackId): void;
  updateTrack?(trackId: TrackId, track: PlayoutTrack): void;
  play(startTime: number, endTime?: number): void;
  /** Optional. Move the end of the play that runs, or take it away, with no restart and no count-in. */
  setPlayEnd?(endTime?: number): void;
  /** Optional. Whether a take runs: true before the take's play, false once the last take has ended. For a count-in that is for recording only. */
  setRecording?(recording: boolean): void;
  /** Optional. The callback for a play that reached its end by itself. */
  onPlaybackEnded?(callback: (() => void) | null): void;
  pause(): void;
  stop(): void;
  seek(time: number): void;
  getCurrentTime(): number;
  isPlaying(): boolean;
  setMasterVolume(volume: number): void;
  setTrackVolume(trackId: TrackId, volume: number): void;
  setTrackMute(trackId: TrackId, muted: boolean): void;
  setTrackSolo(trackId: TrackId, soloed: boolean): void;
  setTrackPan(trackId: TrackId, pan: number): void;
  /** Optional. A track's pan law changed; 'auto' means "from the track's clips" (`trackPanLaw` from core).
   *  Without it the engine sends the track again (`updateTrack`, else `setTracks`). */
  setTrackPanLaw?(trackId: TrackId, panLaw: 'auto' | 'mono' | 'stereo'): void;
  setLoop(enabled: boolean, start: number, end: number): void;
  /** Optional, for an adapter that uses the tempo itself (MIDI notes, a metronome, a transport other code
   *  reads): clips and the loop come in seconds, and again when a tempo moves them; a MIDI clip's notes are in
   *  beats (core's `timedNotes` gives their seconds). Called when an engine is built, before
   *  the tracks, and before each change; placed in beats, an empty list is 120 bpm or 4/4. Throw for what cannot be
   *  played: the change is made nowhere. null: the engine has let go of the adapter. */
  setMusicalTime?(time: MusicalTime | null): void; // from core: { tempos: TempoChange[]; meters: MeterChange[] }, all readonly
  dispose(): void;

  // Optional, in seconds. How far ahead of its context's clock the position runs (Tone.js 0.1)
  readonly lookAhead?: number;
  // Optional, in seconds. What the app gave: the output's latency, for the playhead and for takes, and
  // the round trip (output and input), for takes alone. undefined: the browser's figure counts
  readonly outputLatency?: number | undefined;
  readonly roundTripLatency?: number | undefined;
  // Optional, in seconds. The browser's figure, for an adapter whose audioContext does not report outputLatency
  readonly contextOutputLatency?: number | undefined;

  // Optional. The MIDI of a track for an export, with the voices that play it now; null: no notes
  prepareMidiRender?(track: PlayoutTrack): MidiRender | null;
}

interface MidiRender {
  readonly endTime: number; // when the last note has faded out, in seconds on the timeline
  // The notes before effects, volume, pan and mute; one or two channels, at `sampleRate`.
  // Not asked for more than the notes: `duration` ends at `endTime`
  render(window: MidiRenderWindow): Promise<AudioBuffer>;
}

interface MidiRenderWindow {
  readonly startTime: number; // seconds on the timeline
  readonly duration: number; // seconds
  readonly sampleRate: number;
}
```

The interface has further optional members (worklet helpers, `masterOutputNode`); see `packages/engine/src/types.ts`.

**An adapter that plays MIDI** reads the seconds of a clip's notes with core's `timedNotes(clip, tempo)`, at the tempo it was told: `tempoOf(time)` of the time its `setMusicalTime()` was given. The engine tells it the tempos before it sends the tracks.

**It gives them to an export with `prepareMidiRender(track)`.** An export (`exportWav()` in React, `editor.exportAudio()`) calls it once for each MIDI track when it starts, so the voices are those that play then: a SoundFont changed later changes nothing in the file. `render()` returns the notes as they sound in the window: one that began before `startTime` goes on in it and does not start again. The export puts the buffer through the track's effects, volume, pan and mute. Render without disturbing playback: an export can run while the adapter plays. Without the method MIDI tracks are left out of the file, with a warning for each.

**The output latency in use** is `engine.outputLatency`, in seconds: the adapter's `outputLatency` when the app gave one, else what the browser reports: the adapter's `contextOutputLatency`, else `audioContext.outputLatency`. An `outputLatency` or `roundTripLatency` that is not a finite number of 0 or more counts as not given, on any adapter; a figure of the browser that is none counts as 0. Read it there: on the Tone.js adapter `adapter.audioContext.outputLatency` is `undefined`. `engine.getAudibleTime()` has it taken off, with the look-ahead. The engine reads it on every call, so an adapter can change it during a play.

### EngineEvents

```typescript
interface EngineEvents {
  statechange: (state: EngineState) => void;
  play: () => void;
  pause: () => void;
  stop: () => void;
  adaptererror: (error: unknown) => void; // the adapter threw on a change of the arrangement; the change stands
}
```

## See Also

- [Hooks Reference](/docs/react/api/hooks) — React hooks that wrap the engine
- [Loading Audio](/docs/react/guides/loading-audio) — `WebAudioProvider` on an arrangement: `useCreateArrangement`, `audioTrack()`, loading state and ready
- [Track Management](/docs/react/guides/track-management) — Adding and removing tracks
