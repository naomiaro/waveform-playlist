---
'@dawcore/transport': patch
---

`TempoMap` checks its `ppqn` with `@waveform-playlist/core`'s `isValidPpqn`, the one ppqn rule; the same values are refused, with the same error, as before.
