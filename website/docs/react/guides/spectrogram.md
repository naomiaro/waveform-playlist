---
sidebar_position: 11
description: 'FFT spectrogram visualization for tracks — color maps, frequency scales, and both React and Web Components paths'
---

# Spectrogram Visualization

Waveform Playlist can render tracks as FFT spectrograms — color-mapped time-frequency plots derived from the audio. Two flavors:

- **React** — the `@dawcore/react/spectrogram` entry provides `<SpectrogramProvider>` (plus optional menu / modal UI), which goes inside `<WebAudioProvider>`, around the view.
- **Web Components** — `<daw-track render-mode="spectrogram">` on `<daw-editor>`, backed by `@dawcore/spectrogram`.

Both paths draw with `SpectrogramOrchestrator` of `@dawcore/spectrogram`: the same computation in Web Workers, in the same order.

## React

### Installation

`@dawcore/react/spectrogram` is an entry of `@dawcore/react`: there is nothing more to install, and an app that does not import the entry does not load it. `@dawcore/spectrogram` (which carries the FFT, worker, and orchestrator) is a regular dependency of `@dawcore/react` and is installed with it.

### Basic Usage

Put `<SpectrogramProvider>` inside `<WebAudioProvider>`, around the view, and set a track's `renderMode`:

```tsx
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';
import { SpectrogramProvider } from '@dawcore/react/spectrogram';

function MyEditor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/vocals.opus', name: 'Vocals', renderMode: 'spectrogram' }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <SpectrogramProvider config={{ fftSize: 2048, frequencyScale: 'mel' }} colorMap="viridis">
        <Waveform />
      </SpectrogramProvider>
    </WebAudioProvider>
  );
}
```

The provider's `config` and `colorMap` count for every track. A track's own `spectrogramConfig` counts for the fields it gives, and the provider's for the rest; its own `spectrogramColorMap` takes the place of the provider's. A track that gives an `fftSize` and no `hopSize` does not take the provider's `hopSize`: it is a quarter of the track's FFT size.

The track menu, `useTrack().setRenderMode` and the settings dialog change the track's own `renderMode`, `spectrogramConfig` and `spectrogramColorMap` in the arrangement. Each change is an undo step, and `arrangement.getTracks()` holds it, so an app that saves its tracks saves the user's choices. The dialog stores the settings that differ from the provider's, so the track follows the provider for the rest; a colour map the user picks stays the track's own. A number field the user empties is left out of the track's config, so the provider's value counts again, or the default without one.

### Render Modes

Each track has a `renderMode` field:

| Mode                   | Renders                            |
| ---------------------- | ---------------------------------- |
| `'waveform'` (default) | Time-domain waveform               |
| `'spectrogram'`        | FFT spectrogram only               |
| `'both'`               | Waveform on top, spectrogram below |

### Optional UI

Under a `SpectrogramProvider` the default track controls show a track menu on every audio track (not on MIDI tracks): radio buttons for the render mode (Waveform, Spectrogram, Both) and a "Spectrogram Settings..." entry that opens the settings dialog of that track. When the menu closes on Escape or after a choice, and when the dialog closes, the keyboard focus goes back to the menu button. In a control panel you compose yourself, the menu is the piece `<TrackMenuButton />` from `@dawcore/react/web-audio`, and a component of your own reaches the same two things through `useTrack()`:

```tsx
import { useTrack } from '@dawcore/react/web-audio';

// Among the children of <WaveformTrackControls>
function SpectrogramButtons() {
  const { hasSpectrogram, renderMode, setRenderMode, openSpectrogramSettings } = useTrack();
  // false for a MIDI track, and without a SpectrogramProvider
  if (!hasSpectrogram) return null;
  return (
    <>
      <button onClick={() => setRenderMode(renderMode === 'both' ? 'waveform' : 'both')}>
        Spectrogram
      </button>
      <button onClick={openSpectrogramSettings}>Settings</button>
    </>
  );
}
```

See [The Panel of a Track](/docs/react/guides/track-management#the-panel-of-a-track).

The entry also exports the two pieces the provider builds that UI from, for a menu or dialog of your own:

- `spectrogramMenuItems(options)` is a function, not a component (named `SpectrogramMenuItems` until #828): it takes `{ renderMode, onRenderModeChange, onOpenSettings, onClose? }` and returns an array of `TrackMenuItem` (the render-mode radios and the settings entry) for the `items` of `TrackMenu`. Both `TrackMenu` and the `TrackMenuItem` type are exports of `@dawcore/react/ui`; the spectrogram entry does not export the type. It has no colour-map items; the colour map is chosen in the settings dialog.
- `<SpectrogramSettingsModal open onClose config colorMap onApply sampleRate />` is the settings dialog (FFT size, frequency scale, gain, range and the rest). It reads no context: you pass the current `config` and `colorMap`, and `onApply` gets the `config` you passed with the fields the user changed on top (the others, `alpha` and the label colours included, are kept as they were) and the colour map (yours, unless the user picked a named one). A field set back to what the dialog showed for it (the default, for a field `config` does not have) is not a change and is not written. When nothing was changed, Apply only closes the dialog and `onApply` is not called. The optional `sampleRate` is what the Max Frequency field shows half of when `config` has no `maxFrequency`: the top the spectrogram is drawn to by default. An emptied Min Frequency, Max Frequency, Gain or Range means unset: the field is left out of the `config` that `onApply` gets, and in a track's config the provider's value counts, or the default without one. A `hopSize` in `config` that is none of the dialog's four overlap steps is shown as an option of its own ("300 (custom)") and kept until the user picks another or changes the FFT size.

## Web Components

### Installation

```bash
npm install @dawcore/components
```

`@dawcore/spectrogram` is a regular dependency — no extra install needed.

### Declarative Usage

```html
<daw-editor id="editor">
  <daw-track src="/audio/vocals.opus" name="Vocals" render-mode="spectrogram"></daw-track>
</daw-editor>

<script type="module">
  import '@dawcore/components';
  import { NativePlayoutAdapter } from '@dawcore/transport';

  const editor = document.getElementById('editor');
  editor.adapter = new NativePlayoutAdapter(new AudioContext());

  // Global defaults for every spectrogram track
  editor.spectrogramConfig = { fftSize: 2048, frequencyScale: 'mel' };
  editor.spectrogramColorMap = 'magma';
</script>
```

The spectrogram worker pool is created lazily on the first track that uses `render-mode="spectrogram"` (or `"both"`) and torn down when no spectrogram tracks remain. No consumer-facing pool API.

### Per-Track Overrides

A `<daw-track>` can have a `spectrogramConfig` and a `spectrogramColorMap` of its own. The config counts for the fields it gives, and the editor's for the rest. A track that gives an `fftSize` and no `hopSize` does not take the editor's `hopSize`: it is a quarter of the track's FFT size.

```javascript
const track = editor.querySelector('daw-track');
track.spectrogramConfig = { minFrequency: 80, maxFrequency: 8000 };
track.spectrogramColorMap = 'inferno';
```

Reset by assigning `null`:

```javascript
track.spectrogramConfig = null; // the editor's again
track.spectrogramColorMap = null;
```

Both can be set before the track enters the editor. For a track without an element, give them to `editor.addTrack()` or `editor.updateTrack()`.

### Runtime Mode Switching

Set the `renderMode` property or the `render-mode` attribute any time. A set from code writes no attribute: the attribute stays the page's declaration.

On a track that has entered, a set of `renderMode`, `spectrogramConfig` or `spectrogramColorMap` is an undo step, also from the page's own code. Give a track the settings it starts with in the markup, on the element before it is added, or in `editor.addTrack()`.

```javascript
track.renderMode = 'spectrogram';
// or
track.setAttribute('render-mode', 'spectrogram');
```

`'both'` reads back as set and is drawn as the spectrogram until #491, with one warning when an audio track enters with it or is set to it, or an arrangement with it is handed in. A MIDI track is always drawn as its piano roll. Read what is drawn from `editor.tracks[i].renderMode`.

### `daw-spectrogram-ready` event

Fires (bubbling, composed) for a track when the part of its spectrogram on screen is drawn and visible. When nothing of the track is on screen, it waits for the part up to one and a half screens beside the view; with nothing there either, it fires as soon as the drawing begins. It fires again after a zoom or a scroll of 100 px or more, and for a track whose settings have changed: after a change of one track, wait for the event with its `trackId` and not for the others. It does not after a shorter scroll or after a clip is moved, so do not wait for it there without a time limit. Useful for E2E tests and screenshot tooling.

```javascript
editor.addEventListener('daw-spectrogram-ready', (e) => {
  console.log('Spectrogram ready for track:', e.detail.trackId);
});
```

## SpectrogramConfig

Both paths accept the same config shape (from `@waveform-playlist/core`):

```typescript
interface SpectrogramConfig {
  readonly fftSize?: 256 | 512 | 1024 | 2048 | 4096 | 8192; // Default: 2048
  readonly hopSize?: number; // Default: fftSize / 4
  readonly windowFunction?:
    | 'hann'
    | 'hamming'
    | 'blackman'
    | 'rectangular'
    | 'bartlett'
    | 'blackman-harris'; // Default: 'hann'
  readonly alpha?: number; // Window-function parameter (0-1)
  readonly frequencyScale?: 'linear' | 'logarithmic' | 'mel' | 'bark' | 'erb'; // Default: 'mel'
  readonly minFrequency?: number; // Default: 0
  readonly maxFrequency?: number; // Default: sampleRate / 2
  readonly gainDb?: number; // Display brightness boost. Default: 20
  readonly rangeDb?: number; // Signal range. Default: 80
  readonly zeroPaddingFactor?: number; // FFT length multiplier. Default: 2
  readonly labels?: boolean; // Frequency axis labels
  readonly labelsColor?: string;
  readonly labelsBackground?: string;
}
```

**`colorMap` is NOT inside `SpectrogramConfig`** — in React it's the `colorMap` prop of `<SpectrogramProvider>`, and a track's own `spectrogramColorMap` (an `audioTrack()` option) takes its place for that track; in Web Components it's `editor.spectrogramColorMap`, and a `<daw-track>`'s own `spectrogramColorMap` does the same. Mixing it into `SpectrogramConfig` will fail typecheck.

## Color Maps

Six built-in maps available as string names:

```typescript
type ColorMapName = 'viridis' | 'magma' | 'inferno' | 'grayscale' | 'igray' | 'roseus';
```

### Custom Color Maps

Pass an array of `[r, g, b]` or `[r, g, b, a]` entries (values 0-255) for a custom palette:

```typescript
import type { ColorMapValue } from '@waveform-playlist/core';

const fire: ColorMapValue = [
  [0, 0, 0],         // black (silence)
  [128, 0, 0],       // dark red
  [255, 64, 0],      // orange
  [255, 200, 0],     // yellow
  [255, 255, 255],   // white (peak)
];

// React
<SpectrogramProvider colorMap={fire}>...</SpectrogramProvider>

// Web Components
editor.spectrogramColorMap = fire;
```

The orchestrator builds a lookup table from the array once and caches it; runtime cost is identical to a named preset.

## Frequency Scales

Five scales available — `'mel'` is the default and best-suited for most audio:

| Scale           | Use case                                                     |
| --------------- | ------------------------------------------------------------ |
| `'linear'`      | Equal Hz spacing — best for inspecting harmonic structure    |
| `'logarithmic'` | Pitch-perceptual spacing (octaves get equal screen height)   |
| `'mel'`         | Mel scale — perceptual scale for vocals and music            |
| `'bark'`        | Bark scale — psychoacoustic, similar to mel                  |
| `'erb'`         | Equivalent Rectangular Bandwidth — cochlear-perception based |

The scale only affects rendering; the underlying FFT is the same. Switching scales reuses the cached FFT data — no recompute.

## Pre-Computed Peaks Caveat

Spectrograms need the actual `AudioBuffer` (not pre-computed `.dat` peaks). If you load audio via `peaks-src` attribute (pre-computed peaks), the spectrogram won't render until the audio decode completes in the background. This is the same trade-off as recording's live preview.

## Performance Notes

- **Worker pool**: one worker per audio channel (2 by default, `workerPoolSize`), so the channels of a clip are computed in parallel. Only the audio of tracks that draw a spectrogram is sent to the workers.
- **What is on screen first**: the visible parts of every track are drawn before anything off screen, then what lies up to one and a half screens beside the view, then the rest while the page is idle.
- **Work that is no longer wanted is stopped**: a computation ends when its clip, zoom or settings have changed, or when something on screen waits for it. What is drawn stays drawn: a scroll, a move of a clip or a change of another track draws nothing again.
- **Color LUT cache** — `[r, g, b]` lookup table built once per color map; reused across all tracks.
- **Chunked canvases** — 1000px-wide canvas chunks (matches the waveform renderer) so large timelines stay responsive.
