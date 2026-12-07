---
'@dawcore/components': patch
---

`<daw-waveform>` draws its bars with core's bar helpers, which the React editor's `Channel` uses too (#819):

- **A fractional `bar-width` plus `bar-gap` steps by whole pixels in every draw.** The step is rounded, and at least 1. Before, only a waveform with `segments` rounded. The full draw and the redraw of changed peaks (during a recording) stepped by the fraction and read a bar's peaks from the middle of a min/max pair. The bar keeps its width.
- **A bar whose peaks share a sign stays on its side of the centre line.** It was drawn mirrored across the centre line; bars that cross the line are drawn exactly as before.
- **`<daw-piano-roll>` draws its notes with square corners on a canvas without `roundRect`** (Safari before 16.4, Firefox before 112). It used to throw there.

The peer range on `@waveform-playlist/core` starts at 14.0.0-next.7, the first version with `barStep`, `aggregatePeaks`, `scalePeakByGain`, `calculateBarRects` and `addBarToPath`.
