---
'@waveform-playlist/core': minor
'@waveform-playlist/ui-components': minor
'@waveform-playlist/browser': minor
'@waveform-playlist/recording': minor
'@waveform-playlist/worklets': patch
'@dawcore/components': patch
---

From 2 samples per pixel and closer, both editors draw the waveform as a line through the audio's samples, straight from each sample to the next, in place of bars. A bar goes from its lowest to its highest sample, so at 1 sample per pixel it had no height and the clip was blank; below 1 it was blank too. Silence is a flat line in the middle there. The line is drawn from peaks of one sample each, so pre-computed peaks that are coarser go on as bars, and farther out the waveform stays bars. `barWidth`, `barGap` and `roundedBars` say how bars look and do not apply to the line. A take is drawn the same way while it is recorded, and `<daw-player>` and `MediaElementProvider` draw a line where their peaks have one sample each.

For the line, peaks at 2 samples per pixel are made with one for each sample, twice as many as before. The line of a clip whose audio goes on after it, the left half of a split, ends on its way to the next sample, so it runs through the split.

Every bar of a clip drawn from its audio goes from the lowest to the highest sample under its pixel now, in both editors and at any zoom, in beats mode and under a changing tempo too (one that glides is followed to a ten-thousandth of a pixel, and no closer than a tick). Under `mono` a stereo clip's bars still average each channel's lowest and highest value, while the line is the true mix of the channels: channels that cancel each other show bars, and a flat line at the closest zooms. `<daw-editor>` had taller bars at zooms that are no power of two: at 37 samples per pixel up to 29 of 100 rows too tall, for audio with short peaks. Both editors generate one set of peaks per audio buffer, a peak for each 128 samples, and read the audio itself at the edges of a pixel, so a zoom in below 128 starts no job, takes no memory for finer peaks and leaves no clip blank. (Earlier prereleases of `<daw-editor>` made finer peaks for such a zoom.) `WebAudioProvider` made peaks for the finest of `zoomLevels` when the audio came, and kept them: 7 minutes of stereo audio with a level of 1 took 160 MB for them also at a zoom of 1024.

In beats mode the bars of `<daw-editor>` fill the clip's box, each sound at its place, also while a take is recorded. They were cut at the zoom rounded up to whole samples and ended before the box: by 2% at 22.6 samples per pixel, by 19% at 3.25. Under a changing tempo the waveform is as wide as its box too: where the tempo rises it ended before it, by 360 of 840 pixels for 2 seconds that go from 120 to 240 bpm at half a second. A trim drag and a running take are drawn at the changing tempo there; they were drawn at a constant one. A trim that is cancelled, or released where it began, leaves the waveform as it was; it could end half a tick off. Bars of given peaks stand `barWidth` and `barGap` apart there; they began anew every 80 ticks, so some were wider. MIDI notes and spectrograms were drawn at the rounded zoom too, and are at their place now, except under a changing tempo, which they do not follow inside a clip.

New in core: `sampleLineZoom`, `generatedPeaksScale`, `sampleLinePeaks`, `addSampleLineToPath`, `SAMPLE_LINE_STYLE`, `cutAudioPeaks` (the peaks to draw of a clip's audio at a zoom), `audioBars` and `audioSamples` (its two halves), `GENERATED_PEAKS_SCALE`, the types `SampleLine`, `GeneratedAudioPeaks`, `AudioPart`, `AudioPixels` and `AudioPeaksView`, and the optional field `lineSamplesPerPixel` of `PeakData` and `RecordingProgress`: how many samples fill a pixel, set where the peaks are to be drawn as a line. `Channel` and `SmartChannel` (ui-components) have a prop of that name, `<daw-waveform>` a property. The peer range of `@dawcore/components` on `@waveform-playlist/core` is now `>=15.0.0-next.38 <16.0.0-0`.

`peaksToDraw` (core) gives generated peaks at every zoom where they are wanted, as they are cut with the audio. `peaksReachZoom`: peaks of one sample each reach every zoom, below 1 sample per pixel too.

Core's `generatePeaks` at 1 sample per pixel gives the sample as both the minimum and the maximum of its pair, as the peaks worker does; it gave 0 for one of them. Peaks the worker makes of audio over full scale at 1 sample per pixel are cut at full scale; they went round to the other end. `generatePeaks` and `appendPeaks`, which the preview of a take is drawn from, cut both values of a pair at full scale. At a zoom that is no whole number they leave no sample out: at 300.5 samples per pixel every second bar of a running take was blank.

`WebAudioProvider` draws clips from their audio when its finest zoom level is not a whole number (`zoomLevels={[1.5, 256]}`).

A scroll in `<daw-editor>` draws only the parts of the waveforms that come into view. Every canvas in view was drawn again at each step.

The waveform of `<daw-player>` fills its width. It ended before it where the peaks file has no whole scale for that width: 1 second of a file of 256 samples per peak filled 188 of 701 pixels. The labels of its ruler are at the exact zoom.
