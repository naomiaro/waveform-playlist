---
'@waveform-playlist/spectrogram': patch
---

`SpectrogramProvider` draws at the device pixel ratio the view's canvases are sized for (`useDevicePixelRatio()`, from the provider's `DevicePixelRatioProvider`) and draws every spectrogram again when the ratio changes (a browser zoom, a window moved to another screen). It read `window.devicePixelRatio` on each render pass and did not draw again on a change. The package now depends on `@waveform-playlist/ui-components` and declares the peers that package forwards (`react-dom`, and `@dnd-kit/dom` and `@dnd-kit/react` as optional peers, as there), which an app using `@waveform-playlist/browser` already has installed.

A redraw that a newer one replaced before it finished is no longer lost. Each change (a track's spectrogram settings, a canvas appearing, a new ratio) starts a new pass and abandons the one in progress, and what the abandoned pass had not drawn yet was dropped: a settings change of one track during a ratio redraw left the other tracks at the old ratio, and a canvas that appeared while a pass was running was never drawn if another track's settings changed next. The new pass now draws those clips too.
