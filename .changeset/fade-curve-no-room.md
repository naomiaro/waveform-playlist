---
'@waveform-playlist/core': patch
---

A fade whose rest is shorter than one step of the double at its start time (a start a hair before a fade's end, late in a long session) is no longer scheduled as a value curve or ramp of no length: the fade's last value is set at that time. WebKit refused the curve of no length where the next fade's curve met it (`NotSupportedError: Events are overlapping`), for typed `sCurve` and `logarithmic` fades (and an untyped fade, now logarithmic): a live player caught it and played the clip without its fades, and both offline exports (browser's `useExportWav`, `<daw-editor>`'s `exportAudio()`) threw. Chromium and Firefox accepted it. The unit curve of each value-curve type is now made once and reused (each schedule scales it into an array of its own), so a clip start no longer builds a 10,000-point curve per fade.
