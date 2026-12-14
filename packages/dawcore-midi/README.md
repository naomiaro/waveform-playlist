# @dawcore/midi

Framework-agnostic MIDI file parsing, and loading a `.mid` file as waveform-playlist tracks. No React, no DOM, no Lit — plain functions built on `@tonejs/midi`.

Used by `@dawcore/components` (the Lit web component layer, via `editor.loadMidi()`) and by React apps on `@waveform-playlist/browser` (`loadMidiTracks`, whose tracks go into the arrangement). It replaces `@waveform-playlist/midi`, which is no longer published: the names are the same, only the import changes.

## Installation

```bash
npm install @dawcore/midi
```

No peer dependencies; `@tonejs/midi` and `@waveform-playlist/core` are regular dependencies. `@dawcore/components` declares this package as an _optional_ peer dependency — add it to your own dependencies to enable `editor.loadMidi()` (it's dynamic-imported on first call, so non-MIDI users ship zero parser bytes).

## Quick Start

```typescript
import { parseMidiUrl, parseMidiFile } from '@dawcore/midi';

// Fetch and parse a .mid URL (optional AbortSignal for cancellation)
const midi = await parseMidiUrl('/media/song.mid');
// midi: { tracks, duration, name, bpm, timeSignature }

for (const track of midi.tracks) {
  // track: { name, notes, duration, channel, instrument, programNumber }
  console.log(track.name, track.notes.length + ' notes');
}

// Or parse an ArrayBuffer you already have (e.g. from a File input)
const buffer = await file.arrayBuffer();
const parsed = parseMidiFile(buffer, { flatten: true }); // merge all tracks into one
```

Note timings are in seconds, already tempo-adjusted by `@tonejs/midi`. Tracks without notes are filtered out.

## Loading tracks for an arrangement

`loadMidiTracks(src, options)` loads a URL, a `File` or a `Blob` as `ClipTrack[]` with `kind: 'midi'`, one track per MIDI track of the file (one in all with `flatten`). It is a function, not a hook: the app keeps its own loading and error state and adds the tracks to the arrangement that `WebAudioProvider` plays. Every call makes new track and clip ids.

```tsx
import { useEffect, useState } from 'react';
import { loadMidiTracks } from '@dawcore/midi';
import { WebAudioProvider, useCreateArrangement } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

function MidiPlaylist() {
  const createAdapter = useToneAdapter();
  // Starts empty; the MIDI tracks are added once the file has loaded
  const arrangement = useCreateArrangement();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadMidiTracks('/music/song.mid', { signal: controller.signal })
      .then((tracks) => {
        if (arrangement.getTracks().length === 0) {
          // What the app adds is not an undo step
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

  // Rendered once the tracks are in: the playlist's first ready is the arrangement's
  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      {/* your UI */}
    </WebAudioProvider>
  );
}
```

The clips' times are seconds, so no sample rate is passed and the tracks play on any hardware. Playing the notes (piano roll, SoundFont or PolySynth) is `@waveform-playlist/browser` with `@waveform-playlist/playout`; see the MIDI guide.

## API

- `parseMidiFile(data: ArrayBuffer, options?)` — parse MIDI data into `ParsedMidi`
- `parseMidiUrl(url: string, options?: ParseMidiUrlOptions)` — fetch and parse a `.mid` URL; the options are the parse's `flatten` and the fetch's `signal` and `stallTimeout` (core's `fetchArrayBuffer`)
- Options: `{ flatten?: boolean }` — merge all MIDI tracks into a single track
- `loadMidiTracks(src: string | File | Blob, options?: LoadMidiTracksOptions)` — a file as `kind: 'midi'` tracks:

```typescript
interface LoadMidiTracksOptions {
  flatten?: boolean; // merge all tracks in the file into one ClipTrack (default false)
  start?: number; // clip position on timeline, in seconds, 0 or more (default 0)
  duration?: number; // clip duration in seconds, above 0 (default: end of the track's last note)
  // a number that is not finite rejects with a TypeError, one out of range with a RangeError,
  // before anything is fetched or read; a null start or duration was not given
  name?: string; // names the track and its clip when the file yields exactly one track
  signal?: AbortSignal; // an aborted signal rejects with the signal's reason
  stallTimeout?: number; // a URL: ms the fetch may go without receiving data (default 30000; Infinity: no limit)
}
```

- Types: `ParsedMidi`, `ParsedMidiTrack`, `ParseMidiOptions`, `ParseMidiUrlOptions`, `LoadMidiTracksOptions`, `MidiLoadOptions`, `MidiLoadResult`. The last two are `editor.loadMidi()`'s (`@dawcore/components`): `MidiLoadOptions` is `{ startTime?, signal?, stallTimeout?, undoable? }` (`undoable: false` adds the tracks with no undo step, for content the page loads itself; left out, the call is one undo step), and `MidiLoadResult.trackIds` holds the ids of the tracks added (no `<daw-track>` element is created)

A URL that receives no data for `stallTimeout` milliseconds (30 seconds by default; no response yet, or no new bytes) rejects with an `Error` whose `name` is `'TimeoutError'`; a download that keeps arriving is never cut off. A URL that does not answer with an OK status rejects with `Failed to fetch <url>: <status>`, with the status text after the code when there is one (`Failed to fetch /missing.mid: 404 Not Found`) and the URL without its query string or credentials; a network failure or a refused cross-origin request with an `Error` whose message is `Failed to fetch <url>` (not `fetch`'s bare `TypeError`); data that is not a MIDI file rejects with `parseMidiFile: invalid or corrupt MIDI data (<n> bytes): …`.

`parseMidiUrl` takes the signal in its options. A signal passed where the options go, `parseMidiUrl(url, signal)`, rejects with a `TypeError` that names the new shape, and `null` options are options not given. A third argument is ignored: the old `parseMidiUrl(url, options, signal)` loads, but its signal does not abort the fetch. That is the call of an older `@dawcore/components` (0.0.39 and the prereleases before this one), which calls `parseMidiUrl(url, undefined, signal)`, loads MIDI URLs with this `@dawcore/midi` under the default 30-second stall limit. Its abort of `loadMidi(url)` still rejects with the abort and adds no tracks once the fetch ends, but it no longer cancels the fetch, so a fetch that hangs rejects at 30 seconds with the `TimeoutError`. Upgrade `@dawcore/components` to cancel the fetch on an abort, and to set a `stallTimeout` other than 30 seconds. `loadMidiTracks(src, signal)` rejects with the same `TypeError`.

Coming from `@waveform-playlist/midi`: change the import. Its `useMidiTracks` hook (13.x) was removed; the [upgrade guide](https://naomiaro.github.io/waveform-playlist/docs/react/upgrading) has the replacement for each of its options.

## Examples & Documentation

- [`examples/dawcore-tone/midi-load.html`](https://github.com/naomiaro/waveform-playlist/blob/main/examples/dawcore-tone/midi-load.html) — loading a `.mid` file (URL or file input) into `<daw-editor>` via `editor.loadMidi()`, with cancellation (`pnpm example:dawcore-tone`)
- [MIDI guide](https://naomiaro.github.io/waveform-playlist/docs/react/guides/midi) — covers both the React (`loadMidiTracks`) and Web Components (`editor.loadMidi()`) paths, which both use this package
- [MIDI example](https://naomiaro.github.io/waveform-playlist/examples/midi)

## License

MIT
