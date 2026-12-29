# @waveform-playlist/spectrogram

React Provider + UI for rendering waveform-playlist tracks as FFT spectrograms — color-mapped time-frequency plots instead of (or alongside) the time-domain waveform.

Wraps [`@dawcore/spectrogram`](https://www.npmjs.com/package/@dawcore/spectrogram), which owns the FFT computation, Web Worker, and chunked rendering. This package supplies the React layer: mount `<SpectrogramProvider>` inside `<WebAudioProvider>` from [`@waveform-playlist/browser`](https://www.npmjs.com/package/@waveform-playlist/browser).

## Features

- **Per-track FFT spectrograms** rendered from the real `AudioBuffer` — no separate analysis step
- **Render-mode switching** per track — `'waveform'`, `'spectrogram'`, or `'both'` (waveform on top, spectrogram below)
- **Six built-in color maps** (`viridis`, `magma`, `inferno`, `grayscale`, `igray`, `roseus`) plus custom `[r, g, b]` palettes
- **Five frequency scales** — linear, logarithmic, mel, bark, erb
- **Drop-in settings UI** — `<SpectrogramSettingsModal>` (FFT size, hop size, window function, gain/range, frequency bounds) and `spectrogramMenuItems()`, a function that returns the render-mode and settings items for a `TrackMenu` (`@waveform-playlist/ui-components`). Under the provider, the default track controls of `@waveform-playlist/browser` show that menu already (`<TrackMenuButton />` in a panel you compose; `useTrack().setRenderMode()` and `.openSpectrogramSettings()` in your own)
- **Viewport-aware rendering** — a Web Worker pool computes the visible chunks first, then a scroll buffer, then the rest in the background, so long timelines stay responsive

## Installation

```bash
npm install @waveform-playlist/spectrogram
```

Requires `@waveform-playlist/browser`, `react`, `react-dom` and `styled-components` as peer dependencies (already part of any waveform-playlist React setup); `@dnd-kit/dom` and `@dnd-kit/react` are optional peers, passed on from `@waveform-playlist/ui-components`, which `@waveform-playlist/browser` already requires. `@dawcore/spectrogram`, `@waveform-playlist/core`, `@waveform-playlist/engine` and `@waveform-playlist/ui-components` are regular dependencies and install automatically.

## Usage

Put `<SpectrogramProvider>` inside `<WebAudioProvider>`, around the view, and set a track's `renderMode`:

```tsx
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';
import { SpectrogramProvider } from '@waveform-playlist/spectrogram';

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

`<SpectrogramProvider>` has a config and a colour map for every track. A track's own `renderMode` says how it is drawn, its `spectrogramConfig` counts for the fields it gives (the provider's for the rest), and its `spectrogramColorMap` takes the place of the provider's. At runtime the track menu changes the render mode and the settings dialog it opens changes the config and colour map, in the arrangement (each change an undo step). `<SpectrogramSettingsModal>` used on its own changes nothing: it hands the result to its `onApply`.

## Examples & Documentation

Full guide, `SpectrogramConfig` reference, color map / frequency scale tables, and Web Components equivalent: [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/).

## License

MIT
