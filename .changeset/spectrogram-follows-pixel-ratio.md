---
'@waveform-playlist/spectrogram': patch
---

`SpectrogramProvider` draws at the device pixel ratio the view's canvases are sized for (`useDevicePixelRatio()`, from the provider's `DevicePixelRatioProvider`) and draws every spectrogram again when the ratio changes (a browser zoom, a window moved to another screen). It read `window.devicePixelRatio` on each render pass and did not draw again on a change. The package now depends on `@waveform-playlist/ui-components` and declares the peers that package forwards (`@dnd-kit/dom`, `@dnd-kit/react`, `react-dom`), which an app using `@waveform-playlist/browser` already has installed.
