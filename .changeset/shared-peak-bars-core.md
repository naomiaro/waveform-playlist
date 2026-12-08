---
'@waveform-playlist/core': minor
---

New: the waveform bar drawing of both editors, in one place (#819). Until now ui-components and `@dawcore/components` each kept a copy, and the copies had drifted. `barStep(barWidth, barGap)` is the distance from one bar to the next in whole peaks (one peak is one pixel): `barWidth + barGap` rounded up, and at least 1, so with a gap of 0 or more bars never overlap. `aggregatePeaks`, `scalePeakByGain` and `calculateBarRects` give a bar's peaks and its rectangle. A bar covers its peaks' real range, so a bar whose peaks share a sign stays on its side of the centre line. `addBarToPath` adds a rounded rectangle to a canvas path, square where the canvas has no `roundRect`. Also `calculateFirstBarPosition` and the types `WaveformDrawMode` (which moves here from ui-components), `AggregatedPeak` and `BarRect`.
