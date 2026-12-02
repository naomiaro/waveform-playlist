---
'@waveform-playlist/ui-components': patch
---

The canvases are drawn at the exact device pixel ratio. Under `DevicePixelRatioProvider` (both view roots of `@waveform-playlist/browser` mount one), `useDevicePixelRatio()` used to round a fractional ratio up: at a 125 % or 150 % display scale or browser zoom (1.25, 1.5) it gave 2, and each canvas held 2.56 or 1.78 times the device pixels it is shown at. It now gives the ratio as it is, as it already did without a provider, and as the spectrogram worker and the `@dawcore/components` elements already did. On the stem-tracks example the canvases took 11.2 MB instead of 28.6 MB at 1.25 and 16.1 MB instead of 28.6 MB at 1.5, with no visible change in sharpness in our runs (headless Chromium). Canvas widths and heights are now rounded to whole device pixels (`Channel`, `PianoRollChannel`, `SpectrogramChannel`, `SpectrogramLabels`, `TimeScale`): a fractional size was truncated, so a 1001 px chunk at 1.25 was 1251 device pixels for 1251.25.
