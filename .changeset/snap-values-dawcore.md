---
'@dawcore/components': patch
---

`<daw-editor snap-to>` takes every value of core's `SnapTo` and snaps with it in both scale modes, at every place a pointer places a time: clip moves and trims, selections, the seek click, and annotation edges, seconds- and tick-based (#1139). In time mode a musical value snaps to the beats of `bpm` and `timeSignature` or `meterEntries` (120 and 4/4 by default), or of the page's tempo callbacks. Before, time mode snapped nothing, and the edges of seconds-based annotations snapped in neither mode. A removed attribute, `null` and `undefined` are `'off'` (a removed attribute gave positions of `NaN` in beats mode before). A value that is not a `SnapTo` is kept as given and snaps nothing, with one warning per value; before, it gave positions of `NaN` in beats mode and did nothing in time mode. The peer range on `@waveform-playlist/core` starts at 14.0.0-next.1, the first version with these snaps.
