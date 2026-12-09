---
'@waveform-playlist/ui-components': patch
---

`WaveformViewInfoContext`'s value without a provider above (a `TimeScale`, `SmartScale` or `Channel` drawn without a root of `@waveform-playlist/browser`) has `samplesPerPixel` 1024, the zoom both editors start at, where it was 1000 (#1181). Such a part draws about 2% narrower. Its `sampleRate` is still 48000. Both are `@waveform-playlist/core`'s `DEFAULT_SAMPLES_PER_PIXEL` and `DEFAULT_SAMPLE_RATE`. The window width a server render assumes is core's `SERVER_WINDOW_WIDTH` (1024, as before).
