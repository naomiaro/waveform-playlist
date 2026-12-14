---
'@waveform-playlist/core': patch
'@dawcore/components': patch
---

The snaps and the beats ruler judge their `ppqn` with `isValidPpqn` (a whole number from 1 to 2^53 - 1), the ppqn rule of the engine, the transport, dawcore and the Tone.js adapter (#1176). A `ppqn` it refuses (0, a negative or fractional number, `NaN`, an infinity, a whole number above 2^53 - 1) gives no grid:

- `snapSampleToBeats`, `snapTick`, `snapTickToGrid`, and `snapSample` with a musical value or `'smart'` in beats mode, return the position unchanged; `snapTickLine` returns `null`.
- `snapToTicks` returns 0.
- `computeMusicalTicks` returns no ticks, and `ticksToBarBeat` returns `{ bar: 1, beat: 1 }`.
- `<daw-grid>` in beats mode draws no lines or stripes, and `<daw-ruler>` in beats mode no ticks, for a `ppqn` property it refuses (`<daw-editor>` gives them only a valid one).

Before, a fractional `ppqn` (1.5, 0.5) and a whole one above 2^53 - 1 gave a grid at that `ppqn` in the functions v17 had (`snapTickToGrid`, `snapToTicks`, `computeMusicalTicks`, `ticksToBarBeat`; the others are new in this release; at `2 ** 53`, `snapTickToGrid` moved a tick to 0). `NaN` gave `NaN` from `snapToTicks`, `snapTickToGrid` and `ticksToBarBeat`, an infinite `ppqn` gave `NaN` from `snapTickToGrid`, and `snapToTicks` gave a negative or infinite size for a negative or infinite `ppqn`. Conversions that take a `ppqn` (`ticksPerBeat`, `ticksToSamples`, `constantTempo`, …) do not judge it.
