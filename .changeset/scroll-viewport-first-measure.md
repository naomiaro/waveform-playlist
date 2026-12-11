---
'@waveform-playlist/ui-components': patch
---

`WaveformFrame` measures its scroll area when it mounts, before the first paint, as `ScrollViewportProvider` was written to. The provider was inside the scroll area, and from there the scroll area's ref was not attached yet when the provider measured, so the first measurement waited for the `ResizeObserver`, one animation frame later, and until then the visible chunks were worked out from the window's width. The provider now wraps the scroll area. A `ScrollViewportProvider` of your own goes around the element that scrolls, not inside it, for the same reason (#1127).
