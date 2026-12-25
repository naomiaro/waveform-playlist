---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@waveform-playlist/playout': patch
'@dawcore/components': patch
---

`<daw-editor>` draws a clip's own `waveformData`, with or without an `audioBuffer`, as the React editor does (#1262). A loaded clip with peaks and no audio was an empty box with a warning; the warning is now only for a clip with neither. A `peaks-src` file at another sample rate than the adapter's `AudioContext` is drawn scaled to its clips, while the audio loads and after, where it was ignored; and a file that arrives after its clip's audio is drawn as one that arrived before it. The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.27 <16.0.0-0`.

New option `regeneratePeaks`, off by default, one setting for the whole editor: `<WebAudioProvider regeneratePeaks>` and `<daw-editor regenerate-peaks>`. Peaks at another sample rate than the context are drawn scaled; with the option on, peaks generated from the clip's audio replace them once these are ready. A clip without audio keeps its scaled peaks, and peaks at the context's rate are never replaced.

In both editors, peaks shorter than their clip fill only their own part of it. In the React editor, peaks at another rate than the context were stretched over the whole clip.

The React editor stops zooming in at the finest of its `zoomLevels` that every clip has peaks for, as `<daw-editor>` does, until the peaks generated from the clips' audio are ready; a clip was drawn empty at a finer zoom. `useZoom().canZoomIn` is false there. A zoom that is already finer moves out to that level, with a warning, and stays there, so a page that starts finer than its peaks files is zoomed out after loading. `<daw-editor>` now logs its warning for such a move too. In the React editor a clip has as many lanes as its audio at every zoom, also with a peaks file of another channel count, and keeps them past the end of its peaks.

Core: `finestZoomOfClips(clips, viewRate)`, the zoom limit, and `drawnRows(count, peaks)`, a clip's lanes, both read by the two editors. Also `peaksReachZoom(peaks, samplesPerPixel, viewRate)`, `wantsGeneratedPeaks(given, view)`, `peaksToDraw(given, generated, view)` and the type `PeaksView`, the rules both editors choose a clip's peaks by; `fitPeaksToWidth` takes a third argument, `fullLength`, the number of bins the whole width stands for. The warnings of `createClipFromSeconds` (core) and `configureGlobalContext` (playout) about peaks at another rate say that they are drawn scaled.
