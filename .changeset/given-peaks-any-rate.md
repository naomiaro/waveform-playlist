---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@waveform-playlist/playout': patch
'@dawcore/components': patch
---

`<daw-editor>` draws a clip's own `waveformData`, with or without an `audioBuffer`, as the React editor does (#1262). A loaded clip with peaks and no audio was an empty box with a warning; the warning is now only for a clip with neither. A `peaks-src` file at another sample rate than the adapter's `AudioContext` is drawn scaled to its clips, while the audio loads and after, where it was ignored; and a file that arrives after its clip's audio is drawn as one that arrived before it. The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.32 <16.0.0-0`.

New option `regeneratePeaks`, off by default, one setting for the whole editor: `<WebAudioProvider regeneratePeaks>` and `<daw-editor regenerate-peaks>`. Off, a clip with pre-computed peaks is drawn only from them, at every zoom, and nothing is generated from its audio: peaks at another sample rate than the context are drawn scaled, and at a zoom finer than the peaks reach the clip keeps its box and its lanes and is blank, with one console warning. On, peaks generated from the clip's audio replace those at another rate, and are drawn at the zooms that peaks at the context's rate do not reach. The earlier prereleases drew such a zoom from the audio without an option.

No clip's peaks limit or move the zoom, in either editor. `<daw-editor>` stopped the zoom at the scale of a `peaks-src` file, and at 128 samples per pixel for a clip drawn from its audio; it now generates finer peaks when a zoom needs them, the clip is blank until they are ready, and they are freed a moment after the zoom is back at 128 or above. Audio that arrives before its `peaks-src` file waits for the file, which is asked for again when the editor is moved or its arrangement swapped away and back meanwhile: nothing is generated from it meanwhile, and the clip, which can be played and edited, keeps its dimmed box.

`<daw-waveform>` draws a clip of millions of peaks (a few minutes at 1 sample per pixel) without listing each of them, which took seconds and failed above 16.7 million. It keeps a canvas for each part of the waveform while it is scrolled: a part could stay blank, or show the bars of the part beside it, after a scroll. Peaks replaced by fewer or none at the same length leave nothing of the old ones.

In both editors, peaks shorter than their clip fill only their own part of it. In the React editor, peaks at another rate than the context were stretched over the whole clip. A clip has as many lanes as its audio at every zoom, also with a peaks file of another channel count, and keeps them past the end of its peaks. Peaks at another rate are drawn nearer to their place: every sound was drawn about a pixel early.

New in core: `peaksReachZoom`, `wantsGeneratedPeaks`, `peaksToDraw` and the type `PeaksView` (which of a clip's given and generated peaks to draw), `drawnRows` (a clip's rows, an empty one where its peaks have none), and the third argument of `fitPeaksToWidth`, the clip's length in bins.

The warnings of `createClipFromSeconds` (core) and `configureGlobalContext` (playout) about peaks at another rate say that they are drawn scaled.
