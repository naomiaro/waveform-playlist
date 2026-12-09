---
'@waveform-playlist/ui-components': major
---

`WaveformViewInfoContext`'s value without a provider above (a `SmartScale`, or a `SmartChannel` drawing a piano roll, without a root of `@waveform-playlist/browser`) has `samplesPerPixel` 1024, the zoom both editors start at, where it was 1000 (#1181). A `SmartScale` drawn so is about 2% narrower. Its `sampleRate` is still 48000. Both are `@waveform-playlist/core`'s `DEFAULT_SAMPLES_PER_PIXEL` and `DEFAULT_SAMPLE_RATE`. `SmartScale` and the time formatting test their numbers with core's `isPositiveFinite` (the same values pass). The window width a server render assumes is core's `SERVER_WINDOW_WIDTH` (1024, as before).

`Clip`'s `sampleRate`, when it is not given, is core's `DEFAULT_SAMPLE_RATE`, 48000 (was 44100): it sizes the fade overlays. browser's views pass it to every `Clip` that draws fades.
