---
'@waveform-playlist/core': minor
'@dawcore/react': patch
'@dawcore/components': patch
---

The console warning about a loaded clip with no audio and no waveform data is written once for as long as the clip has nothing, and only in development. A clip that had something in between, or was taken away and comes back, is told of again. It was written again for every such clip on each change of the tracks, in production too. Both editors now write the same message: `[waveform-playlist] Clip "<id>" has no audio data or waveform data: it is drawn blank`. `WebAudioProvider` now also writes it for a clip whose `waveformData` cannot be used (no valid sample rate, duration or scale), as `<daw-editor>` does.

`waveformData` that cannot be used says nothing about a clip that is still loading, its length included. Core's `waveformDataSeconds` is now also `undefined` for a `scale` that is not a finite number above 0, so `loadingClipSpan` gives such a clip its own `duration`, or no length when it has none. In both editors the clip's box, and the place on the track that other clips cannot overlap, are as long as its `duration`; both were cut to the data's length, except the box in `<daw-editor>`. `<daw-editor>` draws no box for a loading clip whose `start` or `offset` is not a finite number of 0 or more, or whose `duration` is given and is not one above 0, as `WebAudioProvider` does not. It drew one for a wrong `start` or `offset` beside a `duration` and no usable `waveformData`, for a `duration` of `Infinity`, and for more such times on a clip with a peaks file.

An arrangement with a loading clip whose `start` or `offset` is `NaN` or `Infinity` no longer stops `<daw-editor>` when the clip has peaks. Setting `editor.arrangement` threw `RangeError: Offset is outside the bounds of the DataView` before the tracks were drawn, and with a peaks file the error was an unhandled rejection. A loading clip whose `waveformData` cannot be cut (an object with the numbers alone) no longer stops it either: the clip is drawn blank with a warning, as in `WebAudioProvider`.

`@waveform-playlist/core` exports the two rules both editors use: `usableWaveformData(clip)`, a clip's `waveformData` when it can be drawn from, and `warnClipsWithNothingToDraw(tracks, told?)`, that warning.
