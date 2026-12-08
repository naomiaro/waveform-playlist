---
'@waveform-playlist/core': patch
---

`snapSampleToBeats` checks its `ppqn` with `isValidPpqn`, the ppqn rule of the engine, the transport, dawcore and the Tone.js adapter (#1176). A ppqn that is not a whole number (1.5, 0.5) now returns the position unchanged instead of snapping.
