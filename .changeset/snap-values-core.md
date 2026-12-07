---
'@waveform-playlist/core': major
---

Snap values for both editors (#1139).

- `SnapTo` gains `'smart'` (the smallest step the ruler drawn shows), `'1/64'`, `'1/128'`, `'1/32T'`, `'1/64T'`, and the time values `'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'` and `'sample'`. An exhaustive `switch` or a `Record<SnapTo, …>` over it needs the new cases, so this is a major: see the upgrade guide.
- New: `SNAP_TO_VALUES` (every value), `isSnapTo(value)`, `isMusicalSnap(value)`, `isTimeSnap(value)`, `snapsInTicks(value, scaleMode)`; `snapTick(tick, snapTo, grid)` snaps a position in ticks (musical values, and `'smart'` on the beats ruler's step at the zoom, `TickSnapGrid`), and `snapTickLine(tick, snapTo, grid)` gives its line or `null` where there is no grid, so a caller that holds a time keeps it exactly there; `snapSample(sample, snapTo, grid)` snaps a position in samples with any value (`SampleSnapGrid`; a musical value through the grid's `tempo`, a `SnapTempo`, for which `constantTempo(bpm, timeSignature, ppqn?)` makes one tempo and one meter). Both return the position unchanged for `'off'`, for a value that is not a `SnapTo`, where there is no step, and for a tempo or meter that gives no grid (a bpm of 0, `NaN` or `Infinity`, a denominator of 0), never `NaN`.
- `snapToTicks` returns 0 for a value that is not musical, so `snapTickToGrid` returns the tick unchanged for it. Before, for a value that is not a `SnapTo`, `snapToTicks` returned `undefined` and `snapTickToGrid` returned `NaN`.
