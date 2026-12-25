---
'@waveform-playlist/core': minor
'@waveform-playlist/ui-components': minor
'@waveform-playlist/browser': minor
'@waveform-playlist/recording': minor
'@waveform-playlist/worklets': patch
'@dawcore/components': patch
---

From 2 samples per pixel and closer, both editors draw the waveform as a line through the audio's samples, straight from each sample to the next, in place of bars. A bar goes from its lowest to its highest sample, so at 1 sample per pixel it had no height and the clip was blank; below 1 it was blank too. Silence is a flat line in the middle there. The line is drawn from peaks of one sample each, so pre-computed peaks that are coarser go on as bars, and farther out nothing changes. `barWidth`, `barGap` and `roundedBars` say how bars look and do not apply to the line. A take is drawn the same way while it is recorded, and `<daw-player>` and `MediaElementProvider` draw a line where their peaks have one sample each.

For the line, peaks at 2 samples per pixel are made with one for each sample, twice as many as before. The line of a clip whose audio goes on after it, the left half of a split, ends on its way to the next sample, so it runs through the split.

`WebAudioProvider` generates peaks finer than 128 samples each when the zoom shown needs them, and frees them 2 s after no clip does, as `<daw-editor>` already did. Before, it made them for the finest of `zoomLevels` when the audio came, and kept them: 7 minutes of stereo audio with a level of 1 took 160 MB for them also at a zoom of 1024. With a level below 128 a clip is now blank for a moment on the zoom in; the default levels stop at 256. With such a level, the levels from 128 up are drawn from peaks of 128 samples, so one that is no multiple of 128 (300, say) can have slightly taller bars, the same as in `<daw-editor>`.

In beats mode the bars of `<daw-editor>` fill the clip's box, each sound at its place, also while a take is recorded. They were cut at the zoom rounded up to whole samples and ended before the box: by 2% at 22.6 samples per pixel, by 19% at 3.25.

New in core: `sampleLineZoom`, `generatedPeaksScale`, `sampleLinePeaks`, `addSampleLineToPath`, `SAMPLE_LINE_STYLE`, `GeneratedPeaks` (the store of generated peaks that frees the finer ones), the types `SampleLine` and `ResampledPeaks`, and the optional field `lineSamplesPerPixel` of `PeakData` and `RecordingProgress`: how many samples fill a pixel, set where the peaks are to be drawn as a line. `Channel` and `SmartChannel` (ui-components) have a prop of that name, `<daw-waveform>` a property. The peer range of `@dawcore/components` on `@waveform-playlist/core` is now `>=15.0.0-next.33 <16.0.0-0`.

`peaksReachZoom` (core): peaks of one sample each reach every zoom, below 1 sample per pixel too.

Core's `generatePeaks` at 1 sample per pixel gives the sample as both the minimum and the maximum of its pair, as the peaks worker does; it gave 0 for one of them. Peaks the worker makes of audio over full scale at 1 sample per pixel are cut at full scale; they went round to the other end.

`WebAudioProvider` draws clips from their audio when its finest zoom level is not a whole number (`zoomLevels={[1.5, 256]}`).
