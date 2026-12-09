---
'@waveform-playlist/browser': minor
---

A size given as text, from plain JavaScript, is read by HTML's rules, as `<daw-editor>` reads its attributes and properties (#1183): `<WaveformViewOptions>`'s `waveHeight`, `barWidth`, `barGap` and `progressBarWidth`, `<WaveformTimescale height>`, `<WaveformAnnotationBoxes height>`, both providers' `samplesPerPixel` and `MediaElementProvider`'s `playbackRate`. A height takes the integer rules of `<canvas height>` (`'40px'` is 40, `'64.9'` is 64), the others the float rules (`barWidth: '1.5px'` is 1.5, `playbackRate: '1.5'` is 1.5). Before, a height given as `'40'` was taken and one given as `'40px'` was replaced by the default with a warning, and `barWidth`, `barGap`, `progressBarWidth`, `samplesPerPixel` and `playbackRate` replaced any text by the default with a warning. Text that does not start with a number the option takes (`'wide'`, `'0'`) is still replaced by the default, with the same warning. The rules are `@waveform-playlist/core`'s `numberUnder` with its size rules.

The default zoom, zoom levels and provisional sample rate are core's `DEFAULT_SAMPLES_PER_PIXEL`, `DEFAULT_ZOOM_LEVELS` and `DEFAULT_SAMPLE_RATE` (1024, 256 to 8192, 48000, as before) (#1181).
