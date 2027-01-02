# @waveform-playlist/engine

Framework-agnostic multitrack timeline engine for waveform-playlist — pure clip/track operations, an arrangement that owns the tracks, the mix and the undo history, and a stateful `EditorEngine` that plays an arrangement and manages selection, loop and zoom, decoupled from any audio backend via a pluggable `PlayoutAdapter`.

Used by `@dawcore/react` (the React provider) and `@dawcore/components` (the Lit web-components layer). Pair it with a `PlayoutAdapter` implementation such as `@waveform-playlist/playout` (Tone.js) or `@dawcore/transport` (native Web Audio) to actually produce sound — the engine itself never touches the audio graph directly.

## Features

- **Clip-based timeline model** — tracks hold multiple clips; move, trim, and split with automatic collision constraints
- **Seconds and beats** — clip times in seconds, compared on one grid so clips that touch stay touching; beats (quarter notes from 0, in every time signature) for what follows the tempo: a MIDI clip holds its start, its length, its offset and its notes in beats, and an audio clip can hold its start in beats
- **The arrangement** — one object owns the tracks, the mix (volume, mute, solo and pan by track id) and the undo history; it needs no engine and outlives the engine that plays it
- **Loading audio** — a clip may name its audio (`src`: a URL, `Blob` or `File`) instead of carrying it; the arrangement fetches and decodes each source once, reports where each one is (`arrangement.sources`) and replaces the clip with a loaded one when the audio arrives
- **Undo/redo** — one history for the tracks, the clips and the mix: a fader move is an undo step, a whole drag is one step (`createMixerGesture()` from `@waveform-playlist/core`), and transactions group a clip drag. What the app adds (`addTrack`, `addClip`) is not a step unless `{ undoable: true }` (a user's drop or "new track" click)
- **Selection, loop, and zoom state** — engine owns selection range, loop region, zoom level, and master volume
- **`statechange` events** — subscribe once and mirror a single `EngineState` snapshot into any UI framework
- **Adapter-pluggable playback** — bring your own `PlayoutAdapter` (Tone.js, native Web Audio, or a custom backend); the engine runs headless without one

## Installation

```bash
npm install @waveform-playlist/engine @waveform-playlist/core
```

`@waveform-playlist/core` is a required peer dependency (15, as its peer range says) — it provides the `ClipTrack`/`TrackClip` types and the clip-construction helpers used below.

## Quick Start

```typescript
import { EditorEngine } from '@waveform-playlist/engine';
import { createClipFromSeconds, type ClipTrack } from '@waveform-playlist/core';
import { createToneAdapter } from '@waveform-playlist/playout'; // any PlayoutAdapter implementation

const adapter = createToneAdapter();
const engine = new EditorEngine({ adapter, sampleRate: 48000 });
await engine.init();

const track: ClipTrack = {
  id: 'track-1',
  kind: 'audio', // or 'midi': a track holds one kind of clip, and setTracks throws otherwise
  name: 'Guitar',
  clips: [
    createClipFromSeconds({
      audioBuffer, // decoded AudioBuffer
      start: 0,
    }),
  ],
  // The mix the track enters with. Afterwards change it with engine.setTrackVolume() etc.
  muted: false,
  soloed: false,
  volume: 1.0,
  pan: 0,
};

engine.setTracks([track]); // the engine keeps a copy; `track` stays yours

// Subscribe once; mirror EngineState into your framework's state
engine.on('statechange', (state) => {
  console.log('duration:', state.duration, 'currentTime:', state.currentTime);
});

// Transport
engine.play(); // resumes from current position
engine.seek(5); // seek to 5 seconds; while playing, the play goes on from there
engine.setPlayEnd(8); // the running play ends at 8 s; with no argument it plays on
engine.pause();
engine.stop(); // returns to the position playback started from, or to where a seek() while stopped or paused moved it

// Clip editing (all undoable, all emit statechange)
engine.moveClip(track.clips[0].id, 1); // shift 1 s right (seconds)
engine.trimClip(track.clips[0].id, 'left', 0.5); // 0.5 s off the left
engine.splitClip(track.clips[0].id, 2); // at 2 s on the timeline

engine.undo();
engine.redo();
```

## The arrangement

An arrangement is the owner of three things: the tracks with their clips, the mix (volume, mute, solo and pan by track id) and the undo history with its transactions. Everything else reads it and changes it by calling its methods. An `EditorEngine` plays an arrangement: it follows it by subscription, and for each change it makes the adapter call and emits `statechange`.

An engine built without an `arrangement` option makes one of its own, so `new EditorEngine({ adapter })` works as in the Quick Start. Make the arrangement yourself when it has to exist before the engine does, or outlive it:

```typescript
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';

const arrangement = createArrangement({ tracks: [track], undoLimit: 50 });

// No engine is needed to edit
arrangement.moveClip(track.clips[0].id, 1); // one second
arrangement.setTrackVolume('track-1', 0.5);

// Read: nothing returned is a copy
arrangement.getTracks(); // readonly ArrangementTrack[]; the same array until the tracks change
arrangement.getMixer().get('track-1'); // { volume: 0.5, muted: false, soloed: false, pan: 0 }
const unsubscribe = arrangement.subscribe(() => {
  // once per change (tracks, mix or history), after the engine has made its adapter call for it
});

// Play it
const engine = new EditorEngine({ adapter: createToneAdapter(), arrangement });
await engine.init();

// The arrangement outlives the engine
engine.dispose();
const next = new EditorEngine({ adapter: createToneAdapter(), arrangement });
// next has the same tracks, the same mix and the same undo history
```

A clip's `startBeat`, the tempos and the time signatures are in beats, quarter notes from 0. A beat means the same with every adapter and with no engine, so an engine that attaches converts nothing: the tracks, the undo and redo states and `tracksVersion` stay as they are, and no subscriber is told. An adapter that counts ticks works out its own from the beats. If the adapter throws on the tempos it is told, the constructor throws, nothing in the arrangement has changed and the engine is not attached.

A new tempo moves the clips on beats at once, with an engine or without one, in every undo and redo state and in the base of an open transaction too. An undo after a tempo change therefore brings such a clip back to its beat, not to its old seconds (one that would pass the limit of clip times there keeps them); a clip placed by seconds comes back to its seconds, with the beat they have now. Beats are compared on a grid of 322,560 units to the beat (core's `BEAT_UNITS_PER_QUARTER`), and an edit lands on that grid.

The arrangement owns the tempos and time signatures (`musicalTime`, `setMusicalTime()`); `engine.setTempo()` asks it. The engine tells its adapter what to play, before the tracks and before each change, and never reads a tempo from it. A new engine therefore plays what the arrangement has.

- What an adapter was set to before its engine (`new NativePlayoutAdapter(audioContext, { tempo: 100 })`) is replaced, with a warning when it differs. While an engine plays a native transport, `transport.setTempo()`, `setMeter()` and the methods that remove one throw.
- The tempos change only at rest: `setMusicalTime()` and `setTempo()` throw for another tempo while something plays or waits to, and during a take. Pause or stop first. The clips placed by beats, the loop, the selection, the cursor and the place Stop returns to keep their beats.
- A MIDI clip follows the tempo with its length and its notes too: `startBeat`, `durationBeats`, `offsetBeats` and the beats of the notes stay, and `start`, `duration`, `offset` and `sourceDuration` are worked out from them again, also where a move takes the clip to another tempo. An audio clip keeps its length in seconds.
- `setMusicalTime(time, { undoable: true })` is an undo step (an edit of kind `'tempoChange'`). In an open transaction the tempos become a step of their own, before the one of the tracks: the first undo takes back the tracks, also while they play, and the next one the tempos. A step that brings back other tempos is made only at rest: until then `canUndo` (or `canRedo`) is `false` and the call does nothing, with a warning. Without the option it is no step, and tempos set that way take those of the earlier steps out of the history, unless they play the same; set back to the ones the last tempo step replaced, they take only that step out.
- What places a clip is its track's `timebase`: with `'seconds'` it stays where it is at a tempo change, with `'beats'` it stays on its beat. A MIDI track is always placed by beats (`'seconds'` throws). An audio track without one goes by the engine's `audioTimebase` option (`'seconds'`; `setAudioTimebase()`).
- `setMusicalTime({ tempos, meters })` takes both lists in beats: `tempos` as `{ beat, bpm, interpolation? }`, `meters` as `{ beat, numerator, denominator }`. Core's `positionToBeat('8:0:0', arrangement.musicalTime)` gives the beat of a place in bars.
- `setTempo(bpm)` without a beat is ignored with a warning when there are several tempos: use `arrangement.setMusicalTime()`.
- A time signature begins on a bar line of the one before it, else `setMusicalTime()` throws a `RangeError`. A native transport whose `ppqn` cannot count the time signatures plays on with its metronome and its count-in in 4/4, with a warning.
- A `bpm` that is given to the engine is set as `setTempo(bpm)` sets it. When the arrangement has several tempos, or when a clip would pass the limit of clip times, it is not set, with a warning.
- An adapter that throws on the tempos, or on the `bpm`, stops the build: the constructor throws, the engine is not attached to the arrangement, and the tempos stay with the arrangement for the next adapter. Dispose the adapter yourself, or build with it again.

The loop is not handed on: give it to the new engine with `setLoopRegion()`, in seconds. At the same tempos it is then on the beats it had.

An arrangement plays through one engine at a time: building a second engine on it while the first has not been disposed logs a warning. Two engines alive on one arrangement is unsupported: the second engine takes the place of the first, whose adapter is not told of later tempos. The engine's own `undoLimit` option is ignored, with a warning, when an arrangement is passed; set it on `createArrangement({ undoLimit })`. The `arrangement` option accepts only an arrangement made by `createArrangement()`. The engine recognises one by a versioned `Symbol.for` key and not by `instanceof`, so an arrangement made by another installed copy of this package (an app and a library that pin different versions) is accepted as long as both copies use the same key version. A copy whose arrangement has another shape has another key version, and an engine and an arrangement of two key versions refuse each other: install one version of this package.

The engine's track, clip, mixer, recording and history methods call the arrangement's, so a change made through either reaches the adapter and emits `statechange`. `addTrack(track, options?)` makes no undo step unless `{ undoable: true }`: content the app loads is written into every undo and redo state as well, so no undo, redo or abort takes it out, and the redo steps are kept (in an older state the track goes after the nearest track before it that the state holds, first when none; an older state that holds another track of its id loses that track first). Pass `{ undoable: true }` for a user's own add (a dropped file, a "new track" button), and wrap the tracks of one gesture in `beginTransaction()` / `commitTransaction()` to make them one step. The arrangement's `addClip(trackId, clip, options?)` adds a clip at the end of a track's clips the same way: checked as `updateTrack` checks a track (a clip of the other kind, a clip id the track holds or an overlap throws before anything changes; an unknown track id changes nothing), no step unless `{ undoable: true }`, written into every saved state that holds the track except one where it would overlap a clip of the track. The engine has no `addClip`. The arrangement's `removeTrack` also takes `{ undoable: false }` (no undo step, and the track is taken out of every undo and redo state, so no undo brings it back: for a dropped file that could not be decoded), `removeClip(clipId, options?)` removes a clip (an undo step; `{ undoable: false }` takes it out of every state in the same way), and its `updateTrack` takes a function of the current track: `arrangement.updateTrack(id, (track) => ({ ...track, name: 'Bass' }))`.

### Mixer moves are undo steps

`setTrackVolume`, `setTrackMute`, `setTrackSolo`, `setTrackPan` and `setTrackPanLaw` (on the arrangement and on the engine) are undo steps: an undo puts the fader back. Their last argument, `options?: MixerChangeOptions`, says how a change goes into the history:

- nothing: each call is a step of its own;
- `{ gesture: id }`: calls with the same id, one after another, are one step (a fader drag from press to release);
- `{ undoable: false }`: no step. The value is written into every saved state as well, so no undo or redo brings back an older one (automation, a value that is not the user's edit). It wins over `gesture`.

A call that changes nothing (the value the track already has, or a track that is not in the current tracks) makes no step and no `statechange`. Inside an open transaction an undoable mixer change is part of it, and an abort takes it back; an `{ undoable: false }` change is written into the transaction's base too, so an abort keeps it. Undo, redo and an abort bring back the mix of the state they return to.

`createMixerGesture()` from `@waveform-playlist/core` makes the ids for one control. Use one per slider:

```typescript
import { createMixerGesture } from '@waveform-playlist/core';

const gesture = createMixerGesture();
const detach = gesture.attach(slider); // ends the gesture on the slider's own events
slider.addEventListener('input', () => {
  engine.setTrackVolume('track-1', slider.valueAsNumber, { gesture: gesture.id });
});
// gesture.end() ends it by hand; detach() removes the listeners
```

`attach` ends the gesture on the input's `change` (the end of a pointer drag), except while an arrow, Page Up/Down, Home or End key is held: then on that key's `keyup`, so a held key is one step. A `blur` ends it too, and so does the lift of the pointer that pressed it (WebKit gives a tap no `change`). Mute and solo buttons need no helper: each click is a step.

**The running takes.** `arrangement.takes` lists the takes that are starting or recording. A capture adds its take with `arrangement.addTake(take)` and calls the function it returns once the take is saved; `useIntegratedRecording` and `<daw-editor>` do it. `takePosition(arrangement)` is where a take that begins to capture now lies, in seconds: read it as the capture begins, for the clip's `start`. `takeSkip(arrangement, take)` is how much of the take to skip at its start, in seconds: what was captured before the playback began (from the take's `captureStart()`; a count-in is in it) and how late the playback is heard. A take starts at rest and cannot be paused: `addTake()` throws while the arrangement plays, whatever pauses or stops the editor ends the take, and the end of the last take stops the playback that runs with it. While there is one, the editors do not move the playhead and a loop does not wrap (its setting stays). `arrangement.recordingTrackIds` (`engine.recordingTrackIds` reads the same set) is the tracks the takes record onto. Such a track plays muted for the length of the take: `engine.getState().tracks` and the adapter have it muted, while its mute in `getMixer()` stays as it is and comes back when the take ends. None of it is an undo step, and undo, redo, an abort, `setTracks` and `clearHistory` do not change the takes. `arrangement.takeTrackIds` is the tracks of all the takes added, one that is starting or being saved included. Such a track cannot be removed: `removeTrack()`, a `setTracks()` without it and an `updateTrack()` that gives it another id throw and change nothing (`trackRemovalRefusal(arrangement, trackId)` gives that error, or `null`). An undo, a redo or an abort may take it away: look for the track when the take ends, and report `takeNotSaved(trackName)` when it is not there. It is not a record-arm: it lasts only while a take is recorded.

### Loading audio

A track of an arrangement is an `ArrangementTrack` (from `@waveform-playlist/core`): its clips are loaded clips (`TrackClip`: an `AudioClip`, or a `MidiClip` with `midiNotes`) or clips that are not loaded yet (`LoadingClip`: a `src` and no audio or notes yet; its `start`, `duration` and `offset` are optional seconds). A `LoadingClip` is a `LoadingAudioClip`, or with `kind: 'midi'` a `LoadingMidiClip` ([Loading MIDI files](#loading-midi-files)). `isLoadingClip(clip)` tells them apart (a `src`, no `audioBuffer`, no `midiNotes`); narrow with it before reading `sourceDuration` or `audioBuffer` of a clip from `arrangement.getTracks()`, or relying on its `start`, `duration` or `offset` being a number. All clip times are seconds; a view or an engine derives sample counts at its own rate with core's `clipTimelineSamples(clip, rate)` and `clipSourceSamples(clip, rate)`. `createArrangement({ tracks })`, `getTracks`, `setTracks`, `addTrack` and `updateTrack` of the arrangement use that type. What goes in is a `NewTrack`: its MIDI clips may be ones without times, as core's `createMidiClip` makes them (`NewMidiClip`; `addClip` takes one too). The arrangement works out their times at the song's tempo: no start is 0, no offset is 0, and a clip with no length ends where its last note ends, at least a quarter note long. The engine's own `setTracks`, `addTrack` and `updateTrack` take `ClipTrack` (loaded clips with all their times); `midiClipAt(clip, songTempoOf(arrangement))` gives a new MIDI clip its times.

```typescript
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { audioTrack, isLoadingClip } from '@waveform-playlist/core';

const arrangement = createArrangement({
  tracks: [
    audioTrack({ id: 'guitar', src: '/audio/guitar.opus' }), // one LoadingClip
    audioTrack({ id: 'vocals', src: '/audio/vocals.opus', start: 4 }), // seconds
  ],
});

// Nothing is fetched yet: the arrangement has no audio context to decode with.
arrangement.sources.getSnapshot(); // { sources: Map(2), pendingCount: 2, failedCount: 0, isLoading: true, canPlay: false }

// An engine with an adapter attaches adapter.audioContext, and the loads start.
const engine = new EditorEngine({ adapter: createToneAdapter(), arrangement });
await engine.init();

arrangement.sources.subscribe(({ sources, isLoading, failedCount }) => {
  for (const [src, state] of sources) {
    if (state.status === 'failed') {
      console.error(state.error); // an Error
      arrangement.retry(src); // or leave it: nothing starts a failed source again by itself
    }
  }
});

arrangement.subscribe(() => {
  for (const track of arrangement.getTracks()) {
    for (const clip of track.clips) {
      if (isLoadingClip(clip)) continue; // clip.start, clip.duration, clip.offset: seconds, all optional
      clip.duration; // a TrackClip: an AudioClip or a MidiClip
    }
  }
});
```

What happens to a loading clip:

- **It is held like any clip.** It is copied on its way in, is the same object through every operation on its track, keeps its place among the track's clips and is part of the undo steps. A loading audio clip has no `startBeat`; the arrangement keeps its beat beside it. A loading MIDI clip has its places in beats, as a loaded one has.
- **It cannot be edited.** `moveClip`, `trimClip` and `splitClip` on it log a warning (`… is still loading and cannot be edited until its audio has loaded`, or `its notes have loaded` for a MIDI clip) and change nothing; `getClipBounds` returns `null` and `constrainTrimDelta` returns 0. A move or a trim of a loaded clip stops at its span: at its start or its end when its length is known (a `duration`, or `waveformData`); when it is not, the clip holds its start (one unit of the clip-time grid, a few nanoseconds), which nothing may cover.
- **It has a kind.** One with `kind: 'midi'` goes on a MIDI track, any other on an audio track. On a track of the other kind it is refused: `createArrangement({ tracks })`, `setTracks`, `addTrack` and `updateTrack` throw the error for a track whose clips do not match its kind, and nothing changes.
- **An engine does not play or report it.** The tracks an adapter is sent and `engine.getState().tracks` are each track without its loading clips, and `getState().duration` counts loaded clips only. A change that leaves a track's loaded clips (the same objects in the same order) and its own fields other than the view fields (`TRACK_VIEW_FIELDS`) as they were makes no adapter call for that track; the `statechange` is still emitted. `engine.updateTrack(id)` always sends.

Which sources are loaded: every source a loading clip names in the current tracks, in an undo or redo state, in the base of an open transaction, or in a state that an open mixer gesture's first change let go (the redo steps it cleared, or the oldest undo step at the undo limit): a gesture that returns to its start value brings them back, and they are let go when the gesture ends (an undo, a redo, a transaction, another undoable change, `clearHistory()`, `setTracks()`; a mixer change with `undoable: false` or a load arriving can leave it open). So an undo never fetches a source again, and a source is dropped (its load aborted, its audio let go) when no state names it any more; named again later, it is fetched again. A loaded clip that carries both `src` and `audioBuffer` counts too: its buffer is used for that source and nothing is fetched. A loaded clip with `src` and no `audioBuffer` is not fetched and is not in `sources`: it never gets audio from the arrangement.

When a source is loaded, every audio clip that names it becomes an `AudioClip` (a MIDI clip a `MidiClip`, below): its times stay in seconds (without a `duration` it runs to the end of the audio), the clip keeps its `id`, `name`, `color`, `gain`, fades, `waveformData` and `src`, a `duration` that runs past the end of the audio is cut to it (one console warning when it is more than one sample of the buffer past the end), and it gets the `startBeat` of the place it has. This happens in the current tracks and in every undo and redo state, it is not an undo step, and subscribers are told once (`tracksVersion` goes up by one) when the current tracks changed. A clip added later that names a source that is already loaded is a loaded clip by the time the call that added it returns (audio; a MIDI file is let go once the clips that wait for it have their notes, so a later clip loads it again). A clip that comes in carrying `src` and `audioBuffer` for a source other loading clips are waiting for loads those clips inside the same call, with the one notification of that call.

If the adapter throws while an engine applies audio that arrived, there is no caller to fail: the engine logs `[waveform-playlist] The playout adapter failed while loaded audio was applied:` with the error, still emits the `statechange`, and sends the adapter every track at the next change of the tracks, the tempo or the time signature.

`arrangement.sources` is a `ValueSource` (`getSnapshot()` and `subscribe(listener)`, the shape `useSyncExternalStore` takes). Its value is `{ sources, pendingCount, failedCount, isLoading, canPlay }`, where `sources` is a `ReadonlyMap` from each source to `{ status: 'pending' | 'loaded' | 'failed', error? }`. It is the same object until a source is added or dropped, a status changes or `canPlay` turns true, and it is published after the subscribers of `arrangement.subscribe` have been told, so a listener of `sources` that sees `loaded` finds the loaded clip in `getTracks()`. The other way round, a listener of `arrangement.subscribe` that finds the loaded clip still reads its source as `pending` in `sources`. The order of the entries of `sources` means nothing.

A source is `failed` in two cases:

- **Its load failed** (the fetch, the decode, or getting the audio context). No track changes. `arrangement.retry(src)` starts it again; nothing else does.
- **A clip in the current tracks could not be made from its audio**: a `start`, `offset`, `duration` or `gain` that is not a usable number, or a `fadeIn` or `fadeOut` that is not an object with a finite `duration` of 0 or more (a `null` gain or fade is not given). That clip stays a loading clip, the error's message is `clip "<id>": <reason>`, and other clips of the same source are still loaded. `retry` does nothing here. Only a clip in the current tracks counts: replacing or removing the clip clears the failure at once, also while an undo step still holds it, and an undo that brings the clip back brings the failure back.

A clip whose `offset` is at or past the end of its audio has nothing of it left: it is removed from every state when the audio arrives, with a console warning, and is not an undo step. Its source is not failed: it stays `loaded` while another clip names it, and leaves `sources` otherwise.

`createArrangement({ loadSource })` replaces how a source becomes an `AudioBuffer`. The default is the exported `defaultLoadSource`: `fetch` for a string, `arrayBuffer()` for a `Blob` or `File`, then `audioContext.decodeAudioData`, with the abort signal checked after each step.

```typescript
import { createArrangement, defaultLoadSource, type LoadSource } from '@waveform-playlist/engine';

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

The messages of `defaultLoadSource`'s own errors (`Failed to fetch <source>: <status> <statusText>`, `Failed to fetch <source>` when `fetch` threw a `TypeError`, `No data arrived from <source> for <n> s` for a stalled download, `Decoded audio is empty: <source>`) name a URL without its query string, its fragment and a user name or password before the host (a URL the browser's parser finds credentials in is named in its parsed, absolute form; a malformed one the parser refuses loses only its query string and fragment), never echo a `data:` or `blob:` URL, and call a `File` by its name and any other `Blob` "Blob". The browser's `TypeError` is kept in `cause` only when the name in the message is the source unchanged. When anything was left out of the name (a user name or password, a query string, a fragment, a `data:` or `blob:` URL) the error has no `cause`, because the browser's own message can quote the whole URL. An `Error` the browser's decoder rejects with is passed on as it is, so its message is the browser's and does not name the source.

#### Loading MIDI files

A clip `{ kind: 'midi', id, src, midiTrack }` on a MIDI track names a MIDI file. The engine has no MIDI parser: give the arrangement one, `loadMidiSource` of `@dawcore/midi`.

```typescript
import { createArrangement } from '@waveform-playlist/engine';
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

`midiTrack` counts the tracks of the file that have notes, from 0, in the order `loadMidiTracks()` gives them. Left out, the clip plays the first, with a warning that lists them when there are several. The clip becomes a `MidiClip` with the same id in every state, as a loading audio clip becomes an `AudioClip`: with no length it ends with its last note, at least a quarter note long, and notes that run into the next clip are cut there, with a warning. It keeps no `src`. `midiChannel` and `midiProgram` count before those of the file. The tempos of the file are not read: the notes follow the song.

`sources`, the two limits below and the first ready treat the file as an audio source, and like one it is not fetched before a decode context is attached (an engine with an adapter attaches one). The source is `failed` when the file cannot be read: `retry` loads it again. It is `failed` too when the file has no notes or no track of that number (replace or remove the clip), or when the arrangement was made without `loadMidiSource` (give it one when you create it); `retry` changes neither. A loader of your own is a `LoadMidiSource`: `(src, { signal, stallTimeout }) => Promise<MidiSource>`, with `{ tracks: [{ name, notes, channel, programNumber }] }`.

**A load that takes too long fails.** Two options of `createArrangement`, in milliseconds: `sourceStallTimeout` (default `30000`) is how long a load may go without receiving data (no response yet, or no new bytes of the body); `defaultLoadSource` applies it to a fetch, so a download that keeps arriving is never cut off, and reading a `Blob` and decoding are not timed. `sourceTimeout` (default: no limit) is the total time of one `loadSource` call, decoding included, which the arrangement enforces around any `loadSource`, also one that ignores its signal. A load that runs into either fails its source with an `Error` whose `name` is `'TimeoutError'` (`No data arrived from <source> for 30 s`, `Loading <source> took longer than 300 s`; the number is the limit in force, in seconds), and `retry(src)` starts it again. `Infinity` switches a limit off, as does a number above 2147483647 (no timer holds more); `undefined` and `null` take the default; any other value that is not a number above 0 throws. The wait for an audio context is not counted. A `loadSource` of your own receives the stall limit as `stallTimeout` in its second argument and is not timed by it: `defaultLoadSource` applies it to a URL when you pass the argument on, and a fetch your loader makes itself is under no limit unless you time it or set `sourceTimeout`. A source can still load for ever where the stall limit does not look: a `loadSource` of your own, a download that keeps arriving and never ends (a live stream), a file read or a decode that never finishes, a limit set to `Infinity`. `sourceTimeout` ends each of these.

**The first ready.** `canPlay` (also `arrangement.canPlay`) is `false` until the first time an engine is attached, no source is pending and no hold is open, and `true` from then on, never `false` again. It is checked in a microtask after each change, so tracks added in the same task count. A source that only an undo or redo state names counts as pending. Both editors read it: React's `useIsPlaying().canPlay`, `<daw-editor>`'s `canPlay` and `daw-ready`; Play does nothing before it. `arrangement.holdFirstReady()` returns a function that releases the hold, for tracks on their way (a project being fetched); holds add up, and after the first ready a hold does nothing. `takeRefusal(arrangement, trackId)` says why a recorded take cannot start on a track, or returns `null`: no track (`null`), while the arrangement plays, before the first ready, a track the arrangement does not hold, a MIDI track, a track holding a clip whose audio is not loaded. Both editors refuse a start with it.

Nothing is fetched until the arrangement has an audio context to decode with; until then its sources are `pending`. An `EditorEngine` built with an adapter attaches `adapter.audioContext` in its constructor and detaches it in `dispose()`. Without an engine, or with `new EditorEngine({ adapter, arrangement, attachDecodeContext: false })`, attach one yourself:

```typescript
import { attachDecodeContext } from '@waveform-playlist/engine';

const detach = attachDecodeContext(arrangement, async () => audioContext); // called for each load
// later
detach(); // loads in flight are aborted and stay pending; what is loaded stays; the next attach starts them again
```

One context at a time: attaching a second while one is attached logs a warning and replaces the first. An engine without an adapter attaches nothing.

### Rules

Rules that hold for the engine and the arrangement alike:

- **Nothing handed out is a copy.** `arrangement.getTracks()` and `engine.getState().tracks` are shared with the undo history. The tracks an adapter receives are copies without the view fields (core's `TRACK_VIEW_FIELDS`, typed `PlayoutTrack`) that share these clips, frozen the same way. Never write to the array, a track or a clip: copy first (`{ ...track, clips: [...] }`) and pass the copy to `updateTrack`. `arrangement.updateTrack`, given a track object or a function, keeps each clip object the track already holds and copies every other clip, so the clips you did not replace are the same objects afterwards. Outside production builds (`process.env.NODE_ENV` is not `'production'`; a page that loads the module with no bundler, and so has no `process`, counts as production) the tracks array, each track, its `clips` array and each clip are frozen, so a write throws in strict code (every module is strict). What a clip refers to (its `AudioBuffer`, peaks, fades, notes) is not frozen. Tracks are copied on their way in, so the objects you pass stay yours.
- **A change replaces only what changed.** The tracks array and the changed track and clip objects are new; every other track is the same object as before, so a comparison by identity finds what changed. The exception is `setTracks`, which copies every track it is given: after it no track is the object it was. The adapter gets only the tracks that differ, by what they say: the others play on.
- **The mix is separate from the tracks.** A track's own `volume`, `muted`, `soloed`, `pan` and `panLaw` fields are the values it enters with. They seed its mixer entry when its id has none. `setTracks` keeps the mix of an id that is in the tracks it replaces, and `updateTrack` keeps the track's mix (also when it gives the track a new id); in those cases the fields are not read. `addTrack` seeds the entry from the new track's fields, also for the id of a track removed earlier (an add that is no undo step seeds it in every saved state it is written into). `getMixer()` holds the entries of the current tracks; each undo and redo state keeps its own. Change the mix with `setTrackVolume`, `setTrackMute`, `setTrackSolo`, `setTrackPan` and `setTrackPanLaw`, which act on a track that is in the current tracks. `engine.getState().tracks` and the tracks an adapter receives carry the current mix in those fields; `arrangement.getTracks()` does not (read `getMixer()`).
- **The pan law is a mixer value that the first audio decides.** `getMixer().get(id).panLaw` is `'auto'`, `'mono'` or `'stereo'`. A track enters with its own `panLaw` field when that is `'mono'` or `'stereo'`, else with the law of the decoded audio it holds (`'stereo'` if a clip's buffer has two or more channels), else with `'auto'`. A track that is `'auto'` gets the law of the first decoded audio it holds, in the same change that brings the audio: the same undo step for a clip added decoded, no step for a clip that finishes loading (every state the arrangement can return to gets the law of its own tracks; an undo or redo step that this makes equal to the state next to it is dropped, so a finished load can turn `canUndo` or `canRedo` false). From then on the clips do not change it: not a clip of the other kind, not the removal of every clip, not `setTracks` with the same id. The law belongs to the id, like the rest of the mix: an app that reuses a track id for other material gets the law the id had (use a new id, pass through `setTracks([])`, which drops every entry, or set the law). `setTrackPanLaw(id, 'mono' | 'stereo')` changes it and may be called before the track has audio; any other value, `'auto'` included, throws a `TypeError`. A MIDI track stays `'auto'` (it plays with the mono law), and the setter does nothing for it. The law converts no audio: a stereo clip on a `'mono'` track stays stereo. `engine.getState().tracks` and the tracks an adapter receives carry the law in `panLaw` (a track that carries no field and is `'auto'` is sent without one). A change of the law alone is one call of the adapter's optional `setTrackPanLaw`, also when an undo returns a track without audio to `'auto'`; an adapter without the method is sent the track again. Unlike the other four engine setters, `engine.setTrackPanLaw` makes no adapter call when the arrangement changed nothing (a track it does not hold, the law the track already has).
- **Undo, redo and an aborted transaction restore the tracks, the clips and the mix** of the state they return to. Undoing a `removeTrack` brings the track back with the mix it had, and undoing an `updateTrack` that gave a track a new id brings back the old id with the mix it had then.
- **Ids are unique.** `setTracks`, `addTrack` and `updateTrack` throw an `Error` for a duplicate track id, for two clips with one id on the same track, for a clip whose id another track holds (clip ids are unique in the arrangement; the arrangement's `addClip` refuses it too), for a track whose clips do not match its `kind` (a loading clip is an audio clip unless it has `kind: 'midi'`), and for a track whose clips overlap (clips that touch are accepted; `findClipOverlap(clips)` names the first two that overlap; after a tempo change, which can make clips overlap, `updateTrack` and `addClip` refuse only an overlap the edit adds, `findAddedClipOverlap(clips, before)`), before anything changes.
- **Playable numbers only.** `setTrackVolume` takes a finite number of 0 or more (above 1 boosts), `setTrackPan` a finite number from -1 to 1. `setTracks`, `addTrack`, `addClip` and `updateTrack` check a track's `volume` and `pan` (also where the arrangement keeps the mix it holds and does not read them) and the numbers of each loaded clip (`addClip` also for a track id no track has): `start`, `offset`, `sourceDuration`, `gain` and a `startBeat` finite and 0 or more (a `startBeat` also less than 2^32, core's `BEAT_LIMIT`), `duration` finite and above 0, and a `fadeIn` or `fadeOut` an object with a finite `duration` of 0 or more. A clip also needs a length on the clip-time grid (its end at least one unit, about 3.5 ns, past its start) and a `start`, an `offset`, an end (`start + duration`) and an end in the source (`offset + duration`) under 2^22 seconds (4,194,304 s, about 48 days; core's `CLIP_TIME_LIMIT_SECONDS`): outside either is a `RangeError`. So is a loaded clip whose end in the source (`offset + duration`) runs past the end of its source by more than a sample at 44100 Hz (core's `clipRunsPastSource`; #1093): the source's length is its buffer's duration when it has one, else its `sourceDuration`, else its waveform data's (core's `clipSourceDuration`; a clip with none of the three gets `offset + duration`). The arrangement stores that length as the `sourceDuration` of every loaded clip it takes, so a length declared beside a buffer, longer or shorter, is replaced by the buffer's, and a right trim stops at the end of the audio. A MIDI clip that carries an `audioBuffer` is refused with a `TypeError` (`… a MIDI clip takes no audioBuffer; its notes are its source`) on a `kind: 'midi'` track and by `addClip`; on an audio track, `setTracks`, `addTrack` and `updateTrack` refuse it first as a MIDI clip on an audio track. A move or a trim stops a grid unit before the 2^22 s limit, as it stops at 0 and at a neighbour, and a tempo change that would move a clip there throws a `RangeError` before anything changes. A tempo change stores each start it re-derives on the clip-time grid with the clip's length, as a move does, so a clip keeps its end in the source. So every edit of a valid clip, a split and a recording's carve included, gives valid clips, and a tempo change keeps every clip inside its source and under the limit. A tempo change can make clips overlap on an audio track placed by beats: a `duration` is seconds and does not follow the tempo, so clips that touch can overlap after a faster tempo. `setTracks` and `addTrack` then refuse that track until its clips are moved apart or the tempo is set back, while an edit of it is refused only for an overlap it adds; a tempo change is not an undo step (#1062). `moveClip`, `trimClip` and `splitClip` take a finite number of seconds, `engine.setTempo` a `bpm` from 1 to 1000 (core's `tempoProblem`) and an `atBeat`, when given, a beat of 0 or more and less than 2^32, and `reorderTrack` an integer index (one outside the order is the first or the last place; a fraction, `NaN` or an infinity throws a `TypeError`). A non-number, a non-finite value or a fade that is not an object throws a `TypeError`, a number out of range a `RangeError`, before anything changes. An optional field (`volume`, `pan`, `gain`, `sourceDuration`, `startBeat`, `fadeIn`, `fadeOut`) that is `undefined` or `null` was not given: the default applies, and a `null` fade is no fade. A missing or `null` `start`, `offset` or `duration` of a loaded clip throws a `TypeError`, which is also what refuses a clip of the old shape (sample counts and a `sampleRate`). A clip, loaded or loading, that gives a value for `startSample`, `durationSamples`, `offsetSamples` or `sourceDurationSamples` is refused with a `TypeError` too, also when it has its times in seconds beside them (`… startSample is no longer a clip field; give start, offset and duration in seconds`). A clip that names a `src` and carries neither `audioBuffer` nor `midiNotes` is a loading clip (`isLoadingClip`), also when it has all its times and `waveformData`: its `start`, `offset` and `duration` are checked when its `src` has loaded. A loaded audio clip without `gain` (required by `AudioClip`; a clip built without `createClipFromSeconds()` can lack it) gets a gain of 1. A MIDI clip has no `gain`, `fadeIn` or `fadeOut`: one given from plain JavaScript is not checked and not kept. `new EditorEngine()` throws for a `sampleRate` that is not a positive finite number or a `bpm` that is not from 1 to 1000 (`undefined` or `null` takes the default). `engine.setMasterVolume` takes what `setTrackVolume` takes.
- **Without an engine** everything but sound works the same: each clip has its beat, an edit gives it the beat of its new start, and a new tempo moves the clips on beats. The shortest a clip may become through a trim or a split is 0.1 s (core's `MIN_CLIP_DURATION_SECONDS`), with or without an engine.
- **A MIDI clip has no gain and no fades, and may leave its times out.** The numbers it has are checked as above, `startBeat`, `offsetBeats` and `durationBeats` too; a `gain` or fade from plain JavaScript is not read and not kept. Beats count before seconds: to move or resize one with `updateTrack`, change the beats, or leave them out and give the seconds (a `start` or `duration` changed beside unchanged beats is ignored, with one warning in development).

## API

### EditorEngine

Key methods (see `src/types.ts` for the full `EngineState` shape). `EditorEngineOptions` takes `adapter`, `arrangement`, `sampleRate`, `samplesPerPixel`, `zoomLevels`, `undoLimit`, `attachDecodeContext`, `bpm` and `audioTimebase`, all optional:

```typescript
class EditorEngine {
  constructor(options?: EditorEngineOptions);

  // Tracks
  setTracks(tracks: readonly ClipTrack[]): void; // replaces every track, clears the undo history
  addTrack(track: ClipTrack, options?: AddTrackOptions): void; // { index }: where it enters (default: the end); not an undo step unless { undoable: true }
  removeTrack(trackId: TrackId): void;
  updateTrack(trackId: TrackId, track?: ClipTrack): void; // with a track: replace it; without: send the current one to the adapter again
  reorderTrack(trackId: TrackId, toIndex: number): void;
  selectTrack(trackId: TrackId | null): void;

  // Clip editing (undoable)
  moveClip(clipId: ClipId, delta: number, skipAdapter?: boolean): number;
  trimClip(clipId: ClipId, boundary: 'left' | 'right', delta: number, skipAdapter?: boolean): void;
  splitClip(clipId: ClipId, at: number): void; // seconds
  constrainTrimDelta(clipId: ClipId, boundary: 'left' | 'right', delta: number): number;
  getClipBounds(clipId: ClipId): ClipBounds | null;

  // Playback (no-ops without an adapter)
  init(): Promise<void>;
  play(startTime?: number, endTime?: number): void;
  setPlayEnd(endTime?: number): void; // the end of the play that runs; undefined takes it away
  pause(): void;
  stop(): void;
  seek(time: number): void; // while playing: goes on from there, with no end
  getCurrentTime(): number; // while playing the adapter's position; else the engine's own, where play() begins
  getAudibleTime(): number; // latency-compensated position for playheads/UI
  readonly outputLatency: number; // seconds: the app's (adapter.outputLatency), else the browser's, else 0

  // Selection, loop, zoom, volume
  setSelection(start: number, end: number): void;
  setLoopRegion(start: number, end: number): void; // seconds; it stays on its beats: setTempo moves it with the clips placed by beats
  setLoopEnabled(enabled: boolean): void;
  setMasterVolume(volume: number): void;
  setTrackVolume(trackId: TrackId, volume: number, options?: MixerChangeOptions): void; // an undo step
  setTrackMute(trackId: TrackId, muted: boolean, options?: MixerChangeOptions): void;
  setTrackSolo(trackId: TrackId, soloed: boolean, options?: MixerChangeOptions): void;
  setTrackPan(trackId: TrackId, pan: number, options?: MixerChangeOptions): void;
  setTrackPanLaw(trackId: TrackId, panLaw: 'mono' | 'stereo', options?: MixerChangeOptions): void;
  readonly recordingTrackIds: ReadonlySet<TrackId>; // the arrangement's set (the same object), read-only
  zoomIn(): void;
  zoomOut(): void;
  setZoomLevel(samplesPerPixel: number): void;
  setTempo(bpm: number, atBeat?: number): void; // bpm: a number from 1 to 1000, else it throws; atBeat: a beat (quarter notes from 0), else it throws; undefined or null is not given
  setAudioTimebase(timebase: Timebase): void; // what places the clips of audio tracks without a timebase; moves nothing

  // Undo/redo (tracks, clips and the mix)
  undo(): void; // with a transaction open: aborts it first
  redo(): void; // with a transaction open: aborts it first
  clearHistory(): void;
  beginTransaction(): void;
  commitTransaction(): void;
  abortTransaction(): void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;

  // State & events
  getState(): EngineState;
  on<K extends keyof EngineEvents>(event: K, listener: EngineEvents[K]): void;
  off<K extends keyof EngineEvents>(event: K, listener: EngineEvents[K]): void; // 'statechange' | 'play' | 'pause' | 'stop' | 'adaptererror'; a 'stop' listener gets { atEnd: true } when a play came to the end it was given

  dispose(options?: { keepAdapter?: boolean }): void; // keepAdapter: stop, leave the adapter undisposed
}
```

### Arrangement

```typescript
function createArrangement(options?: CreateArrangementOptions): Arrangement;

interface CreateArrangementOptions {
  tracks?: readonly NewTrack[]; // the first tracks; not an undo step
  undoLimit?: number; // default 100
  loadSource?: LoadSource; // default: defaultLoadSource
  loadMidiSource?: LoadMidiSource; // how a MIDI file becomes notes: loadMidiSource of @dawcore/midi
  sourceTimeout?: number; // ms; the total time of one load. Default: no limit (Infinity)
  sourceStallTimeout?: number; // ms; how long a load may receive no data. Default 30000
}

interface Arrangement {
  // read
  getTracks(): readonly ArrangementTrack[];
  getMixer(): ReadonlyMap<TrackId, TrackMixerValues>;
  // Called with the kind of change: 'set' | 'add' | 'remove' | 'update' | 'reorder' | 'restore' |
  // 'restoreMix' | 'load' | 'mixer' | 'recording' | 'recompute' | 'history'; and removedClips:
  // cause 'noAudioLeft', clips the change took out because nothing of their audio was left (#859);
  // cause 'requested', on an 'update', the clips its caller listed in updateTrack's removedClips option (#1067);
  // removedTrackIds: the ids of the tracks a 'remove', an 'update' (a new id) or a 'restore' took away,
  // absent when none and on every other type, a 'set' included;
  // and edit: the undo step the change made, took back or made again, absent for one that is no step
  subscribe(
    listener: (change: {
      readonly type: ArrangementChangeType;
      readonly removedClips?: readonly {
        readonly trackId: TrackId;
        readonly clipId: ClipId;
        readonly cause: 'noAudioLeft' | 'requested';
      }[];
      readonly removedTrackIds?: readonly TrackId[];
      readonly edit?: ArrangementEdit; // { kind, step: 'made' | 'undone' | 'redone', track?, clip?, count }
    }) => void
  ): () => void;
  readonly tracksVersion: number;
  readonly mixerVersion: number;

  // tracks
  setTracks(tracks: readonly NewTrack[]): void; // MIDI clips may come without times
  addTrack(track: NewTrack, options?: AddTrackOptions): void; // { index }: where it enters (default: the end); not an undo step unless { undoable: true }
  addClip(
    trackId: TrackId,
    clip: TrackClip | LoadingClip | NewMidiClip,
    options?: AddClipOptions
  ): void; // at the end of the track's clips; not an undo step unless { undoable: true }
  removeTrack(trackId: TrackId, options?: RemoveTrackOptions): void;
  removeClip(clipId: ClipId, options?: RemoveClipOptions): void; // an undo step; undoable: false takes it out of every state
  updateTrack(
    trackId: TrackId,
    next: NewTrack | ((track: ArrangementTrack) => NewTrack),
    // ids of clips the update removed, listed in the change's removedClips (cause 'requested'); a list
    // that is not of strings or an id listed twice throws, changing nothing, in every form of the call;
    // an id that any track still holds throws in every form, also in a call that changes nothing
    options?: { removedClips?: readonly ClipId[] }
  ): void;
  reorderTrack(trackId: TrackId, toIndex: number): void;

  // clips (a clip that is still loading cannot be edited)
  moveClip(clipId: ClipId, delta: number): number;
  trimClip(clipId: ClipId, boundary: 'left' | 'right', delta: number): void;
  splitClip(clipId: ClipId, at: number): void; // seconds; the left half keeps clipId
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
  readonly takeTrackIds: ReadonlySet<TrackId>; // the tracks of every added take, starting and being saved included: cannot be removed

  // history
  readonly undoLimit: number; // the undoLimit it was made with (default 100)
  readonly canUndo: boolean; // whether undo() does something now: false while a step that brings back another tempo has to wait for rest
  readonly canRedo: boolean; // the same for redo()
  undo(): void;
  redo(): void;
  clearHistory(): void;
  beginTransaction(): void;
  commitTransaction(): void;
  abortTransaction(): void;
  readonly inTransaction: boolean; // a transaction is open: join it rather than open one

  // loading
  readonly sources: ValueSource<ArrangementSourcesValue>;
  retry(src: ClipSource): void; // start a source whose load failed again
  readonly canPlay: boolean; // the first ready has happened (#1203)
  readonly musicalTime: MusicalTime; // every tempo and time signature: the arrangement owns them; placed in beats
  setMusicalTime(time: MusicalTime, options?: { undoable?: boolean }): void; // { tempos, meters }: replaces both lists; an empty one is 120 bpm or 4/4. No undo step unless undoable. Throws for what cannot be played
  holdFirstReady(): () => void; // keep the first ready back; call the result to let it go
}

interface MixerChangeOptions {
  /** Changes with the same id, one after another, are one undo step. */
  gesture?: string;
  /** Not an undo step: the value is written into every saved state as well. */
  undoable?: false;
}

interface ArrangementSourceState {
  status: 'pending' | 'loaded' | 'failed';
  error?: Error; // when failed
}

interface ArrangementSourcesValue {
  sources: ReadonlyMap<ClipSource, ArrangementSourceState>;
  pendingCount: number;
  failedCount: number;
  isLoading: boolean; // true while a source is pending
  canPlay: boolean; // false until the first ready, then true for good (#1203)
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

function attachDecodeContext(
  arrangement: Arrangement,
  getContext: () => Promise<BaseAudioContext>
): () => void; // returns the function that detaches
```

`ArrangementTrack`, `LoadingClip`, `ClipSource` (`string | Blob`), `ValueSource` and `isLoadingClip` come from `@waveform-playlist/core`.

### PlayoutAdapter

The interface an audio backend implements to plug into the engine:

```typescript
interface PlayoutAdapter {
  readonly audioContext: AudioContext;

  // Resumes the audio context. Call core's askToStart(audioContext) right before resume():
  // it throws when the browser does not let audio start, where resume() would stay pending
  init(): Promise<void>;
  // PlayoutTrack (core): a ClipTrack without the view fields of TRACK_VIEW_FIELDS (name,
  // color, height, renderMode, spectrogramConfig, spectrogramColorMap, timebase); a change of those
  // alone makes no adapter call. Read the tracks, never write to them. Loaded clips only
  setTracks(tracks: readonly PlayoutTrack[]): void;
  addTrack?(track: PlayoutTrack): void;
  removeTrack?(trackId: TrackId): void;
  updateTrack?(trackId: TrackId, track: PlayoutTrack): void;

  play(startTime: number, endTime?: number): void;
  // Optional. Moves the end of the play that runs, or takes it away, starting nothing again: no gap,
  // no count-in. At or before the position it ends the play. Without it the engine stops the
  // adapter and plays it again from the position that is heard, which is a gap, and a count-in.
  setPlayEnd?(endTime?: number): void;
  // Optional. true before the play of a take, false once the last take has ended: for a count-in that is
  // for recording only.
  setRecording?(recording: boolean): void;
  // Optional. Called once when a play reaches its end by itself, where the end is then.
  onPlaybackEnded?(callback: (() => void) | null): void;
  pause(): void;
  stop(): void;
  seek(time: number): void; // while playing: the audio has to go on from there (engine.seek() calls nothing else), with no end and no count-in
  getCurrentTime(): number;
  isPlaying(): boolean;

  setMasterVolume(volume: number): void;
  setTrackVolume(trackId: TrackId, volume: number): void;
  setTrackMute(trackId: TrackId, muted: boolean): void;
  setTrackSolo(trackId: TrackId, soloed: boolean): void;
  setTrackPan(trackId: TrackId, pan: number): void;
  // Optional. 'auto': from the track's clips (core's trackPanLaw). Without it the engine sends
  // the track again (updateTrack, else setTracks), with the law in track.panLaw.
  setTrackPanLaw?(trackId: TrackId, panLaw: PanLaw): void;
  setLoop(enabled: boolean, start: number, end: number): void;

  // Optional, for an adapter that uses the tempo itself (MIDI notes, a metronome, a transport other code
  // reads): clips and the loop come in seconds, and again when a tempo moves them; a MIDI clip's notes are in
  // beats (core's `timedNotes` gives their seconds). Called when an engine is built,
  // before the tracks, and before each change, placed in beats (quarter notes); an empty list is 120 bpm or 4/4. Throw for
  // what cannot be played: the change is made nowhere. null: the engine has let go of the adapter.
  setMusicalTime?(time: MusicalTime | null): void;

  dispose(): void;

  // Optional, in seconds. How far ahead of its context's clock the position runs (Tone.js 0.1)
  readonly lookAhead?: number;
  // Optional, in seconds. What the app gave: the output's latency, for the playhead and for takes, and
  // the round trip (output and input), for takes alone. undefined: the browser's figure counts
  readonly outputLatency?: number | undefined;
  readonly roundTripLatency?: number | undefined;
  // Optional, in seconds. The browser's figure, for an adapter whose audioContext does not report outputLatency
  readonly contextOutputLatency?: number | undefined;

  // Optional. The MIDI of a track for an export, with the voices that play it now (null: no notes): asked once
  // per MIDI track when the export starts, also during playback. MidiRender: { endTime, render(window) }, the
  // notes as an AudioBuffer before effects, volume, pan and mute. Without it exports leave MIDI out, with a warning.
  prepareMidiRender?(track: PlayoutTrack): MidiRender | null;
}
```

Implement this against your own audio backend to use the engine outside Tone.js or native Web Audio — everything else (undo/redo, clip constraints, timeline state) works the same headless or adapted.

### Pure operations

`src/operations` exports framework-free helper functions the engine itself is built on — `constrainClipDrag`, `constrainBoundaryTrim`, `timesAfterMove` and `timesAfterTrim` (where the clip is after an allowed move or trim), `trackClipSpans` (what a move or a trim collides with, clips still loading included), `splitClip`, `canSplitAt`, `calculateDuration`, `findClosestZoomIndex`, and more (the viewport arithmetic, `calculateViewportBounds` and `getVisibleChunkIndices`, is in `@waveform-playlist/core`) — useful if you need the raw math without the stateful class. `findClipOverlap(clips)` names the first two clips of a list that overlap: an arrangement refuses a track whose clips do. `findAddedClipOverlap(clips, before)` names the first overlap that `before`, the track's clips until now, did not have: an arrangement refuses an edit that adds one.

The drag, trim and split functions take the song's tempo as their last argument, `songTempoOf(arrangement)`: a MIDI clip is judged in beats, since its length in seconds depends on where it is. `midiClipAt(clip, tempo)` gives a MIDI clip without times the ones it will have in the song. `playStateChanged(arrangement)` is for who plays an arrangement: call it when a play begins, waits or ends, so that `canUndo` is read again.

## Examples & Documentation

- [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/)

## License

MIT
