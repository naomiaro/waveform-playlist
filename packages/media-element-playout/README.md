# @waveform-playlist/media-element-playout

A lightweight, HTMLMediaElement-based playout engine for waveform-playlist with **pitch-preserving playback rate control**.

## Features

- **Pitch-preserving playback rate** (any rate the audio element plays) - uses browser's built-in time-stretching
- **Pre-computed peaks** - no AudioBuffer decoding required, instant visualization
- **Lightweight** - no Tone.js dependency
- **Simple API** - designed for single-track playback use cases

## When to Use

Use `MediaElementPlayout` when you need:

- Playback speed control for language learning, podcasts, etc.
- Single-track playback with minimal overhead
- Quick load times with pre-computed peaks

Use `TonePlayout` from `@waveform-playlist/playout` when you need:

- Multi-track mixing and editing
- Fades and effects per clip (this package has fades and effects for its one track)
- Precise sample-accurate timing

## Installation

```bash
npm install @waveform-playlist/media-element-playout
```

## Usage

```typescript
import { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import WaveformData from 'waveform-data';

// Load pre-computed peaks
const response = await fetch('/audio/podcast.dat');
const arrayBuffer = await response.arrayBuffer();
const peaks = WaveformData.create(arrayBuffer);

// Create playout
const playout = new MediaElementPlayout({
  masterVolume: 1.0,
  playbackRate: 1.0,
});

// Add a track
playout.addTrack({
  source: '/audio/podcast.mp3', // URL or Blob URL
  peaks: peaks,
  name: 'Podcast Episode 1',
});

// Control playback
playout.play(0); // Play from beginning
playout.setPlaybackRate(0.75); // Slow down to 75% speed (pitch preserved)
playout.pause();
playout.seekTo(30); // Seek to 30 seconds
playout.resume(); // Resume from the current position (does NOT reset to 0)

// Clean up
playout.dispose();
```

## API

### MediaElementPlayout

```typescript
interface MediaElementPlayoutOptions {
  masterVolume?: number; // 0.0 to 1.0 (default: 1.0)
  playbackRate?: number; // default 1.0; the audio element decides which rates play
}

class MediaElementPlayout {
  // Lifecycle
  init(): Promise<void>; // No-op for media element
  dispose(): void;

  // Track management
  addTrack(options: MediaElementTrackOptions): MediaElementTrack;
  setSource(options: MediaElementTrackOptions): MediaElementTrack; // silent in-place replace
  removeTrack(trackId: TrackId): void;
  getTrack(trackId: TrackId): MediaElementTrack | undefined;

  // Playback
  play(when?: number, offset?: number, duration?: number): void;
  resume(): void; // resume from current position (no reset to 0)
  pause(): void;
  stop(): void;
  seekTo(time: number): void; // before the length is known too
  getCurrentTime(): number; // at rest the time asked for; in a `play` listener, where a play from outside began

  // Lifecycle events (typed via MediaElementTrackEvents)
  on<K extends keyof MediaElementTrackEvents>(event: K, listener: MediaElementTrackEvents[K]): void;
  off<K extends keyof MediaElementTrackEvents>(
    event: K,
    listener: MediaElementTrackEvents[K]
  ): void;

  // Volume & Rate
  setMasterVolume(volume: number): void;
  setPlaybackRate(rate: number): void; // the audio element decides; a refused rate keeps the current one, with a warning

  // State
  readonly isPlaying: boolean; // follows a pause, a play or a load made on the element too (a media key, the page)
  readonly duration: number;
  readonly playbackRate: number;
}
```

### MediaElementTrack

```typescript
interface MediaElementTrackOptions {
  source: string | HTMLAudioElement; // URL or audio element
  peaks?: WaveformDataObject; // Pre-computed peaks (optional — omit for scrubber-only / headless players)
  id?: TrackId; // any string; without one, core's createTrackId()
  name?: string;
  volume?: number;
  playbackRate?: number;
  preservesPitch?: boolean; // default true
  audioContext?: AudioContext; // routes the element through Web Audio nodes, for fades and effects
  fadeIn?: FadeConfig; // requires audioContext; seconds of the media, at any rate
  fadeOut?: FadeConfig; // the same
}
```

## Player Mode

Beyond the timeline/editor API, three affordances make this engine pleasant to
reuse as a single-track **player** (podcast/audiobook players, `<daw-player>`):

```typescript
// Resume from the current position (play() with no offset resets to 0)
playout.resume();

// Swap to the next source in place — no "Only one track is supported" warning,
// and any Web Audio routing/effects are preserved across the swap
playout.setSource({ source: '/audio/episode-2.mp3', name: 'Episode 2' });

// Observe media lifecycle without reaching into the audio element
playout.on('loadedmetadata', () => console.log('duration:', playout.duration));
// `play` and `pause` come as tasks, a media key's or the page's included: isPlaying
// says what holds by then
playout.on('play', () => updateTransportUI(playout.isPlaying ? 'playing' : 'paused'));
playout.on('pause', () => updateTransportUI(playout.isPlaying ? 'playing' : 'paused'));
playout.on('ended', () => updateTransportUI('paused'));
playout.on('error', (err) => surfaceError(err));
// The browser did not start a play() (no user gesture, also with a suspended
// AudioContext; unplayable source)
playout.on('playrejected', (err) => updateTransportUI('paused'));
playout.off('play', handler); // unsubscribe
```

`on()` listeners are retained across `setSource()` swaps — register them once.
The same `on()/off()` and `resume()`/`load()` methods exist on `MediaElementTrack`
for power users. Event names and payloads are typed via `MediaElementTrackEvents`.

With an `audioContext` that has to be resumed, a `play()` first asks the browser
whether the element may play (core's `askToPlay`), since without a user gesture
`AudioContext.resume()` stays pending and never fails. `on('play')` and
`on('pause')` leave the events of that question out. Listeners on an
`HTMLAudioElement` of your own get them: a `play` and a `pause`, often with a
`playing` or `waiting` between them, before the real `play`, and two `volumechange`
events when it is muted, two when it is at volume 0 and four when it is both. Its
sound is on for the question only, and nothing is heard of it.

The answer is about the element with its sound on, and the context is not asked. So
with a context that is suspended:

- **An element of your own that a click has played before (WebKit):** the element may
  play while a new `AudioContext` may not. `isPlaying` stays `true` with nothing
  heard. Resume that context in a click.
- **A muted player (WebKit):** a context that a click has resumed before can be
  resumed again without one, but a new element may not play with its sound on. The
  play is refused, though a muted element could have played. Start it in a click.

An element that has not begun to load is asked when it does (its `loadstart`), so a
`play()` on an element of your own with no source yet is refused once it has one.

When your page plays such an element itself just before the player's `play()`, and
gives it another source before the events have come, `on('play')` and `on('pause')`
can leave out the page's play, which the new source has ended.

## Generating Peaks

Use [audiowaveform](https://github.com/bbc/audiowaveform) or [waveform-data.js](https://github.com/bbc/waveform-data.js) to pre-compute peaks:

```bash
# Generate peaks file with audiowaveform
audiowaveform -i audio.mp3 -o peaks.dat -b 16
```

## Browser Support

Pitch-preserving playback rate is supported in:

- Chrome 77+
- Firefox 20+
- Safari 14.1+
- Edge 79+

Older browsers will still work but may change pitch with speed.

## License

MIT
