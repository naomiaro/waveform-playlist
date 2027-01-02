# @dawcore/spectrogram

Framework-agnostic spectrogram computation, Web Worker, and viewport-aware rendering orchestrator for the dawcore family.

Used by `@dawcore/components` (the Lit web component layer, behind `<daw-track render-mode="spectrogram">`) and `@dawcore/react/spectrogram` (the React Provider).

## Installation

```bash
npm install @dawcore/spectrogram
```

No peer dependencies. If you use `@dawcore/components`, you don't install this directly — it's a regular dependency of that package.

## Quick Start

```typescript
import { computeSpectrogram, getColorMap } from '@dawcore/spectrogram';

// Pure, synchronous FFT — magnitudes per time/frequency bin
const data = computeSpectrogram(audioBuffer, { fftSize: 2048 });
const lut = getColorMap('magma');
```

For rendering inside an app, use the worker and orchestrator instead of blocking the main thread:

```typescript
import { SpectrogramOrchestrator } from '@dawcore/spectrogram/orchestrator';

const orchestrator = new SpectrogramOrchestrator({
  workerFactory: () =>
    new Worker(new URL('@dawcore/spectrogram/worker/spectrogram.worker', import.meta.url), {
      type: 'module',
    }),
  config: { fftSize: 2048 },
});

orchestrator.registerClip(/* audio data */);
orchestrator.registerCanvas(/* OffscreenCanvas + metadata */);
orchestrator.setViewport(/* visible range */);
orchestrator.addEventListener('viewport-ready', (e) => console.log(e));
```

`setConfig` and `setColorMap` count for every track. `setTrackSettings` gives one track its own; what it leaves out comes from the shared ones, and `null` takes them away:

```typescript
orchestrator.setTrackSettings('track-2', { config: { fftSize: 512 }, colorMap: 'magma' });
```

To draw another part of a clip (a trim), tell the orchestrator with `setClipPart` and register new canvases. The audio is not sent to the workers again, and canvases registered before keep the part they were made for. `onDrawn` of a registration is called once its canvas has been drawn for the first time, for example to take an old one away:

```typescript
orchestrator.setClipPart('clip-1', { offsetSamples: 24000, durationSamples: 96000 });
orchestrator.unregisterCanvas(canvasId);
orchestrator.registerCanvas({ ...registration, canvas: newCanvas, onDrawn: () => old.remove() });
```

The orchestrator renders in three tiers (what `setViewport` calls visible first, then its buffer range, then the rest during idle time), aborts stale work when the zoom, config, or color map changes, or when it holds up what is on screen (`drawHoldsUpScreen`), and groups contiguous chunks so non-adjacent regions never trigger one oversized FFT.

`globalPixelOffset` of a registration is where the canvas starts on the timeline. For a clip that can move, make it a getter that gives the place it has now, and call `setViewport` after a move, also with the same range: what is drawn is not drawn again, and a canvas that came on screen while it waited is next. The registration object is kept and its place read again after each such call, so give every canvas an object of its own.

`visibleStartPx` and `visibleEndPx` can be getters too: they are read before each draw, so a view that scrolls between two calls is followed. Call `setViewport` on each scroll event all the same: the order follows the scroll by itself, but a computation under way off screen is stopped only by the call. Such a scroll by itself is not another range: a getter gives the same value now for the call before. Whether `setViewport` was given another range is told from the values the other fields had at the call before, and from what `visibleStartPx` and `visibleEndPx` of both objects give now. With getters for these two, give `bufferStartPx` and `bufferEndPx` as numbers that move with the scroll, in steps if you like: each step sends `viewport-ready` again.

What is on screen of every track is drawn first, then the buffer of every track, then the rest. `viewport-ready` comes once per track, when the browser has what is on screen of it, or its buffer when nothing of it is on screen. It comes again after `setViewport` with another range, which draws nothing twice, and after a change of the zoom or the look, which draws everything again. `viewport-error` comes once per track and pass, however many of its clips fail.

## Entry Points

- `@dawcore/spectrogram` — `computeSpectrogram`, `computeSpectrogramMono`, `getColorMap`, `getFrequencyScale`, `computePaddedFftRange` (pure window-padded, clip-clamped FFT sample-range math — shared with the React provider's chunk-range computation so both pipelines can't drift; with `segments` for a clip whose pixels are of different lengths), worker factories (`createSpectrogramWorker`, `createSpectrogramWorkerPool`, `SpectrogramAbortError`), and the orchestrator re-exports
- `@dawcore/spectrogram/worker/spectrogram.worker` — the Worker module URL target (resolve with `new URL(..., import.meta.url)`)
- `@dawcore/spectrogram/orchestrator` — `SpectrogramOrchestrator` and helpers (`classifyViewport`, `groupContiguousChunks`, `ColorLUTCache`, and the rules both editors' spectrograms follow: `clipErrorAction`, what a render pass does when one clip fails, `clipAudioChanges`, which clips have new or released audio, and `drawHoldsUpScreen`, when a draw under way is stopped for what is on screen), with the worker client the orchestrator talks through (`createSpectrogramWorker`, `createSpectrogramWorkerPool`) but not the FFT computation, which runs in the worker script the page's `workerFactory` loads

## Examples & Documentation

- [`examples/dawcore-native/spectrogram.html`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/dawcore-native) — spectrogram tracks in `<daw-editor>` (`pnpm example:dawcore-native`)
- Guides: [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/)

## License

MIT
