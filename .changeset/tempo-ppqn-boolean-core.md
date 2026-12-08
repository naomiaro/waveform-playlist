---
'@waveform-playlist/core': patch
---

`isValidTempo` and `isValidPpqn` return `boolean`, not a type guard (#1158). They are false for numbers too (a tempo of 0, a ppqn of 1.5), and `bpm is number` / `ppqn is number` narrowed a `number` to `never` where the check was false. The checks themselves are unchanged.
