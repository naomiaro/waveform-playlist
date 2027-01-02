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

With an `audioContext` that has to be resumed, a `play()` that no click allows is
refused at once, as without an `audioContext`: `isPlaying` is `false` and
`on('playrejected')` tells of it. (`AudioContext.resume()` alone would stay pending
and say nothing.) The player asks the browser first, with a silent `play()` and
`pause()`. What that means for your app:

- **Listeners on the audio element itself can get extra events** of that question,
  also on the player's own (`track.element`): `volumechange` when it is muted or at
  volume 0, and in WebKit a `play` and a `pause` before the real `play`. Use the
  player's `on('play')` and `on('pause')`, which leave them out.
- **Start a muted player in a click too, in every browser,** when its context has to be
  resumed: the player asks with the sound on. Only a context that may start without a
  click needs none: one that has run before, and in WebKit any while the page has the
  microphone open. (Without an `audioContext` Firefox and
  WebKit play muted audio with no click, and Chromium does not.)
- **Resume a new `AudioContext` in a click.** WebKit sometimes lets the audio element
  play but not the context, so `isPlaying` stays `true` with nothing heard: with a new
  context and an element of yours that a click has played before, for example, or in a
  frame from another site, started just after a click in the outer page.

The [package notes](https://github.com/naomiaro/waveform-playlist/blob/dev/packages/media-element-playout/CLAUDE.md)
have the details and the rarer cases.

`setMuted(true)` silences a player with an `audioContext` at its output too, since
WebKit goes on sending the sound of a muted element to the context for seconds. An
element that your page mutes itself (`element.muted = true`) is followed. The gain of
`outputNode` is 0 meanwhile; `track.volume` keeps its value.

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
