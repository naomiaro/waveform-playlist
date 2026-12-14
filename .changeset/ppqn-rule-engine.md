---
'@waveform-playlist/engine': patch
---

`new EditorEngine()` checks the adapter's `ppqn` and its own `ppqn` option with `@waveform-playlist/core`'s `isValidPpqn`, the one ppqn rule: a whole number from 1 to 2^53 - 1. A ppqn outside it is ignored with a warning, as before; 2^53 and above, which it took, are ignored too. Needs `@waveform-playlist/core` 14 (the peer range is `>=14.0.0 <15.0.0-0`; it admitted core 13).
