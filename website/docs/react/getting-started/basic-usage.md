---
sidebar_position: 2
description: 'Basic usage guide for creating a multitrack audio player with WebAudioProvider and React'
---

# Basic Usage

This guide walks you through creating a simple multitrack audio player.

## Minimal Example

The simplest way to get started is an arrangement that names the audio files, and the provider that plays it:

```tsx
import { WaveformViewOptions, PlayPauseButton, StopButton } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function App() {
  const createAdapter = useToneAdapter();
  // One arrangement for the life of the component: it owns the tracks and loads their audio
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }),
    audioTrack({ src: '/audio/guitar.mp3', name: 'Guitar' }),
  ]);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <PlayPauseButton />
        <StopButton />
      </div>
      <WaveformViewOptions waveHeight={128}>
        <Waveform />
      </WaveformViewOptions>
    </WebAudioProvider>
  );
}
```

## Understanding the Structure

### WebAudioProvider

The provider is the heart of the application. It manages:

- Audio playback state
- Zoom level and scroll position
- Selection and cursor position

The tracks, their mix (mute, solo, volume, pan) and the undo history belong to the arrangement. The provider plays and draws the arrangement and follows its changes.

```tsx
const createAdapter = useToneAdapter();
<WebAudioProvider
  arrangement={arrangement} // Required: from useCreateArrangement
  createAdapter={createAdapter}
  samplesPerPixel={1024} // Zoom level (higher = more zoomed out)
>
  {/* Children have access to playlist context */}
</WebAudioProvider>;
```

Keep one arrangement for the life of the playlist: a new `arrangement` object mounts everything below the provider again.

### WaveformViewOptions

The options that only affect how the view draws are set with `<WaveformViewOptions>`, not on the provider. It applies to every view below it and may sit above or below the provider:

```tsx
<WaveformViewOptions
  waveHeight={128} // Height of one channel of a track in pixels (default 100)
  barWidth={2} // Width of a waveform bar in pixels (default 1)
  barGap={1} // Space between two bars in pixels (default 0)
>
  <Waveform />
</WaveformViewOptions>
```

See [WaveformViewOptions](/docs/react/api/components#waveformviewoptions) for every option.

### Waveform Component

The `<Waveform />` component renders:

- Canvas waveform visualization for each track
- Track controls (mute, solo, volume, pan), in a 200 px column
- Time ruler
- Playhead cursor

`<Waveform />` is a ready-made composition of the view's parts. To leave the time ruler or the track controls out, change the width of the controls column, show clip headers or add your own element, compose the parts yourself: see [Composing the View](/docs/react/guides/composing-the-view).

### Control Buttons

Pre-built button components connect to the playlist context:

```tsx
import {
  PlayPauseButton,
  StopButton,
  RewindButton,
  FastForwardButton,
} from '@waveform-playlist/browser';
import { ZoomInButton, ZoomOutButton } from '@waveform-playlist/browser/web-audio';
```

## Loading Audio

The arrangement fetches and decodes the files its tracks name, once the provider has its audio context. The playlist is drawn at once; each clip appears when its file has decoded (or at once as a placeholder when you give its `duration`), and Play starts working once every file has loaded or failed (see [Ready](/docs/react/guides/loading-audio#ready)):

```tsx
import { useArrangement, useArrangementSources } from '@waveform-playlist/browser/web-audio';

const arrangement = useCreateArrangement(() => [
  audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }),
  // Start this track 2 seconds into the timeline; with a duration it is drawn before it loads
  audioTrack({ src: '/audio/guitar.mp3', name: 'Guitar', start: 2, duration: 30 }),
]);

// Inside the provider: show loading progress
function LoadingStatus() {
  const { pendingCount, failedCount } = useArrangementSources(useArrangement());
  if (pendingCount > 0) return <div>Loading {pendingCount} file(s)…</div>;
  if (failedCount > 0) return <div>{failedCount} file(s) could not be loaded</div>;
  return null;
}
```

See [Loading Audio](/docs/react/guides/loading-audio) for pre-computed peaks, dropped files, errors and `retry`.

## Adding Volume and Position Display

```tsx
import { AudioPosition } from '@waveform-playlist/browser';
import { MasterVolumeControl } from '@waveform-playlist/browser/web-audio';

function Controls() {
  return (
    <div>
      <PlayPauseButton />
      <StopButton />
      <MasterVolumeControl />
      <AudioPosition />
    </div>
  );
}
```

## Complete Example

```tsx
import {
  WaveformViewOptions,
  PlayPauseButton,
  StopButton,
  RewindButton,
  FastForwardButton,
  AudioPosition,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  ZoomInButton,
  ZoomOutButton,
  MasterVolumeControl,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function MyEditor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/drums.mp3', name: 'Drums' }),
    audioTrack({ src: '/audio/bass.mp3', name: 'Bass' }),
    audioTrack({ src: '/audio/keys.mp3', name: 'Keys' }),
    audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }),
  ]);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      <div style={{ display: 'flex', gap: '0.5rem', padding: '1rem' }}>
        <RewindButton />
        <PlayPauseButton />
        <StopButton />
        <FastForwardButton />
        <ZoomInButton />
        <ZoomOutButton />
        <MasterVolumeControl />
        <AudioPosition />
      </div>
      <WaveformViewOptions waveHeight={100}>
        <Waveform />
      </WaveformViewOptions>
    </WebAudioProvider>
  );
}

export default MyEditor;
```

## Next Steps

- [Composing the View](/docs/react/guides/composing-the-view) - Choose what the waveform view draws
- [Loading Audio](/docs/react/guides/loading-audio) - Advanced audio loading with BBC Peaks
- [Playback Controls](/docs/react/guides/playback-controls) - Detailed playback options
- [Track Management](/docs/react/guides/track-management) - Mute, solo, volume, pan
- [Theming](/docs/react/guides/theming) - Customize colors and appearance
