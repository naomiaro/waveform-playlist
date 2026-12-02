---
'@waveform-playlist/browser': patch
---

`WebAudioProvider` and `MediaElementProvider` each mount the `DevicePixelRatioProvider` of `@waveform-playlist/ui-components`; the view roots did. `useDevicePixelRatio()` anywhere under either provider (`SpectrogramProvider`, which sits above the view, or a canvas of your own) is the same value the view draws at, and follows a change of the ratio.
