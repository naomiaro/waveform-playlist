---
'@waveform-playlist/ui-components': major
---

`BeatsAndBarsProvider` no longer takes `snapTo`, and `useBeatsAndBars()` no longer returns it: the snap value is `snap` on browser's `ClipInteractionProvider`, a value of core's `SnapTo` (#1139). The `BeatsAndBarsSnapTo` type is removed; use core's `SnapTo`. A leftover `snapTo` prop from JavaScript is ignored. The provider keeps the tempo, the meter and the scale mode; in the `'temporal'` scale mode a musical snap value still snaps to its beats.

See the upgrade guide.
