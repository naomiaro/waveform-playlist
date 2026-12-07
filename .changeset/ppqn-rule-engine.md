---
'@waveform-playlist/engine': patch
---

`new EditorEngine()` checks the adapter's `ppqn` and its own `ppqn` option with `@waveform-playlist/core`'s `isValidPpqn`, the one ppqn rule; the same values are taken and ignored as before. The peer range on `@waveform-playlist/core` is now `>=14.0.0-next.3 <15.0.0-0`, the first version with `isValidPpqn` (it admitted core 13 before).
