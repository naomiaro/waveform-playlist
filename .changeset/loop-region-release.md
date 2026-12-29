---
'@waveform-playlist/ui-components': patch
---

A drag of the loop region in the timescale ends where the mouse is let go: a marker, the region, and a new one drawn on the ruler (`TimescaleLoopRegion`, `LoopRegionMarkers`). Before, it stayed at the last `mousemove`, so the position of a release with no move there was not counted. A release more than 3 px from the press with no move before it is a drag now; up to 3 px it is a click, as before.

A test that dispatches its own `mouseup` gives it the position of the release: `new MouseEvent('mouseup')` without one is at 0, 0, and the drag now ends there.
