---
'@waveform-playlist/webaudio-peaks': major
---

`extractPeaksFromBuffer(source, samplesPerPixel?)` makes one peak per 1024 samples when `samplesPerPixel` is left out, where it was 1000: the zoom both editors start at, `@waveform-playlist/core`'s `DEFAULT_SAMPLES_PER_PIXEL` (#1181). A call that leaves it out gets fewer peaks (3072 samples give 3, where they gave 4). Pass `1000` to keep the old peaks: `extractPeaksFromBuffer(source, 1000)`.
