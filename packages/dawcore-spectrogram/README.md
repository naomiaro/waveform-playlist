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

Give each clip's audio a name, `audio`: an object that stays the same for as long as the audio does, such as its `AudioBuffer`. Clips with the same one share the audio in the workers, and a clip registered again with the one it has sends nothing. So the list of clips can be handed over as it is after every change; what is as it was costs nothing:

```typescript
for (const id of orchestrator.registeredClipIds()) {
  if (!clips.has(id)) orchestrator.unregisterClip(id);
}
for (const clip of clips.values()) {
  orchestrator.registerClip({
    clipId: clip.id,
    trackId: clip.trackId,
    audio: clip.buffer,
    get channelData() {
      // Read only for audio the workers do not have.
      return Array.from({ length: clip.buffer.numberOfChannels }, (_, i) =>
        clip.buffer.getChannelData(i)
      );
    },
    sampleRate: clip.buffer.sampleRate,
    offsetSamples: clip.offsetSamples,
    durationSamples: clip.durationSamples,
  });
}
```

A canvas can say which part of the audio it shows (`part`), and what the view it is in shows (`viewBounds`, one function for all the canvases of a view). During a trim the new canvases then get the new part while those registered before keep theirs, and a clip drawn in two views is drawn first in both. `onDrawn` is called once the canvas has been drawn for the first time, for example to take an old one away:

```typescript
orchestrator.registerCanvas({
  ...registration,
  canvas: newCanvas,
  part: { offsetSamples: 24000, durationSamples: 96000 },
  viewBounds: () => boundsOf(scrollContainer),
  onDrawn: () => old.remove(),
});
```

`hasCanvas(canvasId)` says whether a canvas is registered.

The orchestrator renders in three tiers (what `setViewport` calls visible first, then its buffer range, then the rest during idle time), stops a computation whose result would not be used any more, or that holds up what is on screen, and groups contiguous chunks so non-adjacent regions never trigger one oversized FFT. Several small groups go to the workers at once.

`globalPixelOffset` of a registration is where the canvas starts on the timeline. For a clip that can move, make it a getter that gives the place it has now, and call `setViewport` after a move, also with the same range: what is drawn is not drawn again, and a canvas that came on screen while it waited is next. The registration object is kept and its place read again after each such call, so give every canvas an object of its own.

`visibleStartPx` and `visibleEndPx` can be getters too: they are read before each draw, so a view that scrolls between two calls is followed. Call `setViewport` on each scroll event all the same: the order follows the scroll by itself, but a computation under way off screen is stopped only by the call. Such a scroll by itself is not another range: a getter gives the same value now for the call before. Whether `setViewport` was given another range is told from the values the other fields had at the call before, and from what `visibleStartPx` and `visibleEndPx` of both objects give now. With getters for these two, give `bufferStartPx` and `bufferEndPx` as numbers that move with the scroll, in steps if you like: each step sends `viewport-ready` again.

What is on screen of every track is drawn first, then the buffer of every track, then the rest. `viewport-ready` comes once per track, when the browser has what is on screen of it, or its buffer when nothing of it is on screen. It comes again after `setViewport` with another range, which draws nothing twice, and after a change of the zoom or the pixel ratio, which draws everything again. Another look (`setConfig`, `setColorMap`, `setTrackSettings`) draws the tracks that look different by it, and the event comes for those alone: after a change of one track, do not wait for the others. A clip whose audio is not registered yet is not waited for, and is drawn when it is. `viewport-error` comes once per track and pass, however many of its clips fail.

## Entry Points

- `@dawcore/spectrogram` — `computeSpectrogram`, `computeSpectrogramMono`, `getColorMap`, `getFrequencyScale`, `computePaddedFftRange` (pure window-padded, clip-clamped FFT sample-range math; with `segments` for a clip whose pixels are of different lengths), worker factories (`createSpectrogramWorker`, `createSpectrogramWorkerPool`, `SpectrogramAbortError`), and the orchestrator re-exports
- `@dawcore/spectrogram/worker/spectrogram.worker` — the Worker module URL target (resolve with `new URL(..., import.meta.url)`)
- `@dawcore/spectrogram/orchestrator` — `SpectrogramOrchestrator` and helpers (`groupContiguousChunks`, `ColorLUTCache`), with the worker client the orchestrator talks through (`createSpectrogramWorker`, `createSpectrogramWorkerPool`) but not the FFT computation, which runs in the worker script the page's `workerFactory` loads

For drawing without the orchestrator:

- `createSpectrogramWorkerPool(createWorker, poolSize = 2)` computes the channels of a clip at the same time, one worker for each. `createWorker` makes a worker from the worker script; `poolSize` is how many are made at the start, 32 at most, and audio with more channels than that gets more.
- `SpectrogramWorkerApi` is the type of what it returns, and of what `createSpectrogramWorker` returns for a single worker: audio and canvases are registered with it, FFTs computed (`computeFFT`) and drawn (`renderChunks`).
- `groupContiguousChunks(chunks)` splits the canvases of a clip that are to be drawn into runs of neighbouring ones (by `chunkIndex`), so that each run gets one FFT and the audio between two runs is not computed.

## Upgrading

These are gone. The orchestrator does what they were for:

| Removed                                        | Instead                                                                                                                                                                                                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setClipPart(clipId, part)`                    | `part` on the canvases registered from then on, or `registerClip` again with the same `audio` and the new part                                                                                                                                       |
| `clipAudioChanges(held, clips)`                | Give each clip its `audio` and register all of them again: only new audio is sent. `registeredClipIds()` names those to take away                                                                                                                    |
| `clipErrorAction(error, isCurrent)`            | Nothing: the orchestrator goes on with the other clips and sends `viewport-error` once per track and pass. In code of your own around the worker pool: stop when the pass is over, skip the clip for a `SpectrogramAbortError`, report anything else |
| `groupRenderableChunks(chunks)`                | Nothing for canvases given to `registerCanvas`. For others, split by clip and channel and call `groupContiguousChunks` on each part                                                                                                                  |
| `classifyViewport(canvases, bounds)`           | Nothing with the orchestrator. In code of your own, compare where each canvas starts and ends with `visibleStartPx` and `visibleEndPx`, then with `bufferStartPx` and `bufferEndPx`                                                                  |
| `registeredAudioClipIds()` of a worker or pool | Nothing with the orchestrator: `registeredClipIds()` names its clips. Around a worker pool of your own, keep the ids you register, and forget them with the pool: a terminated one holds nothing                                                     |

The types `RenderableChunkLike`, `ClipErrorAction`, `ClipAudioChanges`, `CanvasMeta` and `ClassifiedTiers` went with them. `viewport-ready` comes again only for the tracks whose look changed.

## Examples & Documentation

- [`examples/dawcore-native/spectrogram.html`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/dawcore-native) — spectrogram tracks in `<daw-editor>` (`pnpm example:dawcore-native`)
- Guides: [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/)

## License

MIT
