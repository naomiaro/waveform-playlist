---
'@waveform-playlist/ui-components': patch
---

A drag of the loop region in the timescale ends where the mouse is let go: a marker, the region, and a new one drawn on the ruler (`TimescaleLoopRegion`, `LoopRegionMarkers`). Before, it stayed at the last `mousemove`, so the position of a release with no move there was not counted. A release more than 3 px from the press with no move before it is a drag now; up to 3 px it is a click, as before.

The drag also ends, where it is, when its release was lost (the window loses the focus, the browser takes the pointer, or the mouse moves with the button up), at the next press on a loop region, and when the component goes away. Before, it went on, and the next release ended it. The release of another button no longer ends it.

A test that dispatches its own events gives the `mouseup` the position of the release (`new MouseEvent('mouseup')` without one is at 0, 0, and the drag now ends there) and a `mousemove` its `buttons: 1`.
