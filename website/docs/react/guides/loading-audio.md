---
sidebar_position: 1
description: 'Load audio files, AudioBuffers, dropped files and pre-computed waveform data into a Waveform Playlist arrangement'
---

# Loading Audio

The tracks of a multitrack playlist belong to an **arrangement**: the object that owns the tracks and their clips, the mix, the undo history, and the loading of the audio the clips name. You make it with `useCreateArrangement`, give it to `WebAudioProvider`, and change it through its methods. A clip can name its audio (a URL or a file) instead of carrying it; the arrangement fetches and decodes it, and the clip becomes playable when its audio has arrived.

## Basic Loading

Declare the tracks in the initializer of `useCreateArrangement`. `audioTrack()` from `@waveform-playlist/core` builds a track with one clip that names its audio:

```tsx
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function MyEditor() {
  const createAdapter = useToneAdapter();
  // One arrangement per component instance; the initializer runs on the first render only
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/track1.mp3', name: 'Track 1' }),
    audioTrack({ src: '/audio/track2.wav', name: 'Track 2', start: 4 }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <Waveform />
    </WebAudioProvider>
  );
}
```

The playlist is drawn at once, with a row and controls for every track. Nothing is fetched until the provider has its first adapter (the one `createAdapter` returns): the provider then gives the arrangement its `AudioContext` to decode with, and each file is fetched and decoded once. A clip is drawn when its audio has decoded, or before that as a [placeholder](#placeholders-while-audio-loads) when its length is known.

The initializer and the options of `useCreateArrangement` are read once. A later render with other values changes nothing: change the arrangement through its methods (below). Keep the same arrangement for the life of the playlist: a new `arrangement` object passed to the provider mounts everything below it again.

## `audioTrack()` Options

```tsx
interface AudioTrackOptions {
  id?: TrackId; // Track id (any string; default: generated). Must be unique in the arrangement
  clipId?: ClipId; // Id of the clip (any string; default: generated)
  name?: string; // Track name (default: the file name of src without its extension, else 'Untitled')
  src?: ClipSource; // The audio to load: a URL string, a Blob or a File
  audioBuffer?: AudioBuffer; // Audio already in memory: nothing is fetched
  waveformData?: WaveformDataObject; // Pre-computed peaks (BBC audiowaveform)
  start?: number; // Position on the timeline, in seconds (default 0)
  duration?: number; // Clip duration in seconds (default: the rest of the source after offset)
  offset?: number; // Start within the source, in seconds (default 0)
  fadeIn?: Fade;
  fadeOut?: Fade;
  gain?: number; // Clip gain (default 1)
  color?: string; // Waveform color (track and clip)
  volume?: number; // Initial volume 0-1 (default 1)
  muted?: boolean; // Start muted (default false)
  soloed?: boolean; // Start soloed (default false)
  pan?: number; // Pan -1 to 1 (default 0)
  panLaw?: PanLaw; // 'mono' | 'stereo' (default 'auto': the track's first audio decides)
  renderMode?: RenderMode; // 'waveform' | 'spectrogram' | 'both'
  spectrogramConfig?: SpectrogramConfig;
  spectrogramColorMap?: ColorMapValue;
}
```

- With `src` and no `audioBuffer`, the clip is a `LoadingClip`: it names its audio, and the arrangement loads it.
- With `audioBuffer` (with or without `src`), or with `waveformData` and no `src`, the clip is an `AudioClip` built at once.
- With none of the three, `audioTrack()` throws `audioTrack: give src, audioBuffer or waveformData`. A negative or non-finite `start` or `offset`, or a `duration` that is not a positive number, throws too.
- A `duration` that runs past the end of the audio is cut to it, with a console warning.

The mixer fields (`volume`, `muted`, `soloed`, `pan`) are the values a track enters with. After that the arrangement keeps the mix by track id, and you change it with the mixer setters (`useEditorControls().setTrackVolume(trackId, 0.5)`, `arrangement.setTrackVolume(trackId, 0.5)`).

## Several Clips per Track

A track can hold several clips, each naming a part of a file in seconds. Write the clips as `LoadingClip` objects on an `ArrangementTrack`:

```tsx
import { useCreateArrangement } from '@waveform-playlist/browser/web-audio';
import { createTrack, type ArrangementTrack, type LoadingClip } from '@waveform-playlist/core';

const buildTracks = (): ArrangementTrack[] => {
  const clips: LoadingClip[] = [
    { id: 'synth-a', src: '/audio/synth.mp3', start: 0, duration: 4, offset: 0 },
    { id: 'synth-b', src: '/audio/synth.mp3', start: 8, duration: 4, offset: 4 },
  ];
  return [{ ...createTrack({ name: 'Synth' }), clips }];
};

function MultiClipPlaylist() {
  const arrangement = useCreateArrangement(buildTracks);
  // ...
}
```

One URL is one source however many clips name it: it is fetched once, and every clip that names it becomes playable when it has decoded. Give each clip of a track its own `id`. While its audio loads, a clip cannot be moved, trimmed or split; the clips that have loaded can, and a move or a trim of one stops at the loading clip's span: at its start or its end when its length is known (a `duration`, or `waveformData`); when it is not, the loading clip holds its start (one unit of the clip-time grid, a few nanoseconds), which nothing may cover. Clips on a track cannot overlap: when the audio of a clip of unknown length runs into the next clip, the clip ends where the next one starts, with a console warning.

## Adding Tracks at Runtime

Change the arrangement through its methods, from an event handler or an effect. The provider and the engine follow; no engine is rebuilt for a track change:

```tsx
import { useArrangement } from '@waveform-playlist/browser/web-audio';
import { audioTrack } from '@waveform-playlist/core';

// Inside the provider (or call the arrangement you made directly)
function AddFiles() {
  const arrangement = useArrangement();

  const handleFiles = (files: File[]) => {
    const audioFiles = files.filter((file) => file.type.startsWith('audio/'));
    if (audioFiles.length === 0) return;
    // The user's pick is one undo step, however many files it holds
    arrangement.beginTransaction();
    try {
      // A File is a source by identity; the track is named after the file
      for (const file of audioFiles) {
        arrangement.addTrack(audioTrack({ src: file }), { undoable: true });
      }
    } finally {
      arrangement.commitTransaction();
    }
  };

  return (
    <input
      type="file"
      accept="audio/*"
      multiple
      onChange={(e) => handleFiles(Array.from(e.target.files ?? []))}
    />
  );
}
```

What your app adds with `arrangement.addTrack(track)` is not an undo step: it is the page's content, like a project a DAW opens, and no Undo takes it out (it is written into every undo and redo state as well). Pass `{ undoable: true }` when the add is the user's own edit, such as a dropped or picked file or a "new track" button, and add the tracks of one drop inside `beginTransaction()` / `commitTransaction()` so that one Undo takes the whole drop out.

`arrangement.removeTrack(id)` removes a track as an undo step; `arrangement.removeTrack(id, { undoable: false })` removes it for good (no undo brings it back), which suits a dropped file that could not be decoded. `arrangement.setTracks([])` removes every track and clears the undo history.

Make these changes from a handler, an effect or a listener of `arrangement.sources`, **not from inside an `arrangement.subscribe()` listener or an engine `statechange` listener**. Two or more track edits made inside one listener run make the engine send its adapter every track at once (a full `setTracks`), which can interrupt playback. See [Using the Engine Directly](/docs/framework-agnostic/engine#reading).

## Loading State and Retry

`useArrangementSources(arrangement)` returns where each source is:

```typescript
interface ArrangementSourcesValue {
  sources: ReadonlyMap<ClipSource, { status: 'pending' | 'loaded' | 'failed'; error?: Error }>;
  pendingCount: number;
  failedCount: number;
  isLoading: boolean; // true while a source is pending
  canPlay: boolean; // false until the first ready, then true for good (#1203)
}
```

```tsx
import { useArrangement, useArrangementSources } from '@waveform-playlist/browser/web-audio';

function LoadingStatus() {
  const arrangement = useArrangement();
  const { sources, pendingCount, isLoading } = useArrangementSources(arrangement);
  const failed = Array.from(sources).filter(([, state]) => state.status === 'failed');

  return (
    <div>
      {isLoading && <span>Loading {pendingCount} file(s)…</span>}
      {failed.map(([src, state], i) => (
        <span key={i}>
          Error loading audio: {state.error?.message}{' '}
          <button type="button" onClick={() => arrangement.retry(src)}>
            Retry
          </button>
        </span>
      ))}
    </div>
  );
}
```

The hook takes the arrangement as its argument, so it also works above the provider, with the arrangement you made. `arrangement.retry(src)` starts a source whose load failed again, and does nothing for any other source. A failed source also shows as `failed` when its audio loaded but a clip could not be made from it (for example a `gain` of -1); its error says which clip, and `retry` changes nothing for it.

Keep the layout above the editor stable while audio loads, for example by drawing a loading indicator as an overlay that takes no space in the layout: a layout change that moves the editor while a clip is being moved leaves the dragged clip at the vertical position it had when the drag started, until the release (the move itself is committed correctly; issue #858).

Common errors are `Failed to fetch <url>` (a network error or a refused cross-origin request), `Failed to fetch <url>: 404 Not Found` and the browser's own decode error for a format it cannot decode (that one does not name the file). The URL in a message is cut before its query string, and a user name or password in it is left out.

## Placeholders While Audio Loads

A clip whose audio is still loading is not in `useTimeline().tracks` and is not played. What the view draws for it depends on what the clip says about itself:

| The loading clip has             | What is drawn                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `waveformData`                   | A placeholder drawn from those peaks, at its place and length                                                                                                                                                                                                                                                                                                      |
| a `duration` (no `waveformData`) | A placeholder box with no waveform in it, at its place and length, filled with the colour the waveform's bars are drawn in (`waveFillColor`, or `selectedWaveFillColor` on the selected track; `grey` when the theme gives no usable colour); it carries `data-clip-placeholder-body="true"` and is drawn with or without clip headers, on a spectrogram track too |
| only a `src`                     | Nothing, until its audio has loaded (the track's row and controls are there)                                                                                                                                                                                                                                                                                       |

A placeholder is drawn with its body dimmed (theme key `placeholderClipOpacity`, 0.5 by default; the header keeps full opacity), no drag handle and no trim handles; its container carries `data-clip-placeholder="true"`. The box of a placeholder without peaks is `<ClipPlaceholderBody />` from `@waveform-playlist/ui-components`, the clip's first child: the played-portion tint (`waveProgressColor`) and the fade curves of `<WaveformFades />` are drawn over it. Its record is in `useTimeline().peaksDataArray` with `isPlaceholder: true`; there is no clip for it in `tracks`, so look a record up by `clipId`, not by its position in the row.

No placeholder is drawn until the provider has a sample rate: from mount at the provider's `sampleRate` prop when you pass it (a request: when the first adapter's context runs at another rate, placeholders are drawn again at that rate), otherwise once its first adapter exists. If the adapter can never be built (a missing optional peer, a `createAdapter` that throws) and no `sampleRate` prop is given, no placeholder is ever drawn. Pass `sampleRate` if placeholders must appear whatever happens to the engine. A placeholder's position and length are at the provider's sample rate, also when its peaks file was made at another rate.

`duration` in `useTimeline()` counts loaded audio only. The view is drawn wide enough for a placeholder that ends later. A click on such a placeholder past the end of the loaded audio puts the cursor there; Play from there plays on from that position, because the timeline has no end. `seekTo` keeps a finite time past the end of the loaded audio too.

### Immediate Mode (Progressive Loading)

There is no mode to turn on: every playlist loads progressively. The provider draws at once, a clip with a `duration` or `waveformData` shows as a placeholder while its file decodes, and each clip is added to `useTimeline().tracks` as its file arrives. Play starts working at the first [ready](#ready), when no file is still loading. (The removed `useAudioTracks` hook needed `{ immediate: true }` and the provider's `deferEngineRebuild` for this.)

For instant waveforms of large files, give each clip its pre-computed peaks: see [Using Pre-computed Waveforms](#using-pre-computed-waveforms).

## Pre-computed Waveform Data (BBC Peaks)

For large audio files, computing waveforms in the browser can be slow. [BBC audiowaveform](https://github.com/bbc/audiowaveform) is a C++ tool that generates waveform data files that can be loaded instantly.

### Why Use Pre-computed Waveforms?

| Approach       | 10 min file | 1 hour file | 8 hour file |
| -------------- | ----------- | ----------- | ----------- |
| Browser decode | ~5s         | ~30s        | ~4min       |
| BBC Peaks      | ~50ms       | ~50ms       | ~100ms      |

### Generating Waveform Data

Install audiowaveform:

```bash
# macOS
brew install audiowaveform

# Ubuntu/Debian
sudo apt-get install audiowaveform

# From source
git clone https://github.com/bbc/audiowaveform.git
cd audiowaveform
mkdir build && cd build
cmake .. && make && sudo make install
```

Generate waveform data:

```bash
# Generate from Opus (recommended — always 48000 Hz)
audiowaveform -i audio.opus -o audio.dat -z 256 -b 8

# Generate from MP3 or WAV
audiowaveform -i audio.mp3 -o audio.dat -z 256 -b 8

# Generate 16-bit for higher precision
audiowaveform -i audio.opus -o audio.dat -z 256 -b 16
```

The `-z` option sets samples per pixel (zoom level). Lower values = more detail but larger files.

:::caution Sample Rate Matching
Pre-computed peaks embed the source audio's sample rate (e.g., 48000 Hz). The browser's `AudioContext` decodes audio at its **hardware** sample rate — typically 48000 Hz on most systems, but 44100 Hz on some devices.

**If the rates don't match**, both editors draw the pre-computed peaks scaled: each clip's part of them is read at the peaks' own rate and the zoom is scaled by the ratio of the rates, so every sound is drawn at the time it plays. They are drawn at once, before the audio has loaded, and they stay once it has. To replace them with peaks generated from the audio, turn on [`regeneratePeaks`](#replacing-peaks-made-at-another-sample-rate). A 44.1 kHz file at 256 samples per pixel does not reach zoom 256 in a 48 kHz context; what is drawn there is under [Using Pre-computed Waveforms](#using-pre-computed-waveforms). (A clip whose peaks' rate differs from its audio's gets a console warning from `createClipFromSeconds` once its audio is there, given or loaded.) `<daw-editor>` logs a warning that names the file.

**Recommendations:**

- **Serve audio at 48000 Hz** to match most browser AudioContext hardware rates:
  - **Opus** — best compressed option. Always encodes at 48000 Hz (per spec), excellent quality at low bitrates, broad browser support. `ffmpeg -i audio.wav -c:a libopus audio.opus`
  - **WAV at 48000 Hz** — uncompressed, lossless. `ffmpeg -i audio.wav -ar 48000 audio-48k.wav`
  - **FLAC at 48000 Hz** — lossless compression (~50-60% of WAV). `ffmpeg -i audio.wav -ar 48000 audio-48k.flac`
- Generate `.dat` files from your 48000 Hz audio, so that the peaks match the hardware rate and are not scaled
- **Set the `sampleRate`** to get an early warning when the hardware rate doesn't match: `useToneAdapter({ sampleRate })` asks Tone.js for it (with a console warning when the context runs at another rate), and the provider's `sampleRate` prop draws pre-computed peaks from mount:

```tsx
// React
const createAdapter = useToneAdapter({ sampleRate: 48000 });
<WebAudioProvider sampleRate={48000} arrangement={arrangement} createAdapter={createAdapter} />;

// Web Components: the editor's rate is its adapter's AudioContext rate
import { NativePlayoutAdapter } from '@dawcore/transport';

editor.adapter = new NativePlayoutAdapter(new AudioContext({ sampleRate: 48000 }));
```

When the rates match, pre-computed peaks are drawn as they are in the file.
:::

### Replacing Peaks Made at Another Sample Rate

Scaled peaks are as fine as the file and can be off by a fraction of a pixel. When that matters more than the time it takes to read the audio, turn on `regeneratePeaks`, one setting for the whole editor:

```tsx
// React
<WebAudioProvider regeneratePeaks arrangement={arrangement} createAdapter={createAdapter} />
```

```html
<!-- Web Components -->
<daw-editor regenerate-peaks></daw-editor>
```

|                                           | `regeneratePeaks` off (default)                                                                                          | on                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Peaks at another rate, the clip has audio | Drawn scaled                                                                                                             | Drawn scaled until the peaks generated from the audio are ready, then those |
| Peaks at another rate, no audio (yet)     | Drawn scaled                                                                                                             | Drawn scaled                                                                |
| Peaks at the context's rate               | Drawn from the file                                                                                                      | Drawn from the file; nothing is generated for them                          |
| A zoom finer than the peaks reach         | Drawn from the audio; until the peaks generated from it are ready, [the zoom stops](#the-zoom-stops-where-the-peaks-end) | The same                                                                    |

If the generation fails, the scaled peaks stay. It can be switched while the editor is on the page. `MediaElementProvider` has no such option: it plays an `<audio>` element and never holds decoded audio to generate peaks from, and it draws its peaks at their own rate, so there is nothing to scale.

Peaks that cover less than their clip fill only their own part of it, in both editors, and the rest of the clip is empty.

### The Zoom Stops Where the Peaks End

Peaks can be drawn coarser than they are in the file, not finer. In both editors the zoom therefore goes no finer than every clip has peaks for:

- A clip that has only peaks limits the zoom for as long as it is there.
- A clip whose audio is loading, or whose own peaks are still being generated from that audio, limits it until the generated peaks are ready.
- A zoom that is already finer when such a clip arrives (the zoom the page starts at, a clip added or brought back by an undo) moves out to the limit, with a console warning. **It stays there when the limit goes:** a page that starts at 256 samples per pixel with a peaks file made with `-z 1024` is at 1024 after loading, and the user can then zoom in. For a page that opens zoomed in, make the peaks file at least that fine.

`WebAudioProvider` stops at the finest of its `zoomLevels` that the peaks reach (the coarsest one when none does): `useZoom().canZoomIn` is false and `ZoomInButton` is unavailable there. `<daw-editor>` stops `samplesPerPixel` at the limit itself.

### Using Pre-computed Waveforms

Load the peaks first, then add the tracks with the peaks attached, and render the provider once the tracks are in:

```tsx
import { useEffect, useState } from 'react';
import { loadWaveformData } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function MyEditor() {
  const createAdapter = useToneAdapter({ sampleRate: 48000 });
  // Starts empty: the track is added once its peaks have loaded (or failed)
  const arrangement = useCreateArrangement();
  const [peaksSettled, setPeaksSettled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // 1. Load BBC peaks first (fast - ~50KB). Without them the waveform comes from the audio.
    loadWaveformData('/audio/podcast.dat')
      .catch(() => undefined)
      .then((waveformData) => {
        if (cancelled) return;
        // An effect run again (StrictMode, Fast Refresh) must not add the track twice
        if (arrangement.getTracks().length === 0) {
          // 2. The clip names its audio and carries its peaks: drawn at once, playable once decoded
          // Not an undo step: no Undo takes the loaded track out
          arrangement.addTrack(
            audioTrack({ src: '/audio/podcast.mp3', name: 'Podcast Episode', waveformData })
          );
        }
        setPeaksSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [arrangement]);

  if (!peaksSettled) return <div>Loading peaks…</div>;

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} sampleRate={48000}>
      <Waveform />
    </WebAudioProvider>
  );
}
```

The provider is rendered after the track is in because the playlist's [ready](#ready) is the arrangement's first: a provider mounted over an empty arrangement is ready at once, with no tracks. To render the provider at once instead, hold the first ready while the track is on its way: `const release = arrangement.holdFirstReady()`, and call `release()` once the track is in (also when the fetch fails).

`loadWaveformData` rejects when the file cannot be read, and the `catch` above then adds the track without peaks. That includes a request that stops arriving: no response, or no new bytes, for 30 seconds rejects with an `Error` whose `name` is `'TimeoutError'`. A download that keeps arriving is never cut off. Pass `stallTimeout` (milliseconds, `Infinity` for no limit) to change the time, and `signal` to abort the fetch: `loadWaveformData(url, { signal, stallTimeout: 10_000 })`. A response that is not ok rejects with `Failed to fetch <url>: <status>`.

At most two peaks files are fetched at once on the page; a call beyond that waits for one to end, and its stall limit (30 seconds by default) starts when its fetch does. A browser opens only a few connections to a server that speaks HTTP/1.1 (Chromium at most six, in our runs), so peaks files that hang take at most two of them and leave the rest to the audio. A call with `stallTimeout: Infinity` does not wait and is not counted, since it could hold a place for good.

When `waveformData` is provided:

1. The library uses BBC peaks instead of computing from audio, at every zoom level the file reaches. At a finer one it draws peaks generated from the decoded audio; until these are ready [the zoom stops](#the-zoom-stops-where-the-peaks-end) where the file ends
2. Zoom is supported via `resample()` at different samples-per-pixel
3. Clip trimming (offset/duration) is handled via `slice()`
4. The slice is cut at the peaks' own sample rate, and scaled to the view when that rate differs from the provider's ([`regeneratePeaks`](#replacing-peaks-made-at-another-sample-rate) replaces scaled peaks)

### Waveform Data Format

BBC audiowaveform outputs JSON in this format:

```json
{
  "version": 2,
  "channels": 2,
  "sample_rate": 48000,
  "samples_per_pixel": 256,
  "bits": 8,
  "length": 1000,
  "data": [0, 10, -5, 15, ...]
}
```

The `sample_rate` field must match the browser's `AudioContext.sampleRate` for pre-computed peaks to be used. See the [sample rate matching](#generating-waveform-data) note above.

## Loading from Different Sources

### Remote URLs

```tsx
audioTrack({ src: 'https://example.com/audio.mp3', name: 'Remote Track' });
```

The server must allow the cross-origin request (CORS); otherwise the source fails with `Failed to fetch …`.

### Files (Uploads and Drops)

Pass the `File` itself as `src`; it is read with `file.arrayBuffer()`, so no blob URL is needed:

```tsx
// Named after the file, without its extension. A file the user drops or picks is their edit: one undo step
arrangement.addTrack(audioTrack({ src: file }), { undoable: true });
```

### AudioBuffer (Decoded Already)

Audio you have decoded yourself is an `audioBuffer`: the clip is loaded at once and nothing is fetched.

```tsx
async function addDecoded(
  arrangement: Arrangement,
  arrayBuffer: ArrayBuffer,
  audioContext: BaseAudioContext
) {
  const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
  arrangement.addTrack(audioTrack({ audioBuffer, name: 'Decoded' }));
}
```

(`Arrangement` is a type of `@waveform-playlist/engine`.)

### A Loader of Your Own

`useCreateArrangement(init, { loadSource })` replaces how a source becomes an `AudioBuffer` (by default: fetch a URL or read a Blob, then decode). `loadSource(src, { signal, audioContext, stallTimeout })` returns a promise of the buffer; honour `signal`, which is aborted when the source is no longer wanted or the provider unmounts.

### A Load That Takes Too Long

Two limits fail a load that takes too long. Both are options of `useCreateArrangement`, in milliseconds, read on the first render:

```tsx
const arrangement = useCreateArrangement(() => tracks, {
  sourceStallTimeout: 60_000, // default 30000: no data for this long fails the source
  sourceTimeout: 5 * 60_000, // default none: the longest one source may take in all
});
```

- **`sourceStallTimeout`** (default 30 seconds) is how long a download may go without receiving data: no response yet, or no new bytes. A download that keeps arriving is never cut off, however large the file or slow the connection. The default loader applies it to a URL; reading a `File` and decoding are not timed.
- **`sourceTimeout`** (off by default) is the total time of one load, decoding included, whatever loads it.

A source that runs into a limit is a failed source: `useArrangementSources(arrangement)` shows it as `failed` with an `Error` whose `name` is `'TimeoutError'`, and `arrangement.retry(src)` starts it again with its whole time. `Infinity` switches a limit off; `undefined` and `null` take the default; any other value that is not a number above 0 throws out of the render.

A `loadSource` of your own is not timed by `sourceStallTimeout`: it receives the value as `stallTimeout` in its second argument, which `defaultLoadSource` applies to a URL when you pass that argument on to it. A fetch your loader makes itself is under no limit unless you time it or set `sourceTimeout`.

## Memory Use of Decoded Audio

`WebAudioProvider` holds each source whole, as an `AudioBuffer`: a URL or a file is decoded into one before it plays. A buffer holds 4 bytes per sample per channel at the `AudioContext`'s rate, whatever the file's format or rate: one hour of stereo audio at 48 kHz is about **1.38 GB**. The file's size does not predict it: a 39 MB Opus file and a 635 MB WAV of the same hour decode to the same 1.38 GB.

While a file decodes, the page needs more than that. In one set of runs (2026-12-04, macOS, a probe outside this repository that loaded one file with the default loader into a 48 kHz `AudioContext`, pink noise, Opus 128 kbit/s stereo 48 kHz and WAV 16-bit stereo 44.1 kHz; Chrome 158 and Firefox 160 headless, Safari 27 with a window), the page process grew by the following, at the peak and 5 seconds after the load with the buffer still in use:

| File (size)         | Decoded | Chrome: peak / 5 s after | Firefox: peak / 5 s after | Safari: peak / 5 s after |
| ------------------- | ------- | ------------------------ | ------------------------- | ------------------------ |
| 15 min Opus (10 MB) | 346 MB  | 1.1 / 0.8 GB             | 0.8 / 0.35 GB             | 0.7 / 0.7 GB             |
| 1 h Opus (39 MB)    | 1.38 GB | 3.7–3.9 / 3.0 GB         | 3.1 / 1.4 GB              | 2.9 / 2.9 GB             |
| 3 h Opus (118 MB)   | 4.15 GB | 12.7–12.9 / 8.7–8.9 GB   | 9.2 / 4.2 GB              | 8.7 / 8.7 GB             |
| 1 h WAV (635 MB)    | 1.38 GB | 5.6 / 3.7–4.4 GB         | 3.0–3.1 / 1.4 GB          | 6.7 / 6.7 GB             |

- The peak is about 3 times the decoded audio in Chrome, about 2.2 times in Firefox and about 2.1 times in Safari, and more for an uncompressed file in Chrome (about 4 times) and Safari (about 4.9 times).
- After the load Firefox held about the decoded buffer, Chrome about twice it, and Safari had released nothing 5 seconds later.
- Every load succeeded, up to 12.9 GB in Chrome. Not run: where a tab runs out of memory, mobile browsers, Windows, Linux, mono audio, other rates.

The library sets no limit and gives no warning for long sources. For long material (a podcast, an audiobook, hours of recording) to be played rather than edited, use [`MediaElementProvider`](/docs/react/guides/media-element-playout): it plays one track through an audio element, which streams the file, and decodes nothing up front; its waveform is drawn from pre-computed peaks (`waveformData`, which it requires).

## Supported Formats

Waveform Playlist supports all formats supported by the Web Audio API:

| Format     | Extension  | Support               |
| ---------- | ---------- | --------------------- |
| MP3        | .mp3       | All browsers          |
| WAV        | .wav       | All browsers          |
| OGG Vorbis | .ogg       | Chrome, Firefox, Edge |
| AAC        | .m4a, .aac | Safari, Chrome, Edge  |
| FLAC       | .flac      | Chrome, Firefox, Edge |
| WebM       | .webm      | Chrome, Firefox       |

## Ready

"Ready" is when the playlist can play. It is **the arrangement's first ready** (`arrangement.canPlay`): the first time an engine is attached, no source of the arrangement is still pending and no `arrangement.holdFirstReady()` hold is open. `onReady` and the `webaudio-provider:ready` window event fire once per mount of the provider for each arrangement it plays, when an engine is attached to it and it can play: a provider mounted again on an arrangement that was ready is ready as soon as its engine is attached, and a change of the `arrangement` prop to one not announced yet fires them again at its first ready.

- A source that failed counts as settled: a playlist with a failed file is ready, and the error is in `useArrangementSources`.
- An empty arrangement is ready as soon as its engine is attached. A file added during the first load extends the wait; one added after the first ready does not bring the playlist back to "not ready".
- A request that hangs is failed by the default loader after 30 seconds without data ([A Load That Takes Too Long](#a-load-that-takes-too-long)), and a failed source is settled. A source can still load for ever where the stall limit does not look: a `loadSource` of your own, a download that keeps arriving and never ends (a live stream), a file read or a decode that never finishes, a limit set to `Infinity`. `sourceTimeout` ends each of these. Until the playlist is ready Play does nothing, so show the loading state while it lasts: `useArrangementSources(arrangement)` has `pendingCount` (sources still loading) and `isLoading` (`pendingCount > 0`).

```tsx
import { useArrangement, useArrangementSources } from '@waveform-playlist/browser/web-audio';

function LoadingStatus() {
  const { pendingCount, isLoading } = useArrangementSources(useArrangement());
  return isLoading ? <p>Loading {pendingCount} file(s)…</p> : null;
}
```

- **Play does nothing before the first ready**, and nothing is queued: a Play press, Space or an annotation click during the first load does nothing (the annotation is not highlighted either), and in a development build one console warning per mount says so. Edits, the mixer, `seekTo` and the selection work before ready.
- `play()` called from `onReady`, or from an effect or layout effect that runs when `isReady` turns true, works.

After the first ready, `isReady` is false only while a later engine is being built (when `createAdapter` changes identity, which `useToneAdapter` does when its `effects` option changes, or `zoomLevels` changes content), and true again as soon as that engine is attached, whatever is still loading; and after a change of the `arrangement` prop, until an engine is attached to the new one and it has had its first ready. `onReady` and the event are not repeated after a later engine build, a StrictMode remount or an `<Activity>` hide and reveal.

A page that has to load something before its tracks exist (MIDI with `loadMidiTracks`, peaks files) adds the tracks and renders the provider after that, as in [Using Pre-computed Waveforms](#using-pre-computed-waveforms). The tracks it adds are not undo steps, so no `clearHistory()` is needed.

### Custom Event

The provider dispatches `webaudio-provider:ready` on the window at the first ready:

```tsx
useEffect(() => {
  const handleReady = (event: Event) => {
    const { trackCount, duration } = (
      event as CustomEvent<{ trackCount: number; duration: number }>
    ).detail;
    console.log('Playlist ready:', trackCount, 'tracks,', duration, 'seconds of loaded audio');
  };

  window.addEventListener('webaudio-provider:ready', handleReady);
  return () => window.removeEventListener('webaudio-provider:ready', handleReady);
}, []);
```

`trackCount` counts every track of the arrangement, loaded or not; `duration` is the length of the loaded audio, in seconds.

### React Hook

Under `MediaElementProvider` there is no `webaudio-provider:ready` event, and the hook is `useMediaElementTrack().isReady`. Under `WebAudioProvider`, read `isReady` from `useTimeline()`:

```tsx
import { useTimeline } from '@waveform-playlist/browser/web-audio';

function LoadingIndicator() {
  const { isReady, tracks } = useTimeline();

  if (!isReady) {
    return <div>Loading tracks...</div>;
  }

  return <div>{tracks.length} tracks</div>;
}
```

### Data Attribute (CSS/Testing)

The playlist container has a `data-waveform-state` attribute, `"loading"` or `"ready"`, that follows `isReady`. Under `MediaElementProvider` it is `"ready"` from the first render, because the waveform is drawn from pre-computed peaks and does not wait for the player (`useMediaElementTrack().isReady` says whether the player has loaded):

```css
/* Dim the playlist while loading */
[data-waveform-state='loading'] {
  opacity: 0.5;
  pointer-events: none;
}

[data-waveform-state='ready'] {
  opacity: 1;
}
```

For E2E tests (Playwright, Cypress):

```typescript
// Playwright
await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });

// Cypress
cy.get('[data-waveform-state="ready"]', { timeout: 30000 });
```

### Provider Callback

```tsx
const createAdapter = useToneAdapter();
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  onReady={() => console.log('Ready to play')}
>
  <Waveform />
</WebAudioProvider>;
```

`onReady` is read when it is called, so an inline arrow builds nothing. If it throws, the provider logs the error and calls `onError` with it.

## Where Errors Land

Each kind of failure reaches a different place:

| What fails                                                                                                                  | Where it lands                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A file that cannot be fetched or decoded, or whose download stops arriving, or whose load takes longer than `sourceTimeout` | `useArrangementSources(arrangement)`: the source is `failed` with its `error` (for a limit, an `Error` whose `name` is `'TimeoutError'`). Not `onError`. Start it again with `arrangement.retry(src)` |
| A track the arrangement refuses, in the `useCreateArrangement` initializer                                                  | A render error, thrown by the component that calls `useCreateArrangement`: the nearest error boundary **above that component** catches it                                                             |
| A track the arrangement refuses, from `arrangement.addTrack()`, `setTracks()` or `updateTrack()`                            | That call throws: the caller (your handler or effect) catches it. Nothing changed                                                                                                                     |
| The engine or its adapter cannot be built                                                                                   | The provider's `onError`, and a console error; the playlist stays in its loading state                                                                                                                |
| `onReady` throws                                                                                                            | A console error and `onError`; the playlist is ready all the same                                                                                                                                     |
| The engine refuses to start a play, or throws on a Stop, a Pause, a seek or a selection                                     | A console warning and the provider's `onPlayRefused`, after the play has ended; not `onError`. `play()` resolves                                                                                      |
| The playout adapter throws on a change that was made, or on audio that arrives later                                        | A console error and the provider's `onAdapterError`; not `onError`. The change stands. An `arrangement` call of your own also throws the error                                                        |

The arrangement refuses a track whose clips do not match its `kind` (a clip still loading on a MIDI track included), a duplicate track id, two clips with one id on a track, and a track whose clips overlap (clips that touch are accepted). It checks before changing anything.

```tsx
import { WaveformErrorBoundary } from '@waveform-playlist/ui-components';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

// The boundary wraps the component that calls useCreateArrangement
function MyEditor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => initialTracks);
  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <Waveform />
    </WebAudioProvider>
  );
}

<WaveformErrorBoundary fallback={<div>The playlist could not be created.</div>}>
  <MyEditor />
</WaveformErrorBoundary>;
```

```tsx
// A refused track throws at the call
const handleAdd = (track: ArrangementTrack) => {
  try {
    arrangement.addTrack(track);
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error));
  }
};
```

## A Custom Adapter That Closes Its Context

The provider decodes with the `AudioContext` of its current adapter. A load still in flight when an engine is rebuilt carries on with the previous adapter's context. If your `createAdapter` returns an adapter whose `dispose()` closes its `AudioContext`, such a load can fail; it then shows as `failed`, and `arrangement.retry(src)` loads it again with the new context.

## Performance Tips

1. **Use pre-computed waveforms** for files over 5 minutes
2. **Generate peaks at 48000 Hz** to match most hardware: peaks at another rate are drawn scaled
3. **Give clips a `duration`** (or peaks) so they are drawn before their audio has loaded
4. **Compress audio** - MP3 loads faster than WAV
5. **Play long files with `MediaElementProvider`**, which streams them: a decoded hour of stereo audio takes about 1.38 GB, and two to three times that while it decodes, more for an uncompressed file in Chrome and Safari ([Memory Use of Decoded Audio](#memory-use-of-decoded-audio))

## Next Steps

- [Playback Controls](/docs/react/guides/playback-controls) - Control playback
- [Track Management](/docs/react/guides/track-management) - Manage loaded tracks
