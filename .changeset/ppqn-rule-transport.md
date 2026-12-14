---
'@dawcore/transport': patch
---

`TempoMap` checks its `ppqn` with `@waveform-playlist/core`'s `isValidPpqn`, the one ppqn rule: a whole number from 1 to 2^53 - 1, with core's message (`ppqnProblem`). Before, it took 2^53 and above, and refused the rest with its own message (`ppqn must be a positive integer`).
