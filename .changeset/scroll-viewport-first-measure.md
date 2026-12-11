---
'@waveform-playlist/ui-components': patch
---

`WaveformFrame` measures its scroll area in the commit of its first render, as `ScrollViewportProvider` was written to, and the views take the measured width right after mounting. The provider was inside the scroll area, and from there the scroll area's ref was not attached yet when the provider measured, so the first measurement waited for the `ResizeObserver` and the animation frame after it, and until then the visible chunks were worked out from the window's width. The provider now wraps the scroll area. A `ScrollViewportProvider` of your own goes around the element that scrolls, not inside it, for the same reason (#1127).
