---
sidebar_position: 10
description: 'Load MIDI files for piano roll visualization with SoundFont or synthesized playback'
---

# MIDI Playback

Waveform Playlist supports MIDI file loading and playback in two flavors:

- **React** — the `@dawcore/midi` package provides `loadMidiTracks`, which loads a `.mid` file as tracks with its tempos, and `addMidiTracks`, which adds them to the arrangement of `WebAudioProvider`.
- **Web Components** — `<daw-editor>` from `@dawcore/components` exposes an `editor.loadMidi(source, options)` method, backed by the optional `@dawcore/midi` peer dep.

Both paths use the framework-agnostic `@dawcore/midi`: a React app calls its `loadMidiTracks`, and `editor.loadMidi()` imports it on first use. MIDI tracks render as piano roll visualizations and play back using SoundFont samples or Tone.js PolySynth synthesis.

## React

### Installation

```bash
npm install @dawcore/midi
```

`@tonejs/midi` is a regular dependency of `@dawcore/midi` and is installed with it. MIDI is a package of its own so users who only need audio don't pay the bundle cost (~8-12 KB gzipped).

### Basic Usage

Load the `.mid` file with `loadMidiTracks`, add it to the arrangement with `addMidiTracks`, and render the provider once they are in:

```tsx
import { useEffect, useState } from 'react';
import { addMidiTracks, loadMidiTracks } from '@dawcore/midi';
import { PlayPauseButton, StopButton } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

function MidiPlayer() {
  const createAdapter = useToneAdapter();
  // Starts empty: the MIDI tracks are added once the file has loaded
  const arrangement = useCreateArrangement();
  const [status, setStatus] = useState<'loading' | 'loaded' | string>('loading');

  useEffect(() => {
    const controller = new AbortController();
    loadMidiTracks('/music/song.mid', { signal: controller.signal })
      .then((loaded) => {
        // An effect run again (StrictMode, Fast Refresh) must not add them twice
        if (arrangement.getTracks().length === 0) {
          // No undo steps: no Undo takes the loaded file out
          addMidiTracks(arrangement, loaded, { undoable: false });
        }
        setStatus('loaded');
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setStatus(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [arrangement]);

  if (status === 'loading') return <div>Loading MIDI...</div>;
  if (status !== 'loaded') return <div>Error: {status}</div>;

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <PlayPauseButton /> <StopButton />
      <Waveform />
    </WebAudioProvider>
  );
}
```

The provider is rendered after the tracks are in because the playlist's [ready](/docs/react/guides/loading-audio#ready) is the arrangement's first and waits only for the files its clips name, which a call of `loadMidiTracks` is not: a provider mounted over the empty arrangement would be ready at once (or hold it with `arrangement.holdFirstReady()` while the file loads). For a `.mid` file the user drops later, call `addMidiTracks(arrangement, await loadMidiTracks(file))`: without `{ undoable: false }` an Undo takes it out again.

`loadMidiTracks` takes no sample rate: notes are in quarter notes, which mean the same on every `AudioContext`.

A single `.mid` file typically produces several tracks — one per MIDI track of the file (e.g., Piano, Bass, Drums).

### loadMidiTracks

`loadMidiTracks` is a plain function: it takes a URL, a `File` or a `Blob` and resolves to what the file holds, with no React state. The options are optional.

```tsx
import { addMidiTracks, loadMidiTracks } from '@dawcore/midi';

const controller = new AbortController();
const loaded = await loadMidiTracks(file, { signal: controller.signal });
addMidiTracks(arrangement, loaded);
```

| Field           | What it is                                                                      |
| --------------- | ------------------------------------------------------------------------------- |
| `tracks`        | One track per MIDI track that has notes (`kind: 'midi'`, new ids on every call) |
| `musicalTime`   | Every tempo and time signature of the file                                      |
| `durationBeats` | Where the last note of the file ends, in quarter notes from its beginning       |
| `name`          | The name in the file's header, or an empty string                               |

The other options are `flatten` (merge all MIDI tracks of the file into one), `start` (seconds, 0 or more: where the clips start) and `duration` (seconds, above 0), and `name`, which names the track and its clip only when the file yields exactly one track (several tracks keep their own MIDI names). A `start` or `duration` outside its range rejects before anything is fetched or read: a `TypeError` for a value that is not a finite number (a numeric string such as `'2'` included), a `RangeError` for a number out of range; `undefined` and `null` are a `start` or `duration` that was not given. An aborted `signal` rejects with the signal's reason. A URL that receives no data for 30 seconds (no response yet, or no new bytes) rejects with an `Error` whose `name` is `'TimeoutError'`; `stallTimeout` sets that time in milliseconds (`Infinity` for no limit), and a download that keeps arriving is never cut off. A URL that does not answer with an OK status rejects with `Failed to fetch <url>: <status>`, with the status text after the code when there is one (`Failed to fetch /missing.mid: 404 Not Found`) and the URL without its query string or credentials, and data that is not a MIDI file rejects with `parseMidiFile: invalid or corrupt MIDI data (<n> bytes): …`.

### Tempos and Undo

`addMidiTracks(arrangement, loaded, options)` adds the tracks. The option `musicalTime` says whether the song takes the tempos and time signatures of the file:

| `musicalTime`         | What the song takes                                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'ifUnset'` (default) | A song with no tracks takes those it has not set, the tempos and the time signatures each on their own: one set to 90 bpm stays at 90 and takes a 7/8. A song with tracks keeps its own |
| `'replace'`           | Any song takes both, in place of its own: 120 bpm or 4/4 where the file has none                                                                                                        |
| `'region'`            | Any song takes both only where the file plays, up to the end of the bar its last note ends in. Its own tempo and time signature come back there                                         |
| `'keep'`              | None                                                                                                                                                                                    |

The notes follow the song's tempo either way: they are in quarter notes, so a file made at 90 bpm plays at 120 in a song at 120. With no `musicalTime` in the options, a console warning says so when the file sets a tempo where a song with tracks has another (time signatures are not compared). Beside a recording of the same piece, pass `'replace'`; for a file that is one part of a longer song, `'region'`; pass `'ifUnset'` or `'keep'` to keep the song's tempo without the warning. `loaded.musicalTime` counts from the beginning of the file, whatever the `start`; `addMidiTracks` moves the changes to where the notes are.

With `'region'`, a file at 90 bpm loaded with `start: 8` into a song at 120 plays at 90 from bar 5 on, and the song is at 120 again from the bar line after its last note:

```ts
const bridge = await loadMidiTracks('/bridge.mid', { start: 8 });
addMidiTracks(arrangement, bridge, { musicalTime: 'region' });
```

- **With a `duration`** that makes the clips shorter than the notes, the stretch ends in the bar the clips end in.
- **What comes after the file** on a track in beats, MIDI clips included, keeps its beat, so it moves in time. A clip on a track in seconds stays where it is, as at any tempo change.
- **Time signatures** are taken along when the file starts on a bar line of the song and the song's later time signatures still begin on bar lines. Otherwise the song keeps its own, and a console warning says why. After a file in another time signature, the song's bars go on from the end of the stretch.
- **Where two files overlap,** the one added later counts, and after it the song has the tempo it had there before.
- **It is worked out once,** when the file is added: moving or removing its tracks later leaves the tempos where they are.

- **Undo steps:** one for the tracks and, before it, one for the tempos when the song takes them. The first Undo takes the tracks out, also while the song plays. The next one brings back the tempos, and waits until nothing plays. `{ undoable: false }` makes no steps.
- **All or nothing:** when a track or the tempos are refused, the arrangement is as before and the error is thrown. A song that would take another tempo than it has refuses it while something plays.

`useMusicalTime(arrangement)` gives a component the tempos and time signatures the song has now, whoever set them.

### MIDI Tracks

Every track `loadMidiTracks` returns is a MIDI track (`kind: 'midi'`). A track holds one kind of clip: MIDI clips go on MIDI tracks and audio clips on audio tracks, so put a `.mid` part and an audio stem on separate tracks. A MIDI track is always drawn as a piano roll.

If you build a MIDI track yourself, set the kind:

```tsx
import { createTrack } from '@waveform-playlist/core';

const keys = createTrack({ name: 'Keys', kind: 'midi', clips: [midiClip] });
```

The arrangement refuses a track whose clips do not match its kind, and a clip that is still loading without `kind: 'midi'` on a MIDI track. The throw reaches the caller: from the `useCreateArrangement` initializer it is a render error for an error boundary, from `arrangement.addTrack()` it is your handler's exception (see [Where Errors Land](/docs/react/guides/loading-audio#where-errors-land)).

### Pre-Parsed Notes

If you already have note data (e.g., from a custom parser or algorithm), build the clip and the track with `@waveform-playlist/core`. `startBeat` and `durationBeats` are in quarter notes, counted from where the notes of the clip begin; how long they sound follows from the song's tempo:

```tsx
import { createMidiClip, createTrack } from '@waveform-playlist/core';
import { useCreateArrangement } from '@waveform-playlist/browser/web-audio';

// Built in the initializer, not on every render
const arrangement = useCreateArrangement(() => [
  createTrack({
    name: 'Melody',
    kind: 'midi',
    clips: [
      createMidiClip({
        startBeat: 0, // Or `start`, in seconds
        // With no `duration` or `durationBeats`, the clip ends with its last note
        name: 'Melody',
        midiNotes: [
          { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 },
          { midi: 64, name: 'E4', startBeat: 1, durationBeats: 1, velocity: 0.7 },
        ],
      }),
    ],
  }),
]);
```

### Clips That Name a MIDI File

A clip of a MIDI track can name a file, as an audio clip does, and play one of its tracks. The arrangement loads it: the provider's first ready waits for it, and `useArrangementSources` and `arrangement.retry(src)` treat it as an audio source. Give the arrangement the loader:

```tsx
import { createTrack } from '@waveform-playlist/core';
import { loadMidiSource } from '@dawcore/midi';

const arrangement = useCreateArrangement(
  () => [
    {
      ...createTrack({ name: 'Bass', kind: 'midi' }),
      clips: [{ kind: 'midi', id: 'bass', src: '/music/song.mid', midiTrack: 1, startBeat: 4 }],
    },
  ],
  { loadMidiSource }
);
```

`midiTrack` counts from 0 the tracks that have notes, in the order `loadMidiTracks` gives them. Left out, the clip plays the first, and when the file has several a console warning lists them. The clip has the `start` / `duration` / `offset` of any clip, in seconds or in beats (`startBeat`…); without a length it ends with its last note. The song keeps its own tempo: for a whole file with its tempos, use `loadMidiTracks` and `addMidiTracks`.

### Flatten Mode

By default, each MIDI track of the file becomes a separate track. Use `flatten: true` to merge them into one:

```tsx
const loaded = await loadMidiTracks('/music/song.mid', { flatten: true });
```

### SoundFont Playback

For realistic instrument sounds, load a SoundFont file and pass the cache to `useToneAdapter`, the `createAdapter` of the provider:

```tsx
import { SoundFontCache } from '@waveform-playlist/playout';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

// Load the SoundFont (do this once, e.g., in a hook or effect).
// fromUrl resolves only after the file is fetched and parsed.
const cache = await SoundFontCache.fromUrl('/soundfonts/piano.sf2');

// Pass it to the adapter — MIDI tracks automatically use the SoundFont samples
const createAdapter = useToneAdapter({ soundFontCache: cache });

<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <Waveform />
</WebAudioProvider>;
```

Without a `soundFontCache` option, MIDI tracks fall back to Tone.js PolySynth synthesis. SoundFont playback uses the `midiProgram` field on each clip to select the correct instrument samples.

`fromUrl(url, { context, signal, stallTimeout })` and `cache.load(url, { signal, stallTimeout })` reject when the file cannot be read: an `Error` whose `name` is `'TimeoutError'` when it receives no data for 30 seconds (`stallTimeout` changes the time, `Infinity` for no limit), `Failed to fetch <url>: <status>` for a response that is not ok, an `Error` whose message is `Failed to fetch <url>` for a network failure or a refused cross-origin request (not `fetch`'s bare `TypeError`), `Failed to parse SoundFont <url>: …` for a file that is not a SoundFont, and the signal's reason on an abort. A signal passed as `load`'s second argument, `load(url, signal)`, rejects with a `TypeError`: it goes in the options. A `load` that fails keeps the font the cache had.

#### Loading the SoundFont late

The SoundFont decision is made per-track when tracks are set up. If the `.sf2`
file finishes downloading _after_ the playlist mounted, just pass the cache to
`useToneAdapter` when it's ready — the hook tells it to the live adapter,
which upgrades MIDI tracks from PolySynth to samples in place (no new engine is built):

```tsx
const [cache, setCache] = useState<SoundFontCache | undefined>(undefined);

useEffect(() => {
  SoundFontCache.fromUrl('/media/soundfont/A320U.sf2')
    .then(setCache)
    .catch((err) => {
      console.error('SoundFont failed to load — MIDI stays on PolySynth:', err);
    });
}, []);

const createAdapter = useToneAdapter({ soundFontCache: cache });

<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <Waveform />
</WebAudioProvider>;
```

With `fromUrl` an unloaded cache never reaches your state. The hook reacts to the
option's reference changing — passing the cache eagerly and calling `load()` on
the same object later won't re-trigger the upgrade (you'd see a
`"SoundFont not loaded"` console warning instead).

For non-React consumers (e.g. `<daw-editor>` web components), the same
capability is `adapter.setSoundFontCache(cache)` on the adapter returned by
`createToneAdapter()`.

### Exporting MIDI to WAV

`useExportWav()` and `ExportWavButton` render MIDI tracks with the voices that play them. Give the SoundFont to `useToneAdapter` and nothing else: the provider's adapter renders the notes for the export, also when the button is your own.

```tsx
import { useMixer, useTimeline } from '@waveform-playlist/browser/web-audio';
import { useExportWav } from '@waveform-playlist/browser/tone';

function MyExportButton() {
  const { tracks, isReady } = useTimeline();
  const { trackStates } = useMixer();
  const { exportWav, isExporting } = useExportWav();

  return (
    <button disabled={!isReady || isExporting} onClick={() => exportWav(tracks, trackStates)}>
      Export
    </button>
  );
}
```

The file runs on after the last clip until its last note has faded out. `<daw-editor>`'s `exportAudio()` renders MIDI tracks in the same way, on the adapter from `createToneAdapter()`. An adapter of your own renders MIDI for both editors when it has [`prepareMidiRender()`](/docs/framework-agnostic/engine#playoutadapter); without it MIDI tracks are left out of the file, with a warning for each.

### Mixing MIDI and Audio Tracks

MIDI and audio tracks can be played together: they are tracks of one arrangement. Declare the audio in the initializer and add the MIDI tracks once they have loaded. The song has a track by then, so it keeps its own tempo. `musicalTime: 'keep'` says that this is meant; `'replace'` takes the tempos of the file, for a recording of the same piece, and `'region'` takes them only where the file plays. With none of these, a console warning says so when the file sets another tempo:

```tsx
import { useEffect, useState } from 'react';
import { addMidiTracks, loadMidiTracks } from '@dawcore/midi';
import { useCreateArrangement } from '@waveform-playlist/browser/web-audio';
import { audioTrack } from '@waveform-playlist/core';

function useMixedArrangement() {
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }),
  ]);
  // Shown by the page: the MIDI file could not be loaded (the audio plays on)
  const [midiError, setMidiError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadMidiTracks('/music/song.mid', { signal: controller.signal })
      .then((loaded) =>
        addMidiTracks(arrangement, loaded, { undoable: false, musicalTime: 'keep' })
      )
      .catch((err: unknown) => {
        // An abort (unmount, StrictMode's first run) is not an error
        if (!controller.signal.aborted)
          setMidiError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [arrangement]);

  return { arrangement, midiError };
}
```

Here the MIDI tracks may arrive after the playlist's first ready (which waits for the vocals); they are added to the playing arrangement as they come. To have them in before the provider mounts, load them first as in [Basic Usage](#basic-usage).

## Web Components

In the page, `<daw-midi-file src="/music/song.mid">` inside a `<daw-editor>` adds every track of a file, and `<daw-midi-clip src="/music/song.mid" midi-track="1">` inside a `<daw-track kind="midi">` plays one of them ([the elements](https://github.com/naomiaro/waveform-playlist/blob/dev/packages/dawcore/COMPONENTS.md#daw-midi-file)).

From a script, call `editor.loadMidi(source, options)`. This adds one track per note-bearing MIDI track (no `<daw-track>` element since #848), each a MIDI track (`kind: 'midi'`), drawn as a piano roll.

### Installation

```bash
npm install @dawcore/components @dawcore/midi
```

`@dawcore/midi` is declared as an optional peer dep on `@dawcore/components` — install it only if you load MIDI files. The editor dynamic-imports it for the first one.

### Basic Usage

```html
<daw-editor id="editor"></daw-editor>

<script type="module">
  import '@dawcore/components';
  import { createToneAdapter } from '@waveform-playlist/playout';

  const editor = document.getElementById('editor');
  editor.adapter = createToneAdapter();

  const result = await editor.loadMidi('/music/song.mid');
  console.log('Loaded', result.trackIds.length, 'tracks of', result.name);
</script>
```

An editor with no tracks takes the tempos and time signatures of the file that it has not set (`bpm`, `timeSignature` and `meterEntries` set them, also to 120 and 4/4). The option `musicalTime` changes that, as [for `addMidiTracks`](#tempos-and-undo), the warning included, and the notes follow the tempo of the editor. When the editor would take another tempo than it has while something plays, the call rejects and adds nothing: call `editor.stop()` first, or load the file before the user can press Play.

### API

```typescript
editor.loadMidi(source: string | File, options?: MidiLoadOptions): Promise<MidiLoadResult>;

interface MidiLoadOptions {
  startTime?: number;       // Timeline position in seconds (default 0)
  signal?: AbortSignal;     // Cancels the fetch, the parse and the tracks waiting to enter — see "AbortSignal Scope" below
  stallTimeout?: number;    // A URL: ms the fetch may go without receiving data (default 30000; Infinity: no limit). A File is not timed
  undoable?: boolean;       // Left out: one undo step for all the call's tracks, and one before it for the tempos when the editor takes them (a user's load). false: no step, for content the page loads itself
  musicalTime?: 'ifUnset' | 'replace' | 'region' | 'keep'; // Whether the editor takes the tempos and time signatures of the file (default 'ifUnset')
}

interface MidiLoadResult {
  readonly trackIds: readonly TrackId[]; // The ids of the tracks added (no <daw-track> element is created), in MIDI track order
  readonly musicalTime: MusicalTime; // The tempos and time signatures of the file
  readonly durationBeats: number; // Where its last note ends, in quarter notes; 0 for a file with none
  readonly name: string;
}
```

### File-Picker Loading

`source` accepts either a URL string or a `File` object — same return shape:

```html
<input id="picker" type="file" accept=".mid,.midi" />
<script type="module">
  document.getElementById('picker').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) await editor.loadMidi(file);
  });
</script>
```

### Cleanup-on-Failure

If any per-track creation fails, every track the call added is removed (`addTrack` creates no `<daw-track>` element since #848; a track whose `addTrack` rejected never entered). The tempos the editor took from the file go back too. No orphan tracks are left on partial failure. A call's tracks enter as one undo step, and the removals make none, so that step then changes nothing and is dropped: the tracks and the undo steps are as they were before the call (a Redo list the step cleared stays cleared). `options.signal` cancels the call (the fetch, the parse and the tracks waiting to enter) the same way, rejecting with the signal's `reason`.

### AbortSignal Scope

`options.signal` cancels the whole call: the fetch of a URL source, the parse, and the tracks still waiting to enter (`<daw-editor>` combines it with the arrangement it plays, so a swap of `editor.arrangement` cancels it too). The call rejects with the signal's `reason` (a `DOMException` named `AbortError` when `abort()` is called without one), and the tracks it added are taken out with no undo step. Distinguish it from a real failure:

```javascript
try {
  await editor.loadMidi(url, { signal: controller.signal });
} catch (err) {
  if (err.name === 'AbortError') return; // user cancelled — not an error
  console.error('loadMidi failed', err);
}
```

A URL source that receives no data for 30 seconds (no response yet, or no new bytes) fails the call with an `Error` whose `name` is `'TimeoutError'`, and the call adds no tracks. `options.stallTimeout` sets the time in milliseconds (`Infinity` for no limit).

### Install Hint

If `@dawcore/midi` isn't installed, `loadMidi` rejects with a friendly install hint (and `console.warn`s the original module-resolution error so debugging isn't blocked when the failure is something other than "not installed" — broken exports map, 404 chunk, CSP block, etc.).

## Pure Parsing (No React, No DOM)

The `parseMidiFile` function works without React or web components — useful for Node.js scripts, build-time tooling, or non-React apps. It is exported by `@dawcore/midi`, with `loadMidiTracks`.

```typescript
import { parseMidiFile } from '@dawcore/midi';

const response = await fetch('/music/song.mid');
const buffer = await response.arrayBuffer();
const parsed = parseMidiFile(buffer);

console.log(parsed.name); // Song name
console.log(parsed.musicalTime.tempos); // Every tempo, { beat, bpm }; empty: 120 bpm
console.log(parsed.durationBeats); // Where the last note ends, in quarter notes
console.log(parsed.tracks.length); // Number of tracks

for (const track of parsed.tracks) {
  console.log(track.name, track.notes.length, 'notes');
}
```

There's also `parseMidiUrl` for a fetch+parse convenience:

```typescript
import { parseMidiUrl } from '@dawcore/midi';

const parsed = await parseMidiUrl('/music/song.mid');
// Its options: the parse's flatten, the fetch's signal and stallTimeout
const merged = await parseMidiUrl('/music/song.mid', { flatten: true, signal: controller.signal });
```

The fetch fails as `loadMidiTracks`' does: no data for 30 seconds (or `stallTimeout`) rejects with an `Error` whose `name` is `'TimeoutError'`, a response that is not ok with `Failed to fetch <url>: <status>`, and a network failure or a refused cross-origin request with an `Error` whose message is `Failed to fetch <url>` (not `fetch`'s bare `TypeError`). The signal goes in the options: `parseMidiUrl(url, signal)` rejects with a `TypeError`, and a third argument is ignored.

## Track Naming

Track names are derived from the MIDI file content:

- **Channel 9** → "Drums" (GM percussion convention)
- **Program > 0** → Title-cased GM instrument name (e.g., "Electric Bass (Finger)")
- **Program 0** → Track name from the MIDI file, or "Acoustic Grand Piano", or "Channel N"

The `name` option of `loadMidiTracks` names the track and its clip only when the file yields exactly one track (one track with notes — tracks without notes are left out — or `flatten`). A file with several tracks keeps the names above, not prefixed with `name`.
