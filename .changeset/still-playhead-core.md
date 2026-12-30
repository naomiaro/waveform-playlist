---
'@waveform-playlist/core': minor
---

New `centrePlayhead(container, pixelPosition)` and `endCentring(container)`: scroll a timeline so that the playhead stands still in the middle, on a screen of any density. Both move by whole device pixels; where the browser keeps a scroll position in whole CSS pixels only, the rest is a CSS `translate` of the container's first child, when that has `SCROLL_CONTENT_ATTRIBUTE` (`data-scroll-content`). A sticky element inside it with `SCROLL_PINNED_ATTRIBUTE` (`data-scroll-pinned`) stays in place.
