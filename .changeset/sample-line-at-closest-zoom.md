---
'@waveform-playlist/core': minor
'@waveform-playlist/ui-components': minor
'@waveform-playlist/browser': minor
'@waveform-playlist/recording': minor
'@waveform-playlist/worklets': patch
'@dawcore/components': patch
---

From 2 samples per pixel and closer, both editors draw the waveform as a line through the audio's samples, straight from each sample to the next, in place of bars. A bar goes from its lowest to its highest sample, so at 1 sample per pixel it had no height and the clip was blank; below 1 it was blank too. Silence is a flat line in the middle there. The line is drawn from peaks of one sample each, so pre-computed peaks that are coarser go on as bars, and farther out nothing changes. `barWidth`, `barGap` and `roundedBars` say how bars look and do not apply to the line. A take is drawn the same way while it is recorded, and `<daw-player>` and `MediaElementProvider` draw a line where their peaks have one sample each.

For the line, peaks at 2 samples per pixel are made and kept with one for each sample, twice as many as before.

New in core: `sampleLineZoom`, `generatedPeaksScale`, `sampleLinePeaks`, `addSampleLineToPath`, `SAMPLE_LINE_STYLE`, the type `SampleLine`, and the optional field `lineSamplesPerPixel` of `PeakData` and `RecordingProgress`: how many samples fill a pixel, set where the peaks are to be drawn as a line. `Channel` and `SmartChannel` (ui-components) have a prop of that name, `<daw-waveform>` a property. The peer range of `@dawcore/components` on `@waveform-playlist/core` is now `>=15.0.0-next.33 <16.0.0-0`.

`peaksReachZoom` (core): peaks of one sample each reach every zoom, below 1 sample per pixel too.

Core's `generatePeaks` at 1 sample per pixel gives the sample as both the minimum and the maximum of its pair, as the peaks worker does; it gave 0 for one of them. Peaks the worker makes of audio over full scale at 1 sample per pixel are cut at full scale; they went round to the other end.

`WebAudioProvider` draws clips from their audio when its finest zoom level is not a whole number (`zoomLevels={[1.5, 256]}`).
