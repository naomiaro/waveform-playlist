---
'@waveform-playlist/core': patch
'@dawcore/components': patch
---

Every function that takes a ppqn judges it with `isValidPpqn` (a whole number from 1 to 2^53 - 1), the ppqn rule of the engine, the transport, dawcore and the Tone.js adapter (#1176). A ppqn that is not a whole number (1.5, 0.5) gave a grid; it now gives none, as 0, `NaN` and a negative ppqn already did:

- `snapSampleToBeats`, `snapTick`, `snapSample` and `snapTickToGrid` return the position unchanged, and `snapTickLine` returns `null`.
- `snapToTicks` returns 0.
- `computeMusicalTicks` returns no ticks, and `ticksToBarBeat` returns `{ bar: 1, beat: 1 }`.
- `<daw-grid>` draws no stripes for a `ppqn` property `isValidPpqn` refuses (`<daw-editor>` gives it only a valid one).
