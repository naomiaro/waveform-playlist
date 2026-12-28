---
sidebar_position: 3
description: 'Interactive demos of multitrack editing, effects, recording, annotations, and waveform visualization'
---

# Examples

Live examples demonstrating Waveform Playlist features.

## Basic Examples

### Minimal

The simplest possible setup with basic playback controls.

[View Minimal Example](/examples/minimal)

```tsx
import { PlayPauseButton, StopButton } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function MinimalExample() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/track.mp3', name: 'Track' }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <PlayPauseButton />
      <StopButton />
      <Waveform />
    </WebAudioProvider>
  );
}
```

---

### Stereo

Stereo waveform rendering with separate left and right channels.

[View Stereo Example](/examples/stereo)

Features:

- Separate left (L) and right (R) channel waveforms
- Each stereo track displays two waveform rows
- Use `mono` prop to collapse to single channel

---

### Stem Tracks

Multi-track audio with mute/solo controls for mixing stems.

[View Stem Tracks Example](/examples/stem-tracks)

Features:

- Multiple tracks loaded simultaneously
- Track controls (mute, solo, volume, pan)
- Master volume control
- Time display

---

## Advanced Examples

### Multi-Clip Editing

Demonstrates the clip-based editing model with multiple clips per track.

[View Multi-Clip Example](/examples/multi-clip)

Features:

- Multiple clips on a single track
- Drag clips to reposition
- Trim clips from edges
- Split clips at playhead
- Collision detection

---

### Annotations

Time-synchronized text annotations for podcasts, interviews, and transcription.

[View Annotations Example](/examples/annotations)

Features:

- Add an annotation at the playhead
- Click a box or a row of the list to play an annotation
- Move annotation boundaries by dragging the edges of a box
- Edit annotation text
- Export/import annotation data

---

### Recording

Record audio directly from the microphone.

[View Recording Example](/examples/recording)

Features:

- Microphone level monitoring
- Real-time waveform preview
- Add recordings to playlist
- Download recorded audio

---

### Effects

Apply audio effects to tracks using Tone.js.

[View Effects Example](/examples/effects)

Features:

- Reverb, delay, distortion
- EQ and compression
- Real-time effect control
- Per-track effect chains

---

### WAM! Kick It Up a Notch

Host third-party [Web Audio Modules (WAM 2.0)](https://www.webaudiomodules.com/) plugins alongside the built-in Tone.js effects — community plugin browser, native plugin GUIs, master and per-track chains.

[View WAM! Kick It Up a Notch](/examples/wam-effects)

```tsx
import { WebAudioProvider, Waveform } from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  useDynamicEffects,
  useActiveEffects,
  WamEffectGui,
  type UseDynamicEffectsReturn,
} from '@waveform-playlist/browser/tone';

const DELAY_URL = 'https://www.webaudiomodules.com/community/plugins/burns-audio/delay/index.js';

function App({ arrangement }: { arrangement: Arrangement }) {
  // One useDynamicEffects() call owns the master chain; pass its result down.
  const masterFx = useDynamicEffects();
  const createAdapter = useToneAdapter({ effects: masterFx.masterEffects });

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <MasterRack masterFx={masterFx} />
      <Waveform />
    </WebAudioProvider>
  );
}

function MasterRack({ masterFx }: { masterFx: UseDynamicEffectsReturn }) {
  const { effects, addWamEffect, getWamPlugin } = masterFx;
  const activeEffects = useActiveEffects(effects);

  return (
    <div>
      <button onClick={() => addWamEffect(DELAY_URL).catch(console.error)}>+ Simple Delay</button>
      {activeEffects.map((effect) =>
        effect.kind === 'wam' ? (
          <WamEffectGui key={effect.instanceId} plugin={getWamPlugin(effect.instanceId)} />
        ) : null
      )}
    </div>
  );
}
```

See the [WAM Plugins guide](/docs/wam-plugins) for native-context setup, bypass semantics, and plugin discovery.

Features:

- WAM 2.0 plugin hosting on a native AudioContext
- Community plugin browser (`fetchWamLibrary`)
- Mixed chains — Tone.js effects alongside hosted WAM plugins
- Native plugin GUIs with generic-panel fallback

---

## Feature Demonstrations

### BBC Peaks / Waveform Data

Load pre-computed waveform data for instant display of large files.

[View Waveform Data Example](/examples/waveform-data)

Features:

- Instant waveform display
- Background audio loading
- Support for JSON and binary formats

---

### Waveform Styling

Customize waveform appearance with bar width, gap controls, theming, and playback styling.

[View Styling Example](/examples/styling)

Features:

- Light/dark mode support with Docusaurus theme integration
- `barWidth` - Control the width of waveform bars (a prop of `<WaveformViewOptions>`, like the next two)
- `barGap` - Add spacing between bars
- `roundedBars` - Pill-shaped bar caps (radius `barWidth / 2`)
- `waveProgressColor` - Colored fill behind played portion
- `playheadColor` - Vertical line at playback position, with a black or white edge on each side (`playheadEdgeColor`)
- `selectedWaveOutlineColor` / `selectedWaveFillColor` - Colors when track is selected
- SoundCloud-style waveforms
- Custom color schemes and gradients

---

### Flexible API

Advanced usage showing programmatic control.

[View Flexible API Example](/examples/flexible-api)

Features:

- Custom controls
- Programmatic playback
- State management integration
- Event handling

---

## Code Patterns

### File Upload

```tsx
function FileUploader() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement();
  const tracks = useArrangementTracks(arrangement);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // The arrangement reads the File itself; the track is named after it.
    // The user's pick: one undo step (an add without the option is none)
    if (file) arrangement.addTrack(audioTrack({ src: file }), { undoable: true });
  };

  return (
    <>
      <input type="file" accept="audio/*" onChange={handleFileSelect} />
      {tracks.length > 0 && (
        <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
          <Waveform />
        </WebAudioProvider>
      )}
    </>
  );
}
```

The provider is mounted with the first file in the arrangement, so its [ready](/docs/react/guides/loading-audio#ready) waits for that file. A file that fails to load stays as a track with no clip drawn; to take it out again, see the [New Tracks example](/examples/newtracks).

### Tone Transport

Your own `Tone.Loop`, `Tone.Sequence` and Transport events beside the clips, through tempo changes, glides, loops and seeks, with a readout of how far each is from the beat.

[View Tone Transport Example](/examples/tone-transport) - [How to schedule beside the clips](/docs/framework-agnostic/engine#your-own-tonejs-parts-beside-the-clips)

### Keyboard Shortcuts

```tsx
import { KeyboardShortcuts } from '@waveform-playlist/browser';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

// Declarative — just enable the features you want
const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} {...}>
  <KeyboardShortcuts playback clipSplitting undo />
  <Waveform />
</WebAudioProvider>

// With custom shortcuts. A shortcut is its key alone unless it names a
// modifier: 'r' does not run on Cmd+R.
<KeyboardShortcuts
  playback
  additionalShortcuts={[
    { key: 'r', action: startRecording, description: 'Record' },
    { key: 's', metaKey: true, action: save, description: 'Save' },
  ]}
/>
```

### Save/Load State

```tsx
// Zoom is not saved: there is no setter for samplesPerPixel (only zoomIn /
// zoomOut), so a saved zoom level could not be restored.
function SaveLoadState() {
  const { tracks } = useTimeline();
  // trackStates[i] is the { name, muted, soloed, volume, pan } of tracks[i],
  // also while that track is still loading
  const { trackStates } = useMixer();
  // The ref, not useCurrentTime(): the position is only read when Save is pressed
  const { currentTimeRef } = usePlaybackRefs();
  const { seekTo } = usePlaybackControls();
  const { setTrackMute, setTrackSolo, setTrackVolume, setTrackPan } = useEditorControls();

  const saveState = () => {
    const state = {
      cursorPosition: currentTimeRef.current,
      // Saved by track id: a position is not an identity.
      mixer: tracks.map((track, i) => ({ id: track.id, ...trackStates[i] })),
    };
    localStorage.setItem('waveformState', JSON.stringify(state));
  };

  const loadState = () => {
    const saved = localStorage.getItem('waveformState');
    if (saved) {
      const state = JSON.parse(saved);
      seekTo(state.cursorPosition);
      // The setters take a track id and ignore an id no track has. A restored
      // mix is not the user's edit: no undo step, and no undo brings back the
      // values from before the load.
      const restore = { undoable: false } as const;
      state.mixer.forEach((t: { id: string } & (typeof trackStates)[number]) => {
        setTrackMute(t.id, t.muted, restore);
        setTrackSolo(t.id, t.soloed, restore);
        setTrackVolume(t.id, t.volume, restore);
        setTrackPan(t.id, t.pan, restore);
      });
    }
  };

  return (
    <div>
      <button onClick={saveState}>Save State</button>
      <button onClick={loadState}>Load State</button>
    </div>
  );
}
```

### External Transport Control

```tsx
// TypeScript needs to know about the global this component sets
declare global {
  interface Window {
    waveformPlaylist?: {
      play: () => void;
      pause: () => void;
      stop: () => void;
      seekTo: (time: number) => void;
      getPosition: () => number;
      isPlaying: () => boolean;
    };
  }
}

function ExternalTransport() {
  const { play, pause, stop, seekTo } = usePlaybackControls();
  // currentTimeRef follows playback; reading it needs no re-render
  const { currentTimeRef } = usePlaybackRefs();
  const { isPlaying } = useIsPlaying();

  // Expose controls globally
  useEffect(() => {
    window.waveformPlaylist = {
      play,
      pause,
      stop,
      seekTo,
      getPosition: () => currentTimeRef.current,
      isPlaying: () => isPlaying,
    };

    return () => {
      delete window.waveformPlaylist;
    };
  }, [play, pause, stop, seekTo, currentTimeRef, isPlaying]);

  return null;
}
```

---

## Running Examples Locally

Clone the repository and run the development server:

```bash
git clone https://github.com/naomiaro/waveform-playlist.git
cd waveform-playlist
pnpm install
pnpm dev
```

Visit `http://localhost:3000` to see the examples.

## See Also

- [Getting Started](/docs/react/getting-started/installation)
- [API Reference](/docs/react/api/providers/web-audio-provider)
- [GitHub Repository](https://github.com/naomiaro/waveform-playlist)
