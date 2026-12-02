---
'@waveform-playlist/ui-components': patch
---

The canvases are drawn at the exact device pixel ratio. Under `DevicePixelRatioProvider` (`WebAudioProvider` and `MediaElementProvider` of `@waveform-playlist/browser` mount one), `useDevicePixelRatio()` used to round a fractional ratio up: at a 125 % or 150 % display scale or browser zoom (1.25, 1.5) it gave 2, and each canvas held 2.56 or 1.78 times the device pixels it is shown at. It now gives the ratio as it is, as it already did without a provider, and as the spectrogram worker and the `@dawcore/components` elements already did. On the stem-tracks example the canvases took 11.2 MB instead of 28.6 MB at 1.25 and 16.1 MB instead of 28.6 MB at 1.5, with no visible change in sharpness in our runs (headless Chromium). Canvas widths and heights are now rounded to whole device pixels (`Channel`, `PianoRollChannel`, `SpectrogramChannel`, `SpectrogramLabels`, `TimeScale`): a fractional size was truncated (a 101 px track at 1.25 is 126.25 device pixels; the last chunk of a 1001 px clip, 1 px wide, is 1.25). Each drawing is scaled to fill its rounded canvas, so the last column and row of a canvas are not left half drawn.

If your app sizes a canvas of its own from `useDevicePixelRatio()`, round the product (`Math.round(cssSize * ratio)`): under the provider the value can now be fractional too.
