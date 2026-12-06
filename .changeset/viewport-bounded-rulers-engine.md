---
'@waveform-playlist/engine': major
---

`calculateViewportBounds`, `getVisibleChunkIndices` and `shouldUpdateViewport` are removed from the engine: import them from `@waveform-playlist/core`, where both editors read them. `calculateViewportBounds` and `shouldUpdateViewport` behave as before. Core's `getVisibleChunkIndices` takes an optional fifth argument, `originX` (the content's left edge in the scroll container), computes the visible chunks with `floor` and `ceil` instead of visiting every chunk of the width, and returns no chunks when an argument is not a finite number: the engine's returned every chunk for a `visibleStart` of `-Infinity` and a `visibleEnd` of `Infinity`, and did not return for a `totalWidth` of `Infinity`. See the upgrade guide.
