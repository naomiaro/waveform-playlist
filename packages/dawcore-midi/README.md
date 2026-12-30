# @dawcore/midi

Framework-agnostic MIDI file parsing, and loading a `.mid` file as waveform-playlist tracks. No React, no DOM, no Lit — plain functions built on `@tonejs/midi`.

Used by `@dawcore/components` (the Lit web component layer, via `editor.loadMidi()`, `<daw-midi-file>` and `<daw-midi-clip src>`) and by React apps on `@waveform-playlist/browser` (`loadMidiTracks` and `addMidiTracks`, which adds what was loaded to the arrangement). It replaces `@waveform-playlist/midi`, which is no longer published.

## Installation

```bash
npm install @dawcore/midi
```

No peer dependencies; `@tonejs/midi` and `@waveform-playlist/core` are regular dependencies. `@dawcore/components` declares this package as an _optional_ peer dependency — add it to your own dependencies to enable `editor.loadMidi()`, `<daw-midi-file>` and `<daw-midi-clip src>` (it's dynamic-imported on first use, so non-MIDI users ship zero parser bytes).

## Quick Start

```typescript
import { parseMidiUrl, parseMidiFile } from '@dawcore/midi';

// Fetch and parse a .mid URL (optional AbortSignal for cancellation)
const midi = await parseMidiUrl('/media/song.mid');
// midi: { tracks, durationBeats, name, musicalTime }

for (const track of midi.tracks) {
  // track: { name, notes, durationBeats, channel, instrument, programNumber }
  console.log(track.name, track.notes.length + ' notes');
}

// Or parse an ArrayBuffer you already have (e.g. from a File input)
const buffer = await file.arrayBuffer();
const parsed = parseMidiFile(buffer, { flatten: true }); // merge all tracks into one
```

Notes are in quarter notes from the beginning of the file: `{ midi, name, startBeat, durationBeats, velocity, channel }`. How long they sound follows from the song's tempo. `musicalTime` holds every tempo and time signature of the file, in quarter notes too (`{ tempos: [{ beat, bpm }], meters: [{ beat, numerator, denominator }] }`); a list is empty when the file has none, a tempo that is not from 1 to 1000 bpm is left out with a warning, and so are time signatures a song cannot count in. Tracks without notes are filtered out.

## Loading tracks for an arrangement

`loadMidiTracks(src, options)` loads a URL, a `File` or a `Blob` and resolves to `{ tracks, musicalTime, durationBeats, name }`: one track with `kind: 'midi'` per MIDI track of the file (one in all with `flatten`), and the file's tempos and time signatures. `addMidiTracks(arrangement, loaded)` adds it to the arrangement that `WebAudioProvider` plays. They are functions, not hooks: the app keeps its own loading and error state. Every load makes new track and clip ids.

```tsx
import { useEffect, useState } from 'react';
import { addMidiTracks, loadMidiTracks } from '@dawcore/midi';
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
      .then((midi) => {
        if (arrangement.getTracks().length === 0) {
          // The app's own content: no undo steps
          addMidiTracks(arrangement, midi, { undoable: false });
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

A song with no tracks takes the tempos and the time signatures of the file, each only if it has set none: a song set to 90 bpm stays at 90 and takes a 7/8. A song with tracks keeps its own. The notes follow the song's tempo: a file made at 90 bpm plays at 120 in a song at 120. The option `musicalTime: 'replace'` takes both in any song (120 bpm or 4/4 where the file has none), `'region'` only where the file plays, up to the end of the bar its last note ends in, `'keep'` neither; the default is `'ifUnset'`. Left out, a console warning says so when the file sets a tempo where a song with tracks has another; `'ifUnset'` or `'keep'` leaves the warning out.

Without `{ undoable: false }`, as for a file the user drops, `addMidiTracks` makes one undo step for the tracks and, before it, one for the tempos when the song takes them: the first undo takes the tracks out, also while the song plays, and the next one, at rest, brings back the tempos. When a track or the tempos are refused, the arrangement is as before and the error is thrown; a song that would take another tempo than it has refuses it while something plays. In a transaction the app has begun, both go into its steps.

Notes are in quarter notes, so no sample rate is passed and the tracks play on any hardware. Playing the notes (piano roll, SoundFont or PolySynth) is `@waveform-playlist/browser` with `@waveform-playlist/playout`; see the MIDI guide.

## API

- `parseMidiFile(data: ArrayBuffer, options?)` — parse MIDI data into `ParsedMidi`
- `parseMidiUrl(url: string, options?: ParseMidiUrlOptions)` — fetch and parse a `.mid` URL; the options are the parse's `flatten` and the fetch's `signal` and `stallTimeout` (core's `fetchArrayBuffer`)
- Options: `{ flatten?: boolean }` — merge all MIDI tracks into a single track
- `addMidiTracks(arrangement, loaded, options?: { undoable?: boolean; musicalTime?: 'ifUnset' | 'replace' | 'region' | 'keep' })` — add what `loadMidiTracks` loaded, all or nothing
- `takeMidiTempos(arrangement, loaded, options?)` — give the song the file's tempos and time signatures, as `options.musicalTime` says; returns `false` when the song keeps its own; always `true` for `'replace'`. The options are those of `addMidiTracks`. `addMidiTracks`, `editor.loadMidi()` and `<daw-midi-file>` use it
- `loadMidiSource(src, { signal, stallTimeout? })` — the `loadMidiSource` option of `createArrangement()` and `useCreateArrangement()`, for clips that name a file: `{ kind: 'midi', id, src, midiTrack }` on a MIDI track plays one of its tracks, counted from 0 as `loadMidiTracks` lists them
- `loadMidiTracks(src: string | File | Blob, options?: LoadMidiTracksOptions): Promise<LoadedMidi>` — a file as `kind: 'midi'` tracks, with its tempos:

```typescript
interface LoadMidiTracksOptions {
  flatten?: boolean; // merge all tracks in the file into one track (default false)
  start?: number; // clip position on timeline, in seconds, 0 or more (default 0)
  duration?: number; // clip duration in seconds, above 0 (default: end of the track's last note, at the song's tempo)
  // a number that is not finite rejects with a TypeError, one out of range with a RangeError,
  // before anything is fetched or read; a null start or duration was not given
  name?: string; // names the track and its clip when the file yields exactly one track
  signal?: AbortSignal; // an aborted signal rejects with the signal's reason
  stallTimeout?: number; // a URL: ms the fetch may go without receiving data (default 30000; Infinity: no limit)
}
```

- Types: `ParsedMidi`, `ParsedMidiTrack`, `ParseMidiOptions`, `ParseMidiUrlOptions`, `LoadMidiTracksOptions`, `LoadedMidi`, `AddMidiTracksOptions`, `MidiMusicalTimeChoice` (`'ifUnset' | 'replace' | 'region' | 'keep'`), `MidiArrangement` (what `addMidiTracks` uses of an arrangement), `LoadMidiSourceContext` (the second argument of `loadMidiSource`), `MidiLoadOptions`, `MidiLoadResult`. The last two are `editor.loadMidi()`'s (`@dawcore/components`): `MidiLoadOptions` is `{ startTime?, signal?, stallTimeout?, undoable?, musicalTime? }` (`undoable: false` adds the tracks and the tempos with no undo step, for content the page loads itself; left out, the tracks are one undo step and the tempos, when the song takes them, one before it), and `MidiLoadResult` is `{ trackIds, musicalTime, durationBeats, name }`, where `trackIds` holds the ids of the tracks added (no `<daw-track>` element is created)

A URL that receives no data for `stallTimeout` milliseconds (30 seconds by default; no response yet, or no new bytes) rejects with an `Error` whose `name` is `'TimeoutError'`; a download that keeps arriving is never cut off. A URL that does not answer with an OK status rejects with `Failed to fetch <url>: <status>`, with the status text after the code when there is one (`Failed to fetch /missing.mid: 404 Not Found`) and the URL without its query string or credentials; a network failure or a refused cross-origin request with an `Error` whose message is `Failed to fetch <url>` (not `fetch`'s bare `TypeError`); data that is not a MIDI file rejects with `parseMidiFile: invalid or corrupt MIDI data (<n> bytes): …`.

`parseMidiUrl` takes the signal in its options. A signal passed where the options go, `parseMidiUrl(url, signal)`, rejects with a `TypeError` that names the new shape, and `null` options are options not given. A third argument is ignored: the old `parseMidiUrl(url, options, signal)` loads, but its signal does not abort the fetch. `@dawcore/components` 0.0.40 and earlier read notes in seconds (0.0.39 also passes its signal third), so they do not work with this version: upgrade the two together. `loadMidiTracks(src, signal)` rejects with the same `TypeError`.

Coming from `@waveform-playlist/midi`: change the import, and read `loadMidiTracks`'s result as `{ tracks, musicalTime, durationBeats, name }`, with notes in quarter notes. Its `useMidiTracks` hook (13.x) was removed; the [upgrade guide](https://naomiaro.github.io/waveform-playlist/docs/react/upgrading) has the replacement for each of its options.

## Examples & Documentation

- [`examples/dawcore-tone/midi-load.html`](https://github.com/naomiaro/waveform-playlist/blob/main/examples/dawcore-tone/midi-load.html) — loading a `.mid` file (URL or file input) into `<daw-editor>` via `editor.loadMidi()`, with cancellation (`pnpm example:dawcore-tone`)
- [MIDI guide](https://naomiaro.github.io/waveform-playlist/docs/react/guides/midi) — covers both the React (`loadMidiTracks`, `addMidiTracks`) and Web Components (`editor.loadMidi()`, `<daw-midi-file>`, `<daw-midi-clip src>`) paths, which both use this package
- [MIDI example](https://naomiaro.github.io/waveform-playlist/examples/midi)

## License

MIT
