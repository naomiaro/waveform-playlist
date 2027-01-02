---
'@dawcore/components': patch
'@dawcore/react': patch
'@dawcore/spectrogram': patch
---

React and `<daw-editor>` draw spectrograms with one class, `SpectrogramOrchestrator`, so that they draw the same things in the same order.

`<daw-editor>`: a change of one track's `spectrogramConfig` or `spectrogramColorMap` draws only that track again, and `daw-spectrogram-ready` comes for it alone. Before, every track was drawn again and sent the event, so code that changes one track and then waits for the event of all of them waits for ever: wait for the `trackId` of the track that was changed. A config or colour map equal to the one there is draws nothing.

`<daw-editor>` with many short clips draws them sooner: several small computations go to the workers at once. The halves of a split clip share its audio in the workers, where each had a copy.

`SpectrogramProvider`: after a change the picture before it stays until the browser has the new one, and the channels of a trimmed clip change together. What is off screen waits up to 100 ms for what is on screen to be shown. When clips of a track cannot be drawn, one warning is written per track and pass.

New in `@dawcore/spectrogram`, on `SpectrogramOrchestrator`: `registerClip` takes `audio`, an object that stands for the audio (its `AudioBuffer`). Clips with the same one share the audio in the workers, and a clip registered again with it sends nothing, so that a list of clips can be registered as it is after every change. A canvas takes `part`, the part of the audio it shows, and `viewBounds`, what its view shows, for a clip drawn in several views. `registeredClipIds()` and `hasCanvas(canvasId)` say what is registered. `viewport-ready` comes again only for the tracks whose look changed. Its `generation` goes up with another look, zoom, rate or pixel ratio, and with nothing else. A canvas whose clip has no audio yet is not waited for.

Removed from `@dawcore/spectrogram`:

- `SpectrogramOrchestrator.setClipPart()`: give the canvases their `part`, or register the clip again with the same `audio` and the new part.
- `clipAudioChanges` and the type `ClipAudioChanges`: register every clip with its `audio`; only new audio is sent. `registeredClipIds()` names those to take away.
- `clipErrorAction` and the type `ClipErrorAction`: the orchestrator does this. Around a worker pool of your own, skip the clip for a `SpectrogramAbortError` and report any other error.
- `groupRenderableChunks` and the type `RenderableChunkLike`: `registerCanvas` needs no groups. For chunks of your own, split them by clip and channel and call `groupContiguousChunks`.
- `registeredAudioClipIds()` of a worker and of a worker pool: the orchestrator's `registeredClipIds()` names its clips. Around a worker pool of your own, keep the ids you register.
- `computePaddedFftRange` and the type `PaddedFftRangeParams`: the orchestrator asks for the range its canvases need. In code of your own, take the samples the canvases show and `fftSize` more on each side, inside the part the clip plays.
