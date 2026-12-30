---
'@waveform-playlist/core': minor
---

New `centrePlayhead(container, pixelPosition)` and `endCentring(container)`: scroll a timeline so that the playhead stands still in the middle, also on a dense screen, where a scroll position holds whole CSS pixels only and the line is drawn between them. The part of a pixel is a CSS `translate` of the container's first child when that has `SCROLL_CONTENT_ATTRIBUTE` (`data-scroll-content`); a sticky element inside it with `SCROLL_PINNED_ATTRIBUTE` (`data-scroll-pinned`) stays in place.
